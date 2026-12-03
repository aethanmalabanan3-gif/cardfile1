import { useCallback, useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from './utils/api';
import type { CourseInfo, SemesterConfig, StudentProfile, UserAccount } from './types/portal';
import { ToastContainer, type ToastMessage } from './components/ui/Toast';
import { PortalLayout, getNavItemsForUser } from './components/layout/PortalLayout';
import { PortalAuthPage } from './pages/auth/PortalAuthPage';
import { StudentPortalPage } from './pages/student/StudentPortalPage';
import { FinancePortalPage } from './pages/finance/FinancePortalPage';
import { StaffPortalPage } from './pages/staff/StaffPortalPage';
import { AdminPortalPage } from './pages/admin/AdminPortalPage';
import { AIAssistantPage } from './pages/shared/AIAssistantPage';

interface SetupStatusResponse {
  setupRequired: boolean;
  demoMode?: boolean;
  demoAccounts?: string[];
  totalUsers: number;
  courses: CourseInfo[];
  semester: SemesterConfig;
}

const RESTRICTED_FULL_SCHOLAR_PAGES = new Set(['tuition', 'installments', 'payments', 'promissory']);

function parsePageFromHash(user: UserAccount, studentProfile: StudentProfile | null): string {
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!raw) return 'overview';
  const segments = raw.split('/');
  const page = segments[segments.length - 1] || 'overview';
  const normalized =
    page === 'installments' || page === 'payments' ? 'tuition' : page;

  if (user.role === 'student' && studentProfile?.scholarshipType === 'full') {
    if (RESTRICTED_FULL_SCHOLAR_PAGES.has(page) || RESTRICTED_FULL_SCHOLAR_PAGES.has(normalized)) {
      return 'overview';
    }
  }

  const allowed = new Set(getNavItemsForUser(user, studentProfile).map((i) => i.id));
  return allowed.has(normalized) ? normalized : 'overview';
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<string[]>([]);
  const [courses, setCourses] = useState<CourseInfo[]>([]);
  const [semester, setSemester] = useState<SemesterConfig | null>(null);

  const [user, setUser] = useState<UserAccount | null>(null);
  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null);
  const [activePage, setActivePage] = useState('overview');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [draftPromissoryText, setDraftPromissoryText] = useState<string | null>(null);
  const [draftAnnouncementText, setDraftAnnouncementText] = useState<string | null>(null);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const fetchSetupStatus = useCallback(async () => {
    try {
      const status = await apiRequest<SetupStatusResponse>('/api/setup/status');
      setSetupRequired(status.setupRequired);
      setDemoMode(Boolean(status.demoMode));
      setDemoAccounts(Array.isArray(status.demoAccounts) ? status.demoAccounts : []);
      setCourses(status.courses);
      setSemester(status.semester);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reach CARDMRI server.');
    } finally {
      setBooting(false);
    }
  }, [notify]);

  useEffect(() => {
    void fetchSetupStatus();
  }, [fetchSetupStatus]);

  const handleSelectPage = useCallback(
    (pageId: string) => {
      if (
        user?.role === 'student' &&
        studentProfile?.scholarshipType === 'full' &&
        RESTRICTED_FULL_SCHOLAR_PAGES.has(pageId)
      ) {
        notify(
          'info',
          'Full Scholars are 100% tuition-exempt; tuition and payment modules are hidden.',
        );
        setActivePage('overview');
        return;
      }
      setActivePage(pageId);
      if (user) {
        window.history.replaceState(null, '', `#/${user.role}/${pageId}`);
      }
    },
    [user, studentProfile, notify],
  );

  // Guard direct URL hash navigation (including #/student/tuition, #/student/installments, #/student/payments)
  useEffect(() => {
    if (!user) return;
    const syncFromHash = () => {
      const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
      if (
        user.role === 'student' &&
        studentProfile?.scholarshipType === 'full' &&
        Array.from(RESTRICTED_FULL_SCHOLAR_PAGES).some((p) => raw.endsWith(`/${p}`) || raw === p)
      ) {
        notify(
          'info',
          'Full Scholars are 100% tuition-exempt; redirected to Student Overview.',
        );
        setActivePage('overview');
        window.history.replaceState(null, '', '#/student/overview');
        return;
      }
      if (raw) {
        setActivePage(parsePageFromHash(user, studentProfile));
      }
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, [user, studentProfile, notify]);

  const handleAuthSuccess = (payload: {
    token: string;
    user: UserAccount;
    studentProfile?: StudentProfile | null;
    setupCompleted?: boolean;
  }) => {
    setAuthToken(payload.token);
    setUser(payload.user);
    setStudentProfile(payload.studentProfile ?? null);
    if (payload.setupCompleted) {
      setSetupRequired(false);
    }
    const next = parsePageFromHash(payload.user, payload.studentProfile ?? null);
    setActivePage(next);
    window.history.replaceState(null, '', `#/${payload.user.role}/${next}`);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setStudentProfile(null);
    setActivePage('overview');
    window.history.replaceState(null, '', '#');
    void fetchSetupStatus();
  };

  const handleDemoResetSuccess = useCallback(async () => {
    setAuthToken(null);
    setUser(null);
    setStudentProfile(null);
    setActivePage('overview');
    setSetupRequired(true);
    window.history.replaceState(null, '', '#');
    await fetchSetupStatus();
  }, [fetchSetupStatus]);

  const handleTransferDraftFromAI = (draftText: string) => {
    if (!user) return;
    if (user.role === 'student') {
      if (studentProfile?.scholarshipType === 'full') {
        notify('info', 'Full Scholars are 100% tuition-exempt and do not require promissory notes.');
        return;
      }
      setDraftPromissoryText(draftText);
      handleSelectPage('promissory');
    } else if (user.role === 'admin') {
      setDraftAnnouncementText(draftText);
      handleSelectPage('calendar');
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-600 font-medium">Loading CARDMRI Portal…</div>
      </div>
    );
  }

  return (
    <>
      {!user ? (
        <PortalAuthPage
          setupRequired={setupRequired}
          demoMode={demoMode}
          demoAccounts={demoAccounts}
          courses={courses}
          semester={semester}
          onAuthSuccess={handleAuthSuccess}
          onDemoResetSuccess={handleDemoResetSuccess}
          onNotify={notify}
        />
      ) : (
        <PortalLayout
          user={user}
          studentProfile={studentProfile}
          activePage={activePage}
          onSelectPage={handleSelectPage}
          onLogout={handleLogout}
        >
          {activePage === 'assist' &&
          (user.role === 'student' || user.role === 'finance' || user.role === 'admin') ? (
            <AIAssistantPage
              user={user}
              onNotify={notify}
              onTransferDraft={handleTransferDraftFromAI}
            />
          ) : user.role === 'student' ? (
            <StudentPortalPage
              activeSection={activePage}
              draftPromissoryText={draftPromissoryText}
              onConsumeDraft={() => setDraftPromissoryText(null)}
              onOpenAssist={() => handleSelectPage('assist')}
              onProfileLoaded={setStudentProfile}
              onNotify={notify}
            />
          ) : user.role === 'finance' ? (
            <FinancePortalPage
              user={user}
              activeSection={activePage}
              onOpenAssist={() => handleSelectPage('assist')}
              onNotify={notify}
            />
          ) : user.role === 'staff' ? (
            <StaffPortalPage
              activeSection={activePage}
              onSelectSection={handleSelectPage}
              onNotify={notify}
            />
          ) : (
            <AdminPortalPage
              activeSection={activePage}
              draftAnnouncementText={draftAnnouncementText}
              onConsumeAnnouncementDraft={() => setDraftAnnouncementText(null)}
              onOpenAssist={() => handleSelectPage('assist')}
              onNotify={notify}
            />
          )}
        </PortalLayout>
      )}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
