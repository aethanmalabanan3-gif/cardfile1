import type { Response } from 'express';
import { executeSql, queryRows } from '../database/db.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { createNotification, recordAuditLog } from '../services/auditService.ts';
import {
  computeStudentSummary,
  generateReceiptNumber,
  getActiveSemester,
  getStudentProfileByUserId,
} from '../services/financeService.ts';
import type { PaymentMethod } from '../../types/portal.ts';

const ALLOWED_METHODS: PaymentMethod[] = ['GCash', 'Maya', 'Cash', 'Bank Transfer'];

export async function getStudentDashboard(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const overview = await computeStudentSummary(req.user.id);
    if (!overview) {
      res.status(404).json({ error: 'Student profile not found for this account.' });
      return;
    }

    const events = await queryRows<Record<string, unknown>>(
      `SELECT * FROM academic_events WHERE semester_id = ? ORDER BY event_date ASC`,
      [overview.semester.id],
    );

    const announcements = await queryRows<Record<string, unknown>>(
      `SELECT a.*, u.full_name as created_by_name
       FROM announcements a
       JOIN users u ON a.created_by = u.id
       WHERE a.audience IN ('all', 'student')
       ORDER BY a.published_at DESC LIMIT 20`,
    );

    const notifications = await queryRows<Record<string, unknown>>(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`,
      [req.user.id],
    );

    res.json({
      overview,
      events: events.map((e) => ({
        id: Number(e.id),
        semesterId: Number(e.semester_id),
        title: String(e.title),
        category: String(e.category),
        eventDate: String(e.event_date).slice(0, 10),
        description: String(e.description),
      })),
      announcements: announcements.map((a) => ({
        id: Number(a.id),
        title: String(a.title),
        category: String(a.category),
        content: String(a.content),
        audience: String(a.audience),
        createdBy: Number(a.created_by),
        createdByName: String(a.created_by_name || ''),
        publishedAt: String(a.published_at),
      })),
      notifications: notifications.map((n) => ({
        id: Number(n.id),
        userId: Number(n.user_id),
        title: String(n.title),
        message: String(n.message),
        isRead: Boolean(n.is_read),
        createdAt: String(n.created_at),
      })),
    });
  } catch (err) {
    console.error('Student dashboard error:', err);
    res.status(500).json({ error: 'Failed to load student dashboard data.' });
  }
}

export async function getStudentTuition(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const overview = await computeStudentSummary(req.user.id);
    if (!overview) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }
    if (overview.isExempt || overview.scholarshipType === 'full') {
      res.status(403).json({
        error: 'Tuition assessment endpoints are not applicable to Full Scholar accounts.',
        scholarshipType: 'full',
      });
      return;
    }
    res.json({
      scholarshipType: overview.scholarshipType,
      scholarshipBadge: overview.scholarshipBadge,
      assessment: overview.assessment,
      grossAssessment: overview.grossAssessment,
      scholarshipDiscount: overview.scholarshipDiscount,
      netPayable: overview.netPayable,
      totalVerifiedPaid: overview.totalVerifiedPaid,
      remainingBalance: overview.remainingBalance,
      overpaymentCredit: overview.overpaymentCredit,
    });
  } catch (err) {
    console.error('Get student tuition error:', err);
    res.status(500).json({ error: 'Failed to load tuition assessment.' });
  }
}

export async function getStudentInstallments(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const overview = await computeStudentSummary(req.user.id);
    if (!overview) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }
    if (overview.isExempt || overview.scholarshipType === 'full') {
      res.status(403).json({
        error: 'Installment schedules are not generated for Full Scholar accounts.',
        scholarshipType: 'full',
      });
      return;
    }
    res.json({
      scholarshipType: overview.scholarshipType,
      installments: overview.installments,
      nextInstallment: overview.nextInstallment,
    });
  } catch (err) {
    console.error('Get student installments error:', err);
    res.status(500).json({ error: 'Failed to load installment schedule.' });
  }
}

export async function getStudentPayments(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const overview = await computeStudentSummary(req.user.id);
    if (!overview) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }
    if (overview.isExempt || overview.scholarshipType === 'full') {
      res.status(403).json({
        error: 'Payment history and payment submission are hidden for Full Scholar accounts.',
        scholarshipType: 'full',
      });
      return;
    }
    res.json({
      payments: overview.payments,
      totalVerifiedPaid: overview.totalVerifiedPaid,
      totalPendingPayments: overview.totalPendingPayments,
    });
  } catch (err) {
    console.error('Get student payments error:', err);
    res.status(500).json({ error: 'Failed to load payment records.' });
  }
}

export async function submitPayment(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const { amount, paymentMethod, referenceNumber, notes } = req.body as {
    amount?: number | string;
    paymentMethod?: PaymentMethod;
    referenceNumber?: string;
    notes?: string;
  };

  const numAmount = Number(amount);
  const cleanRef = (referenceNumber || '').trim();
  const cleanNotes = (notes || '').trim().slice(0, 400);

  if (!Number.isFinite(numAmount) || numAmount <= 0 || numAmount > 100000) {
    res.status(400).json({ error: 'Payment amount must be greater than ₱0.00 and at most ₱100,000.00.' });
    return;
  }
  if (!paymentMethod || !ALLOWED_METHODS.includes(paymentMethod)) {
    res.status(400).json({ error: 'Unsupported payment method. Use GCash, Maya, Cash, or Bank Transfer.' });
    return;
  }
  if (paymentMethod !== 'Cash' && cleanRef.length < 4) {
    res.status(400).json({ error: 'Please enter a valid transaction reference number.' });
    return;
  }

  try {
    const overview = await computeStudentSummary(req.user.id);
    if (!overview) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }
    if (overview.isExempt || overview.scholarshipType === 'full') {
      res.status(403).json({
        error: 'Full Scholars are 100% tuition-exempt and cannot submit tuition payments.',
      });
      return;
    }
    if (!overview.assessment) {
      res.status(404).json({ error: 'Active tuition assessment not found.' });
      return;
    }

    const receiptNumber = await generateReceiptNumber();
    const refToSave = cleanRef || `CASH-${Date.now().toString().slice(-6)}`;

    const inserted = await executeSql(
      `INSERT INTO payments (student_id, assessment_id, receipt_number, amount, payment_method, reference_number, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?)`,
      [
        overview.profile.id,
        overview.assessment.id,
        receiptNumber,
        Number(numAmount.toFixed(2)),
        paymentMethod,
        refToSave,
        cleanNotes,
      ],
    );

    await createNotification({
      userId: req.user.id,
      title: 'Payment Submission Received',
      message: `Your ${paymentMethod} payment of ₱${numAmount.toFixed(2)} (Receipt ${receiptNumber}) is queued for Finance Officer verification.`,
    });

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'student',
      action: 'SUBMIT_PAYMENT',
      targetType: 'payment',
      targetId: inserted.insertId,
      details: `Student ${overview.profile.studentNumber} submitted ${paymentMethod} payment of ₱${numAmount.toFixed(2)} (Ref: ${refToSave}).`,
    });

    res.status(201).json({
      message: 'Payment submitted for Finance verification.',
      receiptNumber,
      paymentId: inserted.insertId,
    });
  } catch (err) {
    console.error('Submit payment error:', err);
    res.status(500).json({ error: 'Failed to submit payment.' });
  }
}

export async function submitPromissoryNote(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const { reason, explanation, proposedPaymentDate, amountCovered } = req.body as {
    reason?: string;
    explanation?: string;
    proposedPaymentDate?: string;
    amountCovered?: number | string;
  };

  const cleanReason = (reason || '').trim();
  const cleanExplanation = (explanation || '').trim();
  const cleanDate = (proposedPaymentDate || '').trim();
  const numAmount = Number(amountCovered);

  if (cleanReason.length < 4) {
    res.status(400).json({ error: 'Please specify a reason for your promissory note.' });
    return;
  }
  if (cleanExplanation.length < 15) {
    res.status(400).json({ error: 'Please provide a clear explanation (at least 15 characters).' });
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    res.status(400).json({ error: 'Please select a valid proposed payment date (YYYY-MM-DD).' });
    return;
  }
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    res.status(400).json({ error: 'Amount covered must be greater than ₱0.00.' });
    return;
  }

  try {
    const profile = await getStudentProfileByUserId(req.user.id);
    if (!profile) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }
    if (profile.scholarshipType === 'full') {
      res.status(403).json({
        error: 'Full Scholars are 100% tuition-exempt and do not require promissory notes.',
      });
      return;
    }
    const semester = await getActiveSemester();

    const inserted = await executeSql(
      `INSERT INTO promissory_notes (student_id, semester_id, reason, explanation, proposed_payment_date, amount_covered, status, review_notes)
       VALUES (?, ?, ?, ?, ?, ?, 'Pending', '')`,
      [profile.id, semester.id, cleanReason, cleanExplanation, cleanDate, Number(numAmount.toFixed(2))],
    );

    await createNotification({
      userId: req.user.id,
      title: 'Promissory Note Submitted',
      message: `Your promissory note for ₱${numAmount.toFixed(2)} (target date ${cleanDate}) is pending Finance review.`,
    });

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'student',
      action: 'SUBMIT_PROMISSORY_NOTE',
      targetType: 'promissory_note',
      targetId: inserted.insertId,
      details: `Student ${profile.studentNumber} submitted promissory note covering ₱${numAmount.toFixed(2)} due ${cleanDate}.`,
    });

    res.status(201).json({
      message: 'Promissory note submitted for Finance Officer review.',
      promissoryId: inserted.insertId,
    });
  } catch (err) {
    console.error('Submit promissory error:', err);
    res.status(500).json({ error: 'Failed to submit promissory note.' });
  }
}

export async function markNotificationRead(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const notificationId = Number(req.params.id);
  if (!Number.isFinite(notificationId)) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }

  try {
    await executeSql(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`, [
      notificationId,
      req.user.id,
    ]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark notification read error:', err);
    res.status(500).json({ error: 'Failed to update notification.' });
  }
}
