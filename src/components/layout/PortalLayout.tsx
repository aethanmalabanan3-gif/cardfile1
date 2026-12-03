import { useState, type ReactNode } from 'react';
import {
  Bot,
  Calendar,
  CreditCard,
  FileCheck,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  BookOpen,
  ClipboardList,
  BarChart3,
  Clock,
  Layers,
  X,
} from 'lucide-react';
import type { StudentProfile, UserAccount } from '../../types/portal';
import officialLogoImg from '../../assets/images/cardmri_official_logo.png';

export interface NavItem {
  id: string;
  label: string;
  icon:
    | 'dashboard'
    | 'tuition'
    | 'promissory'
    | 'clearance'
    | 'calendar'
    | 'ai'
    | 'users'
    | 'scholarships'
    | 'reports'
    | 'audit'
    | 'knowledge'
    | 'payments'
    | 'classes'
    | 'schedule';
}

interface PortalLayoutProps {
  user: UserAccount;
  studentProfile?: StudentProfile | null;
  activePage: string;
  onSelectPage: (pageId: string) => void;
  onLogout: () => void;
  children: ReactNode;
}

function renderNavIcon(icon: NavItem['icon']) {
  const cls = 'w-4 h-4 shrink-0';
  switch (icon) {
    case 'dashboard':
      return <LayoutDashboard className={cls} />;
    case 'tuition':
      return <CreditCard className={cls} />;
    case 'payments':
      return <CreditCard className={cls} />;
    case 'promissory':
      return <FileText className={cls} />;
    case 'clearance':
      return <FileCheck className={cls} />;
    case 'calendar':
      return <Calendar className={cls} />;
    case 'ai':
      return <Bot className={cls} />;
    case 'users':
      return <Users className={cls} />;
    case 'scholarships':
      return <GraduationCap className={cls} />;
    case 'reports':
      return <BarChart3 className={cls} />;
    case 'audit':
      return <ClipboardList className={cls} />;
    case 'knowledge':
      return <BookOpen className={cls} />;
    case 'classes':
      return <Layers className={cls} />;
    case 'schedule':
      return <Clock className={cls} />;
  }
}

export function getNavItemsForUser(
  user: UserAccount,
  studentProfile?: StudentProfile | null,
): NavItem[] {
  if (user.role === 'student') {
    const isFullScholar = studentProfile?.scholarshipType === 'full';
    const items: NavItem[] = [
      { id: 'overview', label: 'Student Overview', icon: 'dashboard' },
    ];
    if (!isFullScholar) {
      items.push({ id: 'tuition', label: 'Tuition & Payments', icon: 'tuition' });
      items.push({ id: 'promissory', label: 'Promissory Notes', icon: 'promissory' });
    }
    items.push({ id: 'clearance', label: 'Exam Clearance & Calendar', icon: 'clearance' });
    items.push({ id: 'assist', label: 'CARDMRI Assist', icon: 'ai' });
    return items;
  }

  if (user.role === 'finance') {
    const items: NavItem[] = [
      { id: 'overview', label: 'Finance Overview', icon: 'dashboard' },
      { id: 'payments', label: 'Payment Verification', icon: 'payments' },
      { id: 'ledgers', label: 'Student Ledgers & Clearance', icon: 'clearance' },
      { id: 'promissory', label: 'Promissory Reviews', icon: 'promissory' },
    ];
    if (user.permissions.includes('scholarships:manage')) {
      items.push({ id: 'scholarships', label: 'Scholarship Management', icon: 'scholarships' });
    }
    items.push({ id: 'reports', label: 'Financial Reports', icon: 'reports' });
    items.push({ id: 'assist', label: 'CARDMRI Assist', icon: 'ai' });
    return items;
  }

  if (user.role === 'staff') {
    const items: NavItem[] = [
      { id: 'overview', label: 'Staff Workspace', icon: 'dashboard' },
      { id: 'classes', label: 'My Classes', icon: 'classes' },
      { id: 'students', label: 'My Students', icon: 'users' },
      { id: 'schedule', label: 'My Schedule', icon: 'schedule' },
    ];
    if (user.permissions.includes('students:manage')) {
      items.push({ id: 'accounts', label: 'Student Accounts', icon: 'scholarships' });
    }
    if (user.permissions.includes('clearance:manage')) {
      items.push({ id: 'clearance', label: 'Exam Clearances', icon: 'clearance' });
    }
    if (user.permissions.includes('calendar:view') || user.permissions.includes('announcements:view')) {
      items.push({ id: 'calendar', label: 'Calendar & Notices', icon: 'calendar' });
    }
    return items;
  }

  // Administrator
  return [
    { id: 'overview', label: 'Admin Overview', icon: 'dashboard' },
    { id: 'users', label: 'Accounts & Permissions', icon: 'users' },
    { id: 'classes', label: 'Classes & Assignments', icon: 'classes' },
    { id: 'scholarships', label: 'Courses & Scholarships', icon: 'scholarships' },
    { id: 'calendar', label: 'Semester & Announcements', icon: 'calendar' },
    { id: 'knowledge', label: 'AI Knowledge Base', icon: 'knowledge' },
    { id: 'audit', label: 'Audit Logs', icon: 'audit' },
    { id: 'assist', label: 'CARDMRI Assist', icon: 'ai' },
  ];
}

const ROLE_LABELS: Record<UserAccount['role'], string> = {
  admin: 'Administrator',
  finance: 'Finance Officer',
  staff: 'Staff Member',
  student: 'Student',
};

export function PortalLayout({
  user,
  studentProfile,
  activePage,
  onSelectPage,
  onLogout,
  children,
}: PortalLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const navItems = getNavItemsForUser(user, studentProfile);
  const currentNav = navItems.find((n) => n.id === activePage) || navItems[0];

  const handleSelect = (id: string) => {
    onSelectPage(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#123D7A] text-white">
      <div className="px-5 py-5 border-b border-[#D5B45B]/30 flex items-center gap-3">
        <div className="w-11 h-11 rounded-full bg-white p-0.5 border-2 border-[#D5B45B] shrink-0 flex items-center justify-center overflow-hidden shadow-xs">
          <img
            src={officialLogoImg}
            alt="CARDMRI Official Institutional Seal"
            className="w-full h-full object-contain"
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="min-w-0">
          <div className="font-display font-bold text-sm tracking-tight text-white truncate">
            CARDMRI Portal
          </div>
          <div className="text-xs text-[#D5B45B] font-medium truncate">{ROLE_LABELS[user.role]}</div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Sidebar">
        {navItems.map((item) => {
          const isActive = item.id === activePage;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left whitespace-nowrap ${
                isActive
                  ? 'bg-white text-[#123D7A] shadow-xs'
                  : 'text-slate-100/90 hover:bg-[#174A91] hover:text-white'
              }`}
            >
              {renderNavIcon(item.icon)}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t border-white/15">
        <div className="mb-3">
          <div className="text-sm font-medium text-white truncate">{user.fullName}</div>
          <div className="text-xs text-slate-200 truncate">{user.email}</div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-[#174A91]/70 hover:bg-[#174A91] border border-white/15 text-white transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-[260px] max-w-[80vw] h-full z-10">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-3 text-white/80 hover:text-white p-1"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 border-t-2 border-t-[#D5B45B] px-4 sm:px-8 py-3 flex items-center justify-between gap-4 sm:gap-8">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden w-8 h-8 rounded-full bg-white p-0.5 border border-[#D5B45B]/80 shrink-0 flex items-center justify-center overflow-hidden">
              <img
                src={officialLogoImg}
                alt="CARDMRI Official Seal"
                className="w-full h-full object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="flex items-center gap-2 text-sm text-slate-500 min-w-0 truncate">
              <span className="font-semibold text-[#123D7A] whitespace-nowrap">CARDMRI</span>
              <span aria-hidden="true">/</span>
              <span className="truncate text-slate-700 font-medium">
                {currentNav?.label || 'Portal'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs text-slate-600">
            <span className="hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap">
              <ShieldCheck className="w-3.5 h-3.5 text-[#17643D]" />
              <span>{ROLE_LABELS[user.role]}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-800">{user.username}</span>
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium whitespace-nowrap transition-colors"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1320px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
