import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { getMysqlPool } from './mysqlPool.ts';
import { env, isMysqlConfigured } from '../config/env.ts';

export type DbDialect = 'mysql' | 'sqlite';

let sqliteInstance: Database.Database | null = null;
let initialized = false;

function getSqlitePath(): string {
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const requested = env.sqliteDbPath;
  if (!requested) {
    return path.join(dataDir, 'cardmri_portal.db');
  }
  const safeName = path.basename(requested);
  const resolved = path.resolve(dataDir, safeName);
  if (!resolved.startsWith(dataDir + path.sep) || !safeName) {
    return path.join(dataDir, 'cardmri_portal.db');
  }
  return resolved;
}

function getSqlite(): Database.Database {
  if (!sqliteInstance) {
    sqliteInstance = new Database(getSqlitePath());
    sqliteInstance.pragma('journal_mode = WAL');
    sqliteInstance.pragma('foreign_keys = ON');
  }
  return sqliteInstance;
}

export function getDialect(): DbDialect {
  return isMysqlConfigured() ? 'mysql' : 'sqlite';
}

export async function ensureDatabaseInitialized(): Promise<void> {
  if (initialized) return;

  if (getDialect() === 'mysql') {
    const pool = getMysqlPool()!;
    await pool.query(`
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
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS courses (
        code VARCHAR(24) PRIMARY KEY,
        name VARCHAR(191) NOT NULL,
        department VARCHAR(191) NOT NULL,
        base_tuition DECIMAL(10, 2) NOT NULL DEFAULT 20000.00
      )
    `);
    await pool.query(`
      INSERT IGNORE INTO courses (code, name, department, base_tuition) VALUES
      ('BSE-ENTREP', 'Bachelor of Science in Entrepreneurship', 'Business & Entrepreneurship', 20000.00),
      ('BSTM', 'Bachelor of Science in Tourism Management', 'Hospitality & Tourism', 20000.00),
      ('BSA', 'Bachelor of Science in Accountancy', 'Accountancy & Finance', 20000.00),
      ('BSCRIM', 'Bachelor of Science in Criminology', 'Criminal Justice Education', 20000.00),
      ('BSIS', 'Bachelor of Science in Information Systems', 'Computing & Information Systems', 20000.00),
      ('BSAIS', 'Bachelor of Science in Accounting Information System', 'Accountancy & Systems', 20000.00)
    `);
    await pool.query(`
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
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS academic_events (
        id INT AUTO_INCREMENT PRIMARY KEY,
        semester_id INT NOT NULL,
        title VARCHAR(191) NOT NULL,
        category ENUM('Examination', 'Deadline', 'Institutional', 'Holiday') NOT NULL,
        event_date DATE NOT NULL,
        description TEXT NOT NULL,
        FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS student_profiles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL UNIQUE,
        student_number VARCHAR(32) NOT NULL UNIQUE,
        course_code VARCHAR(24) NOT NULL,
        year_level VARCHAR(32) NOT NULL DEFAULT '1st Year',
        scholarship_status VARCHAR(64) NOT NULL DEFAULT 'Regular Student',
        scholarship_discount_pct DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
        scholarship_approved_by INT NULL,
        scholarship_approved_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (course_code) REFERENCES courses(code),
        FOREIGN KEY (scholarship_approved_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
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
        FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE,
        FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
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
        FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE,
        FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tuition_assessments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        student_id INT NOT NULL,
        semester_id INT NOT NULL,
        base_tuition DECIMAL(10, 2) NOT NULL DEFAULT 20000.00,
        scholarship_discount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
        net_tuition DECIMAL(10, 2) NOT NULL DEFAULT 20000.00,
        breakdown_json TEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (semester_id) REFERENCES semesters(id)
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS installment_schedules (
        id INT AUTO_INCREMENT PRIMARY KEY,
        assessment_id INT NOT NULL,
        installment_number INT NOT NULL,
        label VARCHAR(120) NOT NULL,
        due_date DATE NOT NULL,
        amount_due DECIMAL(10, 2) NOT NULL,
        amount_paid DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
        status ENUM('Unpaid', 'Partial', 'Paid', 'Overdue') NOT NULL DEFAULT 'Unpaid',
        FOREIGN KEY (assessment_id) REFERENCES tuition_assessments(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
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
        FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (assessment_id) REFERENCES tuition_assessments(id) ON DELETE CASCADE,
        FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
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
        FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (semester_id) REFERENCES semesters(id),
        FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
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
        FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (semester_id) REFERENCES semesters(id),
        FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS announcements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(191) NOT NULL,
        category ENUM('Examination', 'Tuition', 'Academic', 'Event', 'General') NOT NULL,
        content TEXT NOT NULL,
        audience ENUM('all', 'student', 'staff', 'finance') NOT NULL DEFAULT 'all',
        created_by INT NOT NULL,
        published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        title VARCHAR(191) NOT NULL,
        message TEXT NOT NULL,
        is_read TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        actor_id INT NULL,
        actor_role VARCHAR(32) NOT NULL,
        action VARCHAR(120) NOT NULL,
        target_type VARCHAR(64) NOT NULL,
        target_id VARCHAR(64) NOT NULL,
        details TEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS knowledge_documents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(191) NOT NULL,
        category VARCHAR(64) NOT NULL,
        doc_date DATE NOT NULL,
        content MEDIUMTEXT NOT NULL,
        uploaded_by INT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_conversations (
        id VARCHAR(64) PRIMARY KEY,
        user_id INT NOT NULL,
        user_role ENUM('admin', 'staff', 'finance', 'student') NOT NULL,
        title VARCHAR(191) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_messages (
        id INT AUTO_INCREMENT PRIMARY KEY,
        conversation_id VARCHAR(64) NOT NULL,
        role ENUM('user', 'assistant') NOT NULL,
        content MEDIUMTEXT NOT NULL,
        sources_json TEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        user_role VARCHAR(32) NOT NULL,
        model_name VARCHAR(64) NOT NULL,
        status VARCHAR(32) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_circuit_breaker (
        key_name VARCHAR(64) PRIMARY KEY,
        consecutive_failures INT NOT NULL DEFAULT 0,
        open_until BIGINT NOT NULL DEFAULT 0,
        last_error_code VARCHAR(64) NOT NULL DEFAULT '',
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS auth_session_state (
        key_name VARCHAR(64) PRIMARY KEY,
        value_num BIGINT NOT NULL DEFAULT 0,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS preserved_announcements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(191) NOT NULL,
        category ENUM('Examination', 'Tuition', 'Academic', 'Event', 'General') NOT NULL,
        content TEXT NOT NULL,
        audience ENUM('all', 'student', 'staff', 'finance') NOT NULL DEFAULT 'all',
        published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS preserved_knowledge_documents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(191) NOT NULL,
        category VARCHAR(64) NOT NULL,
        doc_date DATE NOT NULL,
        content MEDIUMTEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS student_dsa_records (
        student_id INT PRIMARY KEY,
        gwa DECIMAL(4, 2) NULL,
        income_bracket VARCHAR(64) NOT NULL DEFAULT '',
        dsa_scholarship_status VARCHAR(32) NOT NULL DEFAULT 'None',
        tuition_balance DECIMAL(10, 2) NOT NULL DEFAULT 20000.00,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS teaching_classes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        subject_code VARCHAR(32) NOT NULL,
        subject_name VARCHAR(191) NOT NULL,
        course_code VARCHAR(24) NOT NULL,
        year_level VARCHAR(32) NOT NULL DEFAULT '1st Year',
        section VARCHAR(64) NOT NULL,
        semester_id INT NOT NULL,
        teacher_id INT NULL,
        created_by INT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (course_code) REFERENCES courses(code),
        FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE,
        FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS class_schedules (
        id INT AUTO_INCREMENT PRIMARY KEY,
        class_id INT NOT NULL,
        day_of_week VARCHAR(24) NOT NULL,
        start_time VARCHAR(16) NOT NULL,
        end_time VARCHAR(16) NOT NULL,
        room VARCHAR(64) NOT NULL DEFAULT 'TBA',
        FOREIGN KEY (class_id) REFERENCES teaching_classes(id) ON DELETE CASCADE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS class_enrollments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        class_id INT NOT NULL,
        student_id INT NOT NULL,
        section VARCHAR(64) NOT NULL DEFAULT '',
        enrollment_status ENUM('Enrolled', 'Dropped', 'Completed') NOT NULL DEFAULT 'Enrolled',
        enrolled_by INT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_class_student (class_id, student_id),
        FOREIGN KEY (class_id) REFERENCES teaching_classes(id) ON DELETE CASCADE,
        FOREIGN KEY (student_id) REFERENCES student_profiles(id) ON DELETE CASCADE,
        FOREIGN KEY (enrolled_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);

    const [semRows] = await pool.query('SELECT COUNT(*) as cnt FROM semesters');
    const semCount = Number((semRows as Array<{ cnt: number }>)[0]?.cnt || 0);
    if (semCount === 0) {
      const [res] = await pool.query(
        `INSERT INTO semesters (name, school_year, current_week, midterm_start, midterm_end, finals_start, finals_end, is_active)
         VALUES ('First Semester', '2026-2027', 6, '2026-10-19', '2026-10-23', '2026-12-14', '2026-12-18', 1)`,
      );
      const semId = Number((res as { insertId: number }).insertId);
      await pool.query(
        `INSERT INTO academic_events (semester_id, title, category, event_date, description) VALUES
         (?, 'Preliminary Tuition Installment Due', 'Deadline', '2026-09-15', 'Preliminary term installment deadline.'),
         (?, 'Midterm Installment Due', 'Deadline', '2026-10-10', 'Midterm installment deadline prior to Midterm Examinations.'),
         (?, 'Midterm Examination Week', 'Examination', '2026-10-19', 'Official Midterm Examinations across all six degree programs.'),
         (?, 'Semi-Final Installment Due', 'Deadline', '2026-11-10', 'Semi-Final tuition installment deadline.'),
         (?, 'Final Installment & Finals Clearance', 'Deadline', '2026-12-05', 'Final installment deadline for Finals Examination clearance.'),
         (?, 'Final Examination Week', 'Examination', '2026-12-14', 'Official Final Examinations for First Semester SY 2026-2027.')`,
        [semId, semId, semId, semId, semId, semId],
      );
    }
    initialized = true;
    return;
  }

  // SQLite persistent schema
  const db = getSqlite();
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'staff', 'finance', 'student')),
      permissions_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS courses (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      department TEXT NOT NULL,
      base_tuition REAL NOT NULL DEFAULT 20000.00
    );

    INSERT OR IGNORE INTO courses (code, name, department, base_tuition) VALUES
      ('BSE-ENTREP', 'Bachelor of Science in Entrepreneurship', 'Business & Entrepreneurship', 20000.00),
      ('BSTM', 'Bachelor of Science in Tourism Management', 'Hospitality & Tourism', 20000.00),
      ('BSA', 'Bachelor of Science in Accountancy', 'Accountancy & Finance', 20000.00),
      ('BSCRIM', 'Bachelor of Science in Criminology', 'Criminal Justice Education', 20000.00),
      ('BSIS', 'Bachelor of Science in Information Systems', 'Computing & Information Systems', 20000.00),
      ('BSAIS', 'Bachelor of Science in Accounting Information System', 'Accountancy & Systems', 20000.00);

    CREATE TABLE IF NOT EXISTS semesters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      school_year TEXT NOT NULL,
      current_week INTEGER NOT NULL DEFAULT 1,
      midterm_start TEXT NOT NULL,
      midterm_end TEXT NOT NULL,
      finals_start TEXT NOT NULL,
      finals_end TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS academic_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      semester_id INTEGER NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Examination', 'Deadline', 'Institutional', 'Holiday')),
      event_date TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      student_number TEXT NOT NULL UNIQUE,
      course_code TEXT NOT NULL REFERENCES courses(code),
      year_level TEXT NOT NULL DEFAULT '1st Year',
      scholarship_status TEXT NOT NULL DEFAULT 'Regular Student',
      scholarship_discount_pct REAL NOT NULL DEFAULT 0.00,
      scholarship_approved_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      scholarship_approved_at TEXT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_semester_scholarships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
      semester_id INTEGER NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
      scholarship_type TEXT NOT NULL DEFAULT 'none' CHECK(scholarship_type IN ('none', 'half', 'full')),
      scholarship_percentage REAL NOT NULL DEFAULT 0.00,
      effective_date TEXT NOT NULL,
      assigned_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      approved_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, semester_id)
    );

    CREATE TABLE IF NOT EXISTS scholarship_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
      semester_id INTEGER NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
      previous_type TEXT NOT NULL CHECK(previous_type IN ('none', 'half', 'full')),
      new_type TEXT NOT NULL CHECK(new_type IN ('none', 'half', 'full')),
      previous_percentage REAL NOT NULL,
      new_percentage REAL NOT NULL,
      effective_date TEXT NOT NULL,
      assigned_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      approved_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      remarks TEXT NOT NULL DEFAULT '',
      reconciliation_details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tuition_assessments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
      semester_id INTEGER NOT NULL REFERENCES semesters(id),
      base_tuition REAL NOT NULL DEFAULT 20000.00,
      scholarship_discount REAL NOT NULL DEFAULT 0.00,
      net_tuition REAL NOT NULL DEFAULT 20000.00,
      breakdown_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS installment_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assessment_id INTEGER NOT NULL REFERENCES tuition_assessments(id) ON DELETE CASCADE,
      installment_number INTEGER NOT NULL,
      label TEXT NOT NULL,
      due_date TEXT NOT NULL,
      amount_due REAL NOT NULL,
      amount_paid REAL NOT NULL DEFAULT 0.00,
      status TEXT NOT NULL DEFAULT 'Unpaid' CHECK(status IN ('Unpaid', 'Partial', 'Paid', 'Overdue'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
      assessment_id INTEGER NOT NULL REFERENCES tuition_assessments(id) ON DELETE CASCADE,
      receipt_number TEXT NOT NULL UNIQUE,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL CHECK(payment_method IN ('GCash', 'Maya', 'Cash', 'Bank Transfer')),
      reference_number TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Verified', 'Rejected')),
      verified_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      verified_at TEXT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS promissory_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
      semester_id INTEGER NOT NULL REFERENCES semesters(id),
      reason TEXT NOT NULL,
      explanation TEXT NOT NULL,
      proposed_payment_date TEXT NOT NULL,
      amount_covered REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Approved', 'Rejected')),
      reviewed_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      review_notes TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exam_clearances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
      semester_id INTEGER NOT NULL REFERENCES semesters(id),
      exam_period TEXT NOT NULL CHECK(exam_period IN ('Midterm', 'Finals')),
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Cleared', 'Pending', 'Hold')),
      remarks TEXT NOT NULL DEFAULT '',
      updated_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(student_id, semester_id, exam_period)
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Examination', 'Tuition', 'Academic', 'Event', 'General')),
      content TEXT NOT NULL,
      audience TEXT NOT NULL DEFAULT 'all' CHECK(audience IN ('all', 'student', 'staff', 'finance')),
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS knowledge_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      doc_date TEXT NOT NULL,
      content TEXT NOT NULL,
      uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_role TEXT NOT NULL CHECK(user_role IN ('admin', 'staff', 'finance', 'student')),
      title TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      sources_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_role TEXT NOT NULL,
      model_name TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_circuit_breaker (
      key_name TEXT PRIMARY KEY,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      open_until INTEGER NOT NULL DEFAULT 0,
      last_error_code TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS auth_session_state (
      key_name TEXT PRIMARY KEY,
      value_num INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS preserved_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Examination', 'Tuition', 'Academic', 'Event', 'General')),
      content TEXT NOT NULL,
      audience TEXT NOT NULL DEFAULT 'all' CHECK(audience IN ('all', 'student', 'staff', 'finance')),
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS preserved_knowledge_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      doc_date TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_dsa_records (
      student_id INTEGER PRIMARY KEY REFERENCES student_profiles(id) ON DELETE CASCADE,
      gwa REAL NULL,
      income_bracket TEXT NOT NULL DEFAULT '',
      dsa_scholarship_status TEXT NOT NULL DEFAULT 'None',
      tuition_balance REAL NOT NULL DEFAULT 20000.00,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS teaching_classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_code TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      course_code TEXT NOT NULL REFERENCES courses(code),
      year_level TEXT NOT NULL DEFAULT '1st Year',
      section TEXT NOT NULL,
      semester_id INTEGER NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
      teacher_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      created_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS class_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES teaching_classes(id) ON DELETE CASCADE,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT 'TBA'
    );

    CREATE TABLE IF NOT EXISTS class_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES teaching_classes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
      section TEXT NOT NULL DEFAULT '',
      enrollment_status TEXT NOT NULL DEFAULT 'Enrolled' CHECK(enrollment_status IN ('Enrolled', 'Dropped', 'Completed')),
      enrolled_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(class_id, student_id)
    );
  `);

  const row = db.prepare('SELECT COUNT(*) as cnt FROM semesters').get() as { cnt: number };
  if (row.cnt === 0) {
    const info = db
      .prepare(
        `INSERT INTO semesters (name, school_year, current_week, midterm_start, midterm_end, finals_start, finals_end, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run('First Semester', '2026-2027', 6, '2026-10-19', '2026-10-23', '2026-12-14', '2026-12-18');
    const semId = Number(info.lastInsertRowid);
    const insertEvent = db.prepare(
      `INSERT INTO academic_events (semester_id, title, category, event_date, description) VALUES (?, ?, ?, ?, ?)`,
    );
    insertEvent.run(semId, 'Preliminary Installment Due', 'Deadline', '2026-09-15', 'Preliminary term tuition installment deadline.');
    insertEvent.run(semId, 'Midterm Installment Due', 'Deadline', '2026-10-10', 'Midterm installment deadline prior to Midterm Examinations.');
    insertEvent.run(semId, 'Midterm Examination Week', 'Examination', '2026-10-19', 'Official Midterm Examinations across all six degree programs.');
    insertEvent.run(semId, 'Semi-Final Installment Due', 'Deadline', '2026-11-10', 'Semi-Final tuition installment deadline.');
    insertEvent.run(semId, 'Final Installment & Finals Clearance', 'Deadline', '2026-12-05', 'Final installment deadline for Finals Examination clearance.');
    insertEvent.run(semId, 'Final Examination Week', 'Examination', '2026-12-14', 'Official Final Examinations for First Semester SY 2026-2027.');
  }

  initialized = true;
}

export async function queryRows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  await ensureDatabaseInitialized();
  if (getDialect() === 'mysql') {
    const pool = getMysqlPool()!;
    const [rows] = await pool.query(sql, params);
    return rows as T[];
  }
  const db = getSqlite();
  return db.prepare(sql).all(...params) as T[];
}

export async function queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await queryRows<T>(sql, params);
  return rows[0] ?? null;
}

export async function executeSql(
  sql: string,
  params: unknown[] = [],
): Promise<{ insertId: number; affectedRows: number }> {
  await ensureDatabaseInitialized();
  if (getDialect() === 'mysql') {
    const pool = getMysqlPool()!;
    const [result] = await pool.query(sql, params);
    const res = result as { insertId?: number; affectedRows?: number };
    return {
      insertId: Number(res.insertId || 0),
      affectedRows: Number(res.affectedRows || 0),
    };
  }
  const db = getSqlite();
  const info = db.prepare(sql).run(...params);
  return {
    insertId: Number(info.lastInsertRowid || 0),
    affectedRows: Number(info.changes || 0),
  };
}

export async function runInTransaction<T>(fn: () => Promise<T>): Promise<T> {
  await ensureDatabaseInitialized();
  if (getDialect() === 'mysql') {
    const pool = getMysqlPool()!;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn();
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }
  const db = getSqlite();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
