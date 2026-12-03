-- CARDMRI Student & Finance Portal - Clean Production Schema (MySQL 8+)
-- Contains zero pre-seeded user accounts, zero fake financial transactions, and the 6 official courses.

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(64) NOT NULL UNIQUE,
  email VARCHAR(191) NOT NULL UNIQUE,
  full_name VARCHAR(191) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'staff', 'finance', 'student') NOT NULL,
  permissions_json TEXT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS courses (
  code VARCHAR(24) PRIMARY KEY,
  name VARCHAR(191) NOT NULL,
  department VARCHAR(191) NOT NULL,
  base_tuition DECIMAL(10, 2) NOT NULL DEFAULT 20000.00
);

INSERT IGNORE INTO courses (code, name, department, base_tuition) VALUES
  ('BSE-ENTREP', 'Bachelor of Science in Entrepreneurship', 'Business & Entrepreneurship', 20000.00),
  ('BSTM', 'Bachelor of Science in Tourism Management', 'Hospitality & Tourism', 20000.00),
  ('BSA', 'Bachelor of Science in Accountancy', 'Accountancy & Finance', 20000.00),
  ('BSCRIM', 'Bachelor of Science in Criminology', 'Criminal Justice Education', 20000.00),
  ('BSIS', 'Bachelor of Science in Information Systems', 'Computing & Information Systems', 20000.00),
  ('BSAIS', 'Bachelor of Science in Accounting Information System', 'Accountancy & Systems', 20000.00);

CREATE TABLE IF NOT EXISTS semesters (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  school_year VARCHAR(32) NOT NULL,
  current_week INT NOT NULL DEFAULT 1,
  midterm_start DATE NOT NULL,
  midterm_end DATE NOT NULL,
  finals_start DATE NOT NULL,
  finals_end DATE NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS academic_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  semester_id INT NOT NULL,
  title VARCHAR(191) NOT NULL,
  category ENUM('Examination', 'Deadline', 'Institutional', 'Holiday') NOT NULL,
  event_date DATE NOT NULL,
  description TEXT NOT NULL,
  CONSTRAINT fk_events_semester FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS student_profiles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  student_number VARCHAR(32) NOT NULL UNIQUE,
  course_code VARCHAR(24) NOT NULL,
  year_level VARCHAR(32) NOT NULL DEFAULT '1st Year',
  scholarship_status VARCHAR(64) NOT NULL DEFAULT 'Non-Scholar',
  scholarship_discount_pct DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  scholarship_approved_by INT NULL,
  scholarship_approved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_student_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_student_course FOREIGN KEY (course_code) REFERENCES courses(code),
  CONSTRAINT fk_scholarship_approver FOREIGN KEY (scholarship_approved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tuition_assessments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  semester_id INT NOT NULL,
  base_tuition DECIMAL(10, 2) NOT NULL DEFAULT 20000.00,
  scholarship_discount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  net_tuition DECIMAL(10, 2) NOT NULL DEFAULT 20000.00,
  breakdown_json TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_assessment_student FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_assessment_semester FOREIGN KEY (semester_id) REFERENCES semesters(id)
);

CREATE TABLE IF NOT EXISTS installment_schedules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  assessment_id INT NOT NULL,
  installment_number INT NOT NULL,
  label VARCHAR(120) NOT NULL,
  due_date DATE NOT NULL,
  amount_due DECIMAL(10, 2) NOT NULL,
  amount_paid DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  status ENUM('Unpaid', 'Partial', 'Paid', 'Overdue') NOT NULL DEFAULT 'Unpaid',
  CONSTRAINT fk_installment_assessment FOREIGN KEY (assessment_id) REFERENCES tuition_assessments(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  assessment_id INT NOT NULL,
  receipt_number VARCHAR(48) NOT NULL UNIQUE,
  amount DECIMAL(10, 2) NOT NULL,
  payment_method ENUM('GCash', 'Maya', 'Cash', 'Bank Transfer') NOT NULL,
  reference_number VARCHAR(120) NOT NULL,
  status ENUM('Pending', 'Verified', 'Rejected') NOT NULL DEFAULT 'Pending',
  verified_by INT NULL,
  verified_at DATETIME NULL,
  notes TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payment_student FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_payment_assessment FOREIGN KEY (assessment_id) REFERENCES tuition_assessments(id) ON DELETE CASCADE,
  CONSTRAINT fk_payment_verifier FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS promissory_notes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  semester_id INT NOT NULL,
  reason VARCHAR(191) NOT NULL,
  explanation TEXT NOT NULL,
  proposed_payment_date DATE NOT NULL,
  amount_covered DECIMAL(10, 2) NOT NULL,
  status ENUM('Pending', 'Approved', 'Rejected') NOT NULL DEFAULT 'Pending',
  reviewed_by INT NULL,
  review_notes TEXT NOT NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_promissory_student FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_promissory_semester FOREIGN KEY (semester_id) REFERENCES semesters(id),
  CONSTRAINT fk_promissory_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS exam_clearances (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  semester_id INT NOT NULL,
  exam_period ENUM('Midterm', 'Finals') NOT NULL,
  status ENUM('Cleared', 'Pending', 'Hold') NOT NULL DEFAULT 'Pending',
  remarks TEXT NOT NULL,
  updated_by INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_student_exam (student_id, semester_id, exam_period),
  CONSTRAINT fk_clearance_student FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_clearance_semester FOREIGN KEY (semester_id) REFERENCES semesters(id),
  CONSTRAINT fk_clearance_updater FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS announcements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(191) NOT NULL,
  category ENUM('Examination', 'Tuition', 'Academic', 'Event', 'General') NOT NULL,
  content TEXT NOT NULL,
  audience ENUM('all', 'student', 'staff', 'finance') NOT NULL DEFAULT 'all',
  created_by INT NOT NULL,
  published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_announcement_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  title VARCHAR(191) NOT NULL,
  message TEXT NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor_id INT NULL,
  actor_role VARCHAR(32) NOT NULL,
  action VARCHAR(120) NOT NULL,
  target_type VARCHAR(64) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  details TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
);
