import { useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Lock, ShieldCheck, UserPlus, LogIn, GraduationCap, X } from 'lucide-react';
import { apiRequest, formatPHP } from '../../utils/api';
import type { CourseCode, CourseInfo, SemesterConfig, StudentProfile, UserAccount } from '../../types/portal';
import officialLogoImg from '../../assets/images/cardmri_official_logo.png';
import officialCampusImg from '../../assets/images/cardmri_official_campus.png';

interface PortalAuthPageProps {
  setupRequired: boolean;
  demoMode?: boolean;
  demoAccounts?: string[];
  courses: CourseInfo[];
  semester: SemesterConfig | null;
  onAuthSuccess: (payload: {
    token: string;
    user: UserAccount;
    studentProfile?: StudentProfile | null;
    setupCompleted?: boolean;
  }) => void;
  onDemoResetSuccess: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PortalAuthPage({
  setupRequired,
  demoMode,
  demoAccounts = [],
  courses,
  semester,
  onAuthSuccess,
  onDemoResetSuccess,
  onNotify,
}: PortalAuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Discreet Demo Reset trigger & modal state (hidden from ordinary login UI)
  const logoClickCountRef = useRef(0);
  const lastLogoClickAtRef = useRef(0);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetStep, setResetStep] = useState<'verify' | 'confirm'>('verify');
  const [resetCodeInput, setResetCodeInput] = useState('');
  const [resetConfirmationToken, setResetConfirmationToken] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);

  // First Administrator Setup state
  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Student registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regCourse, setRegCourse] = useState<CourseCode>('BSIS');
  const [regYearLevel, setRegYearLevel] = useState('1st Year');

  const handleFirstAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; user: UserAccount }>('/api/setup/first-admin', {
        method: 'POST',
        body: {
          fullName: adminFullName,
          email: adminEmail,
          username: adminUsername,
          password: adminPassword,
          confirmPassword: adminConfirmPassword,
        },
      });
      onNotify('success', 'Official Administrator account created. Initial setup is now locked.');
      onAuthSuccess({ token: res.token, user: res.user, setupCompleted: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete initial setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: UserAccount;
        studentProfile?: StudentProfile | null;
      }>('/api/auth/login', {
        method: 'POST',
        body: { identifier, password: loginPassword },
      });
      onAuthSuccess({
        token: res.token,
        user: res.user,
        studentProfile: res.studentProfile || null,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid login credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: UserAccount;
        studentProfile: StudentProfile;
      }>('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: regName,
          email: regEmail,
          username: regUsername,
          password: regPassword,
          confirmPassword: regConfirmPassword,
          courseCode: regCourse,
          yearLevel: regYearLevel,
        },
      });
      onNotify(
        'success',
        `Welcome! Student ID ${res.studentProfile.studentNumber} created with ₱20,000.00 assessment.`,
      );
      onAuthSuccess({
        token: res.token,
        user: res.user,
        studentProfile: res.studentProfile,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to register student account.');
    } finally {
      setSubmitting(false);
    }
  };

  const closeResetModal = () => {
    if (resetSubmitting) return;
    setShowResetModal(false);
    setResetStep('verify');
    setResetCodeInput('');
    setResetConfirmationToken(null);
    setResetError(null);
  };

  const handleLogoDiscreetClick = () => {
    if (setupRequired) return;
    const now = Date.now();
    if (now - lastLogoClickAtRef.current > 2500) {
      logoClickCountRef.current = 0;
    }
    lastLogoClickAtRef.current = now;
    logoClickCountRef.current += 1;
    if (logoClickCountRef.current >= 5) {
      logoClickCountRef.current = 0;
      setResetStep('verify');
      setResetCodeInput('');
      setResetConfirmationToken(null);
      setResetError(null);
      setShowResetModal(true);
    }
  };

  const handleVerifyResetCode = async (e: FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetSubmitting(true);
    try {
      const res = await apiRequest<{
        verified?: boolean;
        confirmationToken?: string;
        error?: string;
      } | null>('/api/auth/demo-reset/verify', {
        method: 'POST',
        body: { code: resetCodeInput },
      });
      if (
        !res ||
        res.verified !== true ||
        typeof res.confirmationToken !== 'string' ||
        !res.confirmationToken.trim()
      ) {
        throw new Error(
          (res && typeof res.error === 'string' && res.error) ||
            'Verification failed: server did not return a valid confirmation token.',
        );
      }
      setResetCodeInput('');
      setResetConfirmationToken(res.confirmationToken);
      setResetStep('confirm');
    } catch (err) {
      setResetConfirmationToken(null);
      setResetStep('verify');
      setResetError(err instanceof Error ? err.message : 'Unable to verify reset code.');
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleConfirmDemoReset = async () => {
    if (!resetConfirmationToken) {
      setResetError('Missing reset confirmation token. Please verify the secret code again.');
      setResetStep('verify');
      return;
    }
    setResetError(null);
    setResetSubmitting(true);
    try {
      const res = await apiRequest<{
        reset?: boolean;
        setupRequired?: boolean;
        message?: string;
        error?: string;
      } | null>('/api/auth/demo-reset/execute', {
        method: 'POST',
        body: {
          confirmationToken: resetConfirmationToken,
          confirm: true,
        },
      });
      if (!res || res.reset !== true) {
        throw new Error(
          (res && typeof res.error === 'string' && res.error) ||
            'Unable to complete account reset: unexpected server response.',
        );
      }
      setShowResetModal(false);
      setResetStep('verify');
      setResetCodeInput('');
      setResetConfirmationToken(null);
      setResetError(null);
      setIdentifier('');
      setLoginPassword('');
      setErrorMsg(null);
      onNotify('success', res.message || 'Accounts reset. Ready for First Administrator Creation.');
      await onDemoResetSuccess();
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to execute account reset.');
      setResetStep('verify');
      setResetConfirmationToken(null);
    } finally {
      setResetSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <div className="h-1 w-full bg-gradient-to-r from-[#123D7A] via-[#D5B45B] to-[#17643D]" />
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 sm:gap-8">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <div
            onClick={handleLogoDiscreetClick}
            className="w-10 h-10 rounded-full bg-white p-0.5 border border-[#D5B45B]/80 shadow-xs shrink-0 flex items-center justify-center overflow-hidden select-none"
          >
            <img
              src={officialLogoImg}
              alt="CARDMRI Official Institutional Seal"
              className="w-full h-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <span className="font-display font-bold text-sm sm:text-base text-[#123D7A]">
            CARDMRI Student &amp; Finance Portal
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-3 text-xs text-slate-500 whitespace-nowrap">
          <span>{semester ? `${semester.name} · SY ${semester.schoolYear}` : 'Academic Portal'}</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#17643D] font-medium">
            {demoMode ? 'Demo Evaluation Mode' : 'Official Production Environment'}
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Institutional Context Panel */}
        <div className="lg:col-span-6 flex flex-col justify-between bg-[#123D7A] text-white rounded-2xl overflow-hidden border border-[#123D7A] shadow-sm">
          <div className="relative h-56 sm:h-64 lg:h-72 overflow-hidden bg-[#123D7A]">
            <img
              src={officialCampusImg}
              alt="CARD-MRI Development Institute Campus Building"
              className="w-full h-full object-cover object-center"
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#123D7A] via-[#123D7A]/65 to-[#123D7A]/20" />
            <div className="absolute bottom-4 left-6 right-6">
              <div className="text-xs font-semibold tracking-wide text-[#D5B45B]">
                CARD-MRI Development Institute
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 text-balance">
                Academic, Tuition &amp; Financial Management
              </h1>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6 flex-1 flex flex-col justify-between">
            <div className="space-y-4">
              <p className="text-sm text-slate-100 leading-relaxed">
                Unified portal for Student enrollment &amp; tuition tracking, Finance Officer payment verification, Staff operations, and Institutional Administration — supported by CARDMRI Assist.
              </p>

              <div className="grid grid-cols-2 gap-3 pt-2">
                {courses.map((c) => (
                  <div key={c.code} className="bg-white/10 border border-white/15 rounded-lg px-3 py-2.5">
                    <div className="font-mono text-xs font-semibold text-[#D5B45B]">{c.code}</div>
                    <div className="text-[11px] text-slate-100 truncate mt-0.5">{c.name}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-[#D5B45B]/30 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
              <span>Standard Assessment: {formatPHP(20000)}</span>
              <span aria-hidden="true" className="text-[#D5B45B]">·</span>
              <span>GCash · Maya · Bank · Cash</span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-center">
          {setupRequired ? (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#17643D]">
                  <ShieldCheck className="w-4 h-4" />
                  <span>One-Time Initial Setup</span>
                </div>
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  Create First Administrator
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  The user database is clean with zero demonstration accounts. Create the first official Administrator account to initialize the portal. This setup screen locks automatically once submitted.
                </p>
              </div>

              {errorMsg && (
                <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleFirstAdminSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    placeholder="e.g. Maria Clara Santos"
                    className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#123D7A]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Official Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="admin@cmdi.edu.ph"
                      className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      value={adminUsername}
                      onChange={(e) => setAdminUsername(e.target.value)}
                      placeholder="sysadmin"
                      className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Password (min 8 chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Confirm Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={adminConfirmPassword}
                      onChange={(e) => setAdminConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50 transition-colors"
                >
                  <Lock className="w-4 h-4" />
                  <span>{submitting ? 'Creating Administrator…' : 'Create Official Administrator'}</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Segmented Tabs */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                  }}
                  className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-white text-[#123D7A] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Portal Sign In</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setErrorMsg(null);
                  }}
                  className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'register'
                      ? 'bg-white text-[#123D7A] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Student Registration</span>
                </button>
              </div>

              {errorMsg && (
                <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
                  {errorMsg}
                </div>
              )}

              {mode === 'login' ? (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      Sign In to Your Account
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Enter your Administrator, Finance, Staff, or Student credentials.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Username or Email Address
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="username or name@cmdi.edu.ph"
                      className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50 transition-colors"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{submitting ? 'Signing In…' : 'Sign In'}</span>
                  </button>

                  {demoMode && demoAccounts.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-[11px] text-amber-950 space-y-1">
                      <div className="font-semibold">Demo Evaluation Accounts Active (Password: DemoPass123!)</div>
                      <div className="font-mono text-amber-900">
                        {demoAccounts.join(' · ')}
                      </div>
                    </div>
                  )}
                </form>
              ) : (
                <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      New Student Registration
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Automatically assigns Student ID, Non-Scholar status, and {formatPHP(20000)} semester assessment.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Juan Dela Cruz"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Email Address
                      </label>
                      <input
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="student@cmdi.edu.ph"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Username
                      </label>
                      <input
                        type="text"
                        required
                        value={regUsername}
                        onChange={(e) => setRegUsername(e.target.value)}
                        placeholder="jdelacruz"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:outline-none focus:border-[#123D7A]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Official Course
                      </label>
                      <select
                        value={regCourse}
                        onChange={(e) => setRegCourse(e.target.value as CourseCode)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#123D7A]"
                      >
                        {courses.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} – {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Year Level
                      </label>
                      <select
                        value={regYearLevel}
                        onChange={(e) => setRegYearLevel(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#123D7A]"
                      >
                        <option value="1st Year">1st Year</option>
                        <option value="2nd Year">2nd Year</option>
                        <option value="3rd Year">3rd Year</option>
                        <option value="4th Year">4th Year</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Password (min 8 chars)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Confirm Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-[#123D7A]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#123D7A] text-white text-sm font-medium hover:bg-[#174A91] disabled:opacity-50 transition-colors"
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span>{submitting ? 'Registering Student…' : 'Register Student Account'}</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </main>

      {showResetModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-reset-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl shadow-lg max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#123D7A]/10 text-[#123D7A] flex items-center justify-center shrink-0">
                  {resetStep === 'verify' ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                  )}
                </div>
                <div>
                  <h3 id="demo-reset-modal-title" className="font-display font-bold text-base text-slate-900">
                    {resetStep === 'verify' ? 'Demo Account Reset' : 'Confirm Account Reset'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {resetStep === 'verify'
                      ? 'Authorized demonstration initialization access'
                      : 'Review the scope before continuing'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeResetModal}
                disabled={resetSubmitting}
                aria-label="Close modal"
                className="text-slate-400 hover:text-slate-700 p-1 rounded-md transition-colors disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetError && (
              <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
                {resetError}
              </div>
            )}

            {resetStep === 'verify' ? (
              <form onSubmit={handleVerifyResetCode} className="space-y-4">
                <div>
                  <label htmlFor="secret-demo-reset-code" className="block text-xs font-medium text-slate-700 mb-1">
                    Secret Reset Code
                  </label>
                  <input
                    id="secret-demo-reset-code"
                    type="password"
                    required
                    autoComplete="off"
                    autoFocus
                    value={resetCodeInput}
                    onChange={(e) => setResetCodeInput(e.target.value)}
                    placeholder="Enter secret reset code"
                    className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#123D7A]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={closeResetModal}
                    disabled={resetSubmitting}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resetSubmitting || !resetCodeInput.trim()}
                    className="px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] disabled:opacity-50"
                  >
                    {resetSubmitting ? 'Verifying…' : 'Verify Code'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950 space-y-2 leading-relaxed">
                  <p className="font-semibold">
                    Are you sure you want to reset all portal user accounts?
                  </p>
                  <ul className="list-disc pl-4 space-y-1">
                    <li>
                      Removes all Administrator, Staff, Finance, and Student login accounts and invalidates active sessions.
                    </li>
                    <li>
                      Preserves courses, semester configuration, academic events, announcements, and knowledge documents.
                    </li>
                    <li>
                      Redirects immediately to the <strong>Create First Administrator</strong> setup page.
                    </li>
                  </ul>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={closeResetModal}
                    disabled={resetSubmitting}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDemoReset}
                    disabled={resetSubmitting}
                    className="px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800 disabled:opacity-50"
                  >
                    {resetSubmitting ? 'Resetting Accounts…' : 'Confirm Account Reset'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
