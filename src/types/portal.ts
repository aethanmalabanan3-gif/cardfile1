export type UserRole = 'admin' | 'staff' | 'finance' | 'student';

export type StaffPermission =
  | 'students:manage'
  | 'clearance:manage'
  | 'calendar:view'
  | 'announcements:view'
  | 'scholarships:manage';

export type CourseCode =
  | 'BSE-ENTREP'
  | 'BSTM'
  | 'BSA'
  | 'BSCRIM'
  | 'BSIS'
  | 'BSAIS';

export type ScholarshipType = 'none' | 'half' | 'full';

export type ScholarshipStatus =
  | 'Regular Student'
  | 'Half Scholar'
  | 'Full Scholar'
  | 'Non-Scholar'
  | 'Academic Scholar'
  | 'Institutional Scholar'
  | 'CHED/External Scholar';

export type ScholarshipBadgeLabel = 'REGULAR STUDENT' | 'HALF SCHOLAR' | 'FULL SCHOLAR';

export type PaymentMethod = 'GCash' | 'Maya' | 'Cash' | 'Bank Transfer';
export type PaymentStatus = 'Pending' | 'Verified' | 'Rejected';
export type InstallmentStatus = 'Unpaid' | 'Partial' | 'Paid' | 'Overdue';
export type PromissoryStatus = 'Pending' | 'Approved' | 'Rejected';
export type ClearanceStatus = 'Cleared' | 'Pending' | 'Hold';
export type ExamPeriod = 'Midterm' | 'Finals';

export interface UserAccount {
  id: number;
  username: string;
  email: string;
  fullName: string;
  role: UserRole;
  permissions: StaffPermission[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CourseInfo {
  code: CourseCode;
  name: string;
  department: string;
  baseTuition: number;
}

export interface SemesterConfig {
  id: number;
  name: string;
  schoolYear: string;
  currentWeek: number;
  midtermStart: string;
  midtermEnd: string;
  finalsStart: string;
  finalsEnd: string;
  isActive: boolean;
}

export interface AcademicEvent {
  id: number;
  semesterId: number;
  title: string;
  category: 'Examination' | 'Deadline' | 'Institutional' | 'Holiday';
  eventDate: string;
  description: string;
}

export interface StudentProfile {
  id: number;
  userId: number;
  studentNumber: string;
  courseCode: CourseCode;
  courseName?: string;
  yearLevel: string;
  scholarshipType: ScholarshipType;
  scholarshipBadge: ScholarshipBadgeLabel;
  scholarshipStatus: ScholarshipStatus;
  scholarshipDiscountPct: number;
  scholarshipApprovedBy: number | null;
  scholarshipApprovedAt: string | null;
  createdAt: string;
  fullName?: string;
  email?: string;
  username?: string;
  isActive?: boolean;
}

export interface ScholarshipAssignment {
  id: number;
  studentId: number;
  semesterId: number;
  scholarshipType: ScholarshipType;
  scholarshipPercentage: number;
  effectiveDate: string;
  assignedBy: number | null;
  assignedByName?: string | null;
  approvedBy: number | null;
  approvedByName?: string | null;
  remarks: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScholarshipHistoryEntry {
  id: number;
  studentId: number;
  studentNumber?: string;
  studentName?: string;
  courseCode?: CourseCode;
  semesterId: number;
  semesterName?: string;
  schoolYear?: string;
  previousType: ScholarshipType;
  newType: ScholarshipType;
  previousPercentage: number;
  newPercentage: number;
  effectiveDate: string;
  assignedBy: number | null;
  assignedByName?: string;
  remarks: string;
  reconciliationDetails: string;
  createdAt: string;
}

export interface TuitionBreakdownItem {
  label: string;
  amount: number;
}

export interface TuitionAssessment {
  id: number;
  studentId: number;
  semesterId: number;
  baseTuition: number;
  scholarshipDiscount: number;
  netTuition: number;
  breakdown: TuitionBreakdownItem[];
  createdAt: string;
}

export interface InstallmentSchedule {
  id: number;
  assessmentId: number;
  installmentNumber: number;
  label: string;
  dueDate: string;
  amountDue: number;
  amountPaid: number;
  status: InstallmentStatus;
}

export interface PaymentRecord {
  id: number;
  studentId: number;
  assessmentId: number;
  receiptNumber: string;
  amount: number;
  paymentMethod: PaymentMethod;
  referenceNumber: string;
  status: PaymentStatus;
  verifiedBy: number | null;
  verifiedByName?: string | null;
  verifiedAt: string | null;
  notes: string;
  createdAt: string;
  studentNumber?: string;
  studentName?: string;
  courseCode?: CourseCode;
}

export interface PromissoryNote {
  id: number;
  studentId: number;
  semesterId: number;
  reason: string;
  explanation: string;
  proposedPaymentDate: string;
  amountCovered: number;
  status: PromissoryStatus;
  reviewedBy: number | null;
  reviewedByName?: string | null;
  reviewNotes: string;
  reviewedAt: string | null;
  createdAt: string;
  studentNumber?: string;
  studentName?: string;
  courseCode?: CourseCode;
}

export interface ExamClearance {
  id: number;
  studentId: number;
  semesterId: number;
  examPeriod: ExamPeriod;
  status: ClearanceStatus;
  remarks: string;
  updatedBy: number | null;
  updatedAt: string;
  studentNumber?: string;
  studentName?: string;
  courseCode?: CourseCode;
}

export interface Announcement {
  id: number;
  title: string;
  category: 'Examination' | 'Tuition' | 'Academic' | 'Event' | 'General';
  content: string;
  audience: 'all' | 'student' | 'staff' | 'finance';
  createdBy: number;
  createdByName?: string;
  publishedAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: number;
  actorId: number | null;
  actorName?: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface KnowledgeDocument {
  id: number;
  title: string;
  category:
    | 'Handbook'
    | 'Tuition Policy'
    | 'Promissory Guidelines'
    | 'Academic Guidelines'
    | 'Examination Procedures'
    | 'FAQ';
  docDate: string;
  content: string;
  uploadedBy: number;
  uploadedByName?: string;
  createdAt: string;
}

export interface FinanceSummary {
  totalAssessments: number;
  totalNetTuition: number;
  totalVerifiedCollected: number;
  totalPendingPaymentsAmount: number;
  totalOutstandingBalance: number;
  totalOverpaymentCredit: number;
  pendingPaymentsCount: number;
  pendingPromissoryCount: number;
  overdueInstallmentsCount: number;
  regularStudentCount: number;
  halfScholarCount: number;
  fullScholarCount: number;
  exemptTuitionTotal: number;
  collectionsByMethod: Array<{ method: PaymentMethod; total: number; count: number }>;
  collectionsByCourse: Array<{ courseCode: CourseCode; assessed: number; collected: number; students: number }>;
}

export interface PaymentAnomalyItem {
  type: 'Duplicate Reference' | 'Duplicate Receipt' | 'Rapid Repeat Payment' | 'Assessment Mismatch';
  severity: 'High' | 'Medium' | 'Low';
  description: string;
  relatedIds: number[];
}

export interface StudentFinancialOverview {
  profile: StudentProfile;
  semester: SemesterConfig;
  scholarshipType: ScholarshipType;
  scholarshipBadge: ScholarshipBadgeLabel;
  scholarshipAssignment: ScholarshipAssignment | null;
  isExempt: boolean;
  exemptionNotice: string | null;
  assessment: TuitionAssessment | null;
  grossAssessment: number;
  scholarshipDiscount: number;
  netPayable: number;
  installments: InstallmentSchedule[];
  payments: PaymentRecord[];
  promissoryNotes: PromissoryNote[];
  clearances: ExamClearance[];
  totalVerifiedPaid: number;
  totalPendingPayments: number;
  remainingBalance: number;
  overpaymentCredit: number;
  nextInstallment: InstallmentSchedule | null;
}

export interface AIStatusInfo {
  enabled: boolean;
  configured: boolean;
  model: string;
  fallbackModelConfigured: boolean;
  circuitOpen: boolean;
  circuitRetryAfterSec: number;
  rateLimitPerMinute: number;
  storageMode: 'mysql' | 'sqlite';
  demoMode: boolean;
}

export interface AIConversation {
  id: string;
  userId: number;
  userRole: UserRole;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AIMessage {
  id: number;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  sources: Array<{ title: string; category: string; docDate: string }>;
  createdAt: string;
}

export interface CsvStudentImportRow {
  studentId: string;
  fullName: string;
  program: string;
  yearLevel: string;
  gwa: number;
  incomeBracket: string;
  scholarshipStatus: string;
  tuitionBalance: number;
  email?: string;
}

export interface CsvImportResult {
  message: string;
  totalReceived: number;
  uniqueProcessed: number;
  insertedCount: number;
  updatedCount: number;
  duplicateCount: number;
  skippedCount: number;
  processingTimeMs: number;
  errors: Array<{ rowNumber: number; studentId: string; reason: string }>;
}

export type DayOfWeek =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday';

export type EnrollmentStatus = 'Enrolled' | 'Dropped' | 'Completed';

export interface ClassScheduleItem {
  id: number;
  classId: number;
  dayOfWeek: DayOfWeek;
  startTime: string;
  endTime: string;
  room: string;
}

export interface TeachingClassSummary {
  id: number;
  subjectCode: string;
  subjectName: string;
  courseCode: CourseCode;
  courseName: string;
  yearLevel: string;
  section: string;
  semesterId: number;
  semesterName: string;
  schoolYear: string;
  teacherId: number | null;
  teacherName: string | null;
  enrolledCount: number;
  schedules: ClassScheduleItem[];
}

export interface ClassRosterStudent {
  enrollmentId: number;
  classId: number;
  studentId: number;
  studentNumber: string;
  fullName: string;
  email: string;
  courseCode: CourseCode;
  yearLevel: string;
  section: string;
  enrollmentStatus: EnrollmentStatus;
  subjectCode?: string;
  subjectName?: string;
}

export interface StaffScheduleEntry {
  id: number;
  classId: number;
  subjectCode: string;
  subjectName: string;
  courseCode: CourseCode;
  yearLevel: string;
  section: string;
  dayOfWeek: DayOfWeek;
  startTime: string;
  endTime: string;
  room: string;
  semesterName: string;
  schoolYear: string;
}


