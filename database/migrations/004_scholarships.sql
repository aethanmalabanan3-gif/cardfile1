-- CARDMRI Scholarship Management & AI Circuit Breaker Migration (MySQL 8+)
-- Non-destructive additive migration preserving historical tuition assessments, payments, and audit logs.

CREATE TABLE IF NOT EXISTS student_semester_scholarships (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  semester_id INT NOT NULL,
  scholarship_type ENUM('none', 'half', 'full') NOT NULL DEFAULT 'none',
  scholarship_percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  effective_date DATE NOT NULL,
  assigned_by INT NULL,
  approved_by INT NULL,
  remarks TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_student_semester_scholarship (student_id, semester_id),
  CONSTRAINT fk_sss_student FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_sss_semester FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE,
  CONSTRAINT fk_sss_assigned_by FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_sss_approved_by FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS scholarship_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  semester_id INT NOT NULL,
  previous_type ENUM('none', 'half', 'full') NOT NULL,
  new_type ENUM('none', 'half', 'full') NOT NULL,
  previous_percentage DECIMAL(5, 2) NOT NULL,
  new_percentage DECIMAL(5, 2) NOT NULL,
  effective_date DATE NOT NULL,
  assigned_by INT NULL,
  approved_by INT NULL,
  remarks TEXT NOT NULL,
  reconciliation_details TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sch_hist_student (student_id, created_at),
  CONSTRAINT fk_sh_student FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_sh_semester FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE,
  CONSTRAINT fk_sh_assigned_by FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_sh_approved_by FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS ai_circuit_breaker (
  key_name VARCHAR(64) PRIMARY KEY,
  consecutive_failures INT NOT NULL DEFAULT 0,
  open_until BIGINT NOT NULL DEFAULT 0,
  last_error_code VARCHAR(64) NOT NULL DEFAULT '',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
