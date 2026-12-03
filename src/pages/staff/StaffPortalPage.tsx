import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Calendar,
  Clock,
  FileCheck,
  Layers,
  RefreshCw,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest, formatPHP } from '../../utils/api';
import type {
  AcademicEvent,
  Announcement,
  ClassRosterStudent,
  ClearanceStatus,
  CourseCode,
  CourseInfo,
  DayOfWeek,
  SemesterConfig,
  StaffPermission,
  StaffScheduleEntry,
  TeachingClassSummary,
} from '../../types/portal';

interface StaffWorkspaceResponse {
  permissions: StaffPermission[];
  assignedClassesCount?: number;
  assignedStudentsCount?: number;
  schedulesCount?: number;
  semester: SemesterConfig;
  courses: CourseInfo[];
  students: Array<{
    id: number;
    studentNumber: string;
    courseCode: CourseCode;
    courseName: string;
    yearLevel: string;
    scholarshipStatus: string;
    fullName: string;
    email: string;
    username: string;
    isActive: boolean;
  }>;
  clearances: Array<{
    id: number;
    studentId: number;
    examPeriod: string;
    status: ClearanceStatus;
    remarks: string;
    studentNumber: string;
    studentName: string;
    courseCode: CourseCode;
  }>;
  events: AcademicEvent[];
  announcements: Announcement[];
}

interface StaffPortalPageProps {
  activeSection: string;
  onSelectSection?: (section: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const ENROLLMENT_BADGE: Record<ClassRosterStudent['enrollmentStatus'], string> = {
  Enrolled: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Completed: 'bg-blue-50 text-[#123D7A] border-blue-200',
  Dropped: 'bg-red-50 text-red-700 border-red-200',
};

export function StaffPortalPage({
  activeSection,
  onSelectSection,
  onNotify,
}: StaffPortalPageProps) {
  const [data, setData] = useState<StaffWorkspaceResponse | null>(null);
  const [assignedClasses, setAssignedClasses] = useState<TeachingClassSummary[]>([]);
  const [teacherStudents, setTeacherStudents] = useState<ClassRosterStudent[]>([]);
  const [teacherSchedules, setTeacherSchedules] = useState<StaffScheduleEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Class Roster detail state
  const [selectedClass, setSelectedClass] = useState<TeachingClassSummary | null>(null);
  const [roster, setRoster] = useState<ClassRosterStudent[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterSearch, setRosterSearch] = useState('');

  // My Classes & My Students & My Schedule filters
  const [classSearch, setClassSearch] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState<string>('all');
  const [scheduleDayFilter, setScheduleDayFilter] = useState<DayOfWeek | 'all'>('all');

  // Student Account creation (only when permitted: students:manage)
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [courseCode, setCourseCode] = useState<CourseCode>('BSIS');
  const [yearLevel, setYearLevel] = useState('1st Year');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      try {
        const [workspaceRes, classesRes, studentsRes, scheduleRes] = await Promise.all([
          apiRequest<StaffWorkspaceResponse>('/api/staff/workspace'),
          apiRequest<{ classes: TeachingClassSummary[] }>('/api/staff/classes'),
          apiRequest<{ classes: TeachingClassSummary[]; students: ClassRosterStudent[] }>(
            '/api/staff/students',
          ),
          apiRequest<{ schedules: StaffScheduleEntry[] }>('/api/staff/schedule'),
        ]);
        setData(workspaceRes);
        setAssignedClasses(classesRes.classes || []);
        setTeacherStudents(studentsRes.students || []);
        setTeacherSchedules(scheduleRes.schedules || []);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to load staff workspace.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    void loadData();
  }, [loadData, activeSection]);

  const openClassRoster = useCallback(
    async (cls: TeachingClassSummary) => {
      setSelectedClass(cls);
      setRosterSearch('');
      setLoadingRoster(true);
      try {
        const res = await apiRequest<{
          classInfo: TeachingClassSummary;
          roster: ClassRosterStudent[];
        }>(`/api/staff/classes/${cls.id}/roster`);
        setSelectedClass(res.classInfo);
        setRoster(res.roster || []);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to load class roster.');
        setSelectedClass(null);
      } finally {
        setLoadingRoster(false);
      }
    },
    [onNotify],
  );

  const handleCreateStudent = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<{ studentProfile?: { studentNumber: string } }>('/api/accounts', {
        method: 'POST',
        body: {
          fullName,
          email,
          username,
          password,
          role: 'student',
          courseCode,
          yearLevel,
        },
      });
      onNotify(
        'success',
        `Student account created (${res.studentProfile?.studentNumber || ''}) with ₱20,000.00 assessment.`,
      );
      setFullName('');
      setEmail('');
      setUsername('');
      setPassword('');
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to create student account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearanceChange = async (id: number, status: ClearanceStatus) => {
    try {
      await apiRequest(`/api/clearance/${id}`, {
        method: 'PATCH',
        body: { status, remarks: `Updated by Staff to ${status}` },
      });
      onNotify('success', `Exam clearance set to ${status}.`);
      await loadData(true);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update exam clearance.');
    }
  };

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return assignedClasses;
    return assignedClasses.filter(
      (c) =>
        c.subjectCode.toLowerCase().includes(q) ||
        c.subjectName.toLowerCase().includes(q) ||
        c.courseCode.toLowerCase().includes(q) ||
        c.section.toLowerCase().includes(q),
    );
  }, [assignedClasses, classSearch]);

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return roster;
    return roster.filter(
      (s) =>
        s.studentNumber.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        s.courseCode.toLowerCase().includes(q) ||
        s.section.toLowerCase().includes(q),
    );
  }, [roster, rosterSearch]);

  const filteredTeacherStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return teacherStudents.filter((s) => {
      if (studentClassFilter !== 'all' && String(s.classId) !== studentClassFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.studentNumber.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        (s.subjectCode || '').toLowerCase().includes(q) ||
        s.section.toLowerCase().includes(q)
      );
    });
  }, [teacherStudents, studentSearch, studentClassFilter]);

  const filteredSchedules = useMemo(() => {
    if (scheduleDayFilter === 'all') return teacherSchedules;
    return teacherSchedules.filter((s) => s.dayOfWeek === scheduleDayFilter);
  }, [teacherSchedules, scheduleDayFilter]);

  if (loading || !data) {
    return <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  const perms = data.permissions;
  const distinctMyStudentCount = new Set(
    teacherStudents.filter((s) => s.enrollmentStatus === 'Enrolled').map((s) => s.studentId),
  ).size;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Staff &amp; Faculty Workspace
          </h1>
          <p className="text-sm text-slate-600">
            {data.semester.name} · SY {data.semester.schoolYear} · Assigned permissions:{' '}
            <span className="font-mono text-xs text-slate-800">
              {perms.length > 0 ? perms.join(', ') : 'Faculty / Teaching Access'}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* SECTION: OVERVIEW */}
      {activeSection === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">My Assigned Classes</div>
              <div className="font-mono text-2xl font-semibold text-[#123D7A] mt-1">
                {assignedClasses.length}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Active teaching assignments
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">My Enrolled Students</div>
              <div className="font-mono text-2xl font-semibold text-slate-900 mt-1">
                {distinctMyStudentCount}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Across your assigned sections
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Weekly Schedule Slots</div>
              <div className="font-mono text-2xl font-semibold text-slate-900 mt-1">
                {teacherSchedules.length}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Assigned class sessions
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs text-slate-500">Current Academic Week</div>
              <div className="font-mono text-2xl font-semibold text-slate-900 mt-1">
                Week {data.semester.currentWeek}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Midterms: {data.semester.midtermStart}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#123D7A]" />
                <h2 className="font-display font-semibold text-base text-slate-900">
                  Assigned Classes Summary
                </h2>
              </div>
              {onSelectSection && (
                <button
                  type="button"
                  onClick={() => onSelectSection('classes')}
                  className="text-xs font-medium text-[#123D7A] hover:underline"
                >
                  Open My Classes →
                </button>
              )}
            </div>
            {assignedClasses.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No classes have been assigned to your teacher account yet. Contact the Institutional Administrator to assign your subjects and sections.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left font-medium px-5 py-2.5">Subject</th>
                      <th className="text-left font-medium px-4 py-2.5">Course &amp; Section</th>
                      <th className="text-left font-medium px-4 py-2.5">Schedule</th>
                      <th className="text-right font-medium px-4 py-2.5">Enrolled</th>
                      <th className="text-right font-medium px-5 py-2.5">Roster</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {assignedClasses.map((cls) => (
                      <tr key={cls.id}>
                        <td className="px-5 py-3">
                          <div className="font-mono text-xs font-semibold text-[#123D7A]">
                            {cls.subjectCode}
                          </div>
                          <div className="font-medium text-slate-900">{cls.subjectName}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          <span className="font-mono font-medium">{cls.courseCode}</span> ·{' '}
                          {cls.yearLevel} · Sec {cls.section}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {cls.schedules.length === 0
                            ? 'Schedule TBA'
                            : cls.schedules
                                .map(
                                  (sc) =>
                                    `${sc.dayOfWeek.slice(0, 3)} ${sc.startTime}–${sc.endTime} (${sc.room})`,
                                )
                                .join(' · ')}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900">
                          {cls.enrolledCount}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectSection?.('classes');
                              void openClassRoster(cls);
                            }}
                            className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-medium text-[#123D7A] hover:bg-slate-50"
                          >
                            View Roster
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
      )}

      {/* SECTION: MY CLASSES (Assigned Classes + Class Student Roster Drilldown) */}
      {activeSection === 'classes' && (
        <div className="space-y-5">
          {selectedClass ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedClass(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to My Classes</span>
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div className="font-mono text-xs font-bold text-[#123D7A]">
                      {selectedClass.subjectCode} · {selectedClass.courseCode}
                    </div>
                    <h2 className="font-display text-lg font-bold text-slate-900 mt-0.5">
                      {selectedClass.subjectName}
                    </h2>
                    <div className="text-xs text-slate-600 mt-1">
                      {selectedClass.courseName} · {selectedClass.yearLevel} · Section{' '}
                      <span className="font-semibold text-slate-800">{selectedClass.section}</span>
                    </div>
                  </div>
                  <div className="text-right text-xs space-y-1">
                    <div className="font-medium text-slate-800">
                      {selectedClass.semesterName} · SY {selectedClass.schoolYear}
                    </div>
                    <div className="text-slate-500">
                      Assigned Teacher:{' '}
                      <span className="font-medium text-slate-800">
                        {selectedClass.teacherName || 'Assigned'}
                      </span>
                    </div>
                    <div className="font-mono font-semibold text-[#123D7A]">
                      {selectedClass.enrolledCount} Enrolled Student
                      {selectedClass.enrolledCount === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>

                {selectedClass.schedules.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {selectedClass.schedules.map((sc) => (
                      <span
                        key={sc.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700"
                      >
                        <Clock className="w-3 h-3 text-[#123D7A]" />
                        <span className="font-medium">{sc.dayOfWeek}</span>
                        <span className="font-mono">
                          {sc.startTime}–{sc.endTime}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span>Room {sc.room}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <h3 className="font-display font-semibold text-sm text-slate-900">
                    Class Student Roster ({filteredRoster.length})
                  </h3>
                  <div className="relative w-full sm:w-72">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={rosterSearch}
                      onChange={(e) => setRosterSearch(e.target.value)}
                      placeholder="Search student number or name…"
                      className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>
                </div>

                {loadingRoster ? (
                  <div className="h-24 bg-slate-50 rounded-lg animate-pulse" />
                ) : filteredRoster.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                    {roster.length === 0
                      ? 'No students are enrolled in this class yet.'
                      : 'No enrolled students match your search filter.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left font-medium px-4 py-2.5">Student Number</th>
                          <th className="text-left font-medium px-4 py-2.5">Student Name</th>
                          <th className="text-left font-medium px-4 py-2.5">Course</th>
                          <th className="text-left font-medium px-4 py-2.5">Year Level</th>
                          <th className="text-left font-medium px-4 py-2.5">Section</th>
                          <th className="text-right font-medium px-4 py-2.5">Enrollment Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredRoster.map((st) => (
                          <tr key={st.enrollmentId}>
                            <td className="px-4 py-3 font-mono text-xs text-slate-900">
                              {st.studentNumber}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-900">{st.fullName}</div>
                              <div className="text-xs text-slate-500">{st.email}</div>
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-700">
                              {st.courseCode}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-700">{st.yearLevel}</td>
                            <td className="px-4 py-3 text-xs text-slate-700">{st.section}</td>
                            <td className="px-4 py-3 text-right">
                              <span
                                className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${ENROLLMENT_BADGE[st.enrollmentStatus]}`}
                              >
                                {st.enrollmentStatus}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#123D7A]" />
                  <h2 className="font-display font-semibold text-base text-slate-900">
                    My Assigned Classes ({assignedClasses.length})
                  </h2>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={classSearch}
                    onChange={(e) => setClassSearch(e.target.value)}
                    placeholder="Filter by subject, course, section…"
                    className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-[#123D7A]"
                  />
                </div>
              </div>

              {filteredClasses.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  {assignedClasses.length === 0
                    ? 'You currently have no assigned classes. Contact your Institutional Administrator to assign subjects and sections to your teacher account.'
                    : 'No assigned classes match your search.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredClasses.map((cls) => (
                    <div
                      key={cls.id}
                      className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-[#123D7A]/40 transition-colors"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-mono text-xs font-bold text-[#123D7A]">
                              {cls.subjectCode}
                            </div>
                            <h3 className="font-display font-semibold text-base text-slate-900">
                              {cls.subjectName}
                            </h3>
                          </div>
                          <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-800 font-mono text-xs font-semibold shrink-0">
                            {cls.enrolledCount} Student{cls.enrolledCount === 1 ? '' : 's'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-slate-600 pt-1">
                          <div>
                            <span className="text-slate-400">Course:</span>{' '}
                            <span className="font-mono font-medium text-slate-800">
                              {cls.courseCode}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Year Level:</span>{' '}
                            <span className="font-medium text-slate-800">{cls.yearLevel}</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Section:</span>{' '}
                            <span className="font-medium text-slate-800">{cls.section}</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Semester:</span>{' '}
                            <span className="font-medium text-slate-800">{cls.semesterName}</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Academic Year:</span>{' '}
                            <span className="font-mono text-slate-800">{cls.schoolYear}</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Teacher:</span>{' '}
                            <span className="font-medium text-slate-800">
                              {cls.teacherName || 'Assigned'}
                            </span>
                          </div>
                        </div>

                        {cls.schedules.length > 0 && (
                          <div className="pt-1 flex flex-wrap gap-1.5">
                            {cls.schedules.map((sc) => (
                              <span
                                key={sc.id}
                                className="inline-block px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700"
                              >
                                {sc.dayOfWeek.slice(0, 3)} {sc.startTime}–{sc.endTime} · {sc.room}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex justify-end">
                        <button
                          type="button"
                          onClick={() => void openClassRoster(cls)}
                          className="px-3.5 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] transition-colors"
                        >
                          Open Student Roster
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SECTION: MY STUDENTS (Strictly scoped to students enrolled in teacher's assigned classes) */}
      {activeSection === 'students' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#123D7A]" />
              <div>
                <h2 className="font-display font-semibold text-base text-slate-900">
                  My Students ({filteredTeacherStudents.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Students enrolled in classes assigned to your teaching account
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <select
                value={studentClassFilter}
                onChange={(e) => setStudentClassFilter(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
              >
                <option value="all">All Assigned Classes ({assignedClasses.length})</option>
                {assignedClasses.map((cls) => (
                  <option key={cls.id} value={String(cls.id)}>
                    {cls.subjectCode} · {cls.courseCode} Sec {cls.section}
                  </option>
                ))}
              </select>

              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search student ID or name…"
                  className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-[#123D7A]"
                />
              </div>
            </div>
          </div>

          {filteredTeacherStudents.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {teacherStudents.length === 0
                ? 'No students are enrolled in your assigned classes yet.'
                : 'No students match your selected class or search filter.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">Student Number</th>
                    <th className="text-left font-medium px-4 py-2.5">Student Name</th>
                    <th className="text-left font-medium px-4 py-2.5">Assigned Class</th>
                    <th className="text-left font-medium px-4 py-2.5">Course</th>
                    <th className="text-left font-medium px-4 py-2.5">Year Level</th>
                    <th className="text-left font-medium px-4 py-2.5">Section</th>
                    <th className="text-right font-medium px-5 py-2.5">Enrollment Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTeacherStudents.map((s) => (
                    <tr key={s.enrollmentId}>
                      <td className="px-5 py-3 font-mono text-xs text-slate-900">
                        {s.studentNumber}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{s.fullName}</div>
                        <div className="text-xs text-slate-500">{s.email}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-mono font-semibold text-[#123D7A]">
                          {s.subjectCode}
                        </div>
                        <div className="text-slate-600">{s.subjectName}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {s.courseCode}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{s.yearLevel}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{s.section}</td>
                      <td className="px-5 py-3 text-right">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-medium ${ENROLLMENT_BADGE[s.enrollmentStatus]}`}
                        >
                          {s.enrollmentStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION: MY SCHEDULE */}
      {activeSection === 'schedule' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#123D7A]" />
              <div>
                <h2 className="font-display font-semibold text-base text-slate-900">
                  My Teaching Schedule ({filteredSchedules.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Weekly schedule for your assigned classes
                </p>
              </div>
            </div>

            <select
              value={scheduleDayFilter}
              onChange={(e) => setScheduleDayFilter(e.target.value as DayOfWeek | 'all')}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-white focus:outline-none focus:border-[#123D7A]"
            >
              <option value="all">All Teaching Days</option>
              <option value="Monday">Monday</option>
              <option value="Tuesday">Tuesday</option>
              <option value="Wednesday">Wednesday</option>
              <option value="Thursday">Thursday</option>
              <option value="Friday">Friday</option>
              <option value="Saturday">Saturday</option>
            </select>
          </div>

          {filteredSchedules.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {teacherSchedules.length === 0
                ? 'No teaching schedule has been assigned to your classes yet.'
                : `No classes scheduled on ${scheduleDayFilter}.`}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">Subject Code</th>
                    <th className="text-left font-medium px-4 py-2.5">Subject Name</th>
                    <th className="text-left font-medium px-4 py-2.5">Assigned Class</th>
                    <th className="text-left font-medium px-4 py-2.5">Day</th>
                    <th className="text-left font-medium px-4 py-2.5">Start Time</th>
                    <th className="text-left font-medium px-4 py-2.5">End Time</th>
                    <th className="text-left font-medium px-4 py-2.5">Room</th>
                    <th className="text-right font-medium px-5 py-2.5">Academic Semester</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSchedules.map((sc) => (
                    <tr key={sc.id}>
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-[#123D7A]">
                        {sc.subjectCode}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">{sc.subjectName}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <span className="font-mono">{sc.courseCode}</span> · {sc.yearLevel} · Sec{' '}
                        {sc.section}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800">
                        {sc.dayOfWeek}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{sc.startTime}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{sc.endTime}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{sc.room}</td>
                      <td className="px-5 py-3 text-right text-xs text-slate-600">
                        {sc.semesterName} · {sc.schoolYear}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION: STUDENT ACCOUNTS (Permission-gated: students:manage) */}
      {activeSection === 'accounts' && (
        !perms.includes('students:manage') ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
            Student Account creation requires the <span className="font-mono">students:manage</span>{' '}
            permission assigned by an Administrator.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#123D7A]" />
                <h2 className="font-display font-semibold text-base text-slate-900">
                  Enroll New Student
                </h2>
              </div>
              <p className="text-xs text-slate-500">
                Automatically creates Student ID, Non-Scholar classification, and {formatPHP(20000)} tuition assessment.
              </p>
              <form onSubmit={handleCreateStudent} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Course</label>
                    <select
                      value={courseCode}
                      onChange={(e) => setCourseCode(e.target.value as CourseCode)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#123D7A]"
                    >
                      {data.courses.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} – {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Year Level</label>
                    <select
                      value={yearLevel}
                      onChange={(e) => setYearLevel(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#123D7A]"
                    >
                      <option value="1st Year">1st Year</option>
                      <option value="2nd Year">2nd Year</option>
                      <option value="3rd Year">3rd Year</option>
                      <option value="4th Year">4th Year</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Initial Password (min 8 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50"
                >
                  {submitting ? 'Creating Student…' : 'Create Student Account'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <Users className="w-4 h-4 text-[#123D7A]" />
                <h2 className="font-display font-semibold text-base text-slate-900">
                  Institutional Student Accounts ({data.students.length})
                </h2>
              </div>
              {data.students.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No student accounts created yet.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="text-left font-medium px-5 py-2.5">Student ID</th>
                        <th className="text-left font-medium px-4 py-2.5">Name</th>
                        <th className="text-left font-medium px-4 py-2.5">Course</th>
                        <th className="text-right font-medium px-5 py-2.5">Scholarship</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.students.slice(0, 100).map((s) => (
                        <tr key={s.id}>
                          <td className="px-5 py-3 font-mono text-xs text-slate-900">
                            {s.studentNumber}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900">{s.fullName}</div>
                            <div className="text-xs text-slate-500">{s.email}</div>
                          </td>
                          <td className="px-4 py-3 text-xs font-mono text-slate-700">
                            {s.courseCode} · {s.yearLevel}
                          </td>
                          <td className="px-5 py-3 text-right text-xs text-slate-600">
                            {s.scholarshipStatus}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* SECTION: EXAM CLEARANCES (Permission-gated: clearance:manage) */}
      {activeSection === 'clearance' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <FileCheck className="w-4 h-4 text-[#123D7A]" />
            <h2 className="font-display font-semibold text-base text-slate-900">
              Examination Clearances
            </h2>
          </div>
          {data.clearances.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No student clearance records available.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">Student</th>
                    <th className="text-left font-medium px-4 py-2.5">Period</th>
                    <th className="text-left font-medium px-4 py-2.5">Remarks</th>
                    <th className="text-right font-medium px-5 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.clearances.slice(0, 150).map((c) => (
                    <tr key={c.id}>
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{c.studentName}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {c.studentNumber} · {c.courseCode}
                        </div>
                      </td>
                      <td className="px-4 py-3">{c.examPeriod}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{c.remarks}</td>
                      <td className="px-5 py-3 text-right">
                        <select
                          value={c.status}
                          onChange={(e) => handleClearanceChange(c.id, e.target.value as ClearanceStatus)}
                          className="rounded border border-slate-200 px-2.5 py-1 text-xs bg-white"
                        >
                          <option value="Cleared">Cleared</option>
                          <option value="Pending">Pending</option>
                          <option value="Hold">Hold</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION: CALENDAR & NOTICES */}
      {activeSection === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Academic Calendar
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {data.events.map((ev) => (
                <div key={ev.id} className="py-2.5">
                  <div className="flex justify-between text-sm font-medium">
                    <span>{ev.title}</span>
                    <span className="font-mono text-xs text-slate-500">{ev.eventDate}</span>
                  </div>
                  <div className="text-xs text-slate-500">{ev.description}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Staff &amp; Institutional Announcements
            </h2>
            {data.announcements.length === 0 ? (
              <p className="text-sm text-slate-500">No announcements published yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.announcements.map((a) => (
                  <div key={a.id} className="py-2.5 space-y-1">
                    <div className="flex justify-between text-sm font-semibold">
                      <span>{a.title}</span>
                      <span className="font-mono text-xs text-slate-400">
                        {a.publishedAt.slice(0, 10)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{a.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
