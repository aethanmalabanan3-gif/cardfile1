import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Clock,
  Edit3,
  Layers,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../utils/api';
import type {
  ClassRosterStudent,
  CourseCode,
  CourseInfo,
  DayOfWeek,
  EnrollmentStatus,
  TeachingClassSummary,
} from '../../types/portal';

interface AdminTeacherOption {
  id: number;
  username: string;
  email: string;
  fullName: string;
  isActive: boolean;
}

interface AdminSemesterOption {
  id: number;
  name: string;
  schoolYear: string;
  isActive: boolean;
}

export interface AdminStudentOption {
  id: number;
  studentNumber: string;
  fullName: string;
  email: string;
  courseCode: CourseCode;
  yearLevel: string;
}

interface ClassManagementSectionProps {
  courses: CourseInfo[];
  students: AdminStudentOption[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface ScheduleDraft {
  dayOfWeek: DayOfWeek;
  startTime: string;
  endTime: string;
  room: string;
}

const DAYS_OF_WEEK: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const YEAR_LEVELS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];

export function ClassManagementSection({
  courses,
  students,
  onNotify,
}: ClassManagementSectionProps) {
  const [classes, setClasses] = useState<TeachingClassSummary[]>([]);
  const [teachers, setTeachers] = useState<AdminTeacherOption[]>([]);
  const [semesters, setSemesters] = useState<AdminSemesterOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [classSearch, setClassSearch] = useState('');
  const [teacherFilter, setTeacherFilter] = useState<string>('all');

  // Create class form
  const [subjectCode, setSubjectCode] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [courseCode, setCourseCode] = useState<CourseCode>(courses[0]?.code || 'BSIS');
  const [yearLevel, setYearLevel] = useState('1st Year');
  const [section, setSection] = useState('');
  const [semesterId, setSemesterId] = useState<string>('');
  const [teacherId, setTeacherId] = useState<string>('');
  const [initialDay, setInitialDay] = useState<DayOfWeek>('Monday');
  const [initialStart, setInitialStart] = useState('08:00');
  const [initialEnd, setInitialEnd] = useState('09:30');
  const [initialRoom, setInitialRoom] = useState('Room 201');
  const [includeInitialSchedule, setIncludeInitialSchedule] = useState(true);
  const [creating, setCreating] = useState(false);

  // Edit class modal
  const [editingClass, setEditingClass] = useState<TeachingClassSummary | null>(null);
  const [editSubjectCode, setEditSubjectCode] = useState('');
  const [editSubjectName, setEditSubjectName] = useState('');
  const [editCourseCode, setEditCourseCode] = useState<CourseCode>('BSIS');
  const [editYearLevel, setEditYearLevel] = useState('1st Year');
  const [editSection, setEditSection] = useState('');
  const [editSemesterId, setEditSemesterId] = useState<string>('');
  const [editTeacherId, setEditTeacherId] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Schedule editor modal
  const [scheduleClass, setScheduleClass] = useState<TeachingClassSummary | null>(null);
  const [scheduleDrafts, setScheduleDrafts] = useState<ScheduleDraft[]>([]);
  const [savingSchedules, setSavingSchedules] = useState(false);

  // Roster / enrollment modal
  const [rosterClass, setRosterClass] = useState<TeachingClassSummary | null>(null);
  const [roster, setRoster] = useState<ClassRosterStudent[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [candidateCourseFilter, setCandidateCourseFilter] = useState<string>('all');
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [enrolling, setEnrolling] = useState(false);

  // Inline delete confirm state
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadClasses = useCallback(async () => {
    try {
      const res = await apiRequest<{
        classes: TeachingClassSummary[];
        teachers: AdminTeacherOption[];
        semesters: AdminSemesterOption[];
      }>('/api/admin/classes');
      setClasses(res.classes || []);
      setTeachers(res.teachers || []);
      setSemesters(res.semesters || []);
      setSemesterId((prev) => {
        if (prev) return prev;
        const active = (res.semesters || []).find((s) => s.isActive) || res.semesters?.[0];
        return active ? String(active.id) : '';
      });
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load classes.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  const handleCreateClass = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiRequest('/api/admin/classes', {
        method: 'POST',
        body: {
          subjectCode,
          subjectName,
          courseCode,
          yearLevel,
          section,
          semesterId: semesterId ? Number(semesterId) : undefined,
          teacherId: teacherId ? Number(teacherId) : null,
          schedules: includeInitialSchedule
            ? [
                {
                  dayOfWeek: initialDay,
                  startTime: initialStart,
                  endTime: initialEnd,
                  room: initialRoom,
                },
              ]
            : [],
        },
      });
      onNotify('success', `Class ${subjectCode.toUpperCase()} (${section}) created.`);
      setSubjectCode('');
      setSubjectName('');
      setSection('');
      await loadClasses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create class.');
    } finally {
      setCreating(false);
    }
  };

  const handleQuickAssignTeacher = async (cls: TeachingClassSummary, nextTeacherIdStr: string) => {
    try {
      await apiRequest(`/api/admin/classes/${cls.id}`, {
        method: 'PATCH',
        body: { teacherId: nextTeacherIdStr ? Number(nextTeacherIdStr) : null },
      });
      const assignedName = nextTeacherIdStr
        ? teachers.find((t) => String(t.id) === nextTeacherIdStr)?.fullName || 'Teacher'
        : 'Unassigned';
      onNotify('success', `${cls.subjectCode} (${cls.section}) assigned to ${assignedName}.`);
      await loadClasses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to reassign teacher.');
    }
  };

  const openEditModal = (cls: TeachingClassSummary) => {
    setEditingClass(cls);
    setEditSubjectCode(cls.subjectCode);
    setEditSubjectName(cls.subjectName);
    setEditCourseCode(cls.courseCode);
    setEditYearLevel(cls.yearLevel);
    setEditSection(cls.section);
    setEditSemesterId(String(cls.semesterId));
    setEditTeacherId(cls.teacherId ? String(cls.teacherId) : '');
  };

  const handleSaveClassEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingClass) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/api/admin/classes/${editingClass.id}`, {
        method: 'PATCH',
        body: {
          subjectCode: editSubjectCode,
          subjectName: editSubjectName,
          courseCode: editCourseCode,
          yearLevel: editYearLevel,
          section: editSection,
          semesterId: editSemesterId ? Number(editSemesterId) : undefined,
          teacherId: editTeacherId ? Number(editTeacherId) : null,
        },
      });
      onNotify('success', `Updated class ${editSubjectCode} (${editSection}).`);
      setEditingClass(null);
      await loadClasses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update class.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteClass = async (classId: number) => {
    try {
      await apiRequest(`/api/admin/classes/${classId}`, { method: 'DELETE' });
      onNotify('info', 'Class deleted.');
      setConfirmDeleteId(null);
      await loadClasses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete class.');
    }
  };

  const openScheduleModal = (cls: TeachingClassSummary) => {
    setScheduleClass(cls);
    setScheduleDrafts(
      cls.schedules.length > 0
        ? cls.schedules.map((s) => ({
            dayOfWeek: s.dayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
            room: s.room,
          }))
        : [{ dayOfWeek: 'Monday', startTime: '08:00', endTime: '09:30', room: 'Room 201' }],
    );
  };

  const handleSaveSchedules = async (e: FormEvent) => {
    e.preventDefault();
    if (!scheduleClass) return;
    setSavingSchedules(true);
    try {
      await apiRequest(`/api/admin/classes/${scheduleClass.id}/schedules`, {
        method: 'PUT',
        body: { schedules: scheduleDrafts },
      });
      onNotify('success', `Updated schedules for ${scheduleClass.subjectCode}.`);
      setScheduleClass(null);
      await loadClasses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update schedules.');
    } finally {
      setSavingSchedules(false);
    }
  };

  const openRosterModal = async (cls: TeachingClassSummary) => {
    setRosterClass(cls);
    setSelectedStudentIds([]);
    setCandidateSearch('');
    setCandidateCourseFilter(cls.courseCode);
    setLoadingRoster(true);
    try {
      const res = await apiRequest<{ roster: ClassRosterStudent[] }>(
        `/api/admin/classes/${cls.id}/enrollments`,
      );
      setRoster(res.roster || []);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load class roster.');
      setRosterClass(null);
    } finally {
      setLoadingRoster(false);
    }
  };

  const handleEnrollSelected = async () => {
    if (!rosterClass || selectedStudentIds.length === 0) return;
    setEnrolling(true);
    try {
      const res = await apiRequest<{
        addedCount: number;
        updatedCount: number;
        roster: ClassRosterStudent[];
      }>(`/api/admin/classes/${rosterClass.id}/enrollments`, {
        method: 'POST',
        body: {
          studentIds: selectedStudentIds,
          section: rosterClass.section,
          enrollmentStatus: 'Enrolled',
        },
      });
      setRoster(res.roster || []);
      setSelectedStudentIds([]);
      onNotify(
        'success',
        `Assigned ${res.addedCount} student(s) to ${rosterClass.subjectCode} (${rosterClass.section}).`,
      );
      await loadClasses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to enroll students.');
    } finally {
      setEnrolling(false);
    }
  };

  const handleUpdateEnrollmentStatus = async (
    enrollmentId: number,
    enrollmentStatus: EnrollmentStatus,
  ) => {
    if (!rosterClass) return;
    try {
      await apiRequest(`/api/admin/classes/${rosterClass.id}/enrollments/${enrollmentId}`, {
        method: 'PATCH',
        body: { enrollmentStatus },
      });
      setRoster((prev) =>
        prev.map((r) => (r.enrollmentId === enrollmentId ? { ...r, enrollmentStatus } : r)),
      );
      onNotify('success', `Enrollment status set to ${enrollmentStatus}.`);
      await loadClasses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update enrollment status.');
    }
  };

  const handleRemoveEnrollment = async (enrollmentId: number) => {
    if (!rosterClass) return;
    try {
      await apiRequest(`/api/admin/classes/${rosterClass.id}/enrollments/${enrollmentId}`, {
        method: 'DELETE',
      });
      setRoster((prev) => prev.filter((r) => r.enrollmentId !== enrollmentId));
      onNotify('info', 'Student removed from class roster.');
      await loadClasses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to remove student.');
    }
  };

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    return classes.filter((c) => {
      if (teacherFilter === 'unassigned' && c.teacherId !== null) return false;
      if (teacherFilter !== 'all' && teacherFilter !== 'unassigned' && String(c.teacherId) !== teacherFilter) {
        return false;
      }
      if (!q) return true;
      return (
        c.subjectCode.toLowerCase().includes(q) ||
        c.subjectName.toLowerCase().includes(q) ||
        c.courseCode.toLowerCase().includes(q) ||
        c.section.toLowerCase().includes(q) ||
        (c.teacherName || '').toLowerCase().includes(q)
      );
    });
  }, [classes, classSearch, teacherFilter]);

  const enrolledStudentIdSet = useMemo(() => new Set(roster.map((r) => r.studentId)), [roster]);

  const availableCandidates = useMemo(() => {
    const q = candidateSearch.trim().toLowerCase();
    return students
      .filter((s) => !enrolledStudentIdSet.has(s.id))
      .filter((s) => candidateCourseFilter === 'all' || s.courseCode === candidateCourseFilter)
      .filter((s) => {
        if (!q) return true;
        return (
          s.studentNumber.toLowerCase().includes(q) ||
          s.fullName.toLowerCase().includes(q) ||
          s.courseCode.toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [students, enrolledStudentIdSet, candidateCourseFilter, candidateSearch]);

  if (loading) {
    return <div className="h-40 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Create Class & Teacher Assignment Form */}
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit">
        <div className="flex items-center gap-2">
          <Plus className="w-4 h-4 text-[#123D7A]" />
          <h2 className="font-display font-semibold text-base text-slate-900">
            Create Class &amp; Assign Teacher
          </h2>
        </div>

        <form onSubmit={handleCreateClass} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Subject Code</label>
              <input
                type="text"
                required
                placeholder="e.g. IS-101"
                value={subjectCode}
                onChange={(e) => setSubjectCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono uppercase focus:outline-none focus:border-[#123D7A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Section</label>
              <input
                type="text"
                required
                placeholder="e.g. BSIS-1A"
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Subject Name</label>
            <input
              type="text"
              required
              placeholder="e.g. Fundamentals of Information Systems"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Course</label>
              <select
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value as CourseCode)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
              >
                {courses.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Year Level</label>
              <select
                value={yearLevel}
                onChange={(e) => setYearLevel(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
              >
                {YEAR_LEVELS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Academic Semester
            </label>
            <select
              value={semesterId}
              onChange={(e) => setSemesterId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
            >
              {semesters.map((sem) => (
                <option key={sem.id} value={String(sem.id)}>
                  {sem.name} · SY {sem.schoolYear}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Assign Teacher (Staff Account)
            </label>
            <select
              value={teacherId}
              onChange={(e) => setTeacherId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#123D7A]"
            >
              <option value="">— Unassigned —</option>
              {teachers.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.fullName} ({t.username})
                </option>
              ))}
            </select>
          </div>

          <div className="pt-1 border-t border-slate-100 space-y-2">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={includeInitialSchedule}
                onChange={(e) => setIncludeInitialSchedule(e.target.checked)}
              />
              <span>Include initial schedule slot</span>
            </label>
            {includeInitialSchedule && (
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={initialDay}
                  onChange={(e) => setInitialDay(e.target.value as DayOfWeek)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                >
                  {DAYS_OF_WEEK.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Room"
                  value={initialRoom}
                  onChange={(e) => setInitialRoom(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="time"
                  value={initialStart}
                  onChange={(e) => setInitialStart(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                />
                <input
                  type="time"
                  value={initialEnd}
                  onChange={(e) => setInitialEnd(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={creating}
            className="w-full py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50"
          >
            {creating ? 'Creating Class…' : 'Create Class'}
          </button>
        </form>
      </div>

      {/* Class Assignments & Teacher Roster Directory */}
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#123D7A]" />
            <h2 className="font-display font-semibold text-base text-slate-900">
              Class &amp; Teacher Assignments ({filteredClasses.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <select
              value={teacherFilter}
              onChange={(e) => setTeacherFilter(e.target.value)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
            >
              <option value="all">All Teachers ({classes.length})</option>
              <option value="unassigned">Unassigned Only</option>
              {teachers.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.fullName}
                </option>
              ))}
            </select>

            <div className="relative flex-1 sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={classSearch}
                onChange={(e) => setClassSearch(e.target.value)}
                placeholder="Search subject or section…"
                className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-[#123D7A]"
              />
            </div>
          </div>
        </div>

        {filteredClasses.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No classes created yet. Use the form on the left to create a class, assign a teacher, add schedules, and enroll students.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left font-medium px-5 py-2.5">Class / Subject</th>
                  <th className="text-left font-medium px-4 py-2.5">Assigned Teacher</th>
                  <th className="text-left font-medium px-4 py-2.5">Schedule</th>
                  <th className="text-center font-medium px-3 py-2.5">Students</th>
                  <th className="text-right font-medium px-5 py-2.5">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredClasses.map((cls) => (
                  <tr key={cls.id}>
                    <td className="px-5 py-3">
                      <div className="font-mono text-xs font-bold text-[#123D7A]">
                        {cls.subjectCode} · {cls.courseCode}
                      </div>
                      <div className="font-medium text-slate-900">{cls.subjectName}</div>
                      <div className="text-xs text-slate-500">
                        {cls.yearLevel} · Sec {cls.section} · {cls.semesterName}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={cls.teacherId ? String(cls.teacherId) : ''}
                        onChange={(e) => void handleQuickAssignTeacher(cls, e.target.value)}
                        aria-label={`Assign teacher for ${cls.subjectCode}`}
                        className="rounded-md border border-slate-200 px-2 py-1 text-xs bg-white max-w-[180px]"
                      >
                        <option value="">Unassigned</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={String(t.id)}>
                            {t.fullName}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {cls.schedules.length === 0 ? (
                        <span className="text-slate-400">No schedule</span>
                      ) : (
                        <div className="space-y-0.5">
                          {cls.schedules.map((sc) => (
                            <div key={sc.id} className="font-mono text-[11px]">
                              {sc.dayOfWeek.slice(0, 3)} {sc.startTime}–{sc.endTime} ({sc.room})
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center font-mono text-xs font-semibold text-slate-900">
                      {cls.enrolledCount}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => void openRosterModal(cls)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-[#123D7A] hover:bg-slate-50 font-medium"
                          title="Assign Students"
                        >
                          <Users className="w-3 h-3" />
                          <span>Roster</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openScheduleModal(cls)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                          title="Edit Schedule"
                        >
                          <Clock className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(cls)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                          title="Edit Class Details"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        {confirmDeleteId === cls.id ? (
                          <button
                            type="button"
                            onClick={() => void handleDeleteClass(cls.id)}
                            className="px-2 py-1 rounded bg-red-600 text-white font-medium hover:bg-red-700"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(cls.id)}
                            className="p-1 text-slate-400 hover:text-red-600"
                            title="Delete Class"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Class Modal */}
      {editingClass && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveClassEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-slate-900">
                Edit Class · {editingClass.subjectCode}
              </h3>
              <button
                type="button"
                onClick={() => setEditingClass(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Subject Code
                </label>
                <input
                  type="text"
                  required
                  value={editSubjectCode}
                  onChange={(e) => setEditSubjectCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Section</label>
                <input
                  type="text"
                  required
                  value={editSection}
                  onChange={(e) => setEditSection(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Subject Name</label>
              <input
                type="text"
                required
                value={editSubjectName}
                onChange={(e) => setEditSubjectName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Course</label>
                <select
                  value={editCourseCode}
                  onChange={(e) => setEditCourseCode(e.target.value as CourseCode)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs bg-white"
                >
                  {courses.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Year Level</label>
                <select
                  value={editYearLevel}
                  onChange={(e) => setEditYearLevel(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs bg-white"
                >
                  {YEAR_LEVELS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
              <select
                value={editSemesterId}
                onChange={(e) => setEditSemesterId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                {semesters.map((sem) => (
                  <option key={sem.id} value={String(sem.id)}>
                    {sem.name} · SY {sem.schoolYear}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Assigned Teacher
              </label>
              <select
                value={editTeacherId}
                onChange={(e) => setEditTeacherId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
              >
                <option value="">— Unassigned —</option>
                {teachers.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.fullName} ({t.username})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingClass(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium disabled:opacity-50"
              >
                {savingEdit ? 'Saving…' : 'Save Class'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Schedule Editor Modal */}
      {scheduleClass && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSchedules}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">
                  Class Schedule · {scheduleClass.subjectCode} ({scheduleClass.section})
                </h3>
                <p className="text-xs text-slate-500">{scheduleClass.subjectName}</p>
              </div>
              <button
                type="button"
                onClick={() => setScheduleClass(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {scheduleDrafts.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-lg">
                  No schedule slots. Click &ldquo;Add Slot&rdquo; below or save empty to clear schedules.
                </div>
              ) : (
                scheduleDrafts.map((slot, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-lg border border-slate-200"
                  >
                    <select
                      value={slot.dayOfWeek}
                      onChange={(e) =>
                        setScheduleDrafts((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, dayOfWeek: e.target.value as DayOfWeek } : item,
                          ),
                        )
                      }
                      className="col-span-3 rounded border border-slate-200 px-2 py-1.5 text-xs bg-white"
                    >
                      {DAYS_OF_WEEK.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <input
                      type="time"
                      required
                      value={slot.startTime}
                      onChange={(e) =>
                        setScheduleDrafts((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, startTime: e.target.value } : item,
                          ),
                        )
                      }
                      className="col-span-3 rounded border border-slate-200 px-2 py-1.5 text-xs font-mono bg-white"
                    />
                    <input
                      type="time"
                      required
                      value={slot.endTime}
                      onChange={(e) =>
                        setScheduleDrafts((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, endTime: e.target.value } : item,
                          ),
                        )
                      }
                      className="col-span-3 rounded border border-slate-200 px-2 py-1.5 text-xs font-mono bg-white"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Room"
                      value={slot.room}
                      onChange={(e) =>
                        setScheduleDrafts((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, room: e.target.value } : item,
                          ),
                        )
                      }
                      className="col-span-2 rounded border border-slate-200 px-2 py-1.5 text-xs bg-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setScheduleDrafts((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="col-span-1 flex justify-center text-slate-400 hover:text-red-600"
                      aria-label="Remove schedule slot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() =>
                  setScheduleDrafts((prev) => [
                    ...prev,
                    { dayOfWeek: 'Wednesday', startTime: '08:00', endTime: '09:30', room: 'Room 201' },
                  ])
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#123D7A] hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Slot</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScheduleClass(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSchedules}
                  className="px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium disabled:opacity-50"
                >
                  {savingSchedules ? 'Saving…' : 'Save Schedule'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Student Enrollment / Class Roster Manager Modal */}
      {rosterClass && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">
                  Class Roster &amp; Student Assignment · {rosterClass.subjectCode} ({rosterClass.section})
                </h3>
                <p className="text-xs text-slate-500">
                  {rosterClass.subjectName} · {rosterClass.courseCode} · Teacher:{' '}
                  {rosterClass.teacherName || 'Unassigned'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRosterClass(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Add / Batch Enroll Students */}
              <div className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-[#123D7A]" />
                    <span>Assign Students to Class</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {selectedStudentIds.length} selected
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2 relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={candidateSearch}
                      onChange={(e) => setCandidateSearch(e.target.value)}
                      placeholder="Search ID or name…"
                      className="w-full rounded-lg border border-slate-200 pl-8 pr-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <select
                    value={candidateCourseFilter}
                    onChange={(e) => setCandidateCourseFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs bg-white"
                  >
                    <option value="all">All Courses</option>
                    {courses.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="border border-slate-200 rounded-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {availableCandidates.length === 0 ? (
                    <div className="p-4 text-xs text-center text-slate-500">
                      No matching unassigned students found.
                    </div>
                  ) : (
                    availableCandidates.map((st) => {
                      const checked = selectedStudentIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className="flex items-center gap-2.5 px-3 py-2 hover:bg-slate-50 cursor-pointer text-xs"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedStudentIds((prev) =>
                                e.target.checked
                                  ? [...prev, st.id]
                                  : prev.filter((id) => id !== st.id),
                              );
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-slate-900 truncate">{st.fullName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {st.studentNumber} · {st.courseCode} · {st.yearLevel}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                <button
                  type="button"
                  disabled={enrolling || selectedStudentIds.length === 0}
                  onClick={() => void handleEnrollSelected()}
                  className="w-full py-2 px-3 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] disabled:opacity-50"
                >
                  {enrolling
                    ? 'Assigning Students…'
                    : `Enroll ${selectedStudentIds.length} Selected Student(s)`}
                </button>
              </div>

              {/* Right: Current Roster */}
              <div className="lg:col-span-7 space-y-3">
                <div className="text-xs font-semibold text-slate-800">
                  Enrolled Roster ({roster.length})
                </div>

                {loadingRoster ? (
                  <div className="h-32 bg-slate-50 rounded-lg animate-pulse" />
                ) : roster.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                    No students enrolled in this class yet. Select students on the left to enroll them.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg overflow-hidden max-h-80 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="text-left font-medium px-3 py-2">Student</th>
                          <th className="text-left font-medium px-3 py-2">Course</th>
                          <th className="text-left font-medium px-3 py-2">Status</th>
                          <th className="text-right font-medium px-3 py-2">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {roster.map((r) => (
                          <tr key={r.enrollmentId}>
                            <td className="px-3 py-2">
                              <div className="font-medium text-slate-900">{r.fullName}</div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {r.studentNumber} · Sec {r.section}
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-700">
                              {r.courseCode} · {r.yearLevel}
                            </td>
                            <td className="px-3 py-2">
                              <select
                                value={r.enrollmentStatus}
                                onChange={(e) =>
                                  void handleUpdateEnrollmentStatus(
                                    r.enrollmentId,
                                    e.target.value as EnrollmentStatus,
                                  )
                                }
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] bg-white"
                              >
                                <option value="Enrolled">Enrolled</option>
                                <option value="Dropped">Dropped</option>
                                <option value="Completed">Completed</option>
                              </select>
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => void handleRemoveEnrollment(r.enrollmentId)}
                                className="text-slate-400 hover:text-red-600 p-1"
                                title="Remove from class"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
