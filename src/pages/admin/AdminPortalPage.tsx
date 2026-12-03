import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Bot,
  Calendar,
  ClipboardList,
  GraduationCap,
  KeyRound,
  Megaphone,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest, formatPHP } from '../../utils/api';
import { StudentCsvPanel } from '../../components/admin/StudentCsvPanel';
import { ClassManagementSection } from '../../components/admin/ClassManagementSection';
import {
  ScholarshipManagementSection,
  type ScholarshipStudentRow,
} from '../../components/scholarships/ScholarshipManagementSection';
import type {
  AcademicEvent,
  Announcement,
  AuditLogEntry,
  CourseCode,
  CourseInfo,
  FinanceSummary,
  KnowledgeDocument,
  ScholarshipBadgeLabel,
  ScholarshipHistoryEntry,
  ScholarshipStatus,
  ScholarshipType,
  SemesterConfig,
  StaffPermission,
  UserAccount,
  UserRole,
} from '../../types/portal';

interface AdminDashboardResponse {
  users: UserAccount[];
  courses: CourseInfo[];
  semester: SemesterConfig;
  financeSummary: FinanceSummary;
  students: Array<{
    id: number;
    userId: number;
    studentNumber: string;
    courseCode: CourseCode;
    courseName: string;
    yearLevel: string;
    scholarshipType: ScholarshipType;
    scholarshipBadge: ScholarshipBadgeLabel;
    scholarshipStatus: ScholarshipStatus;
    scholarshipDiscountPct: number;
    scholarshipEffectiveDate?: string | null;
    scholarshipRemarks?: string;
    isExempt: boolean;
    fullName: string;
    email: string;
    username: string;
    isActive: boolean;
    grossAssessment: number;
    scholarshipDiscount: number;
    netTuition: number;
    totalPaid: number;
    remainingBalance: number;
    overpaymentCredit: number;
    gwa?: number | null;
    incomeBracket?: string;
    dsaScholarshipStatus?: string;
    importedTuitionBalance?: number | null;
  }>;
  events: AcademicEvent[];
  announcements: Announcement[];
  auditLogs: AuditLogEntry[];
  knowledgeDocs: KnowledgeDocument[];
  scholarshipHistory: ScholarshipHistoryEntry[];
}

interface AdminPortalPageProps {
  activeSection: string;
  draftAnnouncementText: string | null;
  onConsumeAnnouncementDraft: () => void;
  onOpenAssist: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const ALL_STAFF_PERMISSIONS: Array<{ id: StaffPermission; label: string }> = [
  { id: 'students:manage', label: 'Create & Manage Student Accounts' },
  { id: 'clearance:manage', label: 'Update Examination Clearances' },
  { id: 'calendar:view', label: 'View Academic Calendar' },
  { id: 'announcements:view', label: 'View Institutional Announcements' },
];

const FINANCE_PERMISSIONS: Array<{ id: StaffPermission; label: string }> = [
  { id: 'scholarships:manage', label: 'Assign & Manage Student Scholarships' },
];

export function AdminPortalPage({
  activeSection,
  draftAnnouncementText,
  onConsumeAnnouncementDraft,
  onOpenAssist,
  onNotify,
}: AdminPortalPageProps) {
  const [data, setData] = useState<AdminDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [userPage, setUserPage] = useState(1);
  const USER_PAGE_SIZE = 50;

  // Create account form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('staff');
  const [newPermissions, setNewPermissions] = useState<StaffPermission[]>(['students:manage', 'calendar:view']);
  const [newCourse, setNewCourse] = useState<CourseCode>('BSIS');
  const [newYearLevel, setNewYearLevel] = useState('1st Year');
  const [creatingAccount, setCreatingAccount] = useState(false);

  // Edit / Password reset modals
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('staff');
  const [editPerms, setEditPerms] = useState<StaffPermission[]>([]);

  const [resetUser, setResetUser] = useState<UserAccount | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  // Semester form
  const [semName, setSemName] = useState('');
  const [semYear, setSemYear] = useState('');
  const [semWeek, setSemWeek] = useState('1');
  const [midStart, setMidStart] = useState('');
  const [midEnd, setMidEnd] = useState('');
  const [finStart, setFinStart] = useState('');
  const [finEnd, setFinEnd] = useState('');

  // Event form
  const [evTitle, setEvTitle] = useState('');
  const [evCategory, setEvCategory] = useState<AcademicEvent['category']>('Institutional');
  const [evDate, setEvDate] = useState('2026-10-15');
  const [evDesc, setEvDesc] = useState('');

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annCategory, setAnnCategory] = useState<Announcement['category']>('Academic');
  const [annAudience, setAnnAudience] = useState<Announcement['audience']>('all');
  const [annContent, setAnnContent] = useState('');

  // Knowledge Base form
  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState<KnowledgeDocument['category']>('Tuition Policy');
  const [kbDate, setKbDate] = useState(new Date().toISOString().slice(0, 10));
  const [kbContent, setKbContent] = useState('');

  const loadData = useCallback(async () => {
    try {
      const res = await apiRequest<AdminDashboardResponse>('/api/admin/dashboard');
      setData(res);
      setSemName(res.semester.name);
      setSemYear(res.semester.schoolYear);
      setSemWeek(String(res.semester.currentWeek));
      setMidStart(res.semester.midtermStart);
      setMidEnd(res.semester.midtermEnd);
      setFinStart(res.semester.finalsStart);
      setFinEnd(res.semester.finalsEnd);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load admin dashboard.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (draftAnnouncementText) {
      setAnnContent(draftAnnouncementText);
      if (!annTitle) setAnnTitle('Official Institutional Notice');
      onConsumeAnnouncementDraft();
      onNotify('info', 'AI announcement draft loaded into the Announcement Editor for your review.');
    }
  }, [draftAnnouncementText, annTitle, onConsumeAnnouncementDraft, onNotify]);

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    setCreatingAccount(true);
    try {
      await apiRequest('/api/accounts', {
        method: 'POST',
        body: {
          fullName: newName,
          email: newEmail,
          username: newUsername,
          password: newPassword,
          role: newRole,
          permissions:
            newRole === 'staff' || newRole === 'finance' ? newPermissions : [],
          courseCode: newRole === 'student' ? newCourse : undefined,
          yearLevel: newRole === 'student' ? newYearLevel : undefined,
        },
      });
      onNotify('success', `Created ${newRole} account for ${newName}.`);
      setNewName('');
      setNewEmail('');
      setNewUsername('');
      setNewPassword('');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Account creation failed.');
    } finally {
      setCreatingAccount(false);
    }
  };

  const handleToggleActive = async (u: UserAccount) => {
    try {
      await apiRequest(`/api/admin/accounts/${u.id}`, {
        method: 'PATCH',
        body: { isActive: !u.isActive },
      });
      onNotify('success', `${u.username} ${u.isActive ? 'deactivated' : 'activated'}.`);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const openEditModal = (u: UserAccount) => {
    setEditingUser(u);
    setEditName(u.fullName);
    setEditEmail(u.email);
    setEditUsername(u.username);
    setEditRole(u.role);
    setEditPerms(u.permissions);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    try {
      await apiRequest(`/api/admin/accounts/${editingUser.id}`, {
        method: 'PATCH',
        body: {
          fullName: editName,
          email: editEmail,
          username: editUsername,
          role: editRole,
          permissions:
            editRole === 'staff' || editRole === 'finance' ? editPerms : [],
        },
      });
      onNotify('success', `Updated account ${editUsername}.`);
      setEditingUser(null);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update account.');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    try {
      await apiRequest(`/api/admin/accounts/${resetUser.id}/reset-password`, {
        method: 'POST',
        body: { newPassword: resetPasswordVal },
      });
      onNotify('success', `Password reset for ${resetUser.username}.`);
      setResetUser(null);
      setResetPasswordVal('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to reset password.');
    }
  };

  const handleUpdateSemester = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/semester', {
        method: 'PUT',
        body: {
          name: semName,
          schoolYear: semYear,
          currentWeek: Number(semWeek),
          midtermStart: midStart,
          midtermEnd: midEnd,
          finalsStart: finStart,
          finalsEnd: finEnd,
        },
      });
      onNotify('success', 'Semester and exam schedule updated.');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update semester.');
    }
  };

  const handleAddEvent = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/events', {
        method: 'POST',
        body: { title: evTitle, category: evCategory, eventDate: evDate, description: evDesc },
      });
      onNotify('success', 'Academic calendar event added.');
      setEvTitle('');
      setEvDesc('');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to add event.');
    }
  };

  const handleDeleteEvent = async (id: number) => {
    try {
      await apiRequest(`/api/admin/events/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete event.');
    }
  };

  const handlePublishAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/announcements', {
        method: 'POST',
        body: {
          title: annTitle,
          category: annCategory,
          audience: annAudience,
          content: annContent,
        },
      });
      onNotify('success', 'Institutional announcement published.');
      setAnnTitle('');
      setAnnContent('');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to publish announcement.');
    }
  };

  const handleDeleteAnnouncement = async (id: number) => {
    try {
      await apiRequest(`/api/admin/announcements/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete announcement.');
    }
  };

  const handleAddKbDoc = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/knowledge', {
        method: 'POST',
        body: { title: kbTitle, category: kbCategory, docDate: kbDate, content: kbContent },
      });
      onNotify('success', 'Official document added to CARDMRI Knowledge Base.');
      setKbTitle('');
      setKbContent('');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to upload knowledge document.');
    }
  };

  const handleDeleteKbDoc = async (id: number) => {
    try {
      await apiRequest(`/api/admin/knowledge/${id}`, { method: 'DELETE' });
      onNotify('info', 'Knowledge base document removed.');
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete document.');
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const {
    users,
    courses,
    semester,
    financeSummary,
    students,
    events,
    announcements,
    auditLogs,
    knowledgeDocs,
    scholarshipHistory,
  } = data;
  const countByRole = (r: UserRole) => users.filter((u) => u.role === r).length;
  const scholarshipRows: ScholarshipStudentRow[] = students.map((s) => ({
    id: s.id,
    studentNumber: s.studentNumber,
    fullName: s.fullName,
    courseCode: s.courseCode,
    yearLevel: s.yearLevel,
    scholarshipType: s.scholarshipType,
    scholarshipBadge: s.scholarshipBadge,
    scholarshipDiscountPct: s.scholarshipDiscountPct,
    scholarshipEffectiveDate: s.scholarshipEffectiveDate,
    scholarshipRemarks: s.scholarshipRemarks,
    isExempt: s.isExempt,
    grossAssessment: s.grossAssessment,
    scholarshipDiscount: s.scholarshipDiscount,
    netTuition: s.netTuition,
    totalPaid: s.totalPaid,
    remainingBalance: s.remainingBalance,
    overpaymentCredit: s.overpaymentCredit,
    gwa: s.gwa ?? null,
    incomeBracket: s.incomeBracket || '',
    dsaScholarshipStatus: s.dsaScholarshipStatus || '',
  }));
  const userTotalPages = Math.max(1, Math.ceil(users.length / USER_PAGE_SIZE));
  const safeUserPage = Math.min(userPage, userTotalPages);
  const pagedUsers = users.slice(
    (safeUserPage - 1) * USER_PAGE_SIZE,
    safeUserPage * USER_PAGE_SIZE,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Institutional Administration
          </h1>
          <p className="text-sm text-slate-600">
            {semester.name} · SY {semester.schoolYear} · Week {semester.currentWeek}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAssist}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] transition-colors whitespace-nowrap"
        >
          <Bot className="w-4 h-4" />
          <span>Open CARDMRI Assist</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Registered Accounts</div>
          <div className="font-mono text-xl font-semibold text-slate-900 mt-1 tabular-nums">
            {users.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 font-mono">
            Admin {countByRole('admin')} · Staff {countByRole('staff')} · Finance {countByRole('finance')} · Student {countByRole('student')}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Official Courses</div>
          <div className="font-mono text-xl font-semibold text-[#123D7A] mt-1 tabular-nums">
            {courses.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {students.length} active student profiles
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Verified Tuition Collected</div>
          <div className="font-mono text-xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {formatPHP(financeSummary.totalVerifiedCollected)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Pending queue: {financeSummary.pendingPaymentsCount}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">AI Knowledge Base</div>
          <div className="font-mono text-xl font-semibold text-slate-900 mt-1 tabular-nums">
            {knowledgeDocs.length} docs
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {financeSummary.pendingPromissoryCount} pending promissory notes
          </div>
        </div>
      </div>

      {/* SECTION: OVERVIEW */}
      {activeSection === 'overview' && (
        <div className="space-y-6">
          <StudentCsvPanel
            students={students}
            onImported={loadData}
            onNotify={onNotify}
          />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display font-semibold text-base text-slate-900">
                Enrollment &amp; Collection by Official Course
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">Code</th>
                    <th className="text-left font-medium px-4 py-2.5">Program</th>
                    <th className="text-right font-medium px-4 py-2.5">Students</th>
                    <th className="text-right font-medium px-5 py-2.5">Collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {financeSummary.collectionsByCourse.map((row) => {
                    const courseMeta = courses.find((c) => c.code === row.courseCode);
                    return (
                      <tr key={row.courseCode}>
                        <td className="px-5 py-3 font-mono font-medium text-slate-900">
                          {row.courseCode}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{courseMeta?.name || row.courseCode}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{row.students}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-emerald-700">
                          {formatPHP(row.collected)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Recent Audit Activity
            </h2>
            <div className="divide-y divide-slate-100">
              {auditLogs.slice(0, 7).map((log) => (
                <div key={log.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-slate-900">{log.action}</span>
                    <span className="font-mono text-slate-400">{log.createdAt.slice(0, 16)}</span>
                  </div>
                  <div className="text-xs text-slate-600">{log.details}</div>
                </div>
              ))}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* SECTION: USERS & PERMISSIONS */}
      {activeSection === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Create Official Account
              </h2>
            </div>

            <form onSubmit={handleCreateAccount} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#123D7A]"
                >
                  <option value="staff">Staff</option>
                  <option value="finance">Finance Officer</option>
                  <option value="student">Student</option>
                  <option value="admin">Administrator</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="user@cmdi.edu.ph"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                />
              </div>

              {newRole === 'staff' && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-xs font-medium text-slate-700">Staff Permissions</div>
                  {ALL_STAFF_PERMISSIONS.map((perm) => (
                    <label key={perm.id} className="flex items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={newPermissions.includes(perm.id)}
                        onChange={(e) => {
                          setNewPermissions((prev) =>
                            e.target.checked
                              ? [...prev, perm.id]
                              : prev.filter((p) => p !== perm.id),
                          );
                        }}
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
              )}

              {newRole === 'finance' && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-xs font-medium text-slate-700">Finance Special Permissions</div>
                  {FINANCE_PERMISSIONS.map((perm) => (
                    <label key={perm.id} className="flex items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={newPermissions.includes(perm.id)}
                        onChange={(e) => {
                          setNewPermissions((prev) =>
                            e.target.checked
                              ? [...prev, perm.id]
                              : prev.filter((p) => p !== perm.id),
                          );
                        }}
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
              )}

              {newRole === 'student' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Course</label>
                    <select
                      value={newCourse}
                      onChange={(e) => setNewCourse(e.target.value as CourseCode)}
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
                    <label className="block text-xs font-medium text-slate-700 mb-1">Year</label>
                    <select
                      value={newYearLevel}
                      onChange={(e) => setNewYearLevel(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs bg-white"
                    >
                      <option value="1st Year">1st Year</option>
                      <option value="2nd Year">2nd Year</option>
                      <option value="3rd Year">3rd Year</option>
                      <option value="4th Year">4th Year</option>
                    </select>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={creatingAccount}
                className="w-full py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50"
              >
                {creatingAccount ? 'Creating Account…' : 'Create Account'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                User Directory ({users.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">User</th>
                    <th className="text-left font-medium px-4 py-2.5">Role &amp; Permissions</th>
                    <th className="text-left font-medium px-4 py-2.5">Status</th>
                    <th className="text-right font-medium px-5 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{u.fullName}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {u.username} · {u.email}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold uppercase text-[#123D7A]">{u.role}</div>
                        {(u.role === 'staff' || u.role === 'finance') && (
                          <div className="text-slate-500 mt-0.5">
                            {u.permissions.length > 0
                              ? u.permissions.join(', ')
                              : u.role === 'staff'
                                ? 'No modules'
                                : 'Standard treasury access'}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">
                        <span className={u.isActive ? 'text-emerald-700' : 'text-red-700'}>
                          {u.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="text-[#123D7A] hover:underline font-medium"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setResetUser(u)}
                            className="text-slate-600 hover:text-slate-900"
                            title="Reset password"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className="text-slate-600 hover:text-slate-900 font-medium"
                          >
                            {u.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {userTotalPages > 1 && (
                <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
                  <div className="font-mono">
                    Showing {((safeUserPage - 1) * USER_PAGE_SIZE + 1).toLocaleString()}–
                    {Math.min(safeUserPage * USER_PAGE_SIZE, users.length).toLocaleString()} of{' '}
                    {users.length.toLocaleString()} accounts
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safeUserPage <= 1}
                      onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50"
                    >
                      Previous
                    </button>
                    <span className="font-mono">
                      Page {safeUserPage} / {userTotalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeUserPage >= userTotalPages}
                      onClick={() => setUserPage((p) => Math.min(userTotalPages, p + 1))}
                      className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Edit Modal */}
          {editingUser && (
            <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
              <form
                onSubmit={handleSaveEdit}
                className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
              >
                <h3 className="font-display font-bold text-lg text-slate-900">
                  Edit Account · {editingUser.username}
                </h3>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                    <input
                      type="email"
                      required
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                    <input
                      type="text"
                      required
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white"
                  >
                    <option value="admin">Administrator</option>
                    <option value="finance">Finance Officer</option>
                    <option value="staff">Staff</option>
                    <option value="student">Student</option>
                  </select>
                </div>
                {editRole === 'staff' && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-slate-700">Staff Permissions</div>
                    {ALL_STAFF_PERMISSIONS.map((perm) => (
                      <label key={perm.id} className="flex items-center gap-2 text-xs text-slate-600">
                        <input
                          type="checkbox"
                          checked={editPerms.includes(perm.id)}
                          onChange={(e) => {
                            setEditPerms((prev) =>
                              e.target.checked
                                ? [...prev, perm.id]
                                : prev.filter((p) => p !== perm.id),
                            );
                          }}
                        />
                        <span>{perm.label}</span>
                      </label>
                    ))}
                  </div>
                )}
                {editRole === 'finance' && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-slate-700">Finance Special Permissions</div>
                    {FINANCE_PERMISSIONS.map((perm) => (
                      <label key={perm.id} className="flex items-center gap-2 text-xs text-slate-600">
                        <input
                          type="checkbox"
                          checked={editPerms.includes(perm.id)}
                          onChange={(e) => {
                            setEditPerms((prev) =>
                              e.target.checked
                                ? [...prev, perm.id]
                                : prev.filter((p) => p !== perm.id),
                            );
                          }}
                        />
                        <span>{perm.label}</span>
                      </label>
                    ))}
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Reset Password Modal */}
          {resetUser && (
            <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
              <form
                onSubmit={handleResetPassword}
                className="bg-white border border-slate-200 rounded-xl max-w-sm w-full p-6 space-y-4"
              >
                <h3 className="font-display font-bold text-base text-slate-900">
                  Reset Password · {resetUser.username}
                </h3>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    New Password (min 8 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={resetPasswordVal}
                    onChange={(e) => setResetPasswordVal(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setResetUser(null)}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium"
                  >
                    Update Password
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* SECTION: CLASSES & TEACHER ASSIGNMENTS */}
      {activeSection === 'classes' && (
        <ClassManagementSection
          courses={courses}
          students={students.map((s) => ({
            id: s.id,
            studentNumber: s.studentNumber,
            fullName: s.fullName,
            email: s.email,
            courseCode: s.courseCode,
            yearLevel: s.yearLevel,
          }))}
          onNotify={onNotify}
        />
      )}

      {/* SECTION: COURSES & SCHOLARSHIPS */}
      {activeSection === 'scholarships' && (
        <div className="space-y-6">
          <StudentCsvPanel
            students={students}
            onImported={loadData}
            onNotify={onNotify}
          />

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Six Official Degree Programs
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {courses.map((c) => (
                <div key={c.code} className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-[#123D7A]">{c.code}</span>
                    <span className="font-mono text-xs text-slate-700">
                      {formatPHP(c.baseTuition)}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-slate-900">{c.name}</div>
                  <div className="text-xs text-slate-500">{c.department}</div>
                </div>
              ))}
            </div>
          </div>

          <ScholarshipManagementSection
            students={scholarshipRows}
            history={scholarshipHistory}
            courses={courses.map((c) => c.code)}
            canManage={true}
            onAssigned={loadData}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* SECTION: SEMESTER & ANNOUNCEMENTS */}
      {activeSection === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-6">
            <form
              onSubmit={handleUpdateSemester}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#123D7A]" />
                <h2 className="font-display font-semibold text-base text-slate-900">
                  Semester &amp; Exam Configuration
                </h2>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Semester</label>
                  <input
                    type="text"
                    value={semName}
                    onChange={(e) => setSemName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Week #</label>
                  <input
                    type="number"
                    min={1}
                    value={semWeek}
                    onChange={(e) => setSemWeek(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">School Year</label>
                <input
                  type="text"
                  value={semYear}
                  onChange={(e) => setSemYear(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Midterm Start
                  </label>
                  <input
                    type="date"
                    value={midStart}
                    onChange={(e) => setMidStart(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Midterm End
                  </label>
                  <input
                    type="date"
                    value={midEnd}
                    onChange={(e) => setMidEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Finals Start
                  </label>
                  <input
                    type="date"
                    value={finStart}
                    onChange={(e) => setFinStart(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Finals End
                  </label>
                  <input
                    type="date"
                    value={finEnd}
                    onChange={(e) => setFinEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91]"
              >
                Save Semester Config
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h2 className="font-display font-semibold text-base text-slate-900">
                Academic Events
              </h2>
              <form onSubmit={handleAddEvent} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Event title"
                    value={evTitle}
                    onChange={(e) => setEvTitle(e.target.value)}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                  <input
                    type="date"
                    required
                    value={evDate}
                    onChange={(e) => setEvDate(e.target.value)}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <select
                    value={evCategory}
                    onChange={(e) => setEvCategory(e.target.value as AcademicEvent['category'])}
                    className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs bg-white"
                  >
                    <option value="Institutional">Institutional</option>
                    <option value="Examination">Examination</option>
                    <option value="Deadline">Deadline</option>
                    <option value="Holiday">Holiday</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Short description"
                    value={evDesc}
                    onChange={(e) => setEvDesc(e.target.value)}
                    className="col-span-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50"
                >
                  Add Calendar Event
                </button>
              </form>

              <div className="divide-y divide-slate-100">
                {events.map((ev) => (
                  <div key={ev.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-medium text-slate-900">{ev.title}</span>
                      <span className="font-mono text-slate-500 ml-2">{ev.eventDate}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteEvent(ev.id)}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-6">
            <form
              onSubmit={handlePublishAnnouncement}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-[#123D7A]" />
                  <h2 className="font-display font-semibold text-base text-slate-900">
                    Announcement Editor
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onOpenAssist}
                  className="text-xs font-medium text-[#123D7A] hover:underline"
                >
                  Draft with CARDMRI Assist
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={annCategory}
                    onChange={(e) => setAnnCategory(e.target.value as Announcement['category'])}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white"
                  >
                    <option value="Academic">Academic</option>
                    <option value="Examination">Examination</option>
                    <option value="Tuition">Tuition</option>
                    <option value="Event">Event</option>
                    <option value="General">General</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Audience</label>
                  <select
                    value={annAudience}
                    onChange={(e) => setAnnAudience(e.target.value as Announcement['audience'])}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white"
                  >
                    <option value="all">All Users</option>
                    <option value="student">Students Only</option>
                    <option value="staff">Staff Only</option>
                    <option value="finance">Finance Only</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Content</label>
                <textarea
                  rows={6}
                  required
                  value={annContent}
                  onChange={(e) => setAnnContent(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91]"
              >
                Publish Announcement
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="font-display font-semibold text-sm text-slate-900">
                Published Announcements
              </h3>
              {announcements.length === 0 ? (
                <p className="text-xs text-slate-500">No announcements published yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {announcements.map((a) => (
                    <div key={a.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900">{a.title}</div>
                        <div className="text-slate-500">
                          {a.category} · {a.audience} · {a.publishedAt.slice(0, 10)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteAnnouncement(a.id)}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION: AI KNOWLEDGE BASE */}
      {activeSection === 'knowledge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddKbDoc}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#123D7A]" />
              <h2 className="font-display font-semibold text-base text-slate-900">
                Upload Official Policy Document
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              CARDMRI Assist retrieves excerpts from these verified institutional documents and cites their title and effective date.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Document Title</label>
              <input
                type="text"
                required
                value={kbTitle}
                onChange={(e) => setKbTitle(e.target.value)}
                placeholder="e.g. Tuition Payment & Promissory Note Policy"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={kbCategory}
                  onChange={(e) => setKbCategory(e.target.value as KnowledgeDocument['category'])}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white"
                >
                  <option value="Tuition Policy">Tuition Policy</option>
                  <option value="Promissory Guidelines">Promissory Guidelines</option>
                  <option value="Examination Procedures">Examination Procedures</option>
                  <option value="Academic Guidelines">Academic Guidelines</option>
                  <option value="Handbook">Handbook</option>
                  <option value="FAQ">FAQ</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Effective Date
                </label>
                <input
                  type="date"
                  required
                  value={kbDate}
                  onChange={(e) => setKbDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Document Text
              </label>
              <textarea
                rows={7}
                required
                value={kbContent}
                onChange={(e) => setKbContent(e.target.value)}
                placeholder="Paste official CARDMRI policy guidelines, payment instructions, or handbook sections…"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91]"
            >
              Save to Knowledge Base
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display font-semibold text-base text-slate-900">
              Active Knowledge Base Documents ({knowledgeDocs.length})
            </h2>
            {knowledgeDocs.length === 0 ? (
              <p className="text-sm text-slate-500">
                No official policy documents uploaded yet. CARDMRI Assist will advise users to contact the Registrar or Finance Office when policy details are absent.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {knowledgeDocs.map((doc) => (
                  <div key={doc.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{doc.title}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {doc.category} · {doc.docDate} · Added by {doc.uploadedByName}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteKbDoc(doc.id)}
                        className="text-slate-400 hover:text-red-600 p-1"
                        aria-label="Delete knowledge document"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-3">{doc.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION: AUDIT LOGS */}
      {activeSection === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#123D7A]" />
            <h2 className="font-display font-semibold text-base text-slate-900">
              System Audit Trail
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="text-left font-medium px-5 py-2.5">Timestamp</th>
                  <th className="text-left font-medium px-4 py-2.5">Actor</th>
                  <th className="text-left font-medium px-4 py-2.5">Action</th>
                  <th className="text-left font-medium px-5 py-2.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-5 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {log.createdAt}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <span className="font-medium text-slate-900">{log.actorName}</span>
                      <span className="text-slate-400 ml-1">({log.actorRole})</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#123D7A] font-semibold">
                      {log.action}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-600">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
