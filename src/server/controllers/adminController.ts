import crypto from 'node:crypto';
import type { Response } from 'express';
import { executeSql, queryOne, queryRows, runInTransaction } from '../database/db.ts';
import { mapDbUser, type AuthenticatedRequest } from '../middleware/auth.ts';
import { hashPassword } from '../services/authService.ts';
import { createNotification, recordAuditLog } from '../services/auditService.ts';
import {
  createDefaultStudentAcademicFinanceRecords,
  DEFAULT_TUITION_AMOUNT,
  ensureAssessmentAndInstallments,
  getActiveSemester,
  getFinanceSummary,
  getStudentSemesterScholarship,
  inferScholarshipTypeFromStatus,
  scholarshipTypeToMeta,
} from '../services/financeService.ts';
import type {
  CourseCode,
  ScholarshipStatus,
  ScholarshipType,
  StaffPermission,
  UserRole,
} from '../../types/portal.ts';

const VALID_ROLES: UserRole[] = ['admin', 'staff', 'finance', 'student'];
const VALID_COURSES: CourseCode[] = ['BSE-ENTREP', 'BSTM', 'BSA', 'BSCRIM', 'BSIS', 'BSAIS'];
const VALID_STAFF_PERMS: StaffPermission[] = [
  'students:manage',
  'clearance:manage',
  'calendar:view',
  'announcements:view',
];
const VALID_FINANCE_PERMS: StaffPermission[] = ['scholarships:manage'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;

export async function getAdminDashboard(_req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const userRows = await queryRows<Parameters<typeof mapDbUser>[0]>(
      `SELECT id, username, email, full_name, role, permissions_json, is_active, created_at, updated_at
       FROM users ORDER BY created_at DESC, id DESC`,
    );
    const users = userRows.map(mapDbUser);

    const courses = await queryRows<Record<string, unknown>>(`SELECT * FROM courses ORDER BY code ASC`);
    const semester = await getActiveSemester();
    const financeSummary = await getFinanceSummary();

    const students = await queryRows<Record<string, unknown>>(
      `SELECT sp.*, u.full_name, u.email, u.username, u.is_active, c.name as course_name,
              sss.scholarship_type as active_scholarship_type,
              sss.effective_date as scholarship_effective_date,
              sss.remarks as scholarship_remarks,
              ta.base_tuition, ta.net_tuition, ta.scholarship_discount,
              dsa.gwa as dsa_gwa, dsa.income_bracket as dsa_income_bracket,
              dsa.dsa_scholarship_status as dsa_scholarship_status,
              dsa.tuition_balance as dsa_tuition_balance,
              COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.student_id = sp.id AND p.status = 'Verified'), 0) as total_paid
       FROM student_profiles sp
       JOIN users u ON sp.user_id = u.id
       JOIN courses c ON sp.course_code = c.code
       LEFT JOIN student_semester_scholarships sss ON sss.student_id = sp.id AND sss.semester_id = ?
       LEFT JOIN tuition_assessments ta ON ta.student_id = sp.id AND ta.semester_id = ?
       LEFT JOIN student_dsa_records dsa ON dsa.student_id = sp.id
       ORDER BY sp.student_number ASC`,
      [semester.id, semester.id],
    );

    const events = await queryRows<Record<string, unknown>>(
      `SELECT * FROM academic_events WHERE semester_id = ? ORDER BY event_date ASC`,
      [semester.id],
    );

    const announcements = await queryRows<Record<string, unknown>>(
      `SELECT a.*, u.full_name as created_by_name
       FROM announcements a
       JOIN users u ON a.created_by = u.id
       ORDER BY a.published_at DESC LIMIT 50`,
    );

    const auditLogs = await queryRows<Record<string, unknown>>(
      `SELECT al.*, u.full_name as actor_name
       FROM audit_logs al
       LEFT JOIN users u ON al.actor_id = u.id
       ORDER BY al.created_at DESC, al.id DESC LIMIT 100`,
    );

    const knowledgeDocs = await queryRows<Record<string, unknown>>(
      `SELECT kd.*, u.full_name as uploaded_by_name
       FROM knowledge_documents kd
       JOIN users u ON kd.uploaded_by = u.id
       ORDER BY kd.created_at DESC`,
    );

    const scholarshipHistory = await queryRows<Record<string, unknown>>(
      `SELECT sh.*, sp.student_number, sp.course_code, st_u.full_name as student_name,
              sem.name as semester_name, sem.school_year, ab.full_name as assigned_by_name
       FROM scholarship_history sh
       JOIN student_profiles sp ON sh.student_id = sp.id
       JOIN users st_u ON sp.user_id = st_u.id
       JOIN semesters sem ON sh.semester_id = sem.id
       LEFT JOIN users ab ON sh.assigned_by = ab.id
       ORDER BY sh.created_at DESC, sh.id DESC LIMIT 100`,
    );

    res.json({
      users,
      courses: courses.map((c) => ({
        code: String(c.code),
        name: String(c.name),
        department: String(c.department),
        baseTuition: Number(c.base_tuition),
      })),
      semester,
      financeSummary,
      students: students.map((s) => {
        const sType: ScholarshipType = s.active_scholarship_type
          ? (String(s.active_scholarship_type) as ScholarshipType)
          : inferScholarshipTypeFromStatus(
              String(s.scholarship_status || ''),
              Number(s.scholarship_discount_pct || 0),
            );
        const meta = scholarshipTypeToMeta(sType);
        const isExempt = sType === 'full';
        const gross = isExempt ? 0 : Number(s.base_tuition ?? DEFAULT_TUITION_AMOUNT);
        const discount = isExempt ? 0 : Number(s.scholarship_discount ?? (sType === 'half' ? gross * 0.5 : 0));
        const net = isExempt ? 0 : Number(s.net_tuition ?? Math.max(0, gross - discount));
        const paid = Number(s.total_paid || 0);
        const importedBalance =
          s.dsa_tuition_balance !== null && s.dsa_tuition_balance !== undefined
            ? Number(s.dsa_tuition_balance)
            : null;
        const effectiveRemaining =
          isExempt
            ? 0
            : s.net_tuition === null && importedBalance !== null && paid === 0
              ? Number(Math.max(0, importedBalance).toFixed(2))
              : Number(Math.max(0, net - paid).toFixed(2));
        return {
          id: Number(s.id),
          userId: Number(s.user_id),
          studentNumber: String(s.student_number),
          courseCode: String(s.course_code),
          courseName: String(s.course_name),
          yearLevel: String(s.year_level),
          scholarshipType: meta.type,
          scholarshipBadge: meta.badge,
          scholarshipStatus: meta.status,
          scholarshipDiscountPct: meta.percentage,
          scholarshipEffectiveDate: s.scholarship_effective_date
            ? String(s.scholarship_effective_date).slice(0, 10)
            : null,
          scholarshipRemarks: String(s.scholarship_remarks || ''),
          isExempt,
          fullName: String(s.full_name),
          email: String(s.email),
          username: String(s.username),
          isActive: Boolean(s.is_active),
          grossAssessment: gross,
          scholarshipDiscount: discount,
          netTuition: net,
          totalPaid: paid,
          remainingBalance: effectiveRemaining,
          overpaymentCredit: Number(Math.max(0, paid - net).toFixed(2)),
          gwa:
            s.dsa_gwa !== null && s.dsa_gwa !== undefined
              ? Number(s.dsa_gwa)
              : null,
          incomeBracket: s.dsa_income_bracket ? String(s.dsa_income_bracket) : '',
          dsaScholarshipStatus: s.dsa_scholarship_status
            ? String(s.dsa_scholarship_status)
            : sType === 'full'
              ? 'Approved'
              : sType === 'half'
                ? 'Eligible'
                : 'None',
          importedTuitionBalance: importedBalance,
        };
      }),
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
      auditLogs: auditLogs.map((l) => ({
        id: Number(l.id),
        actorId: l.actor_id ? Number(l.actor_id) : null,
        actorName: l.actor_name ? String(l.actor_name) : 'System',
        actorRole: String(l.actor_role),
        action: String(l.action),
        targetType: String(l.target_type),
        targetId: String(l.target_id),
        details: String(l.details),
        createdAt: String(l.created_at),
      })),
      knowledgeDocs: knowledgeDocs.map((k) => ({
        id: Number(k.id),
        title: String(k.title),
        category: String(k.category),
        docDate: String(k.doc_date).slice(0, 10),
        content: String(k.content),
        uploadedBy: Number(k.uploaded_by),
        uploadedByName: String(k.uploaded_by_name || ''),
        createdAt: String(k.created_at),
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
    console.error('Admin dashboard error:', err);
    res.status(500).json({ error: 'Failed to load administrator dashboard.' });
  }
}

export async function createAccount(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const { fullName, email, username, password, role, permissions, courseCode, yearLevel } = req.body as {
    fullName?: string;
    email?: string;
    username?: string;
    password?: string;
    role?: UserRole;
    permissions?: StaffPermission[];
    courseCode?: CourseCode;
    yearLevel?: string;
  };

  const targetRole = role || 'student';
  // Staff with 'students:manage' can ONLY create student accounts
  if (req.user.role === 'staff') {
    if (!req.user.permissions.includes('students:manage') || targetRole !== 'student') {
      res.status(403).json({ error: 'Staff accounts can only create Student accounts when permitted.' });
      return;
    }
  } else if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Only Administrators can create privileged accounts.' });
    return;
  }

  const cleanName = (fullName || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanUsername = (username || '').trim().toLowerCase();

  if (cleanName.length < 3) {
    res.status(400).json({ error: 'Full Name must be at least 3 characters.' });
    return;
  }
  if (!EMAIL_REGEX.test(cleanEmail)) {
    res.status(400).json({ error: 'Invalid email address.' });
    return;
  }
  if (!USERNAME_REGEX.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, dot, underscore, hyphen).' });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (!VALID_ROLES.includes(targetRole)) {
    res.status(400).json({ error: 'Invalid account role.' });
    return;
  }

  const cleanCourse = (courseCode || '').trim().toUpperCase() as CourseCode;
  if (targetRole === 'student' && !VALID_COURSES.includes(cleanCourse)) {
    res.status(400).json({ error: 'Students must be assigned one of the six official CARDMRI courses.' });
    return;
  }

  const sanitizedPermissions =
    targetRole === 'staff' && Array.isArray(permissions)
      ? permissions.filter((p) => VALID_STAFF_PERMS.includes(p))
      : targetRole === 'finance' && Array.isArray(permissions)
        ? permissions.filter((p) => VALID_FINANCE_PERMS.includes(p))
        : [];

  try {
    const created = await runInTransaction(async () => {
      const existing = await queryOne<{ id: number }>(
        `SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?`,
        [cleanEmail, cleanUsername],
      );
      if (existing) {
        return { duplicate: true as const };
      }

      const passwordHash = hashPassword(password);
      const inserted = await executeSql(
        `INSERT INTO users (username, email, full_name, password_hash, role, permissions_json, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [
          cleanUsername,
          cleanEmail,
          cleanName,
          passwordHash,
          targetRole,
          JSON.stringify(sanitizedPermissions),
        ],
      );
      const userId = inserted.insertId;

      let studentProfile = null;
      if (targetRole === 'student') {
        studentProfile = await createDefaultStudentAcademicFinanceRecords({
          userId,
          courseCode: cleanCourse,
          yearLevel: (yearLevel || '1st Year').trim(),
        });
      }

      const userRow = await queryOne<Parameters<typeof mapDbUser>[0]>(
        `SELECT id, username, email, full_name, role, permissions_json, is_active, created_at, updated_at
         FROM users WHERE id = ?`,
        [userId],
      );
      if (!userRow) throw new Error('Unable to load created user.');

      const user = mapDbUser(userRow);
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'CREATE_USER_ACCOUNT',
        targetType: 'user',
        targetId: user.id,
        details: `Created ${targetRole} account (${user.username})${studentProfile ? ` · Student ID ${studentProfile.studentNumber} (${cleanCourse})` : ''}.`,
      });

      return { user, studentProfile };
    });

    if ('duplicate' in created) {
      res.status(409).json({ error: 'Email or username is already registered.' });
      return;
    }

    res.status(201).json(created);
  } catch (err) {
    console.error('Create account error:', err);
    res.status(500).json({ error: 'Failed to create account.' });
  }
}

export async function updateAccount(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const targetUserId = Number(req.params.id);
  const { fullName, email, username, role, permissions, isActive } = req.body as {
    fullName?: string;
    email?: string;
    username?: string;
    role?: UserRole;
    permissions?: StaffPermission[];
    isActive?: boolean;
  };

  if (!Number.isFinite(targetUserId)) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  try {
    const existing = await queryOne<Parameters<typeof mapDbUser>[0]>(
      `SELECT id, username, email, full_name, role, permissions_json, is_active, created_at, updated_at
       FROM users WHERE id = ?`,
      [targetUserId],
    );
    if (!existing) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const nextName = (fullName ?? existing.full_name).trim();
    const nextEmail = (email ?? existing.email).trim().toLowerCase();
    const nextUsername = (username ?? existing.username).trim().toLowerCase();
    const nextRole = role && VALID_ROLES.includes(role) ? role : existing.role;
    const nextActive = typeof isActive === 'boolean' ? isActive : Boolean(existing.is_active);
    const nextPerms =
      nextRole === 'staff'
        ? Array.isArray(permissions)
          ? permissions.filter((p) => VALID_STAFF_PERMS.includes(p))
          : mapDbUser(existing).permissions.filter((p) => VALID_STAFF_PERMS.includes(p))
        : nextRole === 'finance'
          ? Array.isArray(permissions)
            ? permissions.filter((p) => VALID_FINANCE_PERMS.includes(p))
            : mapDbUser(existing).permissions.filter((p) => VALID_FINANCE_PERMS.includes(p))
          : [];

    if (!EMAIL_REGEX.test(nextEmail) || !USERNAME_REGEX.test(nextUsername) || nextName.length < 3) {
      res.status(400).json({ error: 'Valid name, email, and username are required.' });
      return;
    }

    // Prevent locking out the last active administrator
    if (existing.role === 'admin' && (!nextActive || nextRole !== 'admin')) {
      const otherActiveAdmins = await queryOne<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?`,
        [targetUserId],
      );
      if (Number(otherActiveAdmins?.cnt || 0) === 0) {
        res.status(400).json({ error: 'Cannot deactivate or demote the only active Administrator.' });
        return;
      }
    }

    const dup = await queryOne<{ id: number }>(
      `SELECT id FROM users WHERE (LOWER(email) = ? OR LOWER(username) = ?) AND id != ?`,
      [nextEmail, nextUsername, targetUserId],
    );
    if (dup) {
      res.status(409).json({ error: 'Another account already uses that email or username.' });
      return;
    }

    await executeSql(
      `UPDATE users
       SET full_name = ?, email = ?, username = ?, role = ?, permissions_json = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextName, nextEmail, nextUsername, nextRole, JSON.stringify(nextPerms), nextActive ? 1 : 0, targetUserId],
    );

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'UPDATE_USER_ACCOUNT',
      targetType: 'user',
      targetId: targetUserId,
      details: `Updated ${nextUsername}: role=${nextRole}, active=${nextActive}.`,
    });

    const updated = await queryOne<Parameters<typeof mapDbUser>[0]>(
      `SELECT id, username, email, full_name, role, permissions_json, is_active, created_at, updated_at FROM users WHERE id = ?`,
      [targetUserId],
    );
    res.json({ user: updated ? mapDbUser(updated) : null });
  } catch (err) {
    console.error('Update account error:', err);
    res.status(500).json({ error: 'Failed to update account.' });
  }
}

export async function resetUserPassword(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const targetUserId = Number(req.params.id);
  const { newPassword } = req.body as { newPassword?: string };

  if (!Number.isFinite(targetUserId)) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  if (!newPassword || newPassword.length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    return;
  }

  try {
    const existing = await queryOne<{ id: number; username: string }>(`SELECT id, username FROM users WHERE id = ?`, [targetUserId]);
    if (!existing) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    await executeSql(`UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
      hashPassword(newPassword),
      targetUserId,
    ]);

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'ADMIN_PASSWORD_RESET',
      targetType: 'user',
      targetId: targetUserId,
      details: `Administrator reset password for ${existing.username}.`,
    });

    res.json({ message: `Password updated for ${existing.username}.` });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
}

export async function assignScholarship(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const isAllowedFinance =
    req.user.role === 'finance' && req.user.permissions.includes('scholarships:manage');
  if (req.user.role !== 'admin' && !isAllowedFinance) {
    res.status(403).json({
      error: 'Only Administrators or authorized Finance Officers (scholarships:manage) may assign scholarships.',
    });
    return;
  }

  const { studentId, scholarshipType, effectiveDate, remarks } = req.body as {
    studentId?: number | string;
    scholarshipType?: ScholarshipType;
    effectiveDate?: string;
    remarks?: string;
  };

  const numStudentId = Number(studentId);
  const validTypes: ScholarshipType[] = ['none', 'half', 'full'];
  if (!Number.isFinite(numStudentId) || !scholarshipType || !validTypes.includes(scholarshipType)) {
    res.status(400).json({ error: 'Valid studentId and scholarshipType (none, half, or full) are required.' });
    return;
  }

  const cleanDate =
    effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate.trim())
      ? effectiveDate.trim()
      : new Date().toISOString().slice(0, 10);
  const cleanRemarks = (remarks || '').trim().slice(0, 400);

  try {
    const result = await runInTransaction(async () => {
      const student = await queryOne<{
        id: number;
        user_id: number;
        student_number: string;
        scholarship_status: string;
        scholarship_discount_pct: number;
      }>(
        `SELECT id, user_id, student_number, scholarship_status, scholarship_discount_pct
         FROM student_profiles WHERE id = ?`,
        [numStudentId],
      );
      if (!student) {
        return { notFound: true as const };
      }

      const semester = await getActiveSemester();
      const existingSem = await getStudentSemesterScholarship(numStudentId, semester.id);
      const previousType: ScholarshipType = existingSem
        ? existingSem.scholarshipType
        : inferScholarshipTypeFromStatus(student.scholarship_status, student.scholarship_discount_pct);
      const previousMeta = scholarshipTypeToMeta(previousType);
      const nextMeta = scholarshipTypeToMeta(scholarshipType);

      const paidRow = await queryOne<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE student_id = ? AND status = 'Verified'`,
        [numStudentId],
      );
      const totalVerifiedPaid = Number(paidRow?.total || 0);

      await executeSql(
        `UPDATE student_profiles
         SET scholarship_status = ?, scholarship_discount_pct = ?, scholarship_approved_by = ?, scholarship_approved_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [nextMeta.status, nextMeta.percentage, req.user!.id, numStudentId],
      );

      if (existingSem) {
        await executeSql(
          `UPDATE student_semester_scholarships
           SET scholarship_type = ?, scholarship_percentage = ?, effective_date = ?, assigned_by = ?, approved_by = ?, remarks = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [
            nextMeta.type,
            nextMeta.percentage,
            cleanDate,
            req.user!.id,
            req.user!.id,
            cleanRemarks || `Assigned ${nextMeta.badge}`,
            existingSem.id,
          ],
        );
      } else {
        await executeSql(
          `INSERT INTO student_semester_scholarships (student_id, semester_id, scholarship_type, scholarship_percentage, effective_date, assigned_by, approved_by, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            numStudentId,
            semester.id,
            nextMeta.type,
            nextMeta.percentage,
            cleanDate,
            req.user!.id,
            req.user!.id,
            cleanRemarks || `Assigned ${nextMeta.badge}`,
          ],
        );
      }

      await ensureAssessmentAndInstallments({
        studentId: numStudentId,
        semesterId: semester.id,
        scholarshipType: nextMeta.type,
      });

      const netAfter = nextMeta.type === 'full' ? 0 : Number(((DEFAULT_TUITION_AMOUNT * (100 - nextMeta.percentage)) / 100).toFixed(2));
      const overpayment = Number(Math.max(0, totalVerifiedPaid - netAfter).toFixed(2));
      const reconciliationDetails =
        nextMeta.type === 'full'
          ? totalVerifiedPaid > 0
            ? `Exempted 100% tuition; existing ₱${totalVerifiedPaid.toFixed(2)} verified payment history preserved as overpayment credit.`
            : 'Exempted 100% tuition; pending installments cleared and financial exam clearance satisfied.'
          : overpayment > 0
            ? `Recalculated net payable to ₱${netAfter.toFixed(2)}; verified payments ₱${totalVerifiedPaid.toFixed(2)} exceed net payable (₱${overpayment.toFixed(2)} overpayment credit preserved).`
            : `Recalculated net payable to ₱${netAfter.toFixed(2)} across 4 semester installments.`;

      await executeSql(
        `INSERT INTO scholarship_history (student_id, semester_id, previous_type, new_type, previous_percentage, new_percentage, effective_date, assigned_by, remarks, reconciliation_details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          numStudentId,
          semester.id,
          previousMeta.type,
          nextMeta.type,
          previousMeta.percentage,
          nextMeta.percentage,
          cleanDate,
          req.user!.id,
          cleanRemarks,
          reconciliationDetails,
        ],
      );

      await createNotification({
        userId: Number(student.user_id),
        title: `Scholarship Classification: ${nextMeta.badge}`,
        message:
          nextMeta.type === 'full'
            ? `You have been classified as a FULL SCHOLAR (${semester.name}). Your semester tuition and installment payments are 100% exempt.`
            : `Your scholarship classification has been updated to ${nextMeta.badge} (${nextMeta.percentage}% tuition discount). Net payable is ₱${netAfter.toFixed(2)}.`,
      });

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ASSIGN_SCHOLARSHIP',
        targetType: 'student_profile',
        targetId: numStudentId,
        details: `Updated ${student.student_number} from ${previousMeta.badge} to ${nextMeta.badge} effective ${cleanDate}. ${reconciliationDetails}`,
      });

      return {
        message: `Assigned ${nextMeta.badge} to ${student.student_number}. ${reconciliationDetails}`,
        scholarshipType: nextMeta.type,
        scholarshipBadge: nextMeta.badge,
        reconciliationDetails,
      };
    });

    if ('notFound' in result) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }

    res.json(result);
  } catch (err) {
    console.error('Assign scholarship error:', err);
    res.status(500).json({ error: 'Failed to assign scholarship classification.' });
  }
}

export async function getScholarshipHistory(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'finance')) {
    res.status(403).json({ error: 'Administrator or Finance access required.' });
    return;
  }
  try {
    const rows = await queryRows<Record<string, unknown>>(
      `SELECT sh.*, sp.student_number, sp.course_code, st_u.full_name as student_name,
              sem.name as semester_name, sem.school_year, ab.full_name as assigned_by_name
       FROM scholarship_history sh
       JOIN student_profiles sp ON sh.student_id = sp.id
       JOIN users st_u ON sp.user_id = st_u.id
       JOIN semesters sem ON sh.semester_id = sem.id
       LEFT JOIN users ab ON sh.assigned_by = ab.id
       ORDER BY sh.created_at DESC, sh.id DESC LIMIT 150`,
    );
    res.json({
      history: rows.map((h) => ({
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
    console.error('Scholarship history error:', err);
    res.status(500).json({ error: 'Failed to load scholarship history.' });
  }
}

export async function approveScholarship(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Only Administrators can approve scholarship classifications.' });
    return;
  }

  const studentId = Number(req.params.studentId);
  const { scholarshipStatus, discountPct, scholarshipType } = req.body as {
    scholarshipStatus?: ScholarshipStatus;
    discountPct?: number;
    scholarshipType?: ScholarshipType;
  };

  const resolvedType: ScholarshipType =
    scholarshipType || inferScholarshipTypeFromStatus(scholarshipStatus, discountPct);
  req.body = {
    studentId,
    scholarshipType: resolvedType,
    remarks: scholarshipStatus ? `Approved via legacy classification (${scholarshipStatus})` : '',
  };
  await assignScholarship(req, res);
}

export async function updateSemesterConfig(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const { name, schoolYear, currentWeek, midtermStart, midtermEnd, finalsStart, finalsEnd } = req.body as Record<string, string | number>;
  try {
    const semester = await getActiveSemester();
    await executeSql(
      `UPDATE semesters
       SET name = ?, school_year = ?, current_week = ?, midterm_start = ?, midterm_end = ?, finals_start = ?, finals_end = ?
       WHERE id = ?`,
      [
        String(name || semester.name).trim(),
        String(schoolYear || semester.schoolYear).trim(),
        Math.max(1, Number(currentWeek || semester.currentWeek)),
        String(midtermStart || semester.midtermStart).slice(0, 10),
        String(midtermEnd || semester.midtermEnd).slice(0, 10),
        String(finalsStart || semester.finalsStart).slice(0, 10),
        String(finalsEnd || semester.finalsEnd).slice(0, 10),
        semester.id,
      ],
    );

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'UPDATE_SEMESTER_CONFIG',
      targetType: 'semester',
      targetId: semester.id,
      details: `Updated semester configuration (${name || semester.name}, Week ${currentWeek || semester.currentWeek}).`,
    });

    res.json({ semester: await getActiveSemester() });
  } catch (err) {
    console.error('Update semester error:', err);
    res.status(500).json({ error: 'Failed to update semester settings.' });
  }
}

export async function createAcademicEvent(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }
  const { title, category, eventDate, description } = req.body as Record<string, string>;
  if (!title?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate || '')) {
    res.status(400).json({ error: 'Title and valid date (YYYY-MM-DD) are required.' });
    return;
  }
  const cat = ['Examination', 'Deadline', 'Institutional', 'Holiday'].includes(category || '')
    ? category
    : 'Institutional';

  try {
    const semester = await getActiveSemester();
    const inserted = await executeSql(
      `INSERT INTO academic_events (semester_id, title, category, event_date, description) VALUES (?, ?, ?, ?, ?)`,
      [semester.id, title.trim(), cat, eventDate, (description || '').trim()],
    );
    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'CREATE_ACADEMIC_EVENT',
      targetType: 'academic_event',
      targetId: inserted.insertId,
      details: `Added calendar event: ${title.trim()} (${eventDate}).`,
    });
    res.status(201).json({ id: inserted.insertId });
  } catch (err) {
    console.error('Create academic event error:', err);
    res.status(500).json({ error: 'Failed to create academic event.' });
  }
}

export async function deleteAcademicEvent(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }
  const eventId = Number(req.params.id);
  try {
    await executeSql(`DELETE FROM academic_events WHERE id = ?`, [eventId]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete academic event error:', err);
    res.status(500).json({ error: 'Failed to delete academic event.' });
  }
}

export async function createAnnouncement(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }
  const { title, category, content, audience } = req.body as Record<string, string>;
  if (!title?.trim() || !content?.trim()) {
    res.status(400).json({ error: 'Announcement title and content are required.' });
    return;
  }

  const cleanCategory = ['Examination', 'Tuition', 'Academic', 'Event', 'General'].includes(category || '')
    ? category
    : 'General';
  const cleanAudience = ['all', 'student', 'staff', 'finance'].includes(audience || '') ? audience : 'all';

  try {
    const inserted = await executeSql(
      `INSERT INTO announcements (title, category, content, audience, created_by) VALUES (?, ?, ?, ?, ?)`,
      [title.trim(), cleanCategory, content.trim(), cleanAudience, req.user.id],
    );

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'PUBLISH_ANNOUNCEMENT',
      targetType: 'announcement',
      targetId: inserted.insertId,
      details: `Published announcement "${title.trim()}" for audience=${cleanAudience}.`,
    });

    res.status(201).json({ id: inserted.insertId });
  } catch (err) {
    console.error('Create announcement error:', err);
    res.status(500).json({ error: 'Failed to publish announcement.' });
  }
}

export async function deleteAnnouncement(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }
  const announcementId = Number(req.params.id);
  try {
    await executeSql(`DELETE FROM announcements WHERE id = ?`, [announcementId]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete announcement error:', err);
    res.status(500).json({ error: 'Failed to delete announcement.' });
  }
}

export async function createKnowledgeDocument(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const { title, category, docDate, content } = req.body as Record<string, string>;
  if (!title?.trim() || !content?.trim()) {
    res.status(400).json({ error: 'Document title and content are required.' });
    return;
  }
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(docDate || '') ? docDate : new Date().toISOString().slice(0, 10);

  try {
    const inserted = await executeSql(
      `INSERT INTO knowledge_documents (title, category, doc_date, content, uploaded_by) VALUES (?, ?, ?, ?, ?)`,
      [title.trim(), (category || 'Handbook').trim(), cleanDate, content.trim().slice(0, 25000), req.user.id],
    );

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'ADD_KNOWLEDGE_DOCUMENT',
      targetType: 'knowledge_document',
      targetId: inserted.insertId,
      details: `Added Knowledge Base document "${title.trim()}".`,
    });

    res.status(201).json({ id: inserted.insertId });
  } catch (err) {
    console.error('Add KB doc error:', err);
    res.status(500).json({ error: 'Failed to save knowledge base document.' });
  }
}

export async function deleteKnowledgeDocument(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }
  const docId = Number(req.params.id);
  try {
    await executeSql(`DELETE FROM knowledge_documents WHERE id = ?`, [docId]);
    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'DELETE_KNOWLEDGE_DOCUMENT',
      targetType: 'knowledge_document',
      targetId: docId,
      details: `Removed Knowledge Base document #${docId}.`,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete KB doc error:', err);
    res.status(500).json({ error: 'Failed to delete knowledge base document.' });
  }
}

export async function getStaffWorkspace(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'staff') {
    res.status(403).json({ error: 'Staff access required.' });
    return;
  }

  try {
    const perms = req.user.permissions;
    const semester = await getActiveSemester();
    const courses = await queryRows<Record<string, unknown>>(`SELECT * FROM courses ORDER BY code ASC`);

    const students = perms.includes('students:manage')
      ? await queryRows<Record<string, unknown>>(
          `SELECT sp.id, sp.student_number, sp.course_code, sp.year_level, sp.scholarship_status,
                  u.full_name, u.email, u.username, u.is_active, c.name as course_name
           FROM student_profiles sp
           JOIN users u ON sp.user_id = u.id
           JOIN courses c ON sp.course_code = c.code
           ORDER BY sp.student_number ASC`,
        )
      : [];

    const clearances = perms.includes('clearance:manage')
      ? await queryRows<Record<string, unknown>>(
          `SELECT ec.*, sp.student_number, sp.course_code, u.full_name as student_name
           FROM exam_clearances ec
           JOIN student_profiles sp ON ec.student_id = sp.id
           JOIN users u ON sp.user_id = u.id
           WHERE ec.semester_id = ?
           ORDER BY sp.student_number ASC, ec.exam_period ASC`,
          [semester.id],
        )
      : [];

    const events = perms.includes('calendar:view')
      ? await queryRows<Record<string, unknown>>(
          `SELECT * FROM academic_events WHERE semester_id = ? ORDER BY event_date ASC`,
          [semester.id],
        )
      : [];

    const announcements = perms.includes('announcements:view')
      ? await queryRows<Record<string, unknown>>(
          `SELECT a.*, u.full_name as created_by_name
           FROM announcements a
           JOIN users u ON a.created_by = u.id
           WHERE a.audience IN ('all', 'staff')
           ORDER BY a.published_at DESC LIMIT 30`,
        )
      : [];

    const classSummaryRow = await queryOne<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM teaching_classes WHERE teacher_id = ?`,
      [req.user.id],
    );
    const enrolledStudentsRow = await queryOne<{ cnt: number }>(
      `SELECT COUNT(DISTINCT ce.student_id) as cnt
       FROM class_enrollments ce
       JOIN teaching_classes tc ON ce.class_id = tc.id
       WHERE tc.teacher_id = ? AND ce.enrollment_status = 'Enrolled'`,
      [req.user.id],
    );
    const schedulesRow = await queryOne<{ cnt: number }>(
      `SELECT COUNT(*) as cnt
       FROM class_schedules cs
       JOIN teaching_classes tc ON cs.class_id = tc.id
       WHERE tc.teacher_id = ?`,
      [req.user.id],
    );

    res.json({
      permissions: perms,
      assignedClassesCount: Number(classSummaryRow?.cnt || 0),
      assignedStudentsCount: Number(enrolledStudentsRow?.cnt || 0),
      schedulesCount: Number(schedulesRow?.cnt || 0),
      semester,
      courses: courses.map((c) => ({
        code: String(c.code),
        name: String(c.name),
        department: String(c.department),
        baseTuition: Number(c.base_tuition),
      })),
      students: students.map((s) => ({
        id: Number(s.id),
        studentNumber: String(s.student_number),
        courseCode: String(s.course_code),
        courseName: String(s.course_name),
        yearLevel: String(s.year_level),
        scholarshipStatus: String(s.scholarship_status),
        fullName: String(s.full_name),
        email: String(s.email),
        username: String(s.username),
        isActive: Boolean(s.is_active),
      })),
      clearances: clearances.map((c) => ({
        id: Number(c.id),
        studentId: Number(c.student_id),
        semesterId: Number(c.semester_id),
        examPeriod: String(c.exam_period),
        status: String(c.status),
        remarks: String(c.remarks || ''),
        updatedAt: String(c.updated_at),
        studentNumber: String(c.student_number),
        studentName: String(c.student_name),
        courseCode: String(c.course_code),
      })),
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
        createdByName: String(a.created_by_name || ''),
        publishedAt: String(a.published_at),
      })),
    });
  } catch (err) {
    console.error('Staff workspace error:', err);
    res.status(500).json({ error: 'Failed to load staff workspace.' });
  }
}

const PROGRAM_ALIASES: Record<string, CourseCode> = {
  BSIS: 'BSIS',
  'BS INFORMATION SYSTEMS': 'BSIS',
  'INFORMATION SYSTEMS': 'BSIS',
  BSA: 'BSA',
  'BS ACCOUNTANCY': 'BSA',
  ACCOUNTANCY: 'BSA',
  BSAIS: 'BSAIS',
  'BS ACCOUNTING INFORMATION SYSTEM': 'BSAIS',
  'BS ACCOUNTING INFORMATION SYSTEMS': 'BSAIS',
  'BSE-ENTREP': 'BSE-ENTREP',
  BSENTREP: 'BSE-ENTREP',
  'BS ENTREPRENEURSHIP': 'BSE-ENTREP',
  ENTREPRENEURSHIP: 'BSE-ENTREP',
  ENTREP: 'BSE-ENTREP',
  BSBA: 'BSE-ENTREP',
  BUSINESS: 'BSE-ENTREP',
  BSTM: 'BSTM',
  'BS TOURISM MANAGEMENT': 'BSTM',
  TOURISM: 'BSTM',
  BSCRIM: 'BSCRIM',
  'BS CRIMINOLOGY': 'BSCRIM',
  CRIMINOLOGY: 'BSCRIM',
};

const YEAR_LEVEL_ALIASES: Record<string, string> = {
  '1': '1st Year',
  '1ST': '1st Year',
  '1ST YEAR': '1st Year',
  FIRST: '1st Year',
  '2': '2nd Year',
  '2ND': '2nd Year',
  '2ND YEAR': '2nd Year',
  SECOND: '2nd Year',
  '3': '3rd Year',
  '3RD': '3rd Year',
  '3RD YEAR': '3rd Year',
  THIRD: '3rd Year',
  '4': '4th Year',
  '4TH': '4th Year',
  '4TH YEAR': '4th Year',
  FOURTH: '4th Year',
};

const VALID_DSA_STATUSES = ['Eligible', 'Pending', 'Approved', 'None'] as const;
type DsaScholarshipStatus = (typeof VALID_DSA_STATUSES)[number];

interface ValidatedCsvRow {
  studentId: string;
  fullName: string;
  courseCode: CourseCode;
  yearLevel: string;
  gwa: number;
  incomeBracket: string;
  dsaScholarshipStatus: DsaScholarshipStatus;
  scholarshipType: ScholarshipType;
  tuitionBalance: number;
  email?: string;
}

function normalizeDsaStatus(raw: string): DsaScholarshipStatus | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return 'None';
  if (clean === 'eligible') return 'Eligible';
  if (clean === 'pending') return 'Pending';
  if (clean === 'approved') return 'Approved';
  if (clean === 'none' || clean === 'regular' || clean === 'non-scholar') return 'None';
  return null;
}

function mapDsaToPortalScholarship(
  dsaStatus: DsaScholarshipStatus,
  tuitionBalance: number,
): ScholarshipType {
  if (dsaStatus === 'Approved') {
    return tuitionBalance <= 0.01 ? 'full' : 'half';
  }
  return 'none';
}

export async function importStudentsCsv(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Only Administrators can batch import student CSV datasets.' });
    return;
  }

  const startedAt = Date.now();
  const rawBody = req.body as { rows?: unknown };
  if (!rawBody || !Array.isArray(rawBody.rows)) {
    res.status(400).json({ error: 'Request body must include a rows array.' });
    return;
  }

  if (rawBody.rows.length === 0) {
    res.status(400).json({ error: 'CSV dataset contains no student rows to import.' });
    return;
  }

  if (rawBody.rows.length > 5000) {
    res.status(400).json({ error: 'Maximum 5,000 rows per batch import request.' });
    return;
  }

  // O(n) Hash Map deduplication and validation
  const dedupMap = new Map<string, ValidatedCsvRow>();
  const errors: Array<{ rowNumber: number; studentId: string; reason: string }> = [];
  let duplicateCount = 0;

  for (let i = 0; i < rawBody.rows.length; i += 1) {
    const item = rawBody.rows[i] as Record<string, unknown> | null | undefined;
    const rowNumber = i + 1;
    if (!item || typeof item !== 'object') {
      errors.push({ rowNumber, studentId: '', reason: 'Malformed row payload.' });
      continue;
    }

    const rawId = String(item.studentId ?? item.student_id ?? '').trim();
    const rawName = String(item.fullName ?? item.full_name ?? '').trim();
    const rawProgram = String(item.program ?? item.courseCode ?? item.course_code ?? '').trim().toUpperCase();
    const rawYear = String(item.yearLevel ?? item.year_level ?? '').trim().toUpperCase();
    const rawGwa = Number(item.gwa);
    const rawIncome = String(item.incomeBracket ?? item.income_bracket ?? '').trim().slice(0, 64);
    const rawStatus = String(item.scholarshipStatus ?? item.scholarship_status ?? 'None');
    const rawBalance = Number(item.tuitionBalance ?? item.tuition_balance ?? DEFAULT_TUITION_AMOUNT);
    const rawEmail = item.email ? String(item.email).trim().toLowerCase() : undefined;

    if (!rawId || rawId.length > 32 || !/^[A-Za-z0-9._-]+$/.test(rawId)) {
      errors.push({ rowNumber, studentId: rawId, reason: 'Invalid student_id format.' });
      continue;
    }
    if (rawName.length < 2 || rawName.length > 191) {
      errors.push({ rowNumber, studentId: rawId, reason: 'Invalid full_name length.' });
      continue;
    }
    const courseCode = PROGRAM_ALIASES[rawProgram];
    if (!courseCode) {
      errors.push({ rowNumber, studentId: rawId, reason: `Unsupported program "${rawProgram}".` });
      continue;
    }
    const yearLevel = YEAR_LEVEL_ALIASES[rawYear] || (rawYear ? String(item.yearLevel ?? item.year_level).trim().slice(0, 32) : '1st Year');
    if (!Number.isFinite(rawGwa) || rawGwa < 1.0 || rawGwa > 5.0) {
      errors.push({ rowNumber, studentId: rawId, reason: 'GWA must be between 1.00 and 5.00.' });
      continue;
    }
    const dsaScholarshipStatus = normalizeDsaStatus(rawStatus);
    if (!dsaScholarshipStatus) {
      errors.push({ rowNumber, studentId: rawId, reason: `Invalid scholarship_status "${rawStatus}".` });
      continue;
    }
    if (!Number.isFinite(rawBalance) || rawBalance < 0 || rawBalance > 500000) {
      errors.push({ rowNumber, studentId: rawId, reason: 'tuition_balance must be between 0 and 500,000.' });
      continue;
    }
    if (rawEmail && !EMAIL_REGEX.test(rawEmail)) {
      errors.push({ rowNumber, studentId: rawId, reason: 'Invalid email address.' });
      continue;
    }

    const dedupKey = rawId.toUpperCase();
    if (dedupMap.has(dedupKey)) {
      duplicateCount += 1;
    }

    dedupMap.set(dedupKey, {
      studentId: rawId,
      fullName: rawName,
      courseCode,
      yearLevel,
      gwa: Number(rawGwa.toFixed(2)),
      incomeBracket: rawIncome || 'Unspecified',
      dsaScholarshipStatus,
      scholarshipType: mapDsaToPortalScholarship(dsaScholarshipStatus, rawBalance),
      tuitionBalance: Number(rawBalance.toFixed(2)),
      email: rawEmail,
    });
  }

  if (dedupMap.size === 0) {
    res.status(400).json({
      error: errors[0]?.reason || 'No valid student records found in CSV payload.',
      errors: errors.slice(0, 20),
    });
    return;
  }

  try {
    const summary = await runInTransaction(async () => {
      const semester = await getActiveSemester();
      const todayDate = new Date().toISOString().slice(0, 10);

      const existingProfiles = await queryRows<{
        id: number;
        user_id: number;
        student_number: string;
      }>(`SELECT id, user_id, student_number FROM student_profiles`);
      const existingByStudentNumber = new Map<string, { id: number; userId: number }>();
      for (const p of existingProfiles) {
        existingByStudentNumber.set(String(p.student_number).toUpperCase(), {
          id: Number(p.id),
          userId: Number(p.user_id),
        });
      }

      const existingUsers = await queryRows<{ id: number; username: string; email: string }>(
        `SELECT id, username, email FROM users`,
      );
      const usedUsernames = new Set<string>();
      const usedEmails = new Set<string>();
      for (const u of existingUsers) {
        usedUsernames.add(String(u.username).toLowerCase());
        usedEmails.add(String(u.email).toLowerCase());
      }

      const existingSemScholRows = await queryRows<{ student_id: number }>(
        `SELECT student_id FROM student_semester_scholarships WHERE semester_id = ?`,
        [semester.id],
      );
      const existingSemScholSet = new Set<number>(existingSemScholRows.map((r) => Number(r.student_id)));

      const existingDsaRows = await queryRows<{ student_id: number }>(
        `SELECT student_id FROM student_dsa_records`,
      );
      const existingDsaSet = new Set<number>(existingDsaRows.map((r) => Number(r.student_id)));

      const toInsert: Array<ValidatedCsvRow & { username: string; email: string }> = [];
      const toUpdate: Array<ValidatedCsvRow & { profileId: number; userId: number }> = [];

      for (const row of dedupMap.values()) {
        const key = row.studentId.toUpperCase();
        const existing = existingByStudentNumber.get(key);
        if (existing) {
          toUpdate.push({ ...row, profileId: existing.id, userId: existing.userId });
          continue;
        }

        const baseUsername = row.studentId.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
        let username = baseUsername.length >= 3 ? baseUsername : `stu-${baseUsername}`;
        let suffix = 1;
        while (usedUsernames.has(username)) {
          username = `${baseUsername.slice(0, 26)}-${suffix}`;
          suffix += 1;
        }
        usedUsernames.add(username);

        let email = row.email && !usedEmails.has(row.email) ? row.email : `${username}@student.cmdi.edu.ph`;
        let emailSuffix = 1;
        while (usedEmails.has(email)) {
          email = `${username}+${emailSuffix}@student.cmdi.edu.ph`;
          emailSuffix += 1;
        }
        usedEmails.add(email);

        toInsert.push({ ...row, username, email });
      }

      // 1) Update existing students
      for (const row of toUpdate) {
        const meta = scholarshipTypeToMeta(row.scholarshipType);
        await executeSql(
          `UPDATE users SET full_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [row.fullName, row.userId],
        );
        await executeSql(
          `UPDATE student_profiles
           SET course_code = ?, year_level = ?, scholarship_status = ?, scholarship_discount_pct = ?,
               scholarship_approved_by = ?, scholarship_approved_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [row.courseCode, row.yearLevel, meta.status, meta.percentage, req.user!.id, row.profileId],
        );

        if (existingSemScholSet.has(row.profileId)) {
          await executeSql(
            `UPDATE student_semester_scholarships
             SET scholarship_type = ?, scholarship_percentage = ?, effective_date = ?, assigned_by = ?, approved_by = ?, remarks = ?, updated_at = CURRENT_TIMESTAMP
             WHERE student_id = ? AND semester_id = ?`,
            [
              meta.type,
              meta.percentage,
              todayDate,
              req.user!.id,
              req.user!.id,
              `Updated via CSV import (${row.dsaScholarshipStatus})`,
              row.profileId,
              semester.id,
            ],
          );
        } else {
          await executeSql(
            `INSERT INTO student_semester_scholarships (student_id, semester_id, scholarship_type, scholarship_percentage, effective_date, assigned_by, approved_by, remarks)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              row.profileId,
              semester.id,
              meta.type,
              meta.percentage,
              todayDate,
              req.user!.id,
              req.user!.id,
              `Imported via CSV (${row.dsaScholarshipStatus})`,
            ],
          );
        }

        if (existingDsaSet.has(row.profileId)) {
          await executeSql(
            `UPDATE student_dsa_records
             SET gwa = ?, income_bracket = ?, dsa_scholarship_status = ?, tuition_balance = ?, updated_at = CURRENT_TIMESTAMP
             WHERE student_id = ?`,
            [row.gwa, row.incomeBracket, row.dsaScholarshipStatus, row.tuitionBalance, row.profileId],
          );
        } else {
          await executeSql(
            `INSERT INTO student_dsa_records (student_id, gwa, income_bracket, dsa_scholarship_status, tuition_balance)
             VALUES (?, ?, ?, ?, ?)`,
            [row.profileId, row.gwa, row.incomeBracket, row.dsaScholarshipStatus, row.tuitionBalance],
          );
        }
      }

      // 2) Batch-insert new students in 50-row chunks (dialect-safe for both MySQL and SQLite)
      if (toInsert.length > 0) {
        const onboardingPasswordHash = hashPassword(crypto.randomBytes(24).toString('hex'));
        const CHUNK_SIZE = 50;

        for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
          const chunk = toInsert.slice(i, i + CHUNK_SIZE);
          const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, 1)').join(', ');
          const params: unknown[] = [];
          for (const row of chunk) {
            params.push(row.username, row.email, row.fullName, onboardingPasswordHash, 'student', '[]');
          }
          await executeSql(
            `INSERT INTO users (username, email, full_name, password_hash, role, permissions_json, is_active)
             VALUES ${placeholders}`,
            params,
          );
        }

        const allStudentUsers = await queryRows<{ id: number; username: string }>(
          `SELECT id, username FROM users WHERE role = 'student'`,
        );
        const userIdByUsername = new Map<string, number>();
        for (const u of allStudentUsers) {
          userIdByUsername.set(String(u.username).toLowerCase(), Number(u.id));
        }

        for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
          const chunk = toInsert.slice(i, i + CHUNK_SIZE);
          const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)').join(', ');
          const params: unknown[] = [];
          for (const row of chunk) {
            const userId = userIdByUsername.get(row.username);
            if (!userId) {
              throw new Error(`Failed to resolve inserted user for ${row.studentId}`);
            }
            const meta = scholarshipTypeToMeta(row.scholarshipType);
            params.push(
              userId,
              row.studentId,
              row.courseCode,
              row.yearLevel,
              meta.status,
              meta.percentage,
              req.user!.id,
            );
          }
          await executeSql(
            `INSERT INTO student_profiles (user_id, student_number, course_code, year_level, scholarship_status, scholarship_discount_pct, scholarship_approved_by, scholarship_approved_at)
             VALUES ${placeholders}`,
            params,
          );
        }

        const allProfiles = await queryRows<{ id: number; student_number: string }>(
          `SELECT id, student_number FROM student_profiles`,
        );
        const profileIdByNumber = new Map<string, number>();
        for (const p of allProfiles) {
          profileIdByNumber.set(String(p.student_number).toUpperCase(), Number(p.id));
        }

        for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
          const chunk = toInsert.slice(i, i + CHUNK_SIZE);
          const scholPlaceholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
          const scholParams: unknown[] = [];
          const dsaPlaceholders = chunk.map(() => '(?, ?, ?, ?, ?)').join(', ');
          const dsaParams: unknown[] = [];

          for (const row of chunk) {
            const profileId = profileIdByNumber.get(row.studentId.toUpperCase());
            if (!profileId) {
              throw new Error(`Failed to resolve inserted student profile for ${row.studentId}`);
            }
            const meta = scholarshipTypeToMeta(row.scholarshipType);
            scholParams.push(
              profileId,
              semester.id,
              meta.type,
              meta.percentage,
              todayDate,
              req.user!.id,
              req.user!.id,
              `Imported via CSV (${row.dsaScholarshipStatus})`,
            );
            dsaParams.push(
              profileId,
              row.gwa,
              row.incomeBracket,
              row.dsaScholarshipStatus,
              row.tuitionBalance,
            );
          }

          await executeSql(
            `INSERT INTO student_semester_scholarships (student_id, semester_id, scholarship_type, scholarship_percentage, effective_date, assigned_by, approved_by, remarks)
             VALUES ${scholPlaceholders}`,
            scholParams,
          );
          await executeSql(
            `INSERT INTO student_dsa_records (student_id, gwa, income_bracket, dsa_scholarship_status, tuition_balance)
             VALUES ${dsaPlaceholders}`,
            dsaParams,
          );
        }
      }

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'BULK_IMPORT_STUDENTS_CSV',
        targetType: 'student_profile',
        targetId: `${toInsert.length + toUpdate.length}`,
        details: `CSV batch import: ${toInsert.length} inserted, ${toUpdate.length} updated, ${duplicateCount} duplicate IDs collapsed, ${errors.length} skipped.`,
      });

      return {
        insertedCount: toInsert.length,
        updatedCount: toUpdate.length,
      };
    });

    const processingTimeMs = Date.now() - startedAt;
    res.status(200).json({
      message: `Batch import complete: ${summary.insertedCount} inserted, ${summary.updatedCount} updated${duplicateCount > 0 ? `, ${duplicateCount} duplicate ID(s) deduplicated` : ''}.`,
      totalReceived: rawBody.rows.length,
      uniqueProcessed: dedupMap.size,
      insertedCount: summary.insertedCount,
      updatedCount: summary.updatedCount,
      duplicateCount,
      skippedCount: errors.length,
      processingTimeMs,
      errors: errors.slice(0, 25),
    });
  } catch (err) {
    console.error('CSV bulk import error:', err);
    res.status(500).json({ error: 'Failed to process CSV student batch import.' });
  }
}
