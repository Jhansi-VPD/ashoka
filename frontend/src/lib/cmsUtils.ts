import type {
  AttendanceRecordStatus,
  AttendanceStatusConfig,
  Branch,
  EligibilityStatus,
  Examination,
  Faculty,
  FacultyAllocation,
  InstitutionSettings,
  NotificationItem,
  Role,
  Student,
  StudentFeeRecord,
} from '../types/cms';

export const DEFAULT_INITIAL_PASSWORD = 'Ashoka@123';

export function computeAttendancePct(
  attended: number,
  conducted: number,
  rounding: InstitutionSettings['roundingMethod'] = 'Round Nearest'
): number {
  if (conducted <= 0) return 100;
  const raw = (attended / conducted) * 100;
  if (rounding === 'Floor') return Math.floor(raw);
  if (rounding === 'Ceil') return Math.ceil(raw);
  return Math.round(raw * 10) / 10;
}

export function computeWeightedOverallAttendance(
  items: { attended: number; conducted: number }[],
  rounding: InstitutionSettings['roundingMethod'] = 'Round Nearest'
): { attended: number; conducted: number; percentage: number } {
  const attended = items.reduce((s, x) => s + x.attended, 0);
  const conducted = items.reduce((s, x) => s + x.conducted, 0);
  return {
    attended,
    conducted,
    percentage: computeAttendancePct(attended, conducted, rounding),
  };
}

export interface GradeBand {
  minPct: number;
  grade: string;
  passed: boolean;
}

export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { minPct: 90, grade: 'O', passed: true },
  { minPct: 80, grade: 'A+', passed: true },
  { minPct: 70, grade: 'A', passed: true },
  { minPct: 60, grade: 'B+', passed: true },
  { minPct: 50, grade: 'B', passed: true },
  { minPct: 40, grade: 'C', passed: true },
  { minPct: 0, grade: 'F', passed: false },
];

export function computeGrade(
  marksObtained: number,
  maxMarks: number,
  bands?: GradeBand[]
): { grade: string; passed: boolean } {
  if (maxMarks <= 0) return { grade: 'F', passed: false };
  const pct = (marksObtained / maxMarks) * 100;
  const table = bands && bands.length > 0 ? [...bands].sort((a, b) => b.minPct - a.minPct) : DEFAULT_GRADE_BANDS;
  const band = table.find((b) => pct >= b.minPct);
  return { grade: band?.grade ?? 'F', passed: band?.passed ?? false };
}

export const DEFAULT_GRADE_POINTS: Record<string, number> = {
  O: 10,
  'A+': 9,
  A: 8,
  'B+': 7,
  B: 6,
  C: 5,
  F: 0,
  AB: 0,
  WH: 0,
};

export function computeGradePoint(grade: string, customMap?: Record<string, number>): number {
  const normalized = grade.trim().toUpperCase();
  if (customMap && typeof customMap[normalized] === 'number') {
    return customMap[normalized];
  }
  return DEFAULT_GRADE_POINTS[normalized] ?? 0;
}

export function computeWeightedSgpa(
  records: Array<{ credits: number; grade: string; gradePoints?: number | null; passed?: boolean | null }>
): {
  sgpa: number;
  totalCredits: number;
  earnedCredits: number;
  backlogCount: number;
  overallPass: boolean;
} {
  let totalCredits = 0;
  let earnedCredits = 0;
  let weightedPoints = 0;
  let backlogCount = 0;
  for (const r of records) {
    const credits = Math.max(0, r.credits || 0);
    const gp = r.gradePoints != null ? r.gradePoints : computeGradePoint(r.grade);
    const isPass = r.passed ?? (r.grade !== 'F' && r.grade !== 'AB' && r.grade !== 'WH');
    totalCredits += credits;
    weightedPoints += credits * gp;
    if (isPass) {
      earnedCredits += credits;
    } else {
      backlogCount += 1;
    }
  }
  const sgpa = totalCredits > 0 ? Math.round((weightedPoints / totalCredits) * 100) / 100 : 0;
  return {
    sgpa,
    totalCredits,
    earnedCredits,
    backlogCount,
    overallPass: backlogCount === 0 && records.length > 0,
  };
}

export function getStudentOutstandingFee(feeRecords: Pick<StudentFeeRecord, 'studentId' | 'outstandingAmount'>[], studentId: string): number {
  return feeRecords
    .filter((f) => f.studentId === studentId)
    .reduce((sum, f) => sum + Math.max(0, f.outstandingAmount), 0);
}

export function isEligibilityPassingStatus(status: EligibilityStatus | string): boolean {
  return status === 'Eligible' || status === 'Approved Override' || status === 'ELIGIBLE' || status === 'APPROVED_OVERRIDE';
}

export function evaluateDualEligibility(input: {
  attendancePct: number;
  requiredPct: number;
  outstandingFeeAmount: number;
  isOverridePaid: boolean;
  isEnrolled?: boolean;
}): {
  status: EligibilityStatus;
  reasonCode: string;
  feeCleared: boolean;
  isEligible: boolean;
} {
  const feeCleared = input.outstandingFeeAmount <= 0;
  if (input.isEnrolled === false) {
    return { status: 'Not Enrolled', reasonCode: 'NOT_ENROLLED', feeCleared, isEligible: false };
  }
  const attPass = input.requiredPct <= 0 || input.attendancePct >= input.requiredPct;

  if (input.isOverridePaid) {
    if (feeCleared) {
      return {
        status: 'Approved Override',
        reasonCode: 'CONDONATION_PAID_AND_APPROVED',
        feeCleared: true,
        isEligible: true,
      };
    }
    return { status: 'Fee Due', reasonCode: 'FEE_DUE', feeCleared: false, isEligible: false };
  }

  if (attPass && feeCleared) {
    return {
      status: 'Eligible',
      reasonCode: 'MEETS_ATTENDANCE_AND_FEE_CLEARANCE',
      feeCleared: true,
      isEligible: true,
    };
  }
  if (attPass && !feeCleared) {
    return { status: 'Fee Due', reasonCode: 'FEE_DUE', feeCleared: false, isEligible: false };
  }
  if (!attPass && feeCleared) {
    return { status: 'Attendance Shortage', reasonCode: 'ATTENDANCE_SHORTAGE', feeCleared: true, isEligible: false };
  }
  return {
    status: 'Attendance & Fee Block',
    reasonCode: 'ATTENDANCE_AND_FEE_BLOCK',
    feeCleared: false,
    isEligible: false,
  };
}

function triggerBlobDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (v: string | number) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  triggerBlobDownload(filename, new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoreZip(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const data = entry.data;
    const checksum = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

/** Downloads an .xlsx spreadsheet using OpenXML inline strings and Store ZIP packaging. */
export function downloadXlsx(filename: string, sheetName: string, headers: string[], rows: (string | number)[][]) {
  const escXml = (v: string | number) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const colRef = (idx: number) => {
    let n = idx + 1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  };

  const allRows = [headers, ...rows];
  const rowsXml = allRows
    .map((r, rIdx) => {
      const cellsXml = r
        .map((val, cIdx) => `<c r="${colRef(cIdx)}${rIdx + 1}" t="inlineStr"><is><t>${escXml(val)}</t></is></c>`)
        .join('');
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join('');

  const safeSheet = escXml(sheetName.slice(0, 31) || 'Sheet1');
  const enc = new TextEncoder();
  const zipBytes = buildStoreZip([
    {
      name: '[Content_Types].xml',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '</Types>'
      ),
    },
    {
      name: '_rels/.rels',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>'
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          `<sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>` +
          '</workbook>'
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '</Relationships>'
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: enc.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          `<sheetData>${rowsXml}</sheetData>` +
          '</worksheet>'
      ),
    },
  ]);

  const xlsxBlob = new Blob([zipBytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(filename, xlsxBlob);
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function randomDigits(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min));
}

export function formatRollNumberFromConfig(
  cfg: { prefix: string; yearCode: string; branchCode: string; sequenceLength: number; suffix?: string },
  sequence: number
): string {
  const maxSeq = Math.pow(10, Math.max(1, cfg.sequenceLength)) - 1;
  if (sequence > maxSeq) {
    throw new Error(`Roll number sequence exhausted (max ${maxSeq})`);
  }
  const padded = String(sequence).padStart(Math.max(1, cfg.sequenceLength), '0');
  return `${cfg.prefix}${cfg.yearCode}-${cfg.branchCode}-${padded}${cfg.suffix ?? ''}`;
}

const PERSON_NAME_REGEX = /^[\p{L}][\p{L}\s.'-]{1,119}$/u;
const STRICT_EMAIL_REGEX =
  /^[a-z0-9](?:[a-z0-9._%+-]*[a-z0-9])?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

export function validatePersonNameValue(raw: string, label = 'Full name'): string | undefined {
  const name = raw.trim();
  if (!name) return `${label} is required.`;
  if (name.length < 2 || name.length > 120 || !PERSON_NAME_REGEX.test(name)) {
    return `${label} must be 2–120 letters (spaces, periods '.', hyphens '-', and apostrophes '\'' allowed).`;
  }
  return undefined;
}

export function validateEmailValue(raw: string, label = 'Institutional email'): string | undefined {
  const email = raw.trim().toLowerCase();
  if (!email) return `${label} is required.`;
  if (email.length > 160 || email.includes('..') || !STRICT_EMAIL_REGEX.test(email)) {
    return `Enter a valid ${label.toLowerCase()} (e.g., name@ashoka.edu).`;
  }
  return undefined;
}

export function validateMobileValue(raw: string, label = 'Mobile number'): string | undefined {
  const mobile = raw.trim();
  const digits = mobile.replace(/\D/g, '');
  if (!mobile) return `${label} is required.`;
  if (!/^[+\d\s()-]+$/.test(mobile) || digits.length < 10 || digits.length > 15) {
    return `${label} must contain 10 to 15 digits (e.g., +91 98201 44510).`;
  }
  if (/^(\d)\1+$/.test(digits) || /^(\d)\1+$/.test(digits.slice(-10))) {
    return `Enter a valid ${label.toLowerCase()}; repeated identical digits are not allowed.`;
  }
  return undefined;
}

export type StudentFormField =
  | 'rollNumber'
  | 'name'
  | 'institutionalEmail'
  | 'mobile'
  | 'dateOfBirth'
  | 'gender'
  | 'admissionNumber'
  | 'guardianName'
  | 'guardianMobile'
  | 'branchId'
  | 'entryType'
  | 'batchId'
  | 'password';

export type StudentFieldErrors = Partial<Record<StudentFormField | 'form', string>>;

const STUDENT_ROLL_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,28}[A-Za-z0-9]$/;
const STUDENT_ADM_REGEX = /^[A-Za-z0-9][A-Za-z0-9_/-]{1,30}[A-Za-z0-9]$/;

export function validateStudentFormFields(
  input: {
    rollNumber: string;
    name: string;
    institutionalEmail: string;
    mobile: string;
    dateOfBirth?: string;
    gender?: string;
    admissionNumber?: string;
    guardianName?: string;
    guardianMobile?: string;
    branchId?: string;
    entryType?: string;
    batchId?: string;
    password?: string;
  },
  options?: {
    existingStudents?: Array<{ id: string; name?: string; rollNumber: string; institutionalEmail: string; admissionNumber?: string }>;
    existingFaculty?: Array<{ id: string; name?: string; facultyCode?: string; institutionalEmail: string }>;
    editingId?: string | null;
  }
): {
  valid: boolean;
  errors: StudentFieldErrors;
  normalizedRoll?: string;
} {
  const errors: StudentFieldErrors = {};

  const roll = input.rollNumber.trim().toUpperCase();
  if (!roll) {
    errors.rollNumber = 'Roll number is required.';
  } else if (!STUDENT_ROLL_REGEX.test(roll)) {
    errors.rollNumber = 'Roll number must be 3–30 characters (letters, numbers, "-" or "_" only, no spaces).';
  } else if (options?.existingStudents) {
    const dupRoll = options.existingStudents.find(
      (s) => s.id !== options.editingId && s.rollNumber.trim().toUpperCase() === roll
    );
    if (dupRoll) {
      errors.rollNumber = `Roll number "${roll}" is already assigned to ${dupRoll.name}.`;
    }
  }

  const nameErr = validatePersonNameValue(input.name, 'Full name');
  if (nameErr) errors.name = nameErr;

  const emailErr = validateEmailValue(input.institutionalEmail, 'Institutional email');
  if (emailErr) {
    errors.institutionalEmail = emailErr;
  } else {
    const cleanEmail = input.institutionalEmail.trim().toLowerCase();
    const dupEmail = options?.existingStudents?.find(
      (s) => s.id !== options.editingId && s.institutionalEmail.trim().toLowerCase() === cleanEmail
    );
    if (dupEmail) {
      errors.institutionalEmail = `Email "${cleanEmail}" is already assigned to ${dupEmail.rollNumber}.`;
    } else {
      const dupFac = options?.existingFaculty?.find(
        (f) => f.institutionalEmail.trim().toLowerCase() === cleanEmail
      );
      if (dupFac) {
        errors.institutionalEmail = `Email "${cleanEmail}" is already assigned to faculty ${dupFac.name ?? dupFac.facultyCode ?? ''}.`;
      }
    }
  }

  const mobileErr = validateMobileValue(input.mobile, 'Mobile number');
  if (mobileErr) errors.mobile = mobileErr;

  const dobStr = (input.dateOfBirth ?? '').trim();
  if (dobStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dobStr)) {
      errors.dateOfBirth = 'Date of birth must be in YYYY-MM-DD format.';
    } else {
      const dob = new Date(`${dobStr}T00:00:00Z`);
      const now = new Date();
      const minAgeCutoff = new Date(Date.UTC(now.getUTCFullYear() - 14, now.getUTCMonth(), now.getUTCDate()));
      if (Number.isNaN(dob.getTime()) || dob >= now || dob.getUTCFullYear() < 1950) {
        errors.dateOfBirth = 'Enter a valid date of birth in the past (1950 or later).';
      } else if (dob > minAgeCutoff) {
        errors.dateOfBirth = 'Student must be at least 14 years old.';
      }
    }
  }

  if (input.gender !== undefined && !input.gender.trim()) {
    errors.gender = 'Please select a gender.';
  }

  const adm = (input.admissionNumber ?? '').trim();
  if (adm) {
    if (!STUDENT_ADM_REGEX.test(adm)) {
      errors.admissionNumber = 'Admission number must be 3–32 characters (letters, numbers, "/", "-", or "_" only).';
    } else if (options?.existingStudents) {
      const dupAdm = options.existingStudents.find(
        (s) => s.id !== options.editingId && (s.admissionNumber ?? '').trim().toUpperCase() === adm.toUpperCase()
      );
      if (dupAdm) {
        errors.admissionNumber = `Admission number "${adm}" is already assigned to ${dupAdm.rollNumber}.`;
      }
    }
  }

  const gName = (input.guardianName ?? '').trim();
  if (gName) {
    const gNameErr = validatePersonNameValue(gName, 'Guardian name');
    if (gNameErr) errors.guardianName = gNameErr;
  }

  const gMob = (input.guardianMobile ?? '').trim();
  if (gMob) {
    const gMobErr = validateMobileValue(gMob, 'Guardian mobile');
    if (gMobErr) errors.guardianMobile = gMobErr;
  }

  if (!(input.branchId ?? '').trim()) {
    errors.branchId = 'Please select a branch.';
  }

  if (!(input.entryType ?? '').trim()) {
    errors.entryType = 'Please select an admission type / joining semester.';
  }

  if (!(input.batchId ?? '').trim()) {
    errors.batchId = 'Please select a batch / section.';
  }

  const pwd = (input.password ?? '').trim();
  if (pwd && (pwd.length < 6 || pwd.length > 72)) {
    errors.password = 'Initial password must be between 6 and 72 characters.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedRoll: roll || undefined,
  };
}

export function validateStudentRegistrationFields(input: {
  name: string;
  email: string;
  mobile: string;
}): { valid: boolean; field?: string; message?: string } {
  const nameErr = validatePersonNameValue(input.name, 'Full name');
  if (nameErr) return { valid: false, field: 'name', message: nameErr };
  const emailErr = validateEmailValue(input.email, 'Institutional email');
  if (emailErr) return { valid: false, field: 'email', message: emailErr };
  const mobileErr = validateMobileValue(input.mobile, 'Mobile number');
  if (mobileErr) return { valid: false, field: 'mobile', message: mobileErr };
  return { valid: true };
}

export type DepartmentFormField = 'code' | 'name';
export type DepartmentFieldErrors = Partial<Record<DepartmentFormField | 'form', string>>;

const ACADEMIC_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{0,14}[A-Z0-9]$/;
const ACADEMIC_TITLE_REGEX = /^[\p{L}][\p{L}0-9\s&.,'()+/:_-]{1,119}$/u;
const SUBJECT_TITLE_REGEX = /^[\p{L}0-9][\p{L}0-9\s&.,'()+/:_-]{1,119}$/u;
const SECTION_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s._/()\-]{0,38}[A-Za-z0-9)]$|^[A-Za-z0-9]$/;

/** Returns a human-readable academic study year label derived from a semester number. */
export function formatDerivedAcademicYear(semesterNumber: number): string {
  const yr = Math.max(1, Math.ceil((semesterNumber || 1) / 2));
  const mod10 = yr % 10;
  const mod100 = yr % 100;
  const suffix = mod10 === 1 && mod100 !== 11 ? 'st' : mod10 === 2 && mod100 !== 12 ? 'nd' : mod10 === 3 && mod100 !== 13 ? 'rd' : 'th';
  return `${yr}${suffix} Year`;
}

/** Shared validator for Academic Code + Name entities (Department, Course, Branch, Subject). */
function validateAcademicCodeAndNameFields(
  input: { code: string; name: string },
  entityLabel: string,
  options?: {
    existing?: Array<{ id: string; code: string; name: string }>;
    editingId?: string | null;
    checkDuplicateName?: boolean;
    allowNumericStartName?: boolean;
  }
): {
  valid: boolean;
  errors: DepartmentFieldErrors;
  normalizedCode?: string;
  normalizedName?: string;
} {
  const errors: DepartmentFieldErrors = {};
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  const titleRegex = options?.allowNumericStartName ? SUBJECT_TITLE_REGEX : ACADEMIC_TITLE_REGEX;

  if (!code) {
    errors.code = `${entityLabel} code is required.`;
  } else if (!ACADEMIC_CODE_REGEX.test(code)) {
    errors.code = 'Code must be 2–16 characters (letters, digits, hyphens, or underscores, no spaces).';
  } else if (options?.existing) {
    const dupCode = options.existing.find(
      (r) => r.id !== options.editingId && r.code.trim().toUpperCase() === code
    );
    if (dupCode) {
      errors.code = `${entityLabel} code "${code}" is already assigned to ${dupCode.name}.`;
    }
  }

  if (!name) {
    errors.name = `${entityLabel} name is required.`;
  } else if (name.length < 2 || name.length > 120 || !titleRegex.test(name) || !/\p{L}/u.test(name)) {
    errors.name = 'Name must be 2–120 characters and include letters.';
  } else if (options?.checkDuplicateName && options?.existing) {
    const dupName = options.existing.find(
      (r) => r.id !== options.editingId && r.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (dupName) {
      errors.name = `${entityLabel} "${dupName.name}" already exists (Code: ${dupName.code}).`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedCode: code || undefined,
    normalizedName: name || undefined,
  };
}

/**
 * Validates department code and display name against format and uniqueness rules.
 */
export function validateDepartmentFormFields(
  input: { code: string; name: string },
  options?: {
    existingDepartments?: Array<{ id: string; code: string; name: string }>;
    editingId?: string | null;
  }
): {
  valid: boolean;
  errors: DepartmentFieldErrors;
  normalizedCode?: string;
  normalizedName?: string;
} {
  return validateAcademicCodeAndNameFields(input, 'Department', {
    existing: options?.existingDepartments,
    editingId: options?.editingId,
    checkDuplicateName: true,
  });
}

export type AcademicEntityFieldErrors = Partial<
  Record<
    | 'code'
    | 'name'
    | 'label'
    | 'number'
    | 'departmentId'
    | 'courseId'
    | 'branchId'
    | 'semesterId'
    | 'academicYearId'
    | 'regulationName'
    | 'minElectives'
    | 'maxElectives'
    | 'dates'
    | 'semesters'
    | 'template'
    | 'credits'
    | 'maxMarks'
    | 'form',
    string
  >
>;

/** Validates Academic Year label ("YYYY-YYYY") and uniqueness. */
export function validateAcademicYearFields(
  input: { label: string },
  options?: { existingYears?: Array<{ id: string; label: string }>; editingId?: string | null }
): { valid: boolean; errors: AcademicEntityFieldErrors; normalizedLabel?: string } {
  const errors: AcademicEntityFieldErrors = {};
  const label = input.label.trim();
  const m = /^(\d{4})-(\d{4})$/.exec(label);
  if (!label) {
    errors.label = 'Academic year label is required.';
  } else if (!m) {
    errors.label = 'Use YYYY-YYYY format (e.g., 2026-2027).';
  } else {
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (start < 2000 || end > 2100 || end <= start || end - start > 6) {
      errors.label = 'End year must be 1–6 years after start year (2000–2100).';
    } else if (options?.existingYears?.some((y) => y.id !== options.editingId && y.label.trim() === label)) {
      errors.label = `Academic year "${label}" already exists.`;
    }
  }
  return { valid: Object.keys(errors).length === 0, errors, normalizedLabel: label || undefined };
}

/** Validates Course fields including parent active department. */
export function validateCourseFormFields(
  input: { code: string; name: string; departmentId: string },
  options?: { existingCourses?: Array<{ id: string; code: string; name: string }>; editingId?: string | null }
): { valid: boolean; errors: AcademicEntityFieldErrors; normalizedCode?: string; normalizedName?: string } {
  const base = validateAcademicCodeAndNameFields(input, 'Course', {
    existing: options?.existingCourses,
    editingId: options?.editingId,
  });
  const errors: AcademicEntityFieldErrors = { ...base.errors };
  if (!input.departmentId.trim()) errors.departmentId = 'Select an active department.';
  return { valid: Object.keys(errors).length === 0, errors, normalizedCode: base.normalizedCode, normalizedName: base.normalizedName };
}

/** Validates Branch fields including parent course and active department. */
export function validateBranchFormFields(
  input: { code: string; name: string; courseId: string; departmentId: string },
  options?: { existingBranches?: Array<{ id: string; code: string; name: string }>; editingId?: string | null }
): { valid: boolean; errors: AcademicEntityFieldErrors; normalizedCode?: string; normalizedName?: string } {
  const base = validateAcademicCodeAndNameFields(input, 'Branch', {
    existing: options?.existingBranches,
    editingId: options?.editingId,
  });
  const errors: AcademicEntityFieldErrors = { ...base.errors };
  if (!input.courseId.trim()) errors.courseId = 'Select a parent course.';
  if (!input.departmentId.trim()) errors.departmentId = 'Select an active department.';
  return { valid: Object.keys(errors).length === 0, errors, normalizedCode: base.normalizedCode, normalizedName: base.normalizedName };
}

/** Validates Semester creation & rename fields. */
export function validateSemesterFields(
  input: { number: number; label: string },
  options?: { existingSemesters?: Array<{ id: string; number: number; label: string }>; editingId?: string | null }
): { valid: boolean; errors: AcademicEntityFieldErrors; normalizedLabel?: string } {
  const errors: AcademicEntityFieldErrors = {};
  const num = Number(input.number);
  const label = input.label.trim();
  if (!Number.isInteger(num) || num < 1 || num > 12) {
    errors.number = 'Semester number must be an integer between 1 and 12.';
  } else if (options?.existingSemesters?.some((s) => s.id !== options.editingId && s.number === num)) {
    errors.number = `Semester ${num} already exists.`;
  }
  if (!label || label.length < 2 || label.length > 40) {
    errors.label = 'Semester label must be 2–40 characters.';
  }
  return { valid: Object.keys(errors).length === 0, errors, normalizedLabel: label || undefined };
}

/** Parses and validates single or comma-separated section / batch names. */
export function validateSectionBatchFields(
  input: { namesRaw: string; branchId: string; semesterId: string; academicYearId: string },
  options?: {
    existingBatches?: Array<{ id: string; name: string; branchId: string; semesterId: string; academicYearId: string }>;
    editingId?: string | null;
  }
): { valid: boolean; errors: AcademicEntityFieldErrors; normalizedNames?: string[] } {
  const errors: AcademicEntityFieldErrors = {};
  if (!input.academicYearId.trim()) errors.academicYearId = 'Select an academic year.';
  if (!input.branchId.trim()) errors.branchId = 'Select a branch.';
  if (!input.semesterId.trim()) errors.semesterId = 'Select a semester.';

  const parts = input.namesRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const normalizedNames: string[] = [];

  if (parts.length === 0) {
    errors.name = 'Enter at least one section / batch name (e.g., Sec A or A, B, C).';
  } else if (options?.editingId && parts.length > 1) {
    errors.name = 'Enter a single section name when renaming.';
  } else if (parts.length > 20) {
    errors.name = 'Create up to 20 sections at a time.';
  } else {
    for (const part of parts) {
      if (part.length > 40 || !SECTION_NAME_REGEX.test(part)) {
        errors.name = `Invalid section name "${part}" (1–40 letters, digits, spaces, ".", "-", "_", "/", or parentheses).`;
        break;
      }
      const key = part.toUpperCase();
      if (seen.has(key)) {
        errors.name = `Duplicate section name "${part}" in your list.`;
        break;
      }
      seen.add(key);
      if (
        options?.existingBatches?.some(
          (b) =>
            b.id !== options.editingId &&
            b.branchId === input.branchId &&
            b.semesterId === input.semesterId &&
            b.academicYearId === input.academicYearId &&
            b.name.trim().toUpperCase() === key
        )
      ) {
        errors.name = `Section "${part}" already exists for this branch, semester, and academic year.`;
        break;
      }
      normalizedNames.push(part);
    }
  }
  return { valid: Object.keys(errors).length === 0, errors, normalizedNames };
}

/** Validates Subject creation & editing fields including elective semester rules. */
export function validateSubjectFormFields(
  input: {
    code: string;
    name: string;
    branchId: string;
    semesterId: string;
    credits: number;
    maxMarks: number;
    isElective: boolean;
  },
  options?: {
    existingSubjects?: Array<{ id: string; code: string; name: string }>;
    curriculumSemesters?: Array<{ semesterId: string; semesterNumber: number; hasElectives: boolean; structureType: string }>;
    semesters?: Array<{ id: string; number: number; label: string }>;
    editingId?: string | null;
  }
): { valid: boolean; errors: AcademicEntityFieldErrors; normalizedCode?: string; normalizedName?: string } {
  const base = validateAcademicCodeAndNameFields(input, 'Subject', {
    existing: options?.existingSubjects,
    editingId: options?.editingId,
    allowNumericStartName: true,
  });
  const errors: AcademicEntityFieldErrors = { ...base.errors };
  if (!input.branchId.trim()) errors.branchId = 'Select a branch.';
  if (!input.semesterId.trim()) {
    errors.semesterId = 'Select a semester.';
  } else if (input.isElective) {
    const matchingCurSems = options?.curriculumSemesters?.filter((x) => x.semesterId === input.semesterId) ?? [];
    const sem = options?.semesters?.find((s) => s.id === input.semesterId);
    const allowed = matchingCurSems.length > 0 ? matchingCurSems.some((x) => x.hasElectives) : Boolean(sem && sem.number >= 5 && sem.number <= 7);
    if (!allowed) {
      errors.semesterId = 'Electives are restricted to Elective semesters (5–7).';
    }
  }
  const credits = Number(input.credits);
  if (!Number.isInteger(credits) || credits < 1 || credits > 10) {
    errors.credits = 'Credits must be 1–10.';
  }
  const maxMarks = Number(input.maxMarks);
  if (!Number.isInteger(maxMarks) || maxMarks < 10 || maxMarks > 500) {
    errors.maxMarks = 'Max marks must be 10–500.';
  }
  return { valid: Object.keys(errors).length === 0, errors, normalizedCode: base.normalizedCode, normalizedName: base.normalizedName };
}

/** Validates Curriculum Structure creation fields (AY, Course, Branch, Regulation, Name). */
export function validateCurriculumStructureFields(
  input: {
    name: string;
    academicYearId: string;
    courseId: string;
    branchId: string;
    regulationName: string;
  },
  options?: { existingStructures?: Array<{ academicYearId: string; courseId: string; branchId?: string; regulationName: string; name: string }> }
): { valid: boolean; errors: AcademicEntityFieldErrors; normalizedName?: string; normalizedRegulation?: string } {
  const errors: AcademicEntityFieldErrors = {};
  const normalizedName = input.name.trim().replace(/\s+/g, ' ');
  const normalizedRegulation = input.regulationName.trim().toUpperCase();
  if (!normalizedName || normalizedName.length < 3 || normalizedName.length > 100) {
    errors.name = 'Curriculum name must be 3–100 characters.';
  }
  if (!input.academicYearId.trim()) errors.academicYearId = 'Select an academic year.';
  if (!input.courseId.trim()) errors.courseId = 'Select a course.';
  if (!input.branchId.trim()) errors.branchId = 'Select a branch so Sem 5–7 electives can link properly.';
  if (!normalizedRegulation || normalizedRegulation.length < 2 || normalizedRegulation.length > 20) {
    errors.regulationName = 'Enter a regulation code (e.g. R26).';
  }
  if (
    options?.existingStructures?.some(
      (s) =>
        s.academicYearId === input.academicYearId &&
        s.courseId === input.courseId &&
        (s.branchId ?? '') === input.branchId &&
        s.regulationName.toUpperCase() === normalizedRegulation
    )
  ) {
    errors.form = `A curriculum structure for this branch & regulation (${normalizedRegulation}) already exists.`;
  }
  return { valid: Object.keys(errors).length === 0, errors, normalizedName, normalizedRegulation };
}

/** Validates Curriculum Semester rules including elective min/max and selection window dates. */
export function validateCurriculumSemesterRuleFields(input: {
  structureType: 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR';
  minElectives: number;
  maxElectives: number;
  selectionStartDate?: string;
  selectionEndDate?: string;
  changeDeadlineDate?: string;
}): { valid: boolean; errors: AcademicEntityFieldErrors } {
  const errors: AcademicEntityFieldErrors = {};
  if (input.structureType === 'ELECTIVE') {
    const min = Number(input.minElectives);
    const max = Number(input.maxElectives);
    if (!Number.isInteger(min) || min < 1 || min > 8) {
      errors.minElectives = 'Min electives must be 1–8.';
    }
    if (!Number.isInteger(max) || max < 1 || max > 10 || (!errors.minElectives && max < min)) {
      errors.maxElectives = 'Max electives must be >= min electives (up to 10).';
    }
    if (input.selectionStartDate && input.selectionEndDate && input.selectionEndDate < input.selectionStartDate) {
      errors.dates = 'Selection end date cannot be before start date.';
    } else if (input.selectionStartDate && input.changeDeadlineDate && input.changeDeadlineDate < input.selectionStartDate) {
      errors.dates = 'Change deadline cannot be before selection start date.';
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export const ALLOWED_FACULTY_DESIGNATIONS = [
  'Assistant Professor',
  'Associate Professor',
  'Professor',
  'Lecturer',
  'Visiting Faculty',
] as const;

export type FacultyFormField =
  | 'name'
  | 'institutionalEmail'
  | 'mobile'
  | 'facultyCode'
  | 'departmentId'
  | 'designation';

export type FacultyFieldErrors = Partial<Record<FacultyFormField | 'form', string>>;

const FACULTY_NAME_REGEX = /^[\p{L}][\p{L}\s.'-]{1,119}$/u;
const FACULTY_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,22}[A-Za-z0-9]$/;
const FACULTY_EMAIL_REGEX =
  /^[a-z0-9](?:[a-z0-9._%+-]*[a-z0-9])?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

export function parseFacultyHodFlag(raw: string): { valid: boolean; value: boolean } {
  const s = raw.trim().toLowerCase();
  if (s === '' || s === 'false' || s === 'no' || s === '0') return { valid: true, value: false };
  if (s === 'true' || s === 'yes' || s === '1' || s === 'hod') return { valid: true, value: true };
  return { valid: false, value: false };
}

export function validateFacultyFormFields(
  input: {
    name: string;
    institutionalEmail: string;
    mobile: string;
    facultyCode?: string;
    departmentId?: string;
    designation: string;
  },
  options?: {
    existingFaculty?: Array<{ id: string; institutionalEmail: string; facultyCode: string }>;
    editingId?: string | null;
    skipDepartmentCheck?: boolean;
  }
): {
  valid: boolean;
  errors: FacultyFieldErrors;
  firstMessage?: string;
  canonicalDesignation?: string;
  normalizedCode?: string;
} {
  const errors: FacultyFieldErrors = {};

  const name = input.name.trim();
  if (!name) {
    errors.name = 'Faculty name is required.';
  } else if (name.length < 2 || name.length > 120 || !FACULTY_NAME_REGEX.test(name)) {
    errors.name =
      "Enter 2–120 letters only (spaces, periods '.', hyphens '-', and apostrophes '\'' allowed).";
  }

  const email = input.institutionalEmail.trim().toLowerCase();
  if (!email) {
    errors.institutionalEmail = 'Institutional email is required.';
  } else if (email.length > 160 || email.includes('..') || !FACULTY_EMAIL_REGEX.test(email)) {
    errors.institutionalEmail = 'Enter a valid institutional email (e.g., meera.k@ashoka.edu).';
  } else if (options?.existingFaculty) {
    const dupEmail = options.existingFaculty.find(
      (f) => f.id !== options.editingId && f.institutionalEmail.trim().toLowerCase() === email
    );
    if (dupEmail) {
      errors.institutionalEmail = `Email "${email}" is already assigned to ${dupEmail.facultyCode}.`;
    }
  }

  const mobile = input.mobile.trim();
  const digits = mobile.replace(/\D/g, '');
  if (!mobile) {
    errors.mobile = 'Mobile number is required.';
  } else if (!/^[+\d\s()-]+$/.test(mobile) || digits.length < 10 || digits.length > 15) {
    errors.mobile = 'Mobile number must contain 10 to 15 digits (e.g., +91 98201 44510).';
  } else if (/^(\d)\1+$/.test(digits) || /^(\d)\1+$/.test(digits.slice(-10))) {
    errors.mobile = 'Enter a valid mobile number; repeated identical digits are not allowed.';
  }

  const rawCode = (input.facultyCode ?? '').trim().toUpperCase();
  if (rawCode) {
    if (!FACULTY_CODE_REGEX.test(rawCode)) {
      errors.facultyCode =
        'Faculty code must be 3–24 characters (letters, numbers, "-" or "_" only, no spaces).';
    } else if (options?.existingFaculty) {
      const dupCode = options.existingFaculty.find(
        (f) => f.id !== options.editingId && f.facultyCode.trim().toUpperCase() === rawCode
      );
      if (dupCode) {
        errors.facultyCode = `Faculty code "${rawCode}" is already used by another faculty member.`;
      }
    }
  }

  if (!options?.skipDepartmentCheck && !(input.departmentId ?? '').trim()) {
    errors.departmentId = 'Please select an active department.';
  }

  const rawDesig = input.designation.trim();
  let canonicalDesignation: string | undefined;
  if (!rawDesig) {
    errors.designation = 'Designation is required.';
  } else {
    const matched = ALLOWED_FACULTY_DESIGNATIONS.find((d) => d.toLowerCase() === rawDesig.toLowerCase());
    if (!matched) {
      errors.designation = `Choose one of: ${ALLOWED_FACULTY_DESIGNATIONS.join(', ')}.`;
    } else {
      canonicalDesignation = matched;
    }
  }

  const firstMessage = Object.values(errors)[0];
  return {
    valid: Object.keys(errors).length === 0,
    errors,
    firstMessage,
    canonicalDesignation,
    normalizedCode: rawCode || undefined,
  };
}

export function validateFacultyRegistrationFields(input: {
  name: string;
  email: string;
  mobile: string;
  designation: string;
}): { valid: boolean; field?: string; message?: string } {
  const res = validateFacultyFormFields(
    {
      name: input.name,
      institutionalEmail: input.email,
      mobile: input.mobile,
      designation: input.designation,
    },
    { skipDepartmentCheck: true }
  );
  const firstKey = Object.keys(res.errors)[0] as FacultyFormField | undefined;
  return {
    valid: res.valid,
    field: firstKey === 'institutionalEmail' ? 'email' : firstKey,
    message: res.firstMessage,
  };
}

export function computeRoomGridSeat(
  seatIndexOneBased: number,
  columnsCount = 6
): { rowLabel: string; colNumber: number; seatCode: string } {
  const cols = Math.max(1, columnsCount);
  const idx = Math.max(0, seatIndexOneBased - 1);
  const rowIdx = Math.floor(idx / cols);
  const colNumber = (idx % cols) + 1;
  const rowLabel = String.fromCharCode(65 + (rowIdx % 26));
  return { rowLabel, colNumber, seatCode: `${rowLabel}${colNumber}` };
}

export function addIsoDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface ExamScheduleCell {
  subjectId: string;
  date: string;
  shift: string;
}

export function packExamSchedule(
  subjectIds: string[],
  examStartDate: string,
  shifts: string[]
): ExamScheduleCell[] {
  const dayShifts = shifts.length > 0 ? shifts : ['Morning (09:30 - 12:30)'];
  return subjectIds.map((subjectId, i) => ({
    subjectId,
    date: addIsoDays(examStartDate, Math.floor(i / dayShifts.length)),
    shift: dayShifts[i % dayShifts.length],
  }));
}

export interface ExamScheduleClash {
  date: string;
  shift: string;
  subjectIdA: string;
  subjectIdB: string;
  sharedRegistrants: number;
  description: string;
}

export function detectExamScheduleClashes(
  cells: Array<{ subjectId: string; date: string; shift: string }>,
  registrations: Array<{ subjectIds: string[] }>
): ExamScheduleClash[] {
  const clashes: ExamScheduleClash[] = [];
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      const a = cells[i];
      const b = cells[j];
      if (a.date !== b.date || a.shift !== b.shift) continue;
      const shared = registrations.filter(
        (r) => r.subjectIds.includes(a.subjectId) && r.subjectIds.includes(b.subjectId)
      ).length;
      if (shared > 0) {
        clashes.push({
          date: a.date,
          shift: a.shift,
          subjectIdA: a.subjectId,
          subjectIdB: b.subjectId,
          sharedRegistrants: shared,
          description: `${shared} registered candidate(s) sit both subjects on ${a.date} (${a.shift})`,
        });
      }
    }
  }
  return clashes;
}

export function computeEffectiveSeatingCapacity(rooms: Array<{ capacity: number }>, step = 1): number {
  return rooms.reduce((acc, r) => acc + Math.floor((r.capacity + step - 1) / step), 0);
}

export interface ClassTimetableConflict {
  type: 'FACULTY_CLASH' | 'ROOM_CLASH' | 'BATCH_CLASH' | 'NON_CONSECUTIVE_LAB';
  entryAId: string;
  entryBId?: string;
  dayOfWeek: string;
  overlapPeriods: number[];
  description: string;
}

export function detectClassTimetableConflicts(
  entries: Array<{
    id: string;
    dayOfWeek: string;
    periodNumbers: number[];
    facultyId: string;
    batchId: string;
    roomLabel: string;
    classType?: string;
  }>
): ClassTimetableConflict[] {
  const conflicts: ClassTimetableConflict[] = [];
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i];
    const sorted = [...a.periodNumbers].sort((x, y) => x - y);
    if (sorted.length > 1) {
      for (let k = 1; k < sorted.length; k++) {
        if (sorted[k] !== sorted[k - 1] + 1) {
          conflicts.push({
            type: 'NON_CONSECUTIVE_LAB',
            entryAId: a.id,
            dayOfWeek: a.dayOfWeek,
            overlapPeriods: sorted,
            description: `Multi-period ${a.classType ?? 'LAB'} on ${a.dayOfWeek} must use consecutive periods`,
          });
          break;
        }
      }
    }
    for (let j = i + 1; j < entries.length; j++) {
      const b = entries[j];
      if (a.dayOfWeek !== b.dayOfWeek) continue;
      const overlap = a.periodNumbers.filter((p) => b.periodNumbers.includes(p));
      if (overlap.length === 0) continue;
      if (a.facultyId === b.facultyId) {
        conflicts.push({
          type: 'FACULTY_CLASH',
          entryAId: a.id,
          entryBId: b.id,
          dayOfWeek: a.dayOfWeek,
          overlapPeriods: overlap,
          description: `Faculty clash on ${a.dayOfWeek} Period ${overlap.join(', ')}`,
        });
      }
      if (a.roomLabel.trim().toLowerCase() === b.roomLabel.trim().toLowerCase()) {
        conflicts.push({
          type: 'ROOM_CLASH',
          entryAId: a.id,
          entryBId: b.id,
          dayOfWeek: a.dayOfWeek,
          overlapPeriods: overlap,
          description: `Room ${a.roomLabel} double-booked on ${a.dayOfWeek} Period ${overlap.join(', ')}`,
        });
      }
      if (a.batchId === b.batchId) {
        conflicts.push({
          type: 'BATCH_CLASH',
          entryAId: a.id,
          entryBId: b.id,
          dayOfWeek: a.dayOfWeek,
          overlapPeriods: overlap,
          description: `Batch clash on ${a.dayOfWeek} Period ${overlap.join(', ')}`,
        });
      }
    }
  }
  return conflicts;
}

export const DEFAULT_ATTENDANCE_STATUS_CONFIGS: AttendanceStatusConfig[] = [
  { code: 'Present', label: 'Present', countsAsAttended: true, weight: 1.0 },
  { code: 'Absent', label: 'Absent', countsAsAttended: false, weight: 0.0 },
  { code: 'Late', label: 'Late', countsAsAttended: true, weight: 1.0 },
  { code: 'On Duty', label: 'On Duty (OD)', countsAsAttended: true, weight: 1.0 },
  { code: 'Medical Leave', label: 'Medical Leave', countsAsAttended: false, weight: 0.0 },
];

export function computeWeightedSessionTotals(
  items: Array<{ status: AttendanceRecordStatus | string; periodCount?: number }>,
  statusConfigs: AttendanceStatusConfig[] = DEFAULT_ATTENDANCE_STATUS_CONFIGS,
  practicalCountingMode: 'PERIOD_WISE' | 'SESSION_WISE' = 'PERIOD_WISE',
  rounding: InstitutionSettings['roundingMethod'] = 'Round Nearest'
): { attended: number; conducted: number; percentage: number } {
  const weights: Record<string, number> = { Unmarked: 0 };
  statusConfigs.forEach((c) => {
    weights[c.code] = c.countsAsAttended ? c.weight : 0;
  });
  let attended = 0;
  let conducted = 0;
  for (const item of items) {
    if (item.status === 'Unmarked') continue;
    const unit = practicalCountingMode === 'PERIOD_WISE' ? Math.max(1, item.periodCount ?? 1) : 1;
    conducted += unit;
    attended += unit * (weights[item.status] ?? 0);
  }
  const roundedAttended = Math.round(attended * 100) / 100;
  return {
    attended: roundedAttended,
    conducted,
    percentage: computeAttendancePct(roundedAttended, conducted, rounding),
  };
}

export function normalizeAttendanceStatusLabel(
  raw?: string
): Exclude<AttendanceRecordStatus, 'Unmarked'> | null {
  const s = (raw ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (s === 'present' || s === 'p') return 'Present';
  if (s === 'absent' || s === 'a') return 'Absent';
  if (s === 'late' || s === 'l') return 'Late';
  if (s === 'on duty' || s === 'od') return 'On Duty';
  if (s === 'medical leave' || s === 'medical' || s === 'ml') return 'Medical Leave';
  return null;
}

export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export async function parseSpreadsheetMatrix(file: File): Promise<string[][]> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx')) {
    const text = await file.text();
    return text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => parseCsvLine(line));
  }

  // Lightweight browser .xlsx parser (reads Stored & Deflate ZIP entries via DecompressionStream)
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const decoder = new TextDecoder('utf-8');
  const xmlFiles = new Map<string, string>();
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const comp = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const start = offset + 30 + nameLen + extraLen;
    const end = start + compSize;
    if (end > bytes.length) break;
    if (name === 'xl/sharedStrings.xml' || name === 'xl/worksheets/sheet1.xml') {
      const slice = bytes.subarray(start, end);
      if (comp === 0) {
        xmlFiles.set(name, decoder.decode(slice));
      } else if (comp === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(slice);
        writer.close();
        const out = await new Response(ds.readable).text();
        xmlFiles.set(name, out);
      }
    }
    offset = end;
  }

  const shared: string[] = [];
  (xmlFiles.get('xl/sharedStrings.xml') ?? '').replace(/<si>([\s\S]*?)<\/si>/g, (_, inner: string) => {
    const text = Array.from(inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)).map((m) => m[1]).join('');
    shared.push(text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
    return '';
  });

  const rows: string[][] = [];
  (xmlFiles.get('xl/worksheets/sheet1.xml') ?? '').replace(/<row[^>]*>([\s\S]*?)<\/row>/g, (_, rInner: string) => {
    const cells: string[] = [];
    rInner.replace(/<c\b([^>]*)>([\s\S]*?)<\/c>/g, (__, attrs: string, cInner: string) => {
      const tMatch = attrs.match(/t="([^"]+)"/);
      const vMatch = cInner.match(/<v>([\s\S]*?)<\/v>/);
      const iMatch = cInner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/);
      let val = vMatch ? vMatch[1] : iMatch ? iMatch[1] : '';
      if (tMatch?.[1] === 's' && vMatch) val = shared[Number(vMatch[1])] ?? '';
      cells.push(val.trim());
      return '';
    });
    if (cells.some((c) => c.length > 0)) rows.push(cells);
    return '';
  });
  return rows;
}

export async function parseAttendanceSpreadsheetFile(
  file: File
): Promise<Array<{ rollNumber: string; status: string }>> {
  const rows = await parseSpreadsheetMatrix(file);
  const dataRows = rows[0]?.some((c) => c.toLowerCase().includes('roll')) ? rows.slice(1) : rows;
  return dataRows.map((c) => ({ rollNumber: c[0] ?? '', status: c[1] ?? '' }));
}

export type ParsedStudentSpreadsheetRow = {
  rollNumber: string;
  name: string;
  email: string;
  mobile: string;
  admissionNumber: string;
  branchCode: string;
  semesterNumber: string;
  gender: string;
  columnCount: number;
};

function mapMatrixToStudentRows(rows: string[][]): ParsedStudentSpreadsheetRow[] {
  if (rows.length === 0) return [];
  const headerCells = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader = headerCells.some((c) => c.includes('email') || c.includes('name') || c.includes('roll'));
  const colIdx = (matchers: string[], fallbackIdx: number): number =>
    hasHeader ? headerCells.findIndex((h) => matchers.some((m) => h.includes(m))) : fallbackIdx;
  const iRoll = colIdx(['roll'], 0);
  const iName = colIdx(['name'], 1);
  const iEmail = colIdx(['email'], 2);
  const iMobile = colIdx(['mobile', 'phone'], 3);
  const iAdm = colIdx(['admission'], 4);
  const iBranch = colIdx(['branch'], 5);
  const iSem = colIdx(['semester', 'sem'], 6);
  const iGender = colIdx(['gender'], 7);
  const cell = (r: string[], idx: number) => (idx >= 0 ? (r[idx] ?? '').trim() : '');
  const dataRows = hasHeader ? rows.slice(1) : rows;
  return dataRows.map((c) => ({
    rollNumber: cell(c, iRoll),
    name: cell(c, iName),
    email: cell(c, iEmail),
    mobile: cell(c, iMobile),
    admissionNumber: cell(c, iAdm),
    branchCode: cell(c, iBranch),
    semesterNumber: cell(c, iSem),
    gender: cell(c, iGender),
    columnCount: c.length,
  }));
}

export function parseStudentCsvText(text: string): ParsedStudentSpreadsheetRow[] {
  const matrix = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => parseCsvLine(line));
  return mapMatrixToStudentRows(matrix);
}

export async function parseStudentSpreadsheetFile(file: File): Promise<ParsedStudentSpreadsheetRow[]> {
  const rows = await parseSpreadsheetMatrix(file);
  return mapMatrixToStudentRows(rows);
}

export type ParsedFacultySpreadsheetRow = {
  name: string;
  email: string;
  mobile: string;
  departmentCode: string;
  designation: string;
  facultyCode: string;
  hodRaw: string;
  isDepartmentHead: boolean;
  columnCount: number;
};

function mapMatrixToFacultyRows(rows: string[][]): ParsedFacultySpreadsheetRow[] {
  const dataRows = rows[0]?.some((c) => c.toLowerCase().includes('email') || c.toLowerCase().includes('name'))
    ? rows.slice(1)
    : rows;
  return dataRows.map((c) => {
    const hodRaw = (c[6] ?? '').trim();
    const parsedHod = parseFacultyHodFlag(hodRaw);
    return {
      name: (c[0] ?? '').trim(),
      email: (c[1] ?? '').trim(),
      mobile: (c[2] ?? '').trim(),
      departmentCode: (c[3] ?? '').trim(),
      designation: (c[4] ?? '').trim(),
      facultyCode: (c[5] ?? '').trim(),
      hodRaw,
      isDepartmentHead: parsedHod.value,
      columnCount: c.length,
    };
  });
}

export function parseFacultyCsvText(text: string): ParsedFacultySpreadsheetRow[] {
  const matrix = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => parseCsvLine(line));
  return mapMatrixToFacultyRows(matrix);
}

export async function parseFacultySpreadsheetFile(file: File): Promise<ParsedFacultySpreadsheetRow[]> {
  const rows = await parseSpreadsheetMatrix(file);
  return mapMatrixToFacultyRows(rows);
}

const FEMALE_FIRST_NAMES = new Set([
  'priya',
  'meera',
  'ananya',
  'diya',
  'sneha',
  'neha',
  'riya',
  'kavya',
  'pooja',
  'shreya',
  'aditi',
  'nisha',
  'divya',
  'aishwarya',
  'lakshmi',
  'anjali',
]);

export function getUserAvatarPath(
  user?: { name?: string; gender?: string; avatarUrl?: string } | null,
  fallbackGender?: string
): string {
  if (user?.avatarUrl) return user.avatarUrl;
  const g = (user?.gender || fallbackGender || '').trim().toLowerCase();
  if (g === 'female' || g === 'f') return '/avatars/female.svg';
  if (g === 'male' || g === 'm') return '/avatars/male.svg';
  const cleaned = (user?.name ?? '').trim().toLowerCase().replace(/^(dr\.|prof\.|mr\.|ms\.|mrs\.)\s+/i, '');
  const firstWord = cleaned.split(/\s+/)[0] ?? '';
  return FEMALE_FIRST_NAMES.has(firstWord) ? '/avatars/female.svg' : '/avatars/male.svg';
}

// ---- Razorpay sandbox QR display helpers (no verification secret in client bundle) ----

export function toUpiUri(orderId: string, amountRupees: number, payeeName = 'Ashoka University'): string {
  const params = new URLSearchParams({
    pa: 'ashokacms@hdfcbank',
    pn: payeeName,
    am: amountRupees.toFixed(2),
    cu: 'INR',
    tn: orderId,
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * Deterministic pseudo-QR bitmap (n x n) seeded by the order id — a visual
 * stand-in for a real gateway QR code in the dummy scanner flow.
 */
export function pseudoQrCells(seed: string, size = 21): boolean[][] {
  const cells: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  let h = 2166136261;
  const next = () => {
    h = Math.imul(h ^ seed.charCodeAt(h % seed.length), 2654435761) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    return h / 0xffffffff;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) cells[y][x] = next() > 0.5;
  }
  // Finder patterns (three corner squares) so it reads as a QR code
  const finder = (ox: number, oy: number) => {
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const edge = x === 0 || x === 6 || y === 0 || y === 6;
        const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        cells[oy + y][ox + x] = edge || core;
      }
    }
    for (let y = -1; y <= 7; y++) {
      for (let x = -1; x <= 7; x++) {
        const py = oy + y;
        const px = ox + x;
        if (py < 0 || px < 0 || py >= size || px >= size) continue;
        if (x === -1 || x === 7 || y === -1 || y === 7) cells[py][px] = false;
      }
    }
  };
  finder(0, 0);
  finder(size - 7, 0);
  finder(0, size - 7);
  return cells;
}

export const ASSIGNMENT_ALLOWED_FORMATS = [
  'pdf',
  'doc',
  'docx',
  'txt',
  'rtf',
  'ppt',
  'pptx',
  'xls',
  'xlsx',
  'csv',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
];

export function validateAssignmentFile(
  fileName: string,
  fileSizeBytes: number,
  maxFileSizeMb = 10,
  allowedFormats: string[] = ASSIGNMENT_ALLOWED_FORMATS
): { valid: boolean; ext: string; message?: string } {
  const clean = (fileName ?? '').trim();
  const ext = clean.includes('.') ? clean.split('.').pop()!.toLowerCase() : '';
  const allow = allowedFormats.map((x) => x.trim().toLowerCase());
  if (!ext || !allow.includes(ext)) {
    return { valid: false, ext, message: `Unsupported file type ".${ext || 'none'}". Allowed: ${allow.join(', ')}` };
  }
  if (fileSizeBytes < 0 || fileSizeBytes > Math.max(1, maxFileSizeMb) * 1024 * 1024) {
    return { valid: false, ext, message: `File exceeds ${maxFileSizeMb} MB limit` };
  }
  return { valid: true, ext };
}

export function checkAssignmentSubmissionWindow(
  baseDueDate: string,
  individualDeadline?: string,
  nowMs: number = Date.now()
): { allowed: boolean; isLate: boolean; effectiveDeadline: string } {
  const parseEnd = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d.trim()) ? Date.parse(`${d.trim()}T23:59:59.999Z`) : Date.parse(d));
  const baseMs = parseEnd(baseDueDate);
  const extMs = individualDeadline ? parseEnd(individualDeadline) : NaN;
  const useExt = Number.isFinite(extMs) && extMs > baseMs;
  const effectiveDeadline = useExt && individualDeadline ? individualDeadline : baseDueDate;
  const effectiveMs = useExt ? extMs : baseMs;
  if (!Number.isFinite(effectiveMs)) return { allowed: true, isLate: false, effectiveDeadline };
  const allowed = nowMs <= effectiveMs;
  const isLate = allowed && Number.isFinite(baseMs) && nowMs > baseMs;
  return { allowed, isLate, effectiveDeadline };
}

export function computeInternalAssessmentSummary(
  components: Array<{ id: string; name: string; componentType: string; maxMarks: number }>,
  entries: Array<{ componentId: string; marksAwarded: number }>
): {
  totalMarks: number;
  maxMarks: number;
  breakdown: Array<{ componentId: string; name: string; componentType: string; maxMarks: number; marksAwarded: number }>;
} {
  let totalMarks = 0;
  let maxMarks = 0;
  const breakdown = components.map((comp) => {
    const raw = entries.filter((e) => e.componentId === comp.id).reduce((s, e) => s + Math.max(0, e.marksAwarded), 0);
    const awarded = Math.min(comp.maxMarks, Math.round(raw * 100) / 100);
    totalMarks += awarded;
    maxMarks += comp.maxMarks;
    return { componentId: comp.id, name: comp.name, componentType: comp.componentType, maxMarks: comp.maxMarks, marksAwarded: awarded };
  });
  return { totalMarks: Math.round(totalMarks * 100) / 100, maxMarks, breakdown };
}

export function defaultCurriculumSemesterType(semesterNumber: number): 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR' {
  if (semesterNumber >= 8) return 'FINAL_YEAR';
  if (semesterNumber >= 5 && semesterNumber <= 7) return 'ELECTIVE';
  return 'REGULAR';
}

export function validateElectiveSelectionClient(input: {
  studentSemesterId: string;
  studentCourseId: string;
  studentBranchId: string;
  curriculumAllowsElectives: boolean;
  group: {
    semesterId: string;
    courseId: string;
    branchId: string;
    minSelections: number;
    maxSelections: number;
    selectionStartDate?: string;
    selectionEndDate?: string;
  };
  selectedOptionIds: string[];
  options: Array<{
    id: string;
    subjectId: string;
    maxCapacity?: number;
    currentCount: number;
    prerequisiteSubjectIds: string[];
    alreadySelectedByStudent?: boolean;
  }>;
  completedSubjectIds: string[];
  todayIso?: string;
}): { ok: boolean; reason?: string } {
  if (!input.curriculumAllowsElectives) {
    return { ok: false, reason: 'Electives are configured only for Elective semesters (Semesters 5–7).' };
  }
  if (input.studentSemesterId !== input.group.semesterId) {
    return { ok: false, reason: 'Student does not belong to the elective group semester.' };
  }
  if (input.studentCourseId !== input.group.courseId || input.studentBranchId !== input.group.branchId) {
    return { ok: false, reason: 'Elective group is not offered for the student course and branch.' };
  }
  const today = input.todayIso ?? new Date().toISOString().slice(0, 10);
  if (input.group.selectionStartDate && today < input.group.selectionStartDate) {
    return { ok: false, reason: `Selection opens on ${input.group.selectionStartDate}.` };
  }
  if (input.group.selectionEndDate && today > input.group.selectionEndDate) {
    return { ok: false, reason: `Selection period closed on ${input.group.selectionEndDate}.` };
  }
  const uniqueIds = Array.from(new Set(input.selectedOptionIds));
  if (uniqueIds.length < input.group.minSelections || uniqueIds.length > input.group.maxSelections) {
    return { ok: false, reason: `Select between ${input.group.minSelections} and ${input.group.maxSelections} elective(s).` };
  }
  const completed = new Set(input.completedSubjectIds);
  for (const optId of uniqueIds) {
    const opt = input.options.find((o) => o.id === optId);
    if (!opt) return { ok: false, reason: 'Invalid elective option selected.' };
    if (opt.prerequisiteSubjectIds.some((p) => !completed.has(p))) {
      return { ok: false, reason: 'Configured prerequisite subject has not been completed.' };
    }
    if (opt.maxCapacity !== undefined && !opt.alreadySelectedByStudent && opt.currentCount >= opt.maxCapacity) {
      return { ok: false, reason: 'Selected elective has reached maximum seat capacity.' };
    }
  }
  return { ok: true };
}

/** Match an exam's StudentFeeRecord cleanly without colliding across multiple exams in the same semester. */
export function findExamFeeRecord(
  feeRecords: StudentFeeRecord[],
  studentId: string,
  exam: Pick<Examination, 'id' | 'name'>,
): StudentFeeRecord | undefined {
  return feeRecords.find(
    (f) =>
      f.studentId === studentId &&
      f.category === 'Examination Fee' &&
      (f.examId === exam.id ||
        f.feeName === `${exam.name} Fee` ||
        (exam.id === 'exam-sem3' && f.feeStructureId === 'fs-exam3')),
  );
}

/** Shared visibility rule for Bell dropdown, Student/Faculty dashboards, and dispatch scoping. */
export function isNotificationVisibleToUser(
  notification: NotificationItem,
  ctx: {
    role: Role;
    currentUserRefId?: string;
    student?: Pick<
      Student,
      'id' | 'courseId' | 'branchId' | 'semesterId' | 'batchId' | 'admissionDate'
    >;
    faculty?: Pick<Faculty, 'id' | 'departmentId'>;
    facultyAllocations?: Pick<
      FacultyAllocation,
      'facultyId' | 'semesterId' | 'branchId' | 'status'
    >[];
    branches?: Pick<Branch, 'id' | 'departmentId'>[];
  },
): boolean {
  if (!(notification.targetRoles ?? []).includes(ctx.role)) return false;

  if (ctx.role === 'student') {
    const resolvedStudentId = ctx.student?.id ?? ctx.currentUserRefId;
    if (notification.targetStudentId && notification.targetStudentId !== resolvedStudentId) return false;
    if (ctx.student) {
      if (ctx.student.admissionDate && notification.createdAt.slice(0, 10) < ctx.student.admissionDate) {
        return false;
      }
      if (notification.targetCourseId && notification.targetCourseId !== ctx.student.courseId) return false;
      if (notification.targetBranchId && notification.targetBranchId !== ctx.student.branchId) return false;
      if (notification.targetSemesterId && notification.targetSemesterId !== ctx.student.semesterId) return false;
      if (notification.targetBatchId && notification.targetBatchId !== ctx.student.batchId) return false;
    }
    return true;
  }

  if (ctx.role === 'faculty') {
    const resolvedFacultyId = ctx.faculty?.id ?? ctx.currentUserRefId;
    if (
      notification.targetFacultyIds &&
      notification.targetFacultyIds.length > 0 &&
      (!resolvedFacultyId || !notification.targetFacultyIds.includes(resolvedFacultyId))
    ) {
      return false;
    }
    if ((notification.targetSemesterId || notification.targetBranchId) && ctx.faculty) {
      const activeAllocs = (ctx.facultyAllocations ?? []).filter(
        (a) => a.facultyId === ctx.faculty!.id && a.status === 'Active',
      );
      if (activeAllocs.length > 0) {
        return activeAllocs.some(
          (a) =>
            (!notification.targetSemesterId || a.semesterId === notification.targetSemesterId) &&
            (!notification.targetBranchId || a.branchId === notification.targetBranchId),
        );
      }
      if (notification.targetBranchId && ctx.branches) {
        const targetDeptId = ctx.branches.find((b) => b.id === notification.targetBranchId)?.departmentId;
        if (targetDeptId && ctx.faculty.departmentId !== targetDeptId) return false;
      }
    }
    return true;
  }

  return true;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

export const formatPaiseInr = (paise: number) => formatCurrency(Math.round((paise ?? 0) / 100));
