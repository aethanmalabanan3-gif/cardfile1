import type { CourseCode, CsvStudentImportRow } from '../types/portal';

const VALID_PROGRAM_SET = new Set<string>([
  'BSIS',
  'BS INFORMATION SYSTEMS',
  'INFORMATION SYSTEMS',
  'BSA',
  'BS ACCOUNTANCY',
  'ACCOUNTANCY',
  'BSAIS',
  'BS ACCOUNTING INFORMATION SYSTEM',
  'BS ACCOUNTING INFORMATION SYSTEMS',
  'BSE-ENTREP',
  'BSENTREP',
  'BS ENTREPRENEURSHIP',
  'ENTREPRENEURSHIP',
  'ENTREP',
  'BSBA',
  'BUSINESS',
  'BSTM',
  'BS TOURISM MANAGEMENT',
  'TOURISM',
  'BSCRIM',
  'BS CRIMINOLOGY',
  'CRIMINOLOGY',
]);

const PROGRAM_CANONICAL: Record<string, CourseCode> = {
  BSIS: 'BSIS',
  'BS INFORMATION SYSTEMS': 'BSIS',
  'INFORMATION SYSTEMS': 'BSIS',
  BSA: 'BSA',
  'BS ACCOUNTANCY': 'BSA',
  ACCOUNTANCY: 'BSA',
  BSAIS: 'BSAIS',
  'BS ACCOUNTING INFORMATION SYSTEM': 'BSAIS',
  'BS ACCOUNTING INFORMATION SYSTEMS': 'BSAIS',
  'BSE-ENTREP': 'BSE-ENTREP',
  BSENTREP: 'BSE-ENTREP',
  'BS ENTREPRENEURSHIP': 'BSE-ENTREP',
  ENTREPRENEURSHIP: 'BSE-ENTREP',
  ENTREP: 'BSE-ENTREP',
  BSBA: 'BSE-ENTREP',
  BUSINESS: 'BSE-ENTREP',
  BSTM: 'BSTM',
  'BS TOURISM MANAGEMENT': 'BSTM',
  TOURISM: 'BSTM',
  BSCRIM: 'BSCRIM',
  'BS CRIMINOLOGY': 'BSCRIM',
  CRIMINOLOGY: 'BSCRIM',
};

const YEAR_CANONICAL: Record<string, string> = {
  '1': '1st Year',
  '1ST': '1st Year',
  '1ST YEAR': '1st Year',
  FIRST: '1st Year',
  '2': '2nd Year',
  '2ND': '2nd Year',
  '2ND YEAR': '2nd Year',
  SECOND: '2nd Year',
  '3': '3rd Year',
  '3RD': '3rd Year',
  '3RD YEAR': '3rd Year',
  THIRD: '3rd Year',
  '4': '4th Year',
  '4TH': '4th Year',
  '4TH YEAR': '4th Year',
  FOURTH: '4th Year',
};

const HEADER_ALIASES: Record<string, string> = {
  student_id: 'student_id',
  studentid: 'student_id',
  student_number: 'student_id',
  studentnumber: 'student_id',
  id: 'student_id',
  full_name: 'full_name',
  fullname: 'full_name',
  name: 'full_name',
  student_name: 'full_name',
  program: 'program',
  course: 'program',
  course_code: 'program',
  coursecode: 'program',
  year_level: 'year_level',
  yearlevel: 'year_level',
  year: 'year_level',
  gwa: 'gwa',
  income_bracket: 'income_bracket',
  incomebracket: 'income_bracket',
  household_income: 'income_bracket',
  income: 'income_bracket',
  scholarship_status: 'scholarship_status',
  scholarshipstatus: 'scholarship_status',
  scholarship: 'scholarship_status',
  tuition_balance: 'tuition_balance',
  tuitionbalance: 'tuition_balance',
  balance: 'tuition_balance',
  remaining_balance: 'tuition_balance',
  email: 'email',
};

const REQUIRED_HEADERS = [
  'student_id',
  'full_name',
  'program',
  'year_level',
  'gwa',
  'income_bracket',
  'scholarship_status',
  'tuition_balance',
] as const;

export interface CsvPreviewAnalysis {
  missingHeaders: string[];
  detectedHeaders: string[];
  totalDataRows: number;
  validUniqueRows: CsvStudentImportRow[];
  duplicateIds: Array<{ studentId: string; count: number }>;
  duplicateCount: number;
  invalidRows: Array<{ rowNumber: number; studentId: string; reason: string }>;
  parseDurationMs: number;
}

export function parseCsvRecords(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) {
        records.push(row);
      }
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) {
        records.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) {
    records.push(row);
  }

  return records;
}

export function analyzeStudentCsv(csvText: string): CsvPreviewAnalysis {
  const t0 = performance.now();
  const records = parseCsvRecords(csvText);

  if (records.length === 0) {
    return {
      missingHeaders: [...REQUIRED_HEADERS],
      detectedHeaders: [],
      totalDataRows: 0,
      validUniqueRows: [],
      duplicateIds: [],
      duplicateCount: 0,
      invalidRows: [],
      parseDurationMs: Math.round(performance.now() - t0),
    };
  }

  const rawHeaders = records[0].map((h) => h.trim());
  const columnIndexMap = new Map<string, number>();
  for (let idx = 0; idx < rawHeaders.length; idx += 1) {
    const normalized = rawHeaders[idx].toLowerCase().replace(/[\s-]+/g, '_');
    const canonical = HEADER_ALIASES[normalized] || HEADER_ALIASES[rawHeaders[idx].toLowerCase()];
    if (canonical && !columnIndexMap.has(canonical)) {
      columnIndexMap.set(canonical, idx);
    }
  }

  const missingHeaders = REQUIRED_HEADERS.filter((reqHeader) => !columnIndexMap.has(reqHeader));
  if (missingHeaders.length > 0) {
    return {
      missingHeaders: [...missingHeaders],
      detectedHeaders: rawHeaders,
      totalDataRows: Math.max(0, records.length - 1),
      validUniqueRows: [],
      duplicateIds: [],
      duplicateCount: 0,
      invalidRows: [],
      parseDurationMs: Math.round(performance.now() - t0),
    };
  }

  // O(n) Hash Map deduplication by Student ID
  const uniqueMap = new Map<string, CsvStudentImportRow>();
  const duplicateTracker = new Map<string, number>();
  const invalidRows: Array<{ rowNumber: number; studentId: string; reason: string }> = [];
  let duplicateCount = 0;

  const getCol = (row: string[], key: string): string => {
    const idx = columnIndexMap.get(key);
    return idx !== undefined ? (row[idx] ?? '').trim() : '';
  };

  for (let r = 1; r < records.length; r += 1) {
    const row = records[r];
    const rowNumber = r + 1;

    const studentId = getCol(row, 'student_id');
    const fullName = getCol(row, 'full_name');
    const rawProgram = getCol(row, 'program').toUpperCase();
    const rawYear = getCol(row, 'year_level').toUpperCase();
    const rawGwa = getCol(row, 'gwa');
    const incomeBracket = getCol(row, 'income_bracket');
    const rawScholarshipStatus = getCol(row, 'scholarship_status') || 'None';
    const rawTuition = getCol(row, 'tuition_balance').replace(/[₱,\s]/g, '');
    const email = getCol(row, 'email').toLowerCase();

    if (!studentId || studentId.length > 32 || !/^[A-Za-z0-9._-]+$/.test(studentId)) {
      invalidRows.push({ rowNumber, studentId, reason: 'Invalid or missing student_id' });
      continue;
    }
    if (fullName.length < 2) {
      invalidRows.push({ rowNumber, studentId, reason: 'Full name is too short or missing' });
      continue;
    }
    if (!VALID_PROGRAM_SET.has(rawProgram)) {
      invalidRows.push({ rowNumber, studentId, reason: `Unknown program "${rawProgram}"` });
      continue;
    }
    const yearLevel = YEAR_CANONICAL[rawYear];
    if (!yearLevel) {
      invalidRows.push({ rowNumber, studentId, reason: `Invalid year_level "${rawYear}"` });
      continue;
    }
    const gwa = Number(rawGwa);
    if (!Number.isFinite(gwa) || gwa < 1.0 || gwa > 5.0) {
      invalidRows.push({ rowNumber, studentId, reason: `Invalid GWA "${rawGwa}"` });
      continue;
    }

    const statusLower = rawScholarshipStatus.toLowerCase();
    let scholarshipStatus = '';
    if (statusLower === 'eligible') scholarshipStatus = 'Eligible';
    else if (statusLower === 'pending') scholarshipStatus = 'Pending';
    else if (statusLower === 'approved') scholarshipStatus = 'Approved';
    else if (statusLower === 'none' || statusLower === 'regular' || statusLower === 'non-scholar') {
      scholarshipStatus = 'None';
    } else {
      invalidRows.push({
        rowNumber,
        studentId,
        reason: `Invalid scholarship_status "${rawScholarshipStatus}"`,
      });
      continue;
    }

    const tuitionBalance = Number(rawTuition);
    if (!Number.isFinite(tuitionBalance) || tuitionBalance < 0) {
      invalidRows.push({
        rowNumber,
        studentId,
        reason: `Invalid tuition_balance "${rawTuition}"`,
      });
      continue;
    }

    const idKey = studentId.toUpperCase();
    if (uniqueMap.has(idKey)) {
      duplicateCount += 1;
      duplicateTracker.set(studentId, (duplicateTracker.get(studentId) || 1) + 1);
    }

    uniqueMap.set(idKey, {
      studentId,
      fullName,
      program: PROGRAM_CANONICAL[rawProgram],
      yearLevel,
      gwa: Number(gwa.toFixed(2)),
      incomeBracket: incomeBracket || 'Unspecified',
      scholarshipStatus,
      tuitionBalance: Number(tuitionBalance.toFixed(2)),
      email: email || undefined,
    });
  }

  const duplicateIds = Array.from(duplicateTracker.entries()).map(([studentId, count]) => ({
    studentId,
    count,
  }));

  return {
    missingHeaders: [],
    detectedHeaders: rawHeaders,
    totalDataRows: Math.max(0, records.length - 1),
    validUniqueRows: Array.from(uniqueMap.values()),
    duplicateIds,
    duplicateCount,
    invalidRows,
    parseDurationMs: Math.round(performance.now() - t0),
  };
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface ExportableStudentRow {
  studentNumber: string;
  fullName: string;
  courseCode: string;
  yearLevel: string;
  gwa?: number | null;
  incomeBracket?: string;
  dsaScholarshipStatus?: string;
  scholarshipType: string;
  remainingBalance: number;
}

export function serializeStudentsToCsv(students: ExportableStudentRow[]): string {
  const header = REQUIRED_HEADERS.join(',');
  const lines = students.map((s) => {
    const yearNum = s.yearLevel.match(/\d/)?.[0] || s.yearLevel;
    const status =
      s.dsaScholarshipStatus ||
      (s.scholarshipType === 'full'
        ? 'Approved'
        : s.scholarshipType === 'half'
          ? 'Eligible'
          : 'None');
    const gwaStr = typeof s.gwa === 'number' && Number.isFinite(s.gwa) ? s.gwa.toFixed(2) : '';
    return [
      escapeCsvCell(s.studentNumber),
      escapeCsvCell(s.fullName),
      escapeCsvCell(s.courseCode),
      escapeCsvCell(yearNum),
      escapeCsvCell(gwaStr),
      escapeCsvCell(s.incomeBracket || 'Unspecified'),
      escapeCsvCell(status),
      escapeCsvCell(s.remainingBalance.toFixed(2)),
    ].join(',');
  });
  return [header, ...lines].join('\n');
}

export function triggerCsvDownload(csvContent: string, fileName: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
