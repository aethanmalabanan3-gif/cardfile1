import { executeSql, queryOne, queryRows } from '../database/db.ts';
import { hashPassword, isDemoResetAwaitingSetup } from './authService.ts';
import { env } from '../config/env.ts';
import type {
  CourseCode,
  ExamClearance,
  FinanceSummary,
  InstallmentSchedule,
  PaymentAnomalyItem,
  PaymentMethod,
  PaymentRecord,
  PromissoryNote,
  ScholarshipAssignment,
  ScholarshipBadgeLabel,
  ScholarshipStatus,
  ScholarshipType,
  SemesterConfig,
  StudentFinancialOverview,
  StudentProfile,
  TuitionAssessment,
  TuitionBreakdownItem,
} from '../../types/portal.ts';

export const DEFAULT_TUITION_AMOUNT = 20000.0;

const DEFAULT_BREAKDOWN: TuitionBreakdownItem[] = [
  { label: 'Tuition Fee', amount: 12000 },
  { label: 'Miscellaneous Fee', amount: 5000 },
  { label: 'Laboratory Fee', amount: 3000 },
];

const INSTALLMENT_TERMS = [
  { num: 1, label: 'Preliminary', dueDate: '2026-09-15' },
  { num: 2, label: 'Midterm', dueDate: '2026-10-10' },
  { num: 3, label: 'Semi-Final', dueDate: '2026-11-10' },
  { num: 4, label: 'Final', dueDate: '2026-12-05' },
];

export function scholarshipTypeToMeta(type: ScholarshipType): {
  type: ScholarshipType;
  badge: ScholarshipBadgeLabel;
  status: ScholarshipStatus;
  percentage: number;
} {
  if (type === 'full') {
    return { type: 'full', badge: 'FULL SCHOLAR', status: 'Full Scholar', percentage: 100 };
  }
  if (type === 'half') {
    return { type: 'half', badge: 'HALF SCHOLAR', status: 'Half Scholar', percentage: 50 };
  }
  return { type: 'none', badge: 'REGULAR STUDENT', status: 'Regular Student', percentage: 0 };
}

export function inferScholarshipTypeFromStatus(status?: string, pct?: number): ScholarshipType {
  const clean = (status || '').toLowerCase();
  if (clean.includes('full') || Number(pct) >= 100) return 'full';
  if (clean.includes('half') || Number(pct) === 50) return 'half';
  return 'none';
}

export async function getActiveSemester(): Promise<SemesterConfig> {
  const row = await queryOne<{
    id: number;
    name: string;
    school_year: string;
    current_week: number;
    midterm_start: string;
    midterm_end: string;
    finals_start: string;
    finals_end: string;
    is_active: number;
  }>(`SELECT * FROM semesters WHERE is_active = 1 ORDER BY id DESC LIMIT 1`);

  if (!row) {
    throw new Error('No active academic semester configured.');
  }

  return {
    id: Number(row.id),
    name: row.name,
    schoolYear: row.school_year,
    currentWeek: Number(row.current_week),
    midtermStart: String(row.midterm_start).slice(0, 10),
    midtermEnd: String(row.midterm_end).slice(0, 10),
    finalsStart: String(row.finals_start).slice(0, 10),
    finalsEnd: String(row.finals_end).slice(0, 10),
    isActive: Boolean(row.is_active),
  };
}

export async function generateNextStudentNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `CMDI-${year}-`;
  const rows = await queryRows<{ student_number: string }>(
    `SELECT student_number FROM student_profiles WHERE student_number LIKE ? ORDER BY id DESC LIMIT 1`,
    [`${prefix}%`],
  );
  let nextSeq = 1;
  if (rows[0]?.student_number) {
    const tail = rows[0].student_number.split('-').pop();
    const parsed = Number(tail);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export async function generateReceiptNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `OR-${year}-`;
  const rows = await queryRows<{ receipt_number: string }>(
    `SELECT receipt_number FROM payments WHERE receipt_number LIKE ? ORDER BY id DESC LIMIT 1`,
    [`${prefix}%`],
  );
  let nextSeq = 1;
  if (rows[0]?.receipt_number) {
    const tail = rows[0].receipt_number.split('-').pop();
    const parsed = Number(tail);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }
  return `${prefix}${String(nextSeq).padStart(6, '0')}`;
}

export async function getStudentSemesterScholarship(
  studentId: number,
  semesterId: number,
): Promise<ScholarshipAssignment | null> {
  const row = await queryOne<Record<string, unknown>>(
    `SELECT sss.*, a.full_name as assigned_by_name, ap.full_name as approved_by_name
     FROM student_semester_scholarships sss
     LEFT JOIN users a ON sss.assigned_by = a.id
     LEFT JOIN users ap ON sss.approved_by = ap.id
     WHERE sss.student_id = ? AND sss.semester_id = ?
     LIMIT 1`,
    [studentId, semesterId],
  );
  if (!row) return null;
  return {
    id: Number(row.id),
    studentId: Number(row.student_id),
    semesterId: Number(row.semester_id),
    scholarshipType: String(row.scholarship_type) as ScholarshipType,
    scholarshipPercentage: Number(row.scholarship_percentage),
    effectiveDate: String(row.effective_date).slice(0, 10),
    assignedBy: row.assigned_by ? Number(row.assigned_by) : null,
    assignedByName: row.assigned_by_name ? String(row.assigned_by_name) : null,
    approvedBy: row.approved_by ? Number(row.approved_by) : null,
    approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
    remarks: String(row.remarks || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function ensureAssessmentAndInstallments(params: {
  studentId: number;
  semesterId: number;
  scholarshipType: ScholarshipType;
}): Promise<number | null> {
  if (params.scholarshipType === 'full') {
    // Full Scholars do NOT receive normal tuition assessments or installment schedules.
    // Preserve any existing historical payments/assessments without deleting financial history,
    // while removing pending installment obligations for the exempt semester.
    const existingAssessment = await queryOne<{ id: number }>(
      `SELECT id FROM tuition_assessments WHERE student_id = ? AND semester_id = ? ORDER BY id DESC LIMIT 1`,
      [params.studentId, params.semesterId],
    );
    if (existingAssessment) {
      await executeSql(`DELETE FROM installment_schedules WHERE assessment_id = ?`, [existingAssessment.id]);
    }
    await executeSql(
      `UPDATE exam_clearances
       SET status = 'Cleared',
           remarks = 'Financial clearance satisfied through approved Full Scholarship classification.',
           updated_at = CURRENT_TIMESTAMP
       WHERE student_id = ? AND semester_id = ? AND status != 'Hold'`,
      [params.studentId, params.semesterId],
    );
    return null;
  }

  const pct = params.scholarshipType === 'half' ? 50 : 0;
  let existing = await queryOne<{ id: number; base_tuition: number }>(
    `SELECT id, base_tuition FROM tuition_assessments WHERE student_id = ? AND semester_id = ? ORDER BY id DESC LIMIT 1`,
    [params.studentId, params.semesterId],
  );

  let assessmentId: number;
  if (!existing) {
    const gross = DEFAULT_TUITION_AMOUNT;
    const discount = Number(((gross * pct) / 100).toFixed(2));
    const net = Number(Math.max(0, gross - discount).toFixed(2));
    const inserted = await executeSql(
      `INSERT INTO tuition_assessments (student_id, semester_id, base_tuition, scholarship_discount, net_tuition, breakdown_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [params.studentId, params.semesterId, gross, discount, net, JSON.stringify(DEFAULT_BREAKDOWN)],
    );
    assessmentId = inserted.insertId;
  } else {
    assessmentId = Number(existing.id);
    const gross = Number(existing.base_tuition);
    const discount = Number(((gross * pct) / 100).toFixed(2));
    const net = Number(Math.max(0, gross - discount).toFixed(2));
    await executeSql(
      `UPDATE tuition_assessments SET scholarship_discount = ?, net_tuition = ? WHERE id = ?`,
      [discount, net, assessmentId],
    );
  }

  const existingInstCount = await queryOne<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM installment_schedules WHERE assessment_id = ?`,
    [assessmentId],
  );

  if (Number(existingInstCount?.cnt || 0) === 0) {
    const netRow = await queryOne<{ net_tuition: number }>(
      `SELECT net_tuition FROM tuition_assessments WHERE id = ?`,
      [assessmentId],
    );
    const net = Number(netRow?.net_tuition ?? DEFAULT_TUITION_AMOUNT);
    const perTerm = Number((net / INSTALLMENT_TERMS.length).toFixed(2));
    let running = 0;
    for (let i = 0; i < INSTALLMENT_TERMS.length; i++) {
      const term = INSTALLMENT_TERMS[i];
      const due =
        i === INSTALLMENT_TERMS.length - 1
          ? Number((net - running).toFixed(2))
          : perTerm;
      running += due;
      await executeSql(
        `INSERT INTO installment_schedules (assessment_id, installment_number, label, due_date, amount_due, amount_paid, status)
         VALUES (?, ?, ?, ?, ?, 0.00, 'Unpaid')`,
        [assessmentId, term.num, term.label, term.dueDate, due],
      );
    }
  }

  await recalculateInstallmentsForAssessment(assessmentId);
  return assessmentId;
}

export async function createDefaultStudentAcademicFinanceRecords(params: {
  userId: number;
  courseCode: CourseCode;
  yearLevel: string;
  scholarshipType?: ScholarshipType;
  assignedBy?: number | null;
  remarks?: string;
}): Promise<StudentProfile> {
  const semester = await getActiveSemester();
  const studentNumber = await generateNextStudentNumber();
  const sType: ScholarshipType = params.scholarshipType || 'none';
  const meta = scholarshipTypeToMeta(sType);
  const todayIso = new Date().toISOString().slice(0, 10);

  const profileRes = await executeSql(
    `INSERT INTO student_profiles (user_id, student_number, course_code, year_level, scholarship_status, scholarship_discount_pct, scholarship_approved_by, scholarship_approved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.userId,
      studentNumber,
      params.courseCode,
      params.yearLevel || '1st Year',
      meta.status,
      meta.percentage,
      params.assignedBy ?? null,
      params.assignedBy ? new Date().toISOString() : null,
    ],
  );
  const studentId = profileRes.insertId;

  await executeSql(
    `INSERT INTO student_semester_scholarships (student_id, semester_id, scholarship_type, scholarship_percentage, effective_date, assigned_by, approved_by, remarks)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      studentId,
      semester.id,
      sType,
      meta.percentage,
      todayIso,
      params.assignedBy ?? null,
      params.assignedBy ?? null,
      params.remarks || 'Initial enrollment classification',
    ],
  );

  if (sType === 'full') {
    await executeSql(
      `INSERT INTO exam_clearances (student_id, semester_id, exam_period, status, remarks)
       VALUES (?, ?, 'Midterm', 'Cleared', 'Financial clearance satisfied through approved Full Scholarship classification.')`,
      [studentId, semester.id],
    );
    await executeSql(
      `INSERT INTO exam_clearances (student_id, semester_id, exam_period, status, remarks)
       VALUES (?, ?, 'Finals', 'Cleared', 'Financial clearance satisfied through approved Full Scholarship classification.')`,
      [studentId, semester.id],
    );
  } else {
    await executeSql(
      `INSERT INTO exam_clearances (student_id, semester_id, exam_period, status, remarks)
       VALUES (?, ?, 'Midterm', 'Pending', 'Awaiting midterm tuition installment settlement or approved promissory note.')`,
      [studentId, semester.id],
    );
    await executeSql(
      `INSERT INTO exam_clearances (student_id, semester_id, exam_period, status, remarks)
       VALUES (?, ?, 'Finals', 'Pending', 'Awaiting full semester tuition settlement.')`,
      [studentId, semester.id],
    );
    await ensureAssessmentAndInstallments({
      studentId,
      semesterId: semester.id,
      scholarshipType: sType,
    });
  }

  const created = await getStudentProfileById(studentId);
  if (!created) {
    throw new Error('Failed to retrieve newly created student profile.');
  }
  return created;
}

export async function getStudentProfileByUserId(userId: number): Promise<StudentProfile | null> {
  const semester = await getActiveSemester().catch(() => null);
  const row = await queryOne<Record<string, unknown>>(
    `SELECT sp.*, c.name as course_name, u.full_name, u.email, u.username, u.is_active,
            sss.scholarship_type as active_scholarship_type, sss.scholarship_percentage as active_scholarship_pct
     FROM student_profiles sp
     JOIN users u ON sp.user_id = u.id
     JOIN courses c ON sp.course_code = c.code
     LEFT JOIN student_semester_scholarships sss ON sss.student_id = sp.id AND sss.semester_id = ?
     WHERE sp.user_id = ?`,
    [semester?.id ?? 0, userId],
  );
  return row ? mapStudentProfile(row) : null;
}

export async function getStudentProfileById(studentId: number): Promise<StudentProfile | null> {
  const semester = await getActiveSemester().catch(() => null);
  const row = await queryOne<Record<string, unknown>>(
    `SELECT sp.*, c.name as course_name, u.full_name, u.email, u.username, u.is_active,
            sss.scholarship_type as active_scholarship_type, sss.scholarship_percentage as active_scholarship_pct
     FROM student_profiles sp
     JOIN users u ON sp.user_id = u.id
     JOIN courses c ON sp.course_code = c.code
     LEFT JOIN student_semester_scholarships sss ON sss.student_id = sp.id AND sss.semester_id = ?
     WHERE sp.id = ?`,
    [semester?.id ?? 0, studentId],
  );
  return row ? mapStudentProfile(row) : null;
}

function mapStudentProfile(row: Record<string, unknown>): StudentProfile {
  const rawType = row.active_scholarship_type
    ? (String(row.active_scholarship_type) as ScholarshipType)
    : inferScholarshipTypeFromStatus(
        String(row.scholarship_status || ''),
        Number(row.scholarship_discount_pct || 0),
      );
  const meta = scholarshipTypeToMeta(rawType);

  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    studentNumber: String(row.student_number),
    courseCode: String(row.course_code) as CourseCode,
    courseName: row.course_name ? String(row.course_name) : undefined,
    yearLevel: String(row.year_level),
    scholarshipType: meta.type,
    scholarshipBadge: meta.badge,
    scholarshipStatus: meta.status,
    scholarshipDiscountPct:
      row.active_scholarship_pct !== null && row.active_scholarship_pct !== undefined
        ? Number(row.active_scholarship_pct)
        : meta.percentage,
    scholarshipApprovedBy: row.scholarship_approved_by ? Number(row.scholarship_approved_by) : null,
    scholarshipApprovedAt: row.scholarship_approved_at ? String(row.scholarship_approved_at) : null,
    createdAt: String(row.created_at),
    fullName: row.full_name ? String(row.full_name) : undefined,
    email: row.email ? String(row.email) : undefined,
    username: row.username ? String(row.username) : undefined,
    isActive: row.is_active !== undefined ? Boolean(row.is_active) : undefined,
  };
}

export async function recalculateInstallmentsForAssessment(assessmentId: number): Promise<void> {
  const assessment = await queryOne<{
    id: number;
    student_id: number;
    semester_id: number;
    net_tuition: number;
  }>(`SELECT id, student_id, semester_id, net_tuition FROM tuition_assessments WHERE id = ?`, [assessmentId]);
  if (!assessment) return;

  const activeSch = await getStudentSemesterScholarship(assessment.student_id, assessment.semester_id);
  if (activeSch?.scholarshipType === 'full') {
    await executeSql(`DELETE FROM installment_schedules WHERE assessment_id = ?`, [assessmentId]);
    await executeSql(
      `UPDATE exam_clearances
       SET status = 'Cleared',
           remarks = 'Financial clearance satisfied through approved Full Scholarship classification.',
           updated_at = CURRENT_TIMESTAMP
       WHERE student_id = ? AND semester_id = ? AND status != 'Hold'`,
      [assessment.student_id, assessment.semester_id],
    );
    return;
  }

  const paidRow = await queryOne<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE assessment_id = ? AND status = 'Verified'`,
    [assessmentId],
  );
  let remainingPaidPool = Number(paidRow?.total || 0);

  const schedules = await queryRows<{
    id: number;
    installment_number: number;
    due_date: string;
    amount_due: number;
  }>(
    `SELECT id, installment_number, due_date, amount_due FROM installment_schedules WHERE assessment_id = ? ORDER BY installment_number ASC`,
    [assessmentId],
  );

  if (schedules.length > 0) {
    const existingTotalDue = schedules.reduce((acc, s) => acc + Number(s.amount_due || 0), 0);
    const netTuition = Number(Math.max(0, Number(assessment.net_tuition)).toFixed(2));
    const todayIso = new Date().toISOString().slice(0, 10);

    let allocatedDue = 0;
    for (let i = 0; i < schedules.length; i++) {
      const sched = schedules[i];
      // Preserve original proportions if unequal; otherwise split equally; ensure rounding sums exactly to netTuition
      const proportion =
        existingTotalDue > 0 ? Number(sched.amount_due) / existingTotalDue : 1 / schedules.length;
      const targetDue =
        i === schedules.length - 1
          ? Number(Math.max(0, netTuition - allocatedDue).toFixed(2))
          : Number((netTuition * proportion).toFixed(2));
      allocatedDue = Number((allocatedDue + targetDue).toFixed(2));

      const paidForThis = Number(Math.min(targetDue, Math.max(0, remainingPaidPool)).toFixed(2));
      remainingPaidPool = Number((remainingPaidPool - paidForThis).toFixed(2));

      let status: 'Unpaid' | 'Partial' | 'Paid' | 'Overdue' = 'Unpaid';
      if (targetDue === 0 || paidForThis >= targetDue - 0.005) {
        status = 'Paid';
      } else if (paidForThis > 0) {
        status = 'Partial';
      } else if (String(sched.due_date).slice(0, 10) < todayIso) {
        status = 'Overdue';
      }

      await executeSql(
        `UPDATE installment_schedules SET amount_due = ?, amount_paid = ?, status = ? WHERE id = ?`,
        [targetDue, paidForThis, status, sched.id],
      );
    }
  }

  // Synchronize automated exam clearance flags based on calculated net_tuition
  const totalPaid = Number(paidRow?.total || 0);
  const netTuition = Number(assessment.net_tuition);
  const approvedPromissory = await queryOne<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM promissory_notes WHERE student_id = ? AND semester_id = ? AND status = 'Approved'`,
    [assessment.student_id, assessment.semester_id],
  );
  const hasPromissory = Number(approvedPromissory?.cnt || 0) > 0;

  // Midterm requires Preliminary + Midterm (50% of 4 terms) or approved promissory
  const midtermThreshold = Number((netTuition * 0.5).toFixed(2));
  if (totalPaid >= midtermThreshold - 0.01 || netTuition === 0 || hasPromissory) {
    await executeSql(
      `UPDATE exam_clearances SET status = 'Cleared', remarks = ?, updated_at = CURRENT_TIMESTAMP
       WHERE student_id = ? AND semester_id = ? AND exam_period = 'Midterm' AND status != 'Hold'`,
      [
        hasPromissory && totalPaid < midtermThreshold
          ? 'Cleared via approved Promissory Note.'
          : 'Cleared: Midterm tuition threshold verified.',
        assessment.student_id,
        assessment.semester_id,
      ],
    );
  } else {
    await executeSql(
      `UPDATE exam_clearances SET status = 'Pending', remarks = 'Awaiting midterm tuition installment settlement or approved promissory note.', updated_at = CURRENT_TIMESTAMP
       WHERE student_id = ? AND semester_id = ? AND exam_period = 'Midterm' AND status = 'Cleared'`,
      [assessment.student_id, assessment.semester_id],
    );
  }

  if (totalPaid >= netTuition - 0.01 || netTuition === 0) {
    await executeSql(
      `UPDATE exam_clearances SET status = 'Cleared', remarks = 'Cleared: Full semester tuition verified.', updated_at = CURRENT_TIMESTAMP
       WHERE student_id = ? AND semester_id = ? AND exam_period = 'Finals' AND status != 'Hold'`,
      [assessment.student_id, assessment.semester_id],
    );
  } else {
    await executeSql(
      `UPDATE exam_clearances SET status = 'Pending', remarks = 'Awaiting full semester tuition settlement.', updated_at = CURRENT_TIMESTAMP
       WHERE student_id = ? AND semester_id = ? AND exam_period = 'Finals' AND status = 'Cleared'`,
      [assessment.student_id, assessment.semester_id],
    );
  }
}

export async function computeStudentSummary(
  userId: number,
  options: { includeHistoricalForExempt?: boolean } = {},
): Promise<StudentFinancialOverview | null> {
  const profile = await getStudentProfileByUserId(userId);
  if (!profile) return null;

  const semester = await getActiveSemester();
  const scholarshipAssignment = await getStudentSemesterScholarship(profile.id, semester.id);
  const scholarshipType: ScholarshipType = scholarshipAssignment?.scholarshipType ?? profile.scholarshipType;
  const meta = scholarshipTypeToMeta(scholarshipType);

  const paymentRows = await queryRows<Record<string, unknown>>(
    `SELECT p.*, u.full_name as verified_by_name
     FROM payments p
     LEFT JOIN users u ON p.verified_by = u.id
     WHERE p.student_id = ?
     ORDER BY p.created_at DESC, p.id DESC`,
    [profile.id],
  );
  const allPayments: PaymentRecord[] = paymentRows.map((r) => ({
    id: Number(r.id),
    studentId: Number(r.student_id),
    assessmentId: Number(r.assessment_id),
    receiptNumber: String(r.receipt_number),
    amount: Number(r.amount),
    paymentMethod: String(r.payment_method) as PaymentMethod,
    referenceNumber: String(r.reference_number),
    status: String(r.status) as PaymentRecord['status'],
    verifiedBy: r.verified_by ? Number(r.verified_by) : null,
    verifiedByName: r.verified_by_name ? String(r.verified_by_name) : null,
    verifiedAt: r.verified_at ? String(r.verified_at) : null,
    notes: String(r.notes || ''),
    createdAt: String(r.created_at),
  }));

  const totalVerifiedPaid = Number(
    allPayments
      .filter((p) => p.status === 'Verified')
      .reduce((acc, p) => acc + p.amount, 0)
      .toFixed(2),
  );
  const totalPendingPayments = Number(
    allPayments
      .filter((p) => p.status === 'Pending')
      .reduce((acc, p) => acc + p.amount, 0)
      .toFixed(2),
  );

  // Ensure Full Scholars satisfy financial exam clearance without overriding unrelated Hold
  if (scholarshipType === 'full') {
    await executeSql(
      `UPDATE exam_clearances
       SET status = 'Cleared',
           remarks = 'Financial clearance satisfied through approved Full Scholarship classification.',
           updated_at = CURRENT_TIMESTAMP
       WHERE student_id = ? AND semester_id = ? AND status != 'Hold'`,
      [profile.id, semester.id],
    );
  }

  const clearanceRows = await queryRows<Record<string, unknown>>(
    `SELECT * FROM exam_clearances WHERE student_id = ? AND semester_id = ? ORDER BY exam_period ASC`,
    [profile.id, semester.id],
  );
  const clearances: ExamClearance[] = clearanceRows.map((r) => ({
    id: Number(r.id),
    studentId: Number(r.student_id),
    semesterId: Number(r.semester_id),
    examPeriod: String(r.exam_period) as ExamClearance['examPeriod'],
    status: String(r.status) as ExamClearance['status'],
    remarks: String(r.remarks || ''),
    updatedBy: r.updated_by ? Number(r.updated_by) : null,
    updatedAt: String(r.updated_at),
  }));

  // Full Scholar returns an explicitly modeled exempt summary without payable assessment or installments
  if (scholarshipType === 'full') {
    const exemptionNotice =
      'Congratulations! You are a FULL SCHOLAR of CARDMRI. Your tuition assessment and installment payments are fully covered under your scholarship classification.';

    return {
      profile,
      semester,
      scholarshipType: 'full',
      scholarshipBadge: 'FULL SCHOLAR',
      scholarshipAssignment,
      isExempt: true,
      exemptionNotice,
      assessment: null,
      grossAssessment: 0,
      scholarshipDiscount: 0,
      netPayable: 0,
      installments: [],
      payments: options.includeHistoricalForExempt ? allPayments : [],
      promissoryNotes: [],
      clearances,
      totalVerifiedPaid: options.includeHistoricalForExempt ? totalVerifiedPaid : 0,
      totalPendingPayments: 0,
      remainingBalance: 0,
      overpaymentCredit: totalVerifiedPaid,
      nextInstallment: null,
    };
  }

  // Regular Student ('none') or Half Scholar ('half')
  const assessmentId = await ensureAssessmentAndInstallments({
    studentId: profile.id,
    semesterId: semester.id,
    scholarshipType,
  });

  const assessmentRow = assessmentId
    ? await queryOne<{
        id: number;
        student_id: number;
        semester_id: number;
        base_tuition: number;
        scholarship_discount: number;
        net_tuition: number;
        breakdown_json: string;
        created_at: string;
      }>(`SELECT * FROM tuition_assessments WHERE id = ?`, [assessmentId])
    : null;

  let assessment: TuitionAssessment | null = null;
  let installments: InstallmentSchedule[] = [];

  if (assessmentRow) {
    let breakdown: TuitionBreakdownItem[] = DEFAULT_BREAKDOWN;
    try {
      breakdown = JSON.parse(assessmentRow.breakdown_json);
    } catch {
      breakdown = DEFAULT_BREAKDOWN;
    }
    assessment = {
      id: Number(assessmentRow.id),
      studentId: Number(assessmentRow.student_id),
      semesterId: Number(assessmentRow.semester_id),
      baseTuition: Number(assessmentRow.base_tuition),
      scholarshipDiscount: Number(assessmentRow.scholarship_discount),
      netTuition: Number(assessmentRow.net_tuition),
      breakdown,
      createdAt: String(assessmentRow.created_at),
    };

    const schedRows = await queryRows<Record<string, unknown>>(
      `SELECT * FROM installment_schedules WHERE assessment_id = ? ORDER BY installment_number ASC`,
      [assessment.id],
    );
    installments = schedRows.map((r) => ({
      id: Number(r.id),
      assessmentId: Number(r.assessment_id),
      installmentNumber: Number(r.installment_number),
      label: String(r.label),
      dueDate: String(r.due_date).slice(0, 10),
      amountDue: Number(r.amount_due),
      amountPaid: Number(r.amount_paid),
      status: String(r.status) as InstallmentSchedule['status'],
    }));
  }

  const promissoryRows = await queryRows<Record<string, unknown>>(
    `SELECT pn.*, u.full_name as reviewed_by_name
     FROM promissory_notes pn
     LEFT JOIN users u ON pn.reviewed_by = u.id
     WHERE pn.student_id = ?
     ORDER BY pn.created_at DESC, pn.id DESC`,
    [profile.id],
  );
  const promissoryNotes: PromissoryNote[] = promissoryRows.map((r) => ({
    id: Number(r.id),
    studentId: Number(r.student_id),
    semesterId: Number(r.semester_id),
    reason: String(r.reason),
    explanation: String(r.explanation),
    proposedPaymentDate: String(r.proposed_payment_date).slice(0, 10),
    amountCovered: Number(r.amount_covered),
    status: String(r.status) as PromissoryNote['status'],
    reviewedBy: r.reviewed_by ? Number(r.reviewed_by) : null,
    reviewedByName: r.reviewed_by_name ? String(r.reviewed_by_name) : null,
    reviewNotes: String(r.review_notes || ''),
    reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
    createdAt: String(r.created_at),
  }));

  const grossAssessment = assessment?.baseTuition ?? DEFAULT_TUITION_AMOUNT;
  const scholarshipDiscount = assessment?.scholarshipDiscount ?? 0;
  const netPayable = assessment?.netTuition ?? DEFAULT_TUITION_AMOUNT;
  const remainingBalance = Number(Math.max(0, netPayable - totalVerifiedPaid).toFixed(2));
  const overpaymentCredit = Number(Math.max(0, totalVerifiedPaid - netPayable).toFixed(2));
  const nextInstallment = installments.find((inst) => inst.status !== 'Paid') ?? null;

  return {
    profile,
    semester,
    scholarshipType: meta.type,
    scholarshipBadge: meta.badge,
    scholarshipAssignment,
    isExempt: false,
    exemptionNotice: null,
    assessment,
    grossAssessment,
    scholarshipDiscount,
    netPayable,
    installments,
    payments: allPayments,
    promissoryNotes,
    clearances,
    totalVerifiedPaid,
    totalPendingPayments,
    remainingBalance,
    overpaymentCredit,
    nextInstallment,
  };
}

export async function getStudentFinancialOverview(userId: number): Promise<StudentFinancialOverview | null> {
  return computeStudentSummary(userId);
}

export async function getFinanceSummary(): Promise<FinanceSummary> {
  const semester = await getActiveSemester();

  const studentRows = await queryRows<{
    student_id: number;
    course_code: CourseCode;
    scholarship_status: string;
    scholarship_discount_pct: number;
    active_scholarship_type: ScholarshipType | null;
    assessment_id: number | null;
    base_tuition: number | null;
    net_tuition: number | null;
    verified_paid: number;
  }>(
    `SELECT sp.id as student_id, sp.course_code, sp.scholarship_status, sp.scholarship_discount_pct,
            sss.scholarship_type as active_scholarship_type,
            ta.id as assessment_id, ta.base_tuition, ta.net_tuition,
            COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.student_id = sp.id AND p.status = 'Verified'), 0) as verified_paid
     FROM student_profiles sp
     LEFT JOIN student_semester_scholarships sss ON sss.student_id = sp.id AND sss.semester_id = ?
     LEFT JOIN tuition_assessments ta ON ta.student_id = sp.id AND ta.semester_id = ?`,
    [semester.id, semester.id],
  );

  let regularStudentCount = 0;
  let halfScholarCount = 0;
  let fullScholarCount = 0;
  let exemptTuitionTotal = 0;
  let totalAssessments = 0;
  let totalNetTuition = 0;
  let totalOutstandingBalance = 0;
  let totalOverpaymentCredit = 0;

  for (const row of studentRows) {
    const sType = row.active_scholarship_type
      ? row.active_scholarship_type
      : inferScholarshipTypeFromStatus(row.scholarship_status, row.scholarship_discount_pct);
    const paid = Number(row.verified_paid || 0);

    if (sType === 'full') {
      fullScholarCount += 1;
      exemptTuitionTotal = Number((exemptTuitionTotal + DEFAULT_TUITION_AMOUNT).toFixed(2));
      totalOverpaymentCredit = Number((totalOverpaymentCredit + paid).toFixed(2));
      continue;
    }

    if (sType === 'half') halfScholarCount += 1;
    else regularStudentCount += 1;

    if (row.assessment_id) {
      await recalculateInstallmentsForAssessment(Number(row.assessment_id));
    }

    const net = Number(row.net_tuition ?? (sType === 'half' ? DEFAULT_TUITION_AMOUNT * 0.5 : DEFAULT_TUITION_AMOUNT));
    totalAssessments += 1;
    totalNetTuition = Number((totalNetTuition + net).toFixed(2));
    totalOutstandingBalance = Number((totalOutstandingBalance + Math.max(0, net - paid)).toFixed(2));
    totalOverpaymentCredit = Number((totalOverpaymentCredit + Math.max(0, paid - net)).toFixed(2));
  }

  const verifiedPayments = await queryRows<{
    amount: number;
    payment_method: PaymentMethod;
    course_code: CourseCode;
  }>(
    `SELECT p.amount, p.payment_method, sp.course_code
     FROM payments p
     JOIN student_profiles sp ON p.student_id = sp.id
     WHERE p.status = 'Verified'`,
  );

  const pendingRow = await queryOne<{ cnt: number; total: number }>(
    `SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total FROM payments WHERE status = 'Pending'`,
  );
  const promissoryRow = await queryOne<{ cnt: number }>(
    `SELECT COUNT(*) as cnt FROM promissory_notes WHERE status = 'Pending'`,
  );
  const overdueRow = await queryOne<{ cnt: number }>(
    `SELECT COUNT(*) as cnt
     FROM installment_schedules ist
     JOIN tuition_assessments ta ON ist.assessment_id = ta.id
     LEFT JOIN student_semester_scholarships sss ON sss.student_id = ta.student_id AND sss.semester_id = ta.semester_id
     WHERE ist.status = 'Overdue' AND COALESCE(sss.scholarship_type, 'none') != 'full'`,
  );

  const totalVerifiedCollected = Number(
    verifiedPayments.reduce((acc, p) => acc + Number(p.amount), 0).toFixed(2),
  );

  const methods: PaymentMethod[] = ['GCash', 'Maya', 'Cash', 'Bank Transfer'];
  const collectionsByMethod = methods.map((method) => {
    const matching = verifiedPayments.filter((p) => p.payment_method === method);
    return {
      method,
      total: Number(matching.reduce((acc, p) => acc + Number(p.amount), 0).toFixed(2)),
      count: matching.length,
    };
  });

  const courses: CourseCode[] = ['BSE-ENTREP', 'BSTM', 'BSA', 'BSCRIM', 'BSIS', 'BSAIS'];
  const collectionsByCourse = courses.map((courseCode) => {
    const courseStudents = studentRows.filter((s) => s.course_code === courseCode);
    const courseNonExempt = courseStudents.filter((s) => {
      const sType = s.active_scholarship_type
        ? s.active_scholarship_type
        : inferScholarshipTypeFromStatus(s.scholarship_status, s.scholarship_discount_pct);
      return sType !== 'full';
    });
    const assessed = Number(
      courseNonExempt
        .reduce((acc, s) => {
          const sType = s.active_scholarship_type
            ? s.active_scholarship_type
            : inferScholarshipTypeFromStatus(s.scholarship_status, s.scholarship_discount_pct);
          return acc + Number(s.net_tuition ?? (sType === 'half' ? DEFAULT_TUITION_AMOUNT * 0.5 : DEFAULT_TUITION_AMOUNT));
        }, 0)
        .toFixed(2),
    );
    const coursePayments = verifiedPayments.filter((p) => p.course_code === courseCode);
    return {
      courseCode,
      assessed,
      collected: Number(coursePayments.reduce((acc, p) => acc + Number(p.amount), 0).toFixed(2)),
      students: courseStudents.length,
    };
  });

  return {
    totalAssessments,
    totalNetTuition,
    totalVerifiedCollected,
    totalPendingPaymentsAmount: Number(pendingRow?.total || 0),
    totalOutstandingBalance,
    totalOverpaymentCredit,
    pendingPaymentsCount: Number(pendingRow?.cnt || 0),
    pendingPromissoryCount: Number(promissoryRow?.cnt || 0),
    overdueInstallmentsCount: Number(overdueRow?.cnt || 0),
    regularStudentCount,
    halfScholarCount,
    fullScholarCount,
    exemptTuitionTotal,
    collectionsByMethod,
    collectionsByCourse,
  };
}

export async function detectPaymentAnomalies(): Promise<PaymentAnomalyItem[]> {
  const anomalies: PaymentAnomalyItem[] = [];
  const payments = await queryRows<{
    id: number;
    student_id: number;
    receipt_number: string;
    reference_number: string;
    amount: number;
    payment_method: PaymentMethod;
    status: string;
    created_at: string;
  }>(
    `SELECT id, student_id, receipt_number, reference_number, amount, payment_method, status, created_at FROM payments ORDER BY id ASC`,
  );

  const refMap = new Map<string, number[]>();
  for (const p of payments) {
    const ref = (p.reference_number || '').trim().toUpperCase();
    if (ref && ref !== 'CASH' && ref !== 'N/A') {
      const list = refMap.get(ref) || [];
      list.push(Number(p.id));
      refMap.set(ref, list);
    }
  }
  for (const [ref, ids] of refMap.entries()) {
    if (ids.length > 1) {
      anomalies.push({
        type: 'Duplicate Reference',
        severity: 'High',
        description: `Reference number "${ref}" appears on ${ids.length} payment submissions (IDs: ${ids.join(', ')}).`,
        relatedIds: ids,
      });
    }
  }

  const dayKeyMap = new Map<string, number[]>();
  for (const p of payments) {
    if (p.status === 'Rejected') continue;
    const day = String(p.created_at).slice(0, 10);
    const key = `${p.student_id}|${Number(p.amount).toFixed(2)}|${day}`;
    const list = dayKeyMap.get(key) || [];
    list.push(Number(p.id));
    dayKeyMap.set(key, list);
  }
  for (const [key, ids] of dayKeyMap.entries()) {
    if (ids.length > 1) {
      const [, amt, day] = key.split('|');
      anomalies.push({
        type: 'Rapid Repeat Payment',
        severity: 'Medium',
        description: `Multiple payments of ₱${amt} submitted on ${day} for the same student account (Payment IDs: ${ids.join(', ')}).`,
        relatedIds: ids,
      });
    }
  }

  const overpaidRows = await queryRows<{
    student_id: number;
    student_number: string;
    net_tuition: number;
    paid_sum: number;
  }>(
    `SELECT ta.student_id, sp.student_number, ta.net_tuition, COALESCE(SUM(p.amount), 0) as paid_sum
     FROM tuition_assessments ta
     JOIN student_profiles sp ON ta.student_id = sp.id
     LEFT JOIN payments p ON p.assessment_id = ta.id AND p.status = 'Verified'
     GROUP BY ta.id, ta.student_id, sp.student_number, ta.net_tuition
     HAVING COALESCE(SUM(p.amount), 0) > ta.net_tuition + 0.01`,
  );
  for (const row of overpaidRows) {
    anomalies.push({
      type: 'Assessment Mismatch',
      severity: 'Medium',
      description: `Student ${row.student_number} has verified payments (₱${Number(row.paid_sum).toFixed(2)}) exceeding net tuition (₱${Number(row.net_tuition).toFixed(2)}) — recorded as overpayment credit for Finance reconciliation.`,
      relatedIds: [Number(row.student_id)],
    });
  }

  return anomalies;
}

let demoSeedPromise: Promise<void> | null = null;

async function ensureDemoModeSampleDataInternal(): Promise<void> {
  if (!env.demoMode) return;
  if (await isDemoResetAwaitingSetup()) return;

  const demoPasswordHash = hashPassword('DemoPass123!');

  async function ensureDemoUser(params: {
    username: string;
    email: string;
    fullName: string;
    role: 'admin' | 'finance' | 'staff' | 'student';
    permissionsJson: string;
  }): Promise<{ userId: number; created: boolean }> {
    const existing = await queryOne<{ id: number }>(
      `SELECT id FROM users WHERE LOWER(TRIM(username)) = ? OR LOWER(TRIM(email)) = ? LIMIT 1`,
      [params.username.toLowerCase(), params.email.toLowerCase()],
    );
    if (existing) {
      return { userId: Number(existing.id), created: false };
    }
    const ins = await executeSql(
      `INSERT INTO users (username, email, full_name, password_hash, role, permissions_json, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [params.username, params.email, params.fullName, demoPasswordHash, params.role, params.permissionsJson],
    );
    return { userId: Number(ins.insertId), created: true };
  }

  const admin = await ensureDemoUser({
    username: 'demo_admin',
    email: 'demo.admin@cmdi.edu.ph',
    fullName: 'Demo Administrator',
    role: 'admin',
    permissionsJson: '[]',
  });

  const finance = await ensureDemoUser({
    username: 'demo_finance',
    email: 'demo.finance@cmdi.edu.ph',
    fullName: 'Demo Finance Officer',
    role: 'finance',
    permissionsJson: '["scholarships:manage"]',
  });

  async function ensureDemoStudent(params: {
    username: string;
    email: string;
    fullName: string;
    courseCode: CourseCode;
    yearLevel: string;
    scholarshipType: ScholarshipType;
    remarks: string;
  }): Promise<{ userId: number; profileId: number }> {
    const u = await ensureDemoUser({
      username: params.username,
      email: params.email,
      fullName: params.fullName,
      role: 'student',
      permissionsJson: '[]',
    });

    const existingProfile = await queryOne<{ id: number }>(
      `SELECT id FROM student_profiles WHERE user_id = ? LIMIT 1`,
      [u.userId],
    );
    if (existingProfile) {
      return { userId: u.userId, profileId: Number(existingProfile.id) };
    }

    const profile = await createDefaultStudentAcademicFinanceRecords({
      userId: u.userId,
      courseCode: params.courseCode,
      yearLevel: params.yearLevel,
      scholarshipType: params.scholarshipType,
      assignedBy: admin.userId,
      remarks: params.remarks,
    });
    return { userId: u.userId, profileId: profile.id };
  }

  const reg = await ensureDemoStudent({
    username: 'demo_regular',
    email: 'demo.regular@cmdi.edu.ph',
    fullName: 'Demo Regular Student',
    courseCode: 'BSIS',
    yearLevel: '2nd Year',
    scholarshipType: 'none',
    remarks: 'Demo Mode: Regular Student (0% scholarship)',
  });

  const half = await ensureDemoStudent({
    username: 'demo_half',
    email: 'demo.half@cmdi.edu.ph',
    fullName: 'Demo Half Scholar',
    courseCode: 'BSA',
    yearLevel: '3rd Year',
    scholarshipType: 'half',
    remarks: 'Demo Mode: 50% Half Scholar classification',
  });

  await ensureDemoStudent({
    username: 'demo_full',
    email: 'demo.full@cmdi.edu.ph',
    fullName: 'Demo Full Scholar',
    courseCode: 'BSE-ENTREP',
    yearLevel: '4th Year',
    scholarshipType: 'full',
    remarks: 'Demo Mode: 100% Full Scholar tuition exemption',
  });

  // Sample verified payments for Regular and Half Scholar demo accounts (only if receipt not present)
  const existingRegReceipt = await queryOne<{ id: number }>(
    `SELECT id FROM payments WHERE receipt_number = 'OR-2026-900001' LIMIT 1`,
  );
  if (!existingRegReceipt) {
    const regSummary = await computeStudentSummary(reg.userId);
    if (regSummary?.assessment) {
      await executeSql(
        `INSERT INTO payments (student_id, assessment_id, receipt_number, amount, payment_method, reference_number, status, verified_by, verified_at, notes)
         VALUES (?, ?, 'OR-2026-900001', 5000.00, 'GCash', 'DEMO-GCASH-101', 'Verified', ?, CURRENT_TIMESTAMP, 'Demo Preliminary installment payment')`,
        [reg.profileId, regSummary.assessment.id, finance.userId],
      );
      await recalculateInstallmentsForAssessment(regSummary.assessment.id);
    }
  }

  const existingHalfReceipt = await queryOne<{ id: number }>(
    `SELECT id FROM payments WHERE receipt_number = 'OR-2026-900002' LIMIT 1`,
  );
  if (!existingHalfReceipt) {
    const halfSummary = await computeStudentSummary(half.userId);
    if (halfSummary?.assessment) {
      await executeSql(
        `INSERT INTO payments (student_id, assessment_id, receipt_number, amount, payment_method, reference_number, status, verified_by, verified_at, notes)
         VALUES (?, ?, 'OR-2026-900002', 2500.00, 'Maya', 'DEMO-MAYA-202', 'Verified', ?, CURRENT_TIMESTAMP, 'Demo Half Scholar Preliminary payment')`,
        [half.profileId, halfSummary.assessment.id, finance.userId],
      );
      await recalculateInstallmentsForAssessment(halfSummary.assessment.id);
    }
  }
}

export async function ensureDemoModeSampleData(): Promise<void> {
  if (!env.demoMode) return;
  if (!demoSeedPromise) {
    demoSeedPromise = ensureDemoModeSampleDataInternal().finally(() => {
      demoSeedPromise = null;
    });
  }
  await demoSeedPromise;
}

