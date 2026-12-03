import type { Response } from 'express';
import { executeSql, queryOne, queryRows, runInTransaction } from '../database/db.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { recordAuditLog } from '../services/auditService.ts';
import { getActiveSemester } from '../services/financeService.ts';
import type {
  ClassRosterStudent,
  ClassScheduleItem,
  CourseCode,
  DayOfWeek,
  EnrollmentStatus,
  StaffScheduleEntry,
  TeachingClassSummary,
} from '../../types/portal.ts';

const VALID_COURSES: CourseCode[] = ['BSE-ENTREP', 'BSTM', 'BSA', 'BSCRIM', 'BSIS', 'BSAIS'];
const VALID_DAYS: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const VALID_ENROLLMENT_STATUSES: EnrollmentStatus[] = ['Enrolled', 'Dropped', 'Completed'];

const DAY_ORDER: Record<DayOfWeek, number> = {
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

function sortSchedules<T extends { dayOfWeek: DayOfWeek; startTime: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const dayDiff = (DAY_ORDER[a.dayOfWeek] || 99) - (DAY_ORDER[b.dayOfWeek] || 99);
    if (dayDiff !== 0) return dayDiff;
    return a.startTime.localeCompare(b.startTime);
  });
}

async function loadClassSummaries(options?: {
  teacherId?: number;
  classId?: number;
}): Promise<TeachingClassSummary[]> {
  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (typeof options?.teacherId === 'number') {
    whereClauses.push('tc.teacher_id = ?');
    params.push(options.teacherId);
  }
  if (typeof options?.classId === 'number') {
    whereClauses.push('tc.id = ?');
    params.push(options.classId);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const rows = await queryRows<Record<string, unknown>>(
    `SELECT tc.id, tc.subject_code, tc.subject_name, tc.course_code, tc.year_level, tc.section,
            tc.semester_id, tc.teacher_id,
            c.name as course_name,
            sem.name as semester_name, sem.school_year,
            u.full_name as teacher_name,
            COALESCE((SELECT COUNT(*) FROM class_enrollments ce WHERE ce.class_id = tc.id AND ce.enrollment_status = 'Enrolled'), 0) as enrolled_count
     FROM teaching_classes tc
     JOIN courses c ON tc.course_code = c.code
     JOIN semesters sem ON tc.semester_id = sem.id
     LEFT JOIN users u ON tc.teacher_id = u.id
     ${whereSql}
     ORDER BY sem.is_active DESC, tc.subject_code ASC, tc.section ASC, tc.id DESC`,
    params,
  );

  if (rows.length === 0) return [];

  const classIds = rows.map((r) => Number(r.id));
  const placeholders = classIds.map(() => '?').join(', ');
  const scheduleRows = await queryRows<Record<string, unknown>>(
    `SELECT id, class_id, day_of_week, start_time, end_time, room
     FROM class_schedules
     WHERE class_id IN (${placeholders})`,
    classIds,
  );

  const schedulesByClass = new Map<number, ClassScheduleItem[]>();
  for (const sr of scheduleRows) {
    const cid = Number(sr.class_id);
    const list = schedulesByClass.get(cid) || [];
    list.push({
      id: Number(sr.id),
      classId: cid,
      dayOfWeek: String(sr.day_of_week) as DayOfWeek,
      startTime: String(sr.start_time),
      endTime: String(sr.end_time),
      room: String(sr.room || 'TBA'),
    });
    schedulesByClass.set(cid, list);
  }

  return rows.map((r) => {
    const id = Number(r.id);
    return {
      id,
      subjectCode: String(r.subject_code),
      subjectName: String(r.subject_name),
      courseCode: String(r.course_code) as CourseCode,
      courseName: String(r.course_name),
      yearLevel: String(r.year_level),
      section: String(r.section),
      semesterId: Number(r.semester_id),
      semesterName: String(r.semester_name),
      schoolYear: String(r.school_year),
      teacherId: r.teacher_id !== null && r.teacher_id !== undefined ? Number(r.teacher_id) : null,
      teacherName: r.teacher_name ? String(r.teacher_name) : null,
      enrolledCount: Number(r.enrolled_count || 0),
      schedules: sortSchedules(schedulesByClass.get(id) || []),
    };
  });
}

async function loadClassRosterRows(classId: number): Promise<ClassRosterStudent[]> {
  const rows = await queryRows<Record<string, unknown>>(
    `SELECT ce.id as enrollment_id, ce.class_id, ce.student_id, ce.section as enrollment_section,
            ce.enrollment_status,
            sp.student_number, sp.course_code, sp.year_level,
            u.full_name, u.email,
            tc.section as class_section, tc.subject_code, tc.subject_name
     FROM class_enrollments ce
     JOIN student_profiles sp ON ce.student_id = sp.id
     JOIN users u ON sp.user_id = u.id
     JOIN teaching_classes tc ON ce.class_id = tc.id
     WHERE ce.class_id = ?
     ORDER BY u.full_name ASC, sp.student_number ASC`,
    [classId],
  );

  return rows.map((r) => ({
    enrollmentId: Number(r.enrollment_id),
    classId: Number(r.class_id),
    studentId: Number(r.student_id),
    studentNumber: String(r.student_number),
    fullName: String(r.full_name),
    email: String(r.email),
    courseCode: String(r.course_code) as CourseCode,
    yearLevel: String(r.year_level),
    section: String(r.enrollment_section || r.class_section || ''),
    enrollmentStatus: String(r.enrollment_status) as EnrollmentStatus,
    subjectCode: String(r.subject_code),
    subjectName: String(r.subject_name),
  }));
}

// ============================================================================
// TEACHER / STAFF ENDPOINTS (Strictly scoped to req.user.id)
// ============================================================================

export async function getTeacherClasses(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'staff') {
    res.status(403).json({ error: 'Staff/Teacher access required.' });
    return;
  }

  try {
    const classes = await loadClassSummaries({ teacherId: req.user.id });
    res.json({ classes });
  } catch (err) {
    console.error('Get teacher classes error:', err);
    res.status(500).json({ error: 'Failed to load assigned classes.' });
  }
}

export async function getTeacherClassRoster(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'staff') {
    res.status(403).json({ error: 'Staff/Teacher access required.' });
    return;
  }

  const classId = Number(req.params.id);
  if (!Number.isFinite(classId) || classId <= 0) {
    res.status(400).json({ error: 'Invalid class ID.' });
    return;
  }

  try {
    const matches = await loadClassSummaries({ classId });
    const classInfo = matches[0];
    if (!classInfo) {
      res.status(404).json({ error: 'Assigned class not found.' });
      return;
    }

    // Strict ownership guard: teachers can ONLY view rosters for classes assigned to them
    if (classInfo.teacherId !== req.user.id) {
      res.status(403).json({ error: 'Access denied. You are not assigned to teach this class.' });
      return;
    }

    const roster = await loadClassRosterRows(classId);
    res.json({ classInfo, roster });
  } catch (err) {
    console.error('Get teacher class roster error:', err);
    res.status(500).json({ error: 'Failed to load class student roster.' });
  }
}

export async function getTeacherStudents(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'staff') {
    res.status(403).json({ error: 'Staff/Teacher access required.' });
    return;
  }

  try {
    const classes = await loadClassSummaries({ teacherId: req.user.id });
    const rows = await queryRows<Record<string, unknown>>(
      `SELECT ce.id as enrollment_id, ce.class_id, ce.student_id, ce.section as enrollment_section,
              ce.enrollment_status,
              sp.student_number, sp.course_code, sp.year_level,
              u.full_name, u.email,
              tc.section as class_section, tc.subject_code, tc.subject_name
       FROM class_enrollments ce
       JOIN teaching_classes tc ON ce.class_id = tc.id
       JOIN student_profiles sp ON ce.student_id = sp.id
       JOIN users u ON sp.user_id = u.id
       WHERE tc.teacher_id = ?
       ORDER BY tc.subject_code ASC, tc.section ASC, u.full_name ASC`,
      [req.user.id],
    );

    const students: ClassRosterStudent[] = rows.map((r) => ({
      enrollmentId: Number(r.enrollment_id),
      classId: Number(r.class_id),
      studentId: Number(r.student_id),
      studentNumber: String(r.student_number),
      fullName: String(r.full_name),
      email: String(r.email),
      courseCode: String(r.course_code) as CourseCode,
      yearLevel: String(r.year_level),
      section: String(r.enrollment_section || r.class_section || ''),
      enrollmentStatus: String(r.enrollment_status) as EnrollmentStatus,
      subjectCode: String(r.subject_code),
      subjectName: String(r.subject_name),
    }));

    res.json({ classes, students });
  } catch (err) {
    console.error('Get teacher students error:', err);
    res.status(500).json({ error: 'Failed to load students from your assigned classes.' });
  }
}

export async function getTeacherSchedule(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'staff') {
    res.status(403).json({ error: 'Staff/Teacher access required.' });
    return;
  }

  try {
    const rows = await queryRows<Record<string, unknown>>(
      `SELECT cs.id, cs.class_id, cs.day_of_week, cs.start_time, cs.end_time, cs.room,
              tc.subject_code, tc.subject_name, tc.course_code, tc.year_level, tc.section,
              sem.name as semester_name, sem.school_year
       FROM class_schedules cs
       JOIN teaching_classes tc ON cs.class_id = tc.id
       JOIN semesters sem ON tc.semester_id = sem.id
       WHERE tc.teacher_id = ?`,
      [req.user.id],
    );

    const schedules: StaffScheduleEntry[] = sortSchedules(
      rows.map((r) => ({
        id: Number(r.id),
        classId: Number(r.class_id),
        subjectCode: String(r.subject_code),
        subjectName: String(r.subject_name),
        courseCode: String(r.course_code) as CourseCode,
        yearLevel: String(r.year_level),
        section: String(r.section),
        dayOfWeek: String(r.day_of_week) as DayOfWeek,
        startTime: String(r.start_time),
        endTime: String(r.end_time),
        room: String(r.room || 'TBA'),
        semesterName: String(r.semester_name),
        schoolYear: String(r.school_year),
      })),
    );

    res.json({ schedules });
  } catch (err) {
    console.error('Get teacher schedule error:', err);
    res.status(500).json({ error: 'Failed to load teaching schedule.' });
  }
}

// ============================================================================
// ADMINISTRATOR CLASS & TEACHER ASSIGNMENT ENDPOINTS
// ============================================================================

export async function getAdminClasses(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  try {
    const classes = await loadClassSummaries();
    const teacherRows = await queryRows<Record<string, unknown>>(
      `SELECT id, username, email, full_name, is_active
       FROM users
       WHERE role = 'staff'
       ORDER BY full_name ASC`,
    );
    const semesterRows = await queryRows<Record<string, unknown>>(
      `SELECT id, name, school_year, is_active FROM semesters ORDER BY is_active DESC, id DESC`,
    );

    res.json({
      classes,
      teachers: teacherRows.map((t) => ({
        id: Number(t.id),
        username: String(t.username),
        email: String(t.email),
        fullName: String(t.full_name),
        isActive: Boolean(t.is_active),
      })),
      semesters: semesterRows.map((s) => ({
        id: Number(s.id),
        name: String(s.name),
        schoolYear: String(s.school_year),
        isActive: Boolean(s.is_active),
      })),
    });
  } catch (err) {
    console.error('Get admin classes error:', err);
    res.status(500).json({ error: 'Failed to load class assignments.' });
  }
}

interface ScheduleInput {
  dayOfWeek?: string;
  startTime?: string;
  endTime?: string;
  room?: string;
}

function validateScheduleInputs(schedules: unknown): {
  valid: boolean;
  error?: string;
  items: Array<{ dayOfWeek: DayOfWeek; startTime: string; endTime: string; room: string }>;
} {
  if (!Array.isArray(schedules)) {
    return { valid: true, items: [] };
  }
  const items: Array<{ dayOfWeek: DayOfWeek; startTime: string; endTime: string; room: string }> = [];
  for (let i = 0; i < schedules.length; i += 1) {
    const raw = schedules[i] as ScheduleInput | null | undefined;
    if (!raw || typeof raw !== 'object') {
      return { valid: false, error: `Schedule entry #${i + 1} is invalid.`, items: [] };
    }
    const day = String(raw.dayOfWeek || '').trim() as DayOfWeek;
    const startTime = String(raw.startTime || '').trim();
    const endTime = String(raw.endTime || '').trim();
    const room = String(raw.room || 'TBA').trim().slice(0, 64) || 'TBA';
    if (!VALID_DAYS.includes(day)) {
      return { valid: false, error: `Schedule entry #${i + 1} has an invalid day of week.`, items: [] };
    }
    if (!startTime || !endTime) {
      return {
        valid: false,
        error: `Schedule entry #${i + 1} requires both start time and end time.`,
        items: [],
      };
    }
    items.push({ dayOfWeek: day, startTime: startTime.slice(0, 16), endTime: endTime.slice(0, 16), room });
  }
  return { valid: true, items };
}

export async function createTeachingClass(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const {
    subjectCode,
    subjectName,
    courseCode,
    yearLevel,
    section,
    semesterId,
    teacherId,
    schedules,
  } = req.body as {
    subjectCode?: string;
    subjectName?: string;
    courseCode?: CourseCode;
    yearLevel?: string;
    section?: string;
    semesterId?: number | string;
    teacherId?: number | string | null;
    schedules?: unknown;
  };

  const cleanSubjCode = (subjectCode || '').trim().toUpperCase().slice(0, 32);
  const cleanSubjName = (subjectName || '').trim().slice(0, 191);
  const cleanCourse = (courseCode || '').trim().toUpperCase() as CourseCode;
  const cleanYear = (yearLevel || '1st Year').trim().slice(0, 32) || '1st Year';
  const cleanSection = (section || '').trim().slice(0, 64);

  if (!cleanSubjCode || !cleanSubjName || !cleanSection) {
    res.status(400).json({ error: 'Subject code, subject name, and section are required.' });
    return;
  }
  if (!VALID_COURSES.includes(cleanCourse)) {
    res.status(400).json({ error: 'Valid official CARDMRI course code is required.' });
    return;
  }

  const schedValidation = validateScheduleInputs(schedules);
  if (!schedValidation.valid) {
    res.status(400).json({ error: schedValidation.error });
    return;
  }

  try {
    const activeSem = await getActiveSemester();
    const resolvedSemesterId = semesterId ? Number(semesterId) : activeSem.id;
    const semRow = await queryOne<{ id: number }>(`SELECT id FROM semesters WHERE id = ?`, [resolvedSemesterId]);
    if (!semRow) {
      res.status(400).json({ error: 'Selected semester does not exist.' });
      return;
    }

    let resolvedTeacherId: number | null = null;
    let teacherLabel = 'Unassigned';
    if (teacherId !== undefined && teacherId !== null && String(teacherId).trim() !== '') {
      const numericTeacherId = Number(teacherId);
      if (!Number.isFinite(numericTeacherId) || numericTeacherId <= 0) {
        res.status(400).json({ error: 'Invalid teacher ID.' });
        return;
      }
      const teacherRow = await queryOne<{ id: number; full_name: string; role: string }>(
        `SELECT id, full_name, role FROM users WHERE id = ?`,
        [numericTeacherId],
      );
      if (!teacherRow || teacherRow.role !== 'staff') {
        res.status(400).json({ error: 'Assigned teacher must be an existing Staff/Teacher account.' });
        return;
      }
      resolvedTeacherId = Number(teacherRow.id);
      teacherLabel = String(teacherRow.full_name);
    }

    const createdId = await runInTransaction(async () => {
      const inserted = await executeSql(
        `INSERT INTO teaching_classes
           (subject_code, subject_name, course_code, year_level, section, semester_id, teacher_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cleanSubjCode,
          cleanSubjName,
          cleanCourse,
          cleanYear,
          cleanSection,
          resolvedSemesterId,
          resolvedTeacherId,
          req.user!.id,
        ],
      );

      for (const s of schedValidation.items) {
        await executeSql(
          `INSERT INTO class_schedules (class_id, day_of_week, start_time, end_time, room)
           VALUES (?, ?, ?, ?, ?)`,
          [inserted.insertId, s.dayOfWeek, s.startTime, s.endTime, s.room],
        );
      }

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'CREATE_TEACHING_CLASS',
        targetType: 'teaching_class',
        targetId: inserted.insertId,
        details: `Created class ${cleanSubjCode} (${cleanSubjName}) · ${cleanCourse} ${cleanYear} Sec ${cleanSection} · Teacher: ${teacherLabel}.`,
      });

      return inserted.insertId;
    });

    const created = (await loadClassSummaries({ classId: createdId }))[0] || null;
    res.status(201).json({ teachingClass: created });
  } catch (err) {
    console.error('Create teaching class error:', err);
    res.status(500).json({ error: 'Failed to create class assignment.' });
  }
}

export async function updateTeachingClass(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const classId = Number(req.params.id);
  if (!Number.isFinite(classId) || classId <= 0) {
    res.status(400).json({ error: 'Invalid class ID.' });
    return;
  }

  try {
    const existing = await queryOne<Record<string, unknown>>(
      `SELECT * FROM teaching_classes WHERE id = ?`,
      [classId],
    );
    if (!existing) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const {
      subjectCode,
      subjectName,
      courseCode,
      yearLevel,
      section,
      semesterId,
      teacherId,
    } = req.body as {
      subjectCode?: string;
      subjectName?: string;
      courseCode?: CourseCode;
      yearLevel?: string;
      section?: string;
      semesterId?: number | string;
      teacherId?: number | string | null;
    };

    const nextSubjCode =
      subjectCode !== undefined
        ? subjectCode.trim().toUpperCase().slice(0, 32)
        : String(existing.subject_code);
    const nextSubjName =
      subjectName !== undefined ? subjectName.trim().slice(0, 191) : String(existing.subject_name);
    const nextCourse =
      courseCode !== undefined
        ? (courseCode.trim().toUpperCase() as CourseCode)
        : (String(existing.course_code) as CourseCode);
    const nextYear =
      yearLevel !== undefined ? yearLevel.trim().slice(0, 32) : String(existing.year_level);
    const nextSection =
      section !== undefined ? section.trim().slice(0, 64) : String(existing.section);
    const nextSemId =
      semesterId !== undefined ? Number(semesterId) : Number(existing.semester_id);

    if (!nextSubjCode || !nextSubjName || !nextSection || !VALID_COURSES.includes(nextCourse)) {
      res.status(400).json({ error: 'Valid subject code, subject name, course, and section are required.' });
      return;
    }

    let nextTeacherId: number | null =
      existing.teacher_id !== null && existing.teacher_id !== undefined
        ? Number(existing.teacher_id)
        : null;
    let teacherLabel = 'Unassigned';

    if (teacherId !== undefined) {
      if (teacherId === null || String(teacherId).trim() === '') {
        nextTeacherId = null;
      } else {
        const numericTeacherId = Number(teacherId);
        if (!Number.isFinite(numericTeacherId) || numericTeacherId <= 0) {
          res.status(400).json({ error: 'Invalid teacher ID.' });
          return;
        }
        const teacherRow = await queryOne<{ id: number; full_name: string; role: string }>(
          `SELECT id, full_name, role FROM users WHERE id = ?`,
          [numericTeacherId],
        );
        if (!teacherRow || teacherRow.role !== 'staff') {
          res.status(400).json({ error: 'Assigned teacher must be an existing Staff/Teacher account.' });
          return;
        }
        nextTeacherId = Number(teacherRow.id);
        teacherLabel = String(teacherRow.full_name);
      }
    } else if (nextTeacherId) {
      const existingTeacher = await queryOne<{ full_name: string }>(
        `SELECT full_name FROM users WHERE id = ?`,
        [nextTeacherId],
      );
      if (existingTeacher) teacherLabel = String(existingTeacher.full_name);
    }

    await executeSql(
      `UPDATE teaching_classes
       SET subject_code = ?, subject_name = ?, course_code = ?, year_level = ?, section = ?,
           semester_id = ?, teacher_id = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextSubjCode, nextSubjName, nextCourse, nextYear, nextSection, nextSemId, nextTeacherId, classId],
    );

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'UPDATE_TEACHING_CLASS',
      targetType: 'teaching_class',
      targetId: classId,
      details: `Updated class ${nextSubjCode} (${nextCourse} ${nextYear} Sec ${nextSection}) · Assigned Teacher: ${teacherLabel}.`,
    });

    const updated = (await loadClassSummaries({ classId }))[0] || null;
    res.json({ teachingClass: updated });
  } catch (err) {
    console.error('Update teaching class error:', err);
    res.status(500).json({ error: 'Failed to update class assignment.' });
  }
}

export async function deleteTeachingClass(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const classId = Number(req.params.id);
  if (!Number.isFinite(classId) || classId <= 0) {
    res.status(400).json({ error: 'Invalid class ID.' });
    return;
  }

  try {
    const existing = await queryOne<{ subject_code: string; section: string }>(
      `SELECT subject_code, section FROM teaching_classes WHERE id = ?`,
      [classId],
    );
    if (!existing) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    await executeSql(`DELETE FROM teaching_classes WHERE id = ?`, [classId]);

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'DELETE_TEACHING_CLASS',
      targetType: 'teaching_class',
      targetId: classId,
      details: `Deleted class ${existing.subject_code} (Sec ${existing.section}).`,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Delete teaching class error:', err);
    res.status(500).json({ error: 'Failed to delete class.' });
  }
}

export async function replaceClassSchedules(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const classId = Number(req.params.id);
  if (!Number.isFinite(classId) || classId <= 0) {
    res.status(400).json({ error: 'Invalid class ID.' });
    return;
  }

  const { schedules } = req.body as { schedules?: unknown };
  const validation = validateScheduleInputs(schedules);
  if (!validation.valid) {
    res.status(400).json({ error: validation.error });
    return;
  }

  try {
    const existing = await queryOne<{ id: number; subject_code: string; section: string }>(
      `SELECT id, subject_code, section FROM teaching_classes WHERE id = ?`,
      [classId],
    );
    if (!existing) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    await runInTransaction(async () => {
      await executeSql(`DELETE FROM class_schedules WHERE class_id = ?`, [classId]);
      for (const item of validation.items) {
        await executeSql(
          `INSERT INTO class_schedules (class_id, day_of_week, start_time, end_time, room)
           VALUES (?, ?, ?, ?, ?)`,
          [classId, item.dayOfWeek, item.startTime, item.endTime, item.room],
        );
      }

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'UPDATE_CLASS_SCHEDULES',
        targetType: 'teaching_class',
        targetId: classId,
        details: `Updated ${validation.items.length} schedule slot(s) for ${existing.subject_code} (Sec ${existing.section}).`,
      });
    });

    const updated = (await loadClassSummaries({ classId }))[0] || null;
    res.json({ teachingClass: updated, schedules: updated?.schedules || [] });
  } catch (err) {
    console.error('Replace class schedules error:', err);
    res.status(500).json({ error: 'Failed to save class schedules.' });
  }
}

export async function getAdminClassEnrollments(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const classId = Number(req.params.id);
  if (!Number.isFinite(classId) || classId <= 0) {
    res.status(400).json({ error: 'Invalid class ID.' });
    return;
  }

  try {
    const matches = await loadClassSummaries({ classId });
    const classInfo = matches[0];
    if (!classInfo) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const roster = await loadClassRosterRows(classId);
    res.json({ classInfo, roster });
  } catch (err) {
    console.error('Get admin class enrollments error:', err);
    res.status(500).json({ error: 'Failed to load class enrollments.' });
  }
}

export async function enrollStudentsInClass(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const classId = Number(req.params.id);
  if (!Number.isFinite(classId) || classId <= 0) {
    res.status(400).json({ error: 'Invalid class ID.' });
    return;
  }

  const { studentId, studentIds, section, enrollmentStatus } = req.body as {
    studentId?: number | string;
    studentIds?: Array<number | string>;
    section?: string;
    enrollmentStatus?: EnrollmentStatus;
  };

  const rawIds = Array.isArray(studentIds)
    ? studentIds
    : studentId !== undefined
      ? [studentId]
      : [];
  const uniqueIds = Array.from(
    new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0)),
  );

  if (uniqueIds.length === 0) {
    res.status(400).json({ error: 'At least one valid studentId is required.' });
    return;
  }

  const resolvedStatus: EnrollmentStatus =
    enrollmentStatus && VALID_ENROLLMENT_STATUSES.includes(enrollmentStatus)
      ? enrollmentStatus
      : 'Enrolled';

  try {
    const cls = await queryOne<{ id: number; subject_code: string; section: string }>(
      `SELECT id, subject_code, section FROM teaching_classes WHERE id = ?`,
      [classId],
    );
    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const resolvedSection = (section ?? cls.section).trim().slice(0, 64) || cls.section;

    const stats = await runInTransaction(async () => {
      let addedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      for (const sid of uniqueIds) {
        const studentRow = await queryOne<{ id: number }>(`SELECT id FROM student_profiles WHERE id = ?`, [sid]);
        if (!studentRow) {
          skippedCount += 1;
          continue;
        }

        const existingEnrollment = await queryOne<{ id: number }>(
          `SELECT id FROM class_enrollments WHERE class_id = ? AND student_id = ?`,
          [classId, sid],
        );
        if (existingEnrollment) {
          await executeSql(
            `UPDATE class_enrollments SET section = ?, enrollment_status = ?, enrolled_by = ? WHERE id = ?`,
            [resolvedSection, resolvedStatus, req.user!.id, existingEnrollment.id],
          );
          updatedCount += 1;
        } else {
          await executeSql(
            `INSERT INTO class_enrollments (class_id, student_id, section, enrollment_status, enrolled_by)
             VALUES (?, ?, ?, ?, ?)`,
            [classId, sid, resolvedSection, resolvedStatus, req.user!.id],
          );
          addedCount += 1;
        }
      }

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'ENROLL_CLASS_STUDENTS',
        targetType: 'teaching_class',
        targetId: classId,
        details: `Assigned ${addedCount} new / updated ${updatedCount} student(s) in ${cls.subject_code} (Sec ${resolvedSection}).`,
      });

      return { addedCount, updatedCount, skippedCount };
    });

    const roster = await loadClassRosterRows(classId);
    res.status(201).json({ ...stats, roster });
  } catch (err) {
    console.error('Enroll students in class error:', err);
    res.status(500).json({ error: 'Failed to assign students to class.' });
  }
}

export async function updateClassEnrollment(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const classId = Number(req.params.id);
  const enrollmentId = Number(req.params.enrollmentId);
  if (!Number.isFinite(classId) || !Number.isFinite(enrollmentId)) {
    res.status(400).json({ error: 'Invalid class or enrollment ID.' });
    return;
  }

  const { enrollmentStatus, section } = req.body as {
    enrollmentStatus?: EnrollmentStatus;
    section?: string;
  };

  try {
    const existing = await queryOne<{ id: number; section: string; enrollment_status: string }>(
      `SELECT id, section, enrollment_status FROM class_enrollments WHERE id = ? AND class_id = ?`,
      [enrollmentId, classId],
    );
    if (!existing) {
      res.status(404).json({ error: 'Enrollment record not found in this class.' });
      return;
    }

    const nextStatus =
      enrollmentStatus !== undefined
        ? enrollmentStatus
        : (existing.enrollment_status as EnrollmentStatus);
    if (!VALID_ENROLLMENT_STATUSES.includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid enrollment status.' });
      return;
    }
    const nextSection =
      section !== undefined ? section.trim().slice(0, 64) || existing.section : existing.section;

    await executeSql(
      `UPDATE class_enrollments SET enrollment_status = ?, section = ? WHERE id = ? AND class_id = ?`,
      [nextStatus, nextSection, enrollmentId, classId],
    );

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'UPDATE_CLASS_ENROLLMENT',
      targetType: 'class_enrollment',
      targetId: enrollmentId,
      details: `Updated enrollment #${enrollmentId} in class #${classId}: status=${nextStatus}, section=${nextSection}.`,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Update class enrollment error:', err);
    res.status(500).json({ error: 'Failed to update class enrollment.' });
  }
}

export async function removeClassEnrollment(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privilege required.' });
    return;
  }

  const classId = Number(req.params.id);
  const enrollmentId = Number(req.params.enrollmentId);
  if (!Number.isFinite(classId) || !Number.isFinite(enrollmentId)) {
    res.status(400).json({ error: 'Invalid class or enrollment ID.' });
    return;
  }

  try {
    const result = await executeSql(
      `DELETE FROM class_enrollments WHERE id = ? AND class_id = ?`,
      [enrollmentId, classId],
    );
    if (result.affectedRows === 0) {
      res.status(404).json({ error: 'Enrollment record not found.' });
      return;
    }

    await recordAuditLog({
      actorId: req.user.id,
      actorRole: 'admin',
      action: 'REMOVE_CLASS_ENROLLMENT',
      targetType: 'class_enrollment',
      targetId: enrollmentId,
      details: `Removed student enrollment #${enrollmentId} from class #${classId}.`,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error('Remove class enrollment error:', err);
    res.status(500).json({ error: 'Failed to remove student from class.' });
  }
}
