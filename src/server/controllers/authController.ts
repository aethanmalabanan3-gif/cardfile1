import type { Request, Response } from 'express';
import { executeSql, getDialect, queryOne, queryRows, runInTransaction } from '../database/db.ts';
import {
  checkDemoResetRateLimit,
  clearDemoResetRateLimit,
  consumeDemoResetConfirmationToken,
  hashPassword,
  issueDemoResetConfirmationToken,
  recordDemoResetFailure,
  setDemoResetAwaitingSetup,
  setMinTokenIat,
  signSessionToken,
  verifyDemoResetPasscode,
  verifyPassword,
} from '../services/authService.ts';
import {
  createDefaultStudentAcademicFinanceRecords,
  ensureDemoModeSampleData,
  getActiveSemester,
  getStudentProfileByUserId,
} from '../services/financeService.ts';
import { recordAuditLog } from '../services/auditService.ts';
import { mapDbUser, type AuthenticatedRequest } from '../middleware/auth.ts';
import { env } from '../config/env.ts';
import type { CourseCode, CourseInfo } from '../../types/portal.ts';

const VALID_COURSES: CourseCode[] = ['BSE-ENTREP', 'BSTM', 'BSA', 'BSCRIM', 'BSIS', 'BSAIS'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;

export async function getSetupStatus(_req: Request, res: Response): Promise<void> {
  try {
    await ensureDemoModeSampleData();
    const adminRow = await queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'`);
    const totalRow = await queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM users`);
    const courses = await queryRows<{
      code: CourseCode;
      name: string;
      department: string;
      base_tuition: number;
    }>(`SELECT code, name, department, base_tuition FROM courses ORDER BY code ASC`);
    const semester = await getActiveSemester();

    const mappedCourses: CourseInfo[] = courses.map((c) => ({
      code: c.code,
      name: c.name,
      department: c.department,
      baseTuition: Number(c.base_tuition),
    }));

    const demoAccounts: string[] = [];
    if (env.demoMode) {
      const demoRows = await queryRows<{ username: string }>(
        `SELECT username FROM users
         WHERE LOWER(TRIM(username)) IN ('demo_admin', 'demo_finance', 'demo_regular', 'demo_half', 'demo_full')
           AND is_active = 1
         ORDER BY id ASC`,
      );
      for (const r of demoRows) {
        demoAccounts.push(String(r.username));
      }
    }

    res.json({
      setupRequired: Number(adminRow?.cnt || 0) === 0,
      totalUsers: Number(totalRow?.cnt || 0),
      courses: mappedCourses,
      semester,
      storageMode: getDialect(),
      demoMode: env.demoMode,
      demoAccounts,
    });
  } catch (err) {
    console.error('Setup status error:', err);
    res.status(500).json({ error: 'Database connection error while checking system initialization status.' });
  }
}

export async function createFirstAdmin(req: Request, res: Response): Promise<void> {
  const { fullName, email, username, password, confirmPassword } = req.body as Record<string, string>;

  const cleanName = (fullName || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanUsername = (username || '').trim().toLowerCase();

  if (cleanName.length < 3) {
    res.status(400).json({ error: 'Full Name must be at least 3 characters.' });
    return;
  }
  if (!EMAIL_REGEX.test(cleanEmail)) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  if (!USERNAME_REGEX.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, dot, underscore, or hyphen).' });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (password !== confirmPassword) {
    res.status(400).json({ error: 'Password and Confirm Password do not match.' });
    return;
  }

  try {
    const result = await runInTransaction(async () => {
      const adminRow = await queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'`);
      if (Number(adminRow?.cnt || 0) > 0) {
        return { conflict: 'SETUP_LOCKED' as const };
      }

      const existing = await queryOne<{ id: number }>(
        `SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?`,
        [cleanEmail, cleanUsername],
      );
      if (existing) {
        return { conflict: 'DUPLICATE' as const };
      }

      const passwordHash = hashPassword(password);
      const inserted = await executeSql(
        `INSERT INTO users (username, email, full_name, password_hash, role, permissions_json, is_active)
         VALUES (?, ?, ?, ?, 'admin', '[]', 1)`,
        [cleanUsername, cleanEmail, cleanName, passwordHash],
      );

      const userRow = await queryOne<Parameters<typeof mapDbUser>[0]>(
        `SELECT id, username, email, full_name, role, permissions_json, is_active, created_at, updated_at
         FROM users WHERE id = ?`,
        [inserted.insertId],
      );
      if (!userRow) {
        throw new Error('Failed to load newly created administrator.');
      }

      const user = mapDbUser(userRow);

      // Restore any institutional announcements & knowledge documents preserved across an account reset
      const preservedAnnouncements = await queryRows<{
        title: string;
        category: string;
        content: string;
        audience: string;
        published_at: string;
      }>(`SELECT title, category, content, audience, published_at FROM preserved_announcements ORDER BY id ASC`);
      if (preservedAnnouncements.length > 0) {
        for (const ann of preservedAnnouncements) {
          await executeSql(
            `INSERT INTO announcements (title, category, content, audience, created_by, published_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [ann.title, ann.category, ann.content, ann.audience, user.id, ann.published_at],
          );
        }
        await executeSql(`DELETE FROM preserved_announcements`);
      }

      const preservedDocs = await queryRows<{
        title: string;
        category: string;
        doc_date: string;
        content: string;
        created_at: string;
      }>(`SELECT title, category, doc_date, content, created_at FROM preserved_knowledge_documents ORDER BY id ASC`);
      if (preservedDocs.length > 0) {
        for (const doc of preservedDocs) {
          await executeSql(
            `INSERT INTO knowledge_documents (title, category, doc_date, content, uploaded_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [doc.title, doc.category, doc.doc_date, doc.content, user.id, doc.created_at],
          );
        }
        await executeSql(`DELETE FROM preserved_knowledge_documents`);
      }

      await setDemoResetAwaitingSetup(false);

      await recordAuditLog({
        actorId: user.id,
        actorRole: 'admin',
        action: 'FIRST_ADMIN_SETUP',
        targetType: 'user',
        targetId: user.id,
        details: `Initial Administrator account created (${user.username}). One-time setup disabled.`,
      });

      return { user };
    });

    if ('conflict' in result) {
      if (result.conflict === 'SETUP_LOCKED') {
        res.status(403).json({
          error: 'Initial administrator setup has already been completed and is now disabled.',
        });
        return;
      }
      res.status(409).json({ error: 'An account with that email or username already exists.' });
      return;
    }

    const token = signSessionToken(result.user.id, result.user.role);
    res.status(201).json({ token, user: result.user });
  } catch (err) {
    console.error('First admin setup error:', err);
    res.status(500).json({ error: 'Failed to create initial administrator account.' });
  }
}

export async function login(req: Request, res: Response): Promise<void> {
  const rawBody = (req.body || {}) as { identifier?: unknown; password?: unknown };
  const rawIdentifier = typeof rawBody.identifier === 'string' ? rawBody.identifier : '';
  const password = typeof rawBody.password === 'string' ? rawBody.password : '';
  const cleanIdentifier = rawIdentifier.trim().toLowerCase();

  if (!cleanIdentifier || !password) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  try {
    if (env.demoMode) {
      await ensureDemoModeSampleData();
    }

    const candidates = await queryRows<
      Parameters<typeof mapDbUser>[0] & { password_hash: string }
    >(
      `SELECT id, username, email, full_name, password_hash, role, permissions_json, is_active, created_at, updated_at
       FROM users
       WHERE LOWER(TRIM(username)) = ? OR LOWER(TRIM(email)) = ?
       ORDER BY id ASC`,
      [cleanIdentifier, cleanIdentifier],
    );

    const matchingRows = candidates.filter((row) => verifyPassword(password, row.password_hash));
    if (matchingRows.length === 0) {
      res.status(401).json({ error: 'Invalid credentials. Please verify your username/email and password.' });
      return;
    }

    // If duplicate case-variant records ever exist, prefer an active verified account
    const userRow =
      matchingRows.find((row) => Boolean(Number(row.is_active))) || matchingRows[0];

    if (!userRow.is_active || Number(userRow.is_active) === 0) {
      res.status(403).json({ error: 'Your account is currently deactivated. Please contact the Administrator.' });
      return;
    }

    const user = mapDbUser(userRow);
    const token = signSessionToken(user.id, user.role);

    await recordAuditLog({
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      targetType: 'user',
      targetId: user.id,
      details: `Signed in as ${user.username} (${user.role}).`,
    });

    const studentProfile = user.role === 'student' ? await getStudentProfileByUserId(user.id) : null;
    res.json({ token, user, studentProfile });
  } catch (err) {
    console.error('Login error:', err);
    res.status(503).json({
      error: 'Database connection error while verifying credentials. Please verify database connectivity and try again.',
    });
  }
}

export async function registerStudent(req: Request, res: Response): Promise<void> {
  const { fullName, email, username, password, confirmPassword, courseCode, yearLevel } = req.body as Record<string, string>;

  const cleanName = (fullName || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanUsername = (username || '').trim().toLowerCase();
  const cleanCourse = (courseCode || '').trim().toUpperCase() as CourseCode;
  const cleanYear = (yearLevel || '1st Year').trim();

  if (cleanName.length < 3) {
    res.status(400).json({ error: 'Full Name must be at least 3 characters.' });
    return;
  }
  if (!EMAIL_REGEX.test(cleanEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!USERNAME_REGEX.test(cleanUsername)) {
    res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, dot, underscore, or hyphen).' });
    return;
  }
  if (!password || password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (password !== confirmPassword) {
    res.status(400).json({ error: 'Password and Confirm Password do not match.' });
    return;
  }
  if (!VALID_COURSES.includes(cleanCourse)) {
    res.status(400).json({ error: 'Please select one of the six official CARDMRI courses.' });
    return;
  }

  try {
    const adminRow = await queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'`);
    if (Number(adminRow?.cnt || 0) === 0) {
      res.status(403).json({
        error: 'System initialization is required. Complete First Administrator Setup before registering students.',
      });
      return;
    }

    const created = await runInTransaction(async () => {
      const existing = await queryOne<{ id: number }>(
        `SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?`,
        [cleanEmail, cleanUsername],
      );
      if (existing) {
        return { duplicate: true as const };
      }

      const passwordHash = hashPassword(password);
      // Role is strictly forced to 'student' on public registration — never read from req.body
      const inserted = await executeSql(
        `INSERT INTO users (username, email, full_name, password_hash, role, permissions_json, is_active)
         VALUES (?, ?, ?, ?, 'student', '[]', 1)`,
        [cleanUsername, cleanEmail, cleanName, passwordHash],
      );
      const userId = inserted.insertId;

      const studentProfile = await createDefaultStudentAcademicFinanceRecords({
        userId,
        courseCode: cleanCourse,
        yearLevel: cleanYear,
      });

      const userRow = await queryOne<Parameters<typeof mapDbUser>[0]>(
        `SELECT id, username, email, full_name, role, permissions_json, is_active, created_at, updated_at
         FROM users WHERE id = ?`,
        [userId],
      );
      if (!userRow) {
        throw new Error('Failed to load created student user.');
      }

      const user = mapDbUser(userRow);
      await recordAuditLog({
        actorId: user.id,
        actorRole: 'student',
        action: 'STUDENT_SELF_REGISTER',
        targetType: 'student_profile',
        targetId: studentProfile.id,
        details: `Student ${studentProfile.studentNumber} enrolled in ${cleanCourse} with ₱20,000.00 default Regular Student assessment.`,
      });

      return { user, studentProfile };
    });

    if ('duplicate' in created) {
      res.status(409).json({ error: 'An account with that email or username already exists.' });
      return;
    }

    const token = signSessionToken(created.user.id, created.user.role);
    res.status(201).json({
      token,
      user: created.user,
      studentProfile: created.studentProfile,
    });
  } catch (err) {
    console.error('Student registration error:', err);
    res.status(500).json({ error: 'Failed to register student account.' });
  }
}

export async function getMe(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  try {
    const studentProfile = req.user.role === 'student' ? await getStudentProfileByUserId(req.user.id) : null;
    res.json({ user: req.user, studentProfile });
  } catch (err) {
    console.error('Get me error:', err);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
}

function getDemoResetClientKey(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').trim();
}

export async function verifyDemoResetCode(req: Request, res: Response): Promise<void> {
  if (!env.demoResetEnabled) {
    res.status(403).json({ error: 'Demo reset is disabled in this environment.' });
    return;
  }
  if (!env.demoResetCode) {
    res.status(503).json({
      error: 'Secret demo reset code is not configured on this server. Set DEMO_RESET_CODE in backend secrets.',
    });
    return;
  }

  const clientKey = getDemoResetClientKey(req);
  const limit = checkDemoResetRateLimit(clientKey);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    const mins = Math.max(1, Math.ceil(limit.retryAfterSec / 60));
    res.status(429).json({
      error: `Too many incorrect reset code attempts. Please wait ${mins} minute(s) before trying again.`,
    });
    return;
  }

  const { code } = (req.body || {}) as { code?: unknown };
  if (typeof code !== 'string' || code.trim().length === 0 || code.length > 128) {
    res.status(400).json({ error: 'Please enter the secret demo reset code.' });
    return;
  }

  if (!verifyDemoResetPasscode(code)) {
    recordDemoResetFailure(clientKey);
    res.status(401).json({ error: 'Incorrect secret reset code. No user records were changed.' });
    return;
  }

  clearDemoResetRateLimit(clientKey);
  try {
    const { token, expiresInSeconds } = issueDemoResetConfirmationToken();
    if (!token) {
      res.status(500).json({ error: 'Unable to issue reset confirmation token.' });
      return;
    }
    res.status(200).json({
      verified: true,
      confirmationToken: token,
      expiresInSeconds,
    });
  } catch (err) {
    console.error('Demo reset verification error:', err);
    res.status(500).json({ error: 'Unable to verify secret reset code.' });
  }
}

export async function executeDemoReset(req: Request, res: Response): Promise<void> {
  if (!env.demoResetEnabled) {
    res.status(403).json({ error: 'Demo reset is disabled in this environment.' });
    return;
  }
  if (!env.demoResetCode) {
    res.status(503).json({
      error: 'Secret demo reset code is not configured on this server.',
    });
    return;
  }

  const clientKey = getDemoResetClientKey(req);
  const limit = checkDemoResetRateLimit(clientKey);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    const mins = Math.max(1, Math.ceil(limit.retryAfterSec / 60));
    res.status(429).json({
      error: `Too many failed reset attempts. Please wait ${mins} minute(s) before trying again.`,
    });
    return;
  }

  const { confirmationToken, confirm } = (req.body || {}) as {
    confirmationToken?: unknown;
    confirm?: unknown;
  };
  if (confirm !== true || typeof confirmationToken !== 'string' || !confirmationToken.trim()) {
    res.status(400).json({ error: 'Explicit confirmation and a valid reset token are required.' });
    return;
  }

  if (!consumeDemoResetConfirmationToken(confirmationToken.trim())) {
    recordDemoResetFailure(clientKey);
    res.status(401).json({
      error: 'Reset confirmation expired or invalid. Please re-enter the secret reset code.',
    });
    return;
  }

  try {
    await runInTransaction(async () => {
      // Preserve institutional announcements and AI knowledge documents before deleting users
      // (their schemas use ON DELETE CASCADE on created_by / uploaded_by).
      const existingAnnouncements = await queryRows<{
        title: string;
        category: string;
        content: string;
        audience: string;
        published_at: string;
      }>(`SELECT title, category, content, audience, published_at FROM announcements ORDER BY id ASC`);
      for (const ann of existingAnnouncements) {
        await executeSql(
          `INSERT INTO preserved_announcements (title, category, content, audience, published_at)
           VALUES (?, ?, ?, ?, ?)`,
          [ann.title, ann.category, ann.content, ann.audience, ann.published_at],
        );
      }

      const existingKnowledgeDocs = await queryRows<{
        title: string;
        category: string;
        doc_date: string;
        content: string;
        created_at: string;
      }>(`SELECT title, category, doc_date, content, created_at FROM knowledge_documents ORDER BY id ASC`);
      for (const doc of existingKnowledgeDocs) {
        await executeSql(
          `INSERT INTO preserved_knowledge_documents (title, category, doc_date, content, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [doc.title, doc.category, doc.doc_date, doc.content, doc.created_at],
        );
      }

      // Remove all user accounts (cascades user-specific student profiles, assessments,
      // installments, payments, promissory notes, scholarships, clearances, notifications, and AI chats;
      // courses, semesters, academic_events, and audit_logs remain intact).
      await executeSql(`DELETE FROM users`);

      const remainingAdmin = await queryOne<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'`,
      );
      const remainingUsers = await queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM users`);
      if (Number(remainingAdmin?.cnt || 0) !== 0 || Number(remainingUsers?.cnt || 0) !== 0) {
        throw new Error('Account reset verification failed: user accounts remain.');
      }

      // Invalidate all previously issued session tokens and mark setup required.
      await setMinTokenIat(Date.now());
      await setDemoResetAwaitingSetup(true);

      await recordAuditLog({
        actorId: null,
        actorRole: 'system',
        action: 'DEMO_ACCOUNT_RESET',
        targetType: 'users',
        targetId: 'all',
        details:
          'Secret demo reset executed. All user accounts and active sessions cleared; institutional courses, semester config, events, announcements, and knowledge documents preserved.',
      });
    });

    clearDemoResetRateLimit(clientKey);
    res.json({
      reset: true,
      setupRequired: true,
      message: 'User accounts reset successfully. Portal returned to First Administrator Creation.',
    });
  } catch (err) {
    console.error('Demo account reset error:', err);
    res.status(500).json({ error: 'Failed to execute account reset. All changes were rolled back.' });
  }
}
