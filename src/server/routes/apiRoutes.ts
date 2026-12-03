import { Router } from 'express';
import {
  createFirstAdmin,
  executeDemoReset,
  getMe,
  getSetupStatus,
  login,
  registerStudent,
  verifyDemoResetCode,
} from '../controllers/authController.ts';
import {
  getStudentDashboard,
  getStudentInstallments,
  getStudentPayments,
  getStudentTuition,
  markNotificationRead,
  submitPayment,
  submitPromissoryNote,
} from '../controllers/studentController.ts';
import {
  getFinanceDashboard,
  reviewPromissoryNote,
  updateExamClearance,
  verifyOrRejectPayment,
} from '../controllers/financeController.ts';
import {
  approveScholarship,
  assignScholarship,
  createAcademicEvent,
  createAccount,
  createAnnouncement,
  createKnowledgeDocument,
  deleteAcademicEvent,
  deleteAnnouncement,
  deleteKnowledgeDocument,
  getAdminDashboard,
  getScholarshipHistory,
  getStaffWorkspace,
  importStudentsCsv,
  resetUserPassword,
  updateAccount,
  updateSemesterConfig,
} from '../controllers/adminController.ts';
import {
  chatWithAssistant,
  deleteChatHistory,
  getAIStatus,
  getChatHistory,
} from '../controllers/aiController.ts';
import {
  createTeachingClass,
  deleteTeachingClass,
  enrollStudentsInClass,
  getAdminClassEnrollments,
  getAdminClasses,
  getTeacherClasses,
  getTeacherClassRoster,
  getTeacherSchedule,
  getTeacherStudents,
  removeClassEnrollment,
  replaceClassSchedules,
  updateClassEnrollment,
  updateTeachingClass,
} from '../controllers/classController.ts';
import {
  requireAuth,
  requireRoles,
  requireStaffPermission,
} from '../middleware/auth.ts';

export const apiRouter = Router();

// Public system status & authentication routes (no public access to user/finance data)
apiRouter.get('/setup/status', getSetupStatus);
apiRouter.post('/setup/first-admin', createFirstAdmin);
apiRouter.post('/auth/login', login);
apiRouter.post('/auth/register', registerStudent);
apiRouter.post('/auth/demo-reset/verify', verifyDemoResetCode);
apiRouter.post('/auth/demo-reset/execute', executeDemoReset);

// Authenticated session check
apiRouter.get('/auth/me', requireAuth, getMe);

// Student Portal routes (tuition/installment/payment endpoints strictly enforce Full Scholar exemption)
apiRouter.get('/student/dashboard', requireAuth, requireRoles('student'), getStudentDashboard);
apiRouter.get('/student/tuition', requireAuth, requireRoles('student'), getStudentTuition);
apiRouter.get('/student/installments', requireAuth, requireRoles('student'), getStudentInstallments);
apiRouter.get('/student/payments', requireAuth, requireRoles('student'), getStudentPayments);
apiRouter.post('/student/payments', requireAuth, requireRoles('student'), submitPayment);
apiRouter.post('/student/promissory', requireAuth, requireRoles('student'), submitPromissoryNote);
apiRouter.patch('/notifications/:id/read', requireAuth, markNotificationRead);

// Finance Officer Portal routes (also accessible by Admin where appropriate, strictly separate from Student/Staff)
apiRouter.get('/finance/dashboard', requireAuth, requireRoles('finance', 'admin'), getFinanceDashboard);
apiRouter.patch('/finance/payments/:id', requireAuth, requireRoles('finance', 'admin'), verifyOrRejectPayment);
apiRouter.patch('/finance/promissory/:id', requireAuth, requireRoles('finance', 'admin'), reviewPromissoryNote);

// Scholarship assignment & history (Admin or Finance Officer with 'scholarships:manage' permission)
apiRouter.post('/scholarships/assign', requireAuth, requireRoles('admin', 'finance'), assignScholarship);
apiRouter.get('/scholarships/history', requireAuth, requireRoles('admin', 'finance'), getScholarshipHistory);

// Exam clearance (Finance, Admin, or Staff with 'clearance:manage')
apiRouter.patch(
  '/clearance/:id',
  requireAuth,
  (req, res, next) => {
    const role = (req as { user?: { role?: string } }).user?.role;
    if (role === 'finance' || role === 'admin') {
      next();
      return;
    }
    requireStaffPermission('clearance:manage')(req, res, next);
  },
  updateExamClearance,
);

// Staff / Teacher Workspace (permission-scoped + strictly teacher-scoped academic endpoints)
apiRouter.get('/staff/workspace', requireAuth, requireRoles('staff'), getStaffWorkspace);
apiRouter.get('/staff/classes', requireAuth, requireRoles('staff'), getTeacherClasses);
apiRouter.get('/staff/classes/:id/roster', requireAuth, requireRoles('staff'), getTeacherClassRoster);
apiRouter.get('/staff/students', requireAuth, requireRoles('staff'), getTeacherStudents);
apiRouter.get('/staff/schedule', requireAuth, requireRoles('staff'), getTeacherSchedule);

// Administrator Portal routes
apiRouter.get('/admin/dashboard', requireAuth, requireRoles('admin'), getAdminDashboard);
apiRouter.get('/admin/classes', requireAuth, requireRoles('admin'), getAdminClasses);
apiRouter.post('/admin/classes', requireAuth, requireRoles('admin'), createTeachingClass);
apiRouter.patch('/admin/classes/:id', requireAuth, requireRoles('admin'), updateTeachingClass);
apiRouter.delete('/admin/classes/:id', requireAuth, requireRoles('admin'), deleteTeachingClass);
apiRouter.put('/admin/classes/:id/schedules', requireAuth, requireRoles('admin'), replaceClassSchedules);
apiRouter.get('/admin/classes/:id/enrollments', requireAuth, requireRoles('admin'), getAdminClassEnrollments);
apiRouter.post('/admin/classes/:id/enrollments', requireAuth, requireRoles('admin'), enrollStudentsInClass);
apiRouter.patch('/admin/classes/:id/enrollments/:enrollmentId', requireAuth, requireRoles('admin'), updateClassEnrollment);
apiRouter.delete('/admin/classes/:id/enrollments/:enrollmentId', requireAuth, requireRoles('admin'), removeClassEnrollment);
apiRouter.post(
  '/accounts',
  requireAuth,
  (req, res, next) => {
    const role = (req as { user?: { role?: string } }).user?.role;
    if (role === 'admin') {
      next();
      return;
    }
    requireStaffPermission('students:manage')(req, res, next);
  },
  createAccount,
);
apiRouter.patch('/admin/accounts/:id', requireAuth, requireRoles('admin'), updateAccount);
apiRouter.post('/admin/accounts/:id/reset-password', requireAuth, requireRoles('admin'), resetUserPassword);
apiRouter.post('/admin/students/import-csv', requireAuth, requireRoles('admin'), importStudentsCsv);
apiRouter.patch('/admin/students/:studentId/scholarship', requireAuth, requireRoles('admin'), approveScholarship);
apiRouter.put('/admin/semester', requireAuth, requireRoles('admin'), updateSemesterConfig);
apiRouter.post('/admin/events', requireAuth, requireRoles('admin'), createAcademicEvent);
apiRouter.delete('/admin/events/:id', requireAuth, requireRoles('admin'), deleteAcademicEvent);
apiRouter.post('/admin/announcements', requireAuth, requireRoles('admin'), createAnnouncement);
apiRouter.delete('/admin/announcements/:id', requireAuth, requireRoles('admin'), deleteAnnouncement);
apiRouter.post('/admin/knowledge', requireAuth, requireRoles('admin'), createKnowledgeDocument);
apiRouter.delete('/admin/knowledge/:id', requireAuth, requireRoles('admin'), deleteKnowledgeDocument);

// CARDMRI Assist AI routes (authenticated Student, Finance, Administrator only)
apiRouter.get('/ai/status', requireAuth, requireRoles('student', 'finance', 'admin'), getAIStatus);
apiRouter.post('/ai/chat', requireAuth, requireRoles('student', 'finance', 'admin'), chatWithAssistant);
apiRouter.get('/ai/history', requireAuth, requireRoles('student', 'finance', 'admin'), getChatHistory);
apiRouter.delete('/ai/history', requireAuth, requireRoles('student', 'finance', 'admin'), deleteChatHistory);
