import type { Response } from 'express';
import { executeSql, queryOne, queryRows, runInTransaction } from '../database/db.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { createNotification, recordAuditLog } from '../services/auditService.ts';
import {
  DEFAULT_TUITION_AMOUNT,
  detectPaymentAnomalies,
  getActiveSemester,
  getFinanceSummary,
  inferScholarshipTypeFromStatus,
  recalculateInstallmentsForAssessment,
  scholarshipTypeToMeta,
} from '../services/financeService.ts';
import type { ClearanceStatus, ExamPeriod, PaymentMethod, ScholarshipType } from '../../types/portal.ts';

export async function getFinanceDashboard(_req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const summary = await getFinanceSummary();
    const anomalies = await detectPaymentAnomalies();
    const semester = await getActiveSemester();

    const payments = await queryRows<Record<string, unknown>>(
      `SELECT p.*, sp.student_number, sp.course_code, u.full_name as student_name, v.full_name as verified_by_name
       FROM payments p
       JOIN student_profiles sp ON p.student_id = sp.id
       JOIN users u ON sp.user_id = u.id
       LEFT JOIN users v ON p.verified_by = v.id
       ORDER BY CASE WHEN p.status = 'Pending' THEN 0 ELSE 1 END, p.created_at DESC, p.id DESC
       LIMIT 100`,
    );

    const promissoryNotes = await queryRows<Record<string, unknown>>(
      `SELECT pn.*, sp.student_number, sp.course_code, u.full_name as student_name, r.full_name as reviewed_by_name
       FROM promissory_notes pn
       JOIN student_profiles sp ON pn.student_id = sp.id
       JOIN users u ON sp.user_id = u.id
       LEFT JOIN users r ON pn.reviewed_by = r.id
       ORDER BY CASE WHEN pn.status = 'Pending' THEN 0 ELSE 1 END, pn.created_at DESC, pn.id DESC
       LIMIT 100`,
    );

    const ledgers = await queryRows<Record<string, unknown>>(
      `SELECT sp.id as student_id, sp.student_number, sp.course_code, sp.year_level,
              sp.scholarship_status, sp.scholarship_discount_pct,
              sss.scholarship_type as active_scholarship_type,
              sss.effective_date as scholarship_effective_date,
              sss.remarks as scholarship_remarks,
              u.full_name as student_name, u.email,
              ta.id as assessment_id, ta.base_tuition, ta.scholarship_discount, ta.net_tuition,
              COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.student_id = sp.id AND p.status = 'Verified'), 0) as total_paid,
              COALESCE((SELECT COUNT(*) FROM installment_schedules ist WHERE ist.assessment_id = ta.id AND ist.status = 'Overdue'), 0) as overdue_count
       FROM student_profiles sp
       JOIN users u ON sp.user_id = u.id
       LEFT JOIN student_semester_scholarships sss ON sss.student_id = sp.id AND sss.semester_id = ?
       LEFT JOIN tuition_assessments ta ON ta.student_id = sp.id AND ta.semester_id = ?
       ORDER BY sp.student_number ASC`,
      [semester.id, semester.id],
    );

    const clearances = await queryRows<Record<string, unknown>>(
      `SELECT ec.*, sp.student_number, sp.course_code, u.full_name as student_name
       FROM exam_clearances ec
       JOIN student_profiles sp ON ec.student_id = sp.id
       JOIN users u ON sp.user_id = u.id
       WHERE ec.semester_id = ?
       ORDER BY sp.student_number ASC, ec.exam_period ASC`,
      [semester.id],
    );

    const scholarshipHistory = await queryRows<Record<string, unknown>>(
      `SELECT sh.*, sp.student_number, sp.course_code, st_u.full_name as student_name,
              sem.name as semester_name, sem.school_year, ab.full_name as assigned_by_name
       FROM scholarship_history sh
       JOIN student_profiles sp ON sh.student_id = sp.id
       JOIN users st_u ON sp.user_id = st_u.id
       JOIN semesters sem ON sh.semester_id = sem.id
       LEFT JOIN users ab ON sh.assigned_by = ab.id
       ORDER BY sh.created_at DESC, sh.id DESC
       LIMIT 100`,
    );

    res.json({
      summary,
      anomalies,
      semester,
      payments: payments.map((p) => ({
        id: Number(p.id),
        studentId: Number(p.student_id),
        assessmentId: Number(p.assessment_id),
        receiptNumber: String(p.receipt_number),
        amount: Number(p.amount),
        paymentMethod: String(p.payment_method) as PaymentMethod,
        referenceNumber: String(p.reference_number),
        status: String(p.status),
        verifiedBy: p.verified_by ? Number(p.verified_by) : null,
        verifiedByName: p.verified_by_name ? String(p.verified_by_name) : null,
        verifiedAt: p.verified_at ? String(p.verified_at) : null,
        notes: String(p.notes || ''),
        createdAt: String(p.created_at),
        studentNumber: String(p.student_number),
        studentName: String(p.student_name),
        courseCode: String(p.course_code),
      })),
      promissoryNotes: promissoryNotes.map((pn) => ({
        id: Number(pn.id),
        studentId: Number(pn.student_id),
        semesterId: Number(pn.semester_id),
        reason: String(pn.reason),
        explanation: String(pn.explanation),
        proposedPaymentDate: String(pn.proposed_payment_date).slice(0, 10),
        amountCovered: Number(pn.amount_covered),
        status: String(pn.status),
        reviewedBy: pn.reviewed_by ? Number(pn.reviewed_by) : null,
        reviewedByName: pn.reviewed_by_name ? String(pn.reviewed_by_name) : null,
        reviewNotes: String(pn.review_notes || ''),
        reviewedAt: pn.reviewed_at ? String(pn.reviewed_at) : null,
        createdAt: String(pn.created_at),
        studentNumber: String(pn.student_number),
        studentName: String(pn.student_name),
        courseCode: String(pn.course_code),
      })),
      ledgers: ledgers.map((l) => {
        const sType: ScholarshipType = l.active_scholarship_type
          ? (String(l.active_scholarship_type) as ScholarshipType)
          : inferScholarshipTypeFromStatus(String(l.scholarship_status || ''), Number(l.scholarship_discount_pct || 0));
        const meta = scholarshipTypeToMeta(sType);
        const isExempt = sType === 'full';
        const gross = isExempt ? 0 : Number(l.base_tuition ?? DEFAULT_TUITION_AMOUNT);
        const discount = isExempt ? 0 : Number(l.scholarship_discount ?? (sType === 'half' ? gross * 0.5 : 0));
        const net = isExempt ? 0 : Number(l.net_tuition ?? Math.max(0, gross - discount));
        const paid = Number(l.total_paid || 0);
        const remainingBalance = isExempt ? 0 : Number(Math.max(0, net - paid).toFixed(2));
        const overpaymentCredit = Number(Math.max(0, paid - net).toFixed(2));
        return {
          studentId: Number(l.student_id),
          studentNumber: String(l.student_number),
          studentName: String(l.student_name),
          email: String(l.email),
          courseCode: String(l.course_code),
          yearLevel: String(l.year_level),
          scholarshipType: meta.type,
          scholarshipBadge: meta.badge,
          scholarshipStatus: meta.status,
          scholarshipDiscountPct: meta.percentage,
          scholarshipEffectiveDate: l.scholarship_effective_date ? String(l.scholarship_effective_date).slice(0, 10) : null,
          scholarshipRemarks: String(l.scholarship_remarks || ''),
          isExempt,
          grossAssessment: gross,
          scholarshipDiscount: discount,
          netTuition: net,
          totalPaid: paid,
          remainingBalance,
          overpaymentCredit,
          overdueCount: isExempt ? 0 : Number(l.overdue_count || 0),
        };
      }),
      clearances: clearances.map((c) => ({
        id: Number(c.id),
        studentId: Number(c.student_id),
        semesterId: Number(c.semester_id),
        examPeriod: String(c.exam_period) as ExamPeriod,
        status: String(c.status) as ClearanceStatus,
        remarks: String(c.remarks || ''),
        updatedBy: c.updated_by ? Number(c.updated_by) : null,
        updatedAt: String(c.updated_at),
        studentNumber: String(c.student_number),
        studentName: String(c.student_name),
        courseCode: String(c.course_code),
      })),
      scholarshipHistory: scholarshipHistory.map((h) => ({
        id: Number(h.id),
        studentId: Number(h.student_id),
        studentNumber: String(h.student_number),
        studentName: String(h.student_name),
        courseCode: String(h.course_code),
        semesterId: Number(h.semester_id),
        semesterName: String(h.semester_name),
        schoolYear: String(h.school_year),
        previousType: String(h.previous_type) as ScholarshipType,
        newType: String(h.new_type) as ScholarshipType,
        previousPercentage: Number(h.previous_percentage),
        newPercentage: Number(h.new_percentage),
        effectiveDate: String(h.effective_date).slice(0, 10),
        assignedBy: h.assigned_by ? Number(h.assigned_by) : null,
        assignedByName: h.assigned_by_name ? String(h.assigned_by_name) : 'System',
        remarks: String(h.remarks || ''),
        reconciliationDetails: String(h.reconciliation_details || ''),
        createdAt: String(h.created_at),
      })),
    });
  } catch (err) {
    console.error('Finance dashboard error:', err);
    res.status(500).json({ error: 'Failed to load finance module data.' });
  }
}

export async function verifyOrRejectPayment(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const paymentId = Number(req.params.id);
  const { status, notes } = req.body as { status?: 'Verified' | 'Rejected'; notes?: string };

  if (!Number.isFinite(paymentId)) {
    res.status(400).json({ error: 'Invalid payment ID.' });
    return;
  }
  if (status !== 'Verified' && status !== 'Rejected') {
    res.status(400).json({ error: 'Status must be Verified or Rejected.' });
    return;
  }

  try {
    const result = await runInTransaction(async () => {
      const payment = await queryOne<{
        id: number;
        student_id: number;
        assessment_id: number;
        receipt_number: string;
        amount: number;
        status: string;
        user_id: number;
      }>(
        `SELECT p.*, sp.user_id
         FROM payments p
         JOIN student_profiles sp ON p.student_id = sp.id
         WHERE p.id = ?`,
        [paymentId],
      );
      if (!payment) {
        return { notFound: true as const };
      }

      await executeSql(
        `UPDATE payments
         SET status = ?, verified_by = ?, verified_at = CURRENT_TIMESTAMP, notes = CASE WHEN ? != '' THEN ? ELSE notes END
         WHERE id = ?`,
        [status, req.user!.id, (notes || '').trim(), (notes || '').trim(), paymentId],
      );

      await recalculateInstallmentsForAssessment(Number(payment.assessment_id));

      await createNotification({
        userId: Number(payment.user_id),
        title: `Payment ${status}`,
        message: `Your payment (${payment.receipt_number}) for ₱${Number(payment.amount).toFixed(2)} has been marked ${status}.`,
      });

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: `PAYMENT_${status.toUpperCase()}`,
        targetType: 'payment',
        targetId: paymentId,
        details: `Receipt ${payment.receipt_number} (₱${Number(payment.amount).toFixed(2)}) marked ${status}.`,
      });

      return { ok: true as const };
    });

    if ('notFound' in result) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    res.json({ message: `Payment marked ${status}.` });
  } catch (err) {
    console.error('Verify payment error:', err);
    res.status(500).json({ error: 'Failed to update payment verification status.' });
  }
}

export async function reviewPromissoryNote(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const promissoryId = Number(req.params.id);
  const { status, reviewNotes } = req.body as { status?: 'Approved' | 'Rejected'; reviewNotes?: string };

  if (!Number.isFinite(promissoryId)) {
    res.status(400).json({ error: 'Invalid promissory note ID.' });
    return;
  }
  if (status !== 'Approved' && status !== 'Rejected') {
    res.status(400).json({ error: 'Status must be Approved or Rejected.' });
    return;
  }

  try {
    const row = await queryOne<{
      id: number;
      student_id: number;
      semester_id: number;
      amount_covered: number;
      user_id: number;
    }>(
      `SELECT pn.*, sp.user_id
       FROM promissory_notes pn
       JOIN student_profiles sp ON pn.student_id = sp.id
       WHERE pn.id = ?`,
      [promissoryId],
    );
    if (!row) {
      res.status(404).json({ error: 'Promissory note not found.' });
      return;
    }

    await executeSql(
      `UPDATE promissory_notes
       SET status = ?, reviewed_by = ?, review_notes = ?, reviewed_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [status, req.user.id, (reviewNotes || '').trim(), promissoryId],
    );

    const assessment = await queryOne<{ id: number }>(
      `SELECT id FROM tuition_assessments WHERE student_id = ? AND semester_id = ? ORDER BY id DESC LIMIT 1`,
      [row.student_id, row.semester_id],
    );
    if (assessment) {
      await recalculateInstallmentsForAssessment(Number(assessment.id));
    }

    await createNotification({
      userId: Number(row.user_id),
      title: `Promissory Note ${status}`,
      message: `Your promissory note request for ₱${Number(row.amount_covered).toFixed(2)} was ${status.toLowerCase()}.`,
    });

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role,
      action: `PROMISSORY_${status.toUpperCase()}`,
      targetType: 'promissory_note',
      targetId: promissoryId,
      details: `Promissory note #${promissoryId} marked ${status}.`,
    });

    res.json({ message: `Promissory note ${status.toLowerCase()}.` });
  } catch (err) {
    console.error('Review promissory error:', err);
    res.status(500).json({ error: 'Failed to update promissory note.' });
  }
}

export async function updateExamClearance(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const clearanceId = Number(req.params.id);
  const { status, remarks } = req.body as { status?: ClearanceStatus; remarks?: string };

  if (!Number.isFinite(clearanceId)) {
    res.status(400).json({ error: 'Invalid clearance ID.' });
    return;
  }
  if (status !== 'Cleared' && status !== 'Pending' && status !== 'Hold') {
    res.status(400).json({ error: 'Invalid clearance status.' });
    return;
  }

  try {
    const row = await queryOne<{ id: number; student_id: number; exam_period: string; user_id: number }>(
      `SELECT ec.*, sp.user_id FROM exam_clearances ec JOIN student_profiles sp ON ec.student_id = sp.id WHERE ec.id = ?`,
      [clearanceId],
    );
    if (!row) {
      res.status(404).json({ error: 'Exam clearance record not found.' });
      return;
    }

    await executeSql(
      `UPDATE exam_clearances SET status = ?, remarks = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, (remarks || '').trim(), req.user.id, clearanceId],
    );

    await createNotification({
      userId: Number(row.user_id),
      title: `${row.exam_period} Exam Clearance Updated`,
      message: `Your ${row.exam_period} exam clearance status is now ${status}.`,
    });

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'UPDATE_EXAM_CLEARANCE',
      targetType: 'exam_clearance',
      targetId: clearanceId,
      details: `Updated ${row.exam_period} clearance to ${status}.`,
    });

    res.json({ message: 'Exam clearance updated.' });
  } catch (err) {
    console.error('Update exam clearance error:', err);
    res.status(500).json({ error: 'Failed to update exam clearance.' });
  }
}
