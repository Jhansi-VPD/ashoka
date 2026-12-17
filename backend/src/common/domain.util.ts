export const DEFAULT_INITIAL_PASSWORD = 'Ashoka@123';

export function computeAttendancePct(
  attended: number,
  conducted: number,
  roundingMethod = 'Round Nearest'
): number {
  if (conducted <= 0) return 100;
  const raw = (attended / conducted) * 100;
  if (roundingMethod === 'Floor') return Math.floor(raw);
  if (roundingMethod === 'Ceil') return Math.ceil(raw);
  return Math.round(raw * 10) / 10;
}

export function computeWeightedOverallAttendance(
  items: { attended: number; conducted: number }[],
  roundingMethod = 'Round Nearest'
): { attended: number; conducted: number; percentage: number } {
  const attended = items.reduce((s, x) => s + x.attended, 0);
  const conducted = items.reduce((s, x) => s + x.conducted, 0);
  return {
    attended,
    conducted,
    percentage: computeAttendancePct(attended, conducted, roundingMethod),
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

export function toCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const esc = (v: string | number | boolean | null | undefined) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}

export function formatRollNumber(
  cfg: { prefix: string; yearCode: string; branchCode: string; sequenceLength: number; suffix?: string | null },
  sequence: number
): string {
  const maxSeq = Math.pow(10, Math.max(1, cfg.sequenceLength)) - 1;
  if (sequence > maxSeq) {
    throw new Error(`Roll number sequence exhausted (max ${maxSeq})`);
  }
  const padded = String(sequence).padStart(Math.max(1, cfg.sequenceLength), '0');
  return `${cfg.prefix}${cfg.yearCode}-${cfg.branchCode}-${padded}${cfg.suffix ?? ''}`;
}

export function computeGridSeat(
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

export interface ExamScheduleCell {
  subjectId: string;
  date: string;
  shift: string;
}

export function addIsoDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * PRD §3.3: packs exam subjects into (day, shift) schedule cells so timetable
 * and shift assignment happen in one deterministic pass:
 * day = floor(i / shiftsPerDay), shift = shifts[i % shiftsPerDay].
 */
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

/** PRD §3.3: generation-time clash detection — same date+shift cell shared by a registered candidate. */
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

export function parseTimeToMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function examTimesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  const a1 = parseTimeToMinutes(startA);
  const a2 = parseTimeToMinutes(endA);
  const b1 = parseTimeToMinutes(startB);
  const b2 = parseTimeToMinutes(endB);
  if (a1 === null || a2 === null || b1 === null || b2 === null) return false;
  return a1 < b2 && b1 < a2;
}

export interface ExamTimetableValidationError {
  type:
    | 'SUBJECT_NOT_IN_EXAM'
    | 'DUPLICATE_SUBJECT'
    | 'INVALID_TIME_RANGE'
    | 'DATE_OUTSIDE_WINDOW'
    | 'HOLIDAY_CONFLICT'
    | 'STUDENT_OVERLAP_CONFLICT';
  subjectId: string;
  subjectCode?: string;
  conflictSubjectId?: string;
  conflictSubjectCode?: string;
  date: string;
  startTime?: string;
  endTime?: string;
  sharedStudents?: number;
  reason: string;
}

export function validateExaminationTimetable(input: {
  sessions: Array<{
    subjectId: string;
    subjectCode?: string;
    examinationDate: string;
    startTime: string;
    endTime: string;
  }>;
  examSubjectIds: string[];
  windowStart?: string | null;
  windowEnd?: string | null;
  allowOutsideWindow?: boolean;
  holidayWindows?: Array<{ startDate: string; endDate: string; title: string }>;
  studentSubjectSets: Array<{ studentId: string; subjectIds: string[] }>;
}): { valid: boolean; errors: ExamTimetableValidationError[] } {
  const errors: ExamTimetableValidationError[] = [];
  const allowedSubjects = new Set(input.examSubjectIds);
  const seenSubjects = new Set<string>();

  for (const s of input.sessions) {
    if (!allowedSubjects.has(s.subjectId)) {
      errors.push({
        type: 'SUBJECT_NOT_IN_EXAM',
        subjectId: s.subjectId,
        subjectCode: s.subjectCode,
        date: s.examinationDate,
        startTime: s.startTime,
        endTime: s.endTime,
        reason: `Subject ${s.subjectCode ?? s.subjectId} does not belong to the selected examination`,
      });
    }
    if (seenSubjects.has(s.subjectId)) {
      errors.push({
        type: 'DUPLICATE_SUBJECT',
        subjectId: s.subjectId,
        subjectCode: s.subjectCode,
        date: s.examinationDate,
        startTime: s.startTime,
        endTime: s.endTime,
        reason: `Duplicate timetable schedule entry for subject ${s.subjectCode ?? s.subjectId}`,
      });
    }
    seenSubjects.add(s.subjectId);

    const startMin = parseTimeToMinutes(s.startTime);
    const endMin = parseTimeToMinutes(s.endTime);
    if (startMin === null || endMin === null || endMin <= startMin) {
      errors.push({
        type: 'INVALID_TIME_RANGE',
        subjectId: s.subjectId,
        subjectCode: s.subjectCode,
        date: s.examinationDate,
        startTime: s.startTime,
        endTime: s.endTime,
        reason: `End time (${s.endTime}) must be strictly later than start time (${s.startTime})`,
      });
    }

    if (
      !input.allowOutsideWindow &&
      input.windowStart &&
      input.windowEnd &&
      (s.examinationDate < input.windowStart || s.examinationDate > input.windowEnd)
    ) {
      errors.push({
        type: 'DATE_OUTSIDE_WINDOW',
        subjectId: s.subjectId,
        subjectCode: s.subjectCode,
        date: s.examinationDate,
        startTime: s.startTime,
        endTime: s.endTime,
        reason: `Date ${s.examinationDate} falls outside the approved examination period (${input.windowStart} to ${input.windowEnd})`,
      });
    }

    const holiday = (input.holidayWindows ?? []).find(
      (h) => s.examinationDate >= h.startDate && s.examinationDate <= h.endDate
    );
    if (holiday) {
      errors.push({
        type: 'HOLIDAY_CONFLICT',
        subjectId: s.subjectId,
        subjectCode: s.subjectCode,
        date: s.examinationDate,
        startTime: s.startTime,
        endTime: s.endTime,
        reason: `Date ${s.examinationDate} conflicts with published calendar holiday "${holiday.title}"`,
      });
    }
  }

  for (let i = 0; i < input.sessions.length; i++) {
    for (let j = i + 1; j < input.sessions.length; j++) {
      const a = input.sessions[i];
      const b = input.sessions[j];
      if (a.subjectId === b.subjectId) continue;
      if (a.examinationDate !== b.examinationDate) continue;
      if (!examTimesOverlap(a.startTime, a.endTime, b.startTime, b.endTime)) continue;

      const shared = input.studentSubjectSets.filter(
        (st) => st.subjectIds.includes(a.subjectId) && st.subjectIds.includes(b.subjectId)
      ).length;
      if (shared > 0) {
        errors.push({
          type: 'STUDENT_OVERLAP_CONFLICT',
          subjectId: a.subjectId,
          subjectCode: a.subjectCode,
          conflictSubjectId: b.subjectId,
          conflictSubjectCode: b.subjectCode,
          date: a.examinationDate,
          startTime: a.startTime,
          endTime: a.endTime,
          sharedStudents: shared,
          reason: `${shared} enrolled student(s) have overlapping exams for ${a.subjectCode ?? a.subjectId} and ${b.subjectCode ?? b.subjectId} on ${a.examinationDate} (${a.startTime}–${a.endTime} vs ${b.startTime}–${b.endTime})`,
        });
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export type PlanningStatusCode =
  | 'UPCOMING'
  | 'PLANNING_REQUIRED'
  | 'EXAMINATION_CREATED'
  | 'TIMETABLE_UNDER_PREPARATION'
  | 'AWAITING_APPROVAL'
  | 'PUBLISHED'
  | 'REVISION_REQUIRED';

export function derivePlanningStatus(input: {
  eventStatus: string;
  startDate: string;
  todayIso?: string;
  examinations: Array<{
    calendarRevisionFlagged?: boolean;
    timetableVersions?: Array<{ status: string }>;
  }>;
}): PlanningStatusCode {
  if (input.eventStatus === 'REVISION_REQUIRED') return 'REVISION_REQUIRED';
  if (input.examinations.some((e) => e.calendarRevisionFlagged)) return 'REVISION_REQUIRED';
  const versions = input.examinations.flatMap((e) => e.timetableVersions ?? []);
  if (versions.some((v) => v.status === 'REJECTED' || v.status === 'REVISION_REQUIRED')) {
    return 'REVISION_REQUIRED';
  }
  if (versions.some((v) => v.status === 'PUBLISHED')) return 'PUBLISHED';
  if (versions.some((v) => v.status === 'UNDER_REVIEW' || v.status === 'APPROVED')) return 'AWAITING_APPROVAL';
  if (versions.some((v) => v.status === 'DRAFT')) return 'TIMETABLE_UNDER_PREPARATION';
  if (input.examinations.length > 0) return 'EXAMINATION_CREATED';
  const today = input.todayIso ?? new Date().toISOString().slice(0, 10);
  if (input.startDate > today) {
    // Future exam window still needs controller planning when within planning horizon, else Upcoming
    const daysOut = Math.round((Date.parse(`${input.startDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
    return daysOut > 45 ? 'UPCOMING' : 'PLANNING_REQUIRED';
  }
  return 'PLANNING_REQUIRED';
}

export function computeEffectiveSeatingCapacity(rooms: Array<{ capacity: number }>, step = 1): number {
  return rooms.reduce((acc, r) => acc + Math.floor((r.capacity + step - 1) / step), 0);
}

export interface TimetableConflictItem {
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
): TimetableConflictItem[] {
  const conflicts: TimetableConflictItem[] = [];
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
            description: `Multi-period ${a.classType ?? 'LAB'} on ${a.dayOfWeek} must occupy consecutive periods (found [${sorted.join(', ')}])`,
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
          description: `Faculty clash on ${a.dayOfWeek} period(s) ${overlap.join(', ')}`,
        });
      }
      if (a.roomLabel.trim().toLowerCase() === b.roomLabel.trim().toLowerCase()) {
        conflicts.push({
          type: 'ROOM_CLASH',
          entryAId: a.id,
          entryBId: b.id,
          dayOfWeek: a.dayOfWeek,
          overlapPeriods: overlap,
          description: `Room ${a.roomLabel} double-booked on ${a.dayOfWeek} period(s) ${overlap.join(', ')}`,
        });
      }
      if (a.batchId === b.batchId) {
        conflicts.push({
          type: 'BATCH_CLASH',
          entryAId: a.id,
          entryBId: b.id,
          dayOfWeek: a.dayOfWeek,
          overlapPeriods: overlap,
          description: `Student batch clash on ${a.dayOfWeek} period(s) ${overlap.join(', ')}`,
        });
      }
    }
  }
  return conflicts;
}

export const DEFAULT_ATTENDANCE_WEIGHTS: Record<string, number> = {
  PRESENT: 1.0,
  LATE: 1.0,
  ON_DUTY: 1.0,
  MEDICAL_LEAVE: 0.0,
  ABSENT: 0.0,
  UNMARKED: 0.0,
  Present: 1.0,
  Late: 1.0,
  'On Duty': 1.0,
  'Medical Leave': 0.0,
  Absent: 0.0,
  Unmarked: 0.0,
};

export function computeWeightedSessionTotals(
  items: Array<{ status: string; periodCount?: number }>,
  weights: Record<string, number> = DEFAULT_ATTENDANCE_WEIGHTS,
  practicalCountingMode: 'PERIOD_WISE' | 'SESSION_WISE' = 'PERIOD_WISE',
  roundingMethod = 'Round Nearest'
): { attended: number; conducted: number; percentage: number } {
  let attended = 0;
  let conducted = 0;
  for (const item of items) {
    if (item.status === 'UNMARKED' || item.status === 'Unmarked') continue;
    const weight = weights[item.status] ?? 0;
    const unit = practicalCountingMode === 'PERIOD_WISE' ? Math.max(1, item.periodCount ?? 1) : 1;
    conducted += unit;
    attended += unit * weight;
  }
  return {
    attended: Math.round(attended * 100) / 100,
    conducted,
    percentage: computeAttendancePct(attended, conducted, roundingMethod),
  };
}

export function normalizeAttendanceStatusCode(raw?: string): 'PRESENT' | 'ABSENT' | 'LATE' | 'ON_DUTY' | 'MEDICAL_LEAVE' | null {
  const s = (raw ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (s === 'PRESENT' || s === 'P') return 'PRESENT';
  if (s === 'ABSENT' || s === 'A') return 'ABSENT';
  if (s === 'LATE' || s === 'L') return 'LATE';
  if (s === 'ON_DUTY' || s === 'OD') return 'ON_DUTY';
  if (s === 'MEDICAL_LEAVE' || s === 'MEDICAL' || s === 'ML') return 'MEDICAL_LEAVE';
  return null;
}

export function extractXlsxSheetRows(buffer: Buffer): string[][] {
  // Pure Node ZIP local-file scanner for lightweight .xlsx ingestion without adding dependencies
  // shortcut: reads Stored (0) and Deflate (8) ZIP entries; ignores zip64 archives >4GB
  const zlib = require('zlib') as typeof import('zlib');
  const files = new Map<string, string>();
  let offset = 0;
  while (offset + 30 <= buffer.length) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const compression = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buffer.length) break;
    const raw = buffer.subarray(dataStart, dataEnd);
    try {
      const content = compression === 8 ? zlib.inflateRawSync(raw) : compression === 0 ? raw : null;
      if (content && (name === 'xl/sharedStrings.xml' || name === 'xl/worksheets/sheet1.xml')) {
        files.set(name, content.toString('utf8'));
      }
    } catch {
      // Ignore unrelated compressed entries
    }
    offset = dataEnd;
  }
  const sharedStringsXml = files.get('xl/sharedStrings.xml') ?? '';
  const shared: string[] = [];
  sharedStringsXml.replace(/<si>([\s\S]*?)<\/si>/g, (_match: string, inner: string) => {
    const text = Array.from(inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g) as Iterable<RegExpMatchArray>)
      .map((m) => m[1])
      .join('');
    shared.push(text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
    return '';
  });
  const sheetXml = files.get('xl/worksheets/sheet1.xml') ?? '';
  const rows: string[][] = [];
  sheetXml.replace(/<row[^>]*>([\s\S]*?)<\/row>/g, (_match: string, rowInner: string) => {
    const cells: string[] = [];
    rowInner.replace(/<c\b([^>]*)>([\s\S]*?)<\/c>/g, (_cellMatch: string, attrs: string, cellInner: string) => {
      const typeMatch = attrs.match(/t="([^"]+)"/);
      const vMatch = cellInner.match(/<v>([\s\S]*?)<\/v>/);
      const tInline = cellInner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/);
      let val = vMatch ? vMatch[1] : tInline ? tInline[1] : '';
      if (typeMatch?.[1] === 's' && vMatch) {
        val = shared[Number(vMatch[1])] ?? '';
      }
      cells.push(val.trim());
      return '';
    });
    if (cells.some((c) => c.length > 0)) rows.push(cells);
    return '';
  });
  return rows;
}

const STRICT_PERSON_NAME_REGEX = /^[\p{L}][\p{L}\s.'-]{1,119}$/u;
const STRICT_EMAIL_REGEX =
  /^[a-z0-9](?:[a-z0-9._%+-]*[a-z0-9])?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

export function validateStrictPersonName(raw?: string, label = 'Full name'): string | undefined {
  const name = (raw ?? '').trim();
  if (!name) return `${label} is required.`;
  if (name.length < 2 || name.length > 120 || !STRICT_PERSON_NAME_REGEX.test(name)) {
    return `${label} must be 2–120 letters (spaces, periods '.', hyphens '-', and apostrophes '\'' allowed).`;
  }
  return undefined;
}

export function validateStrictEmail(raw?: string, label = 'Institutional email'): string | undefined {
  const email = (raw ?? '').trim().toLowerCase();
  if (!email) return `${label} is required.`;
  if (email.length > 160 || email.includes('..') || !STRICT_EMAIL_REGEX.test(email)) {
    return `Enter a valid ${label.toLowerCase()} (e.g., name@ashoka.edu).`;
  }
  return undefined;
}

export function validateStrictMobile(raw?: string, label = 'Mobile number'): string | undefined {
  const mobile = (raw ?? '').trim();
  const digits = mobile.replace(/\D/g, '');
  if (!mobile) return `${label} is required.`;
  if (!/^[+\d\s()-]+$/.test(mobile) || digits.length < 10 || digits.length > 15) {
    return `${label} must contain 10 to 15 digits (e.g., +91 98765 43210).`;
  }
  if (/^(\d)\1+$/.test(digits) || /^(\d)\1+$/.test(digits.slice(-10))) {
    return `Enter a valid ${label.toLowerCase()}; repeated identical digits are not allowed.`;
  }
  return undefined;
}

export function validateStudentRowInput(row: {
  name?: string;
  email?: string;
  mobile?: string;
}): { valid: boolean; field?: string; message?: string } {
  const nameErr = validateStrictPersonName(row.name, 'Full name');
  if (nameErr) return { valid: false, field: 'name', message: nameErr };
  const emailErr = validateStrictEmail(row.email, 'Institutional email');
  if (emailErr) return { valid: false, field: 'email', message: emailErr };
  const mobileErr = validateStrictMobile(row.mobile, 'Mobile number');
  if (mobileErr) return { valid: false, field: 'mobile', message: mobileErr };
  return { valid: true };
}

export const ALLOWED_ASSIGNMENT_EXTENSIONS = [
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

export function validateAssignmentFileUpload(
  fileName: string,
  fileSizeBytes: number,
  maxFileSizeMb = 10,
  allowedExtensions: string[] = ALLOWED_ASSIGNMENT_EXTENSIONS
): { valid: boolean; ext: string; message?: string } {
  const cleanName = (fileName ?? '').trim();
  const ext = cleanName.includes('.') ? cleanName.split('.').pop()!.toLowerCase() : '';
  const allow = allowedExtensions.map((x) => x.trim().toLowerCase());
  if (!ext || !allow.includes(ext)) {
    return { valid: false, ext, message: `Unsupported file type ".${ext || 'none'}". Allowed: ${allow.join(', ')}` };
  }
  const maxBytes = Math.max(1, maxFileSizeMb) * 1024 * 1024;
  if (fileSizeBytes < 0 || fileSizeBytes > maxBytes) {
    return { valid: false, ext, message: `File size exceeds maximum limit of ${maxFileSizeMb} MB` };
  }
  return { valid: true, ext };
}

function parseDeadlineEndMs(deadline: string): number {
  const trimmed = (deadline ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return Date.parse(`${trimmed}T23:59:59.999Z`);
  }
  return Date.parse(trimmed);
}

export function evaluateSubmissionWindow(
  baseDueDate: string,
  individualDeadline?: string | null,
  nowMs: number = Date.now()
): { allowed: boolean; isLate: boolean; effectiveDeadline: string } {
  const baseMs = parseDeadlineEndMs(baseDueDate);
  const extMs = individualDeadline ? parseDeadlineEndMs(individualDeadline) : NaN;
  const hasValidExt = Number.isFinite(extMs) && extMs > baseMs;
  const effectiveDeadline = hasValidExt && individualDeadline ? individualDeadline : baseDueDate;
  const effectiveMs = hasValidExt ? extMs : baseMs;
  if (!Number.isFinite(effectiveMs)) {
    return { allowed: true, isLate: false, effectiveDeadline };
  }
  const allowed = nowMs <= effectiveMs;
  const isLate = allowed && Number.isFinite(baseMs) && nowMs > baseMs;
  return { allowed, isLate, effectiveDeadline };
}

export function computeInternalAssessmentSummary(
  components: Array<{ id: string; name: string; componentType: string; maxMarks: number; weightagePct?: number }>,
  entries: Array<{ componentId: string; marksAwarded: number; maxMarks?: number }>,
  calculationMethod = 'SUM_CAPPED'
): {
  totalMarks: number;
  maxMarks: number;
  breakdown: Array<{ componentId: string; name: string; componentType: string; maxMarks: number; marksAwarded: number }>;
} {
  let totalMarks = 0;
  let maxMarks = 0;
  const breakdown = components.map((comp) => {
    const compEntries = entries.filter((e) => e.componentId === comp.id);
    const rawSum = compEntries.reduce((sum, e) => sum + Math.max(0, e.marksAwarded), 0);
    const capped = Math.min(comp.maxMarks, Math.round(rawSum * 100) / 100);
    const awarded =
      calculationMethod === 'WEIGHTED' && comp.weightagePct !== undefined && comp.maxMarks > 0
        ? Math.round(capped * (comp.weightagePct / 100) * 100) / 100
        : capped;
    const compMax =
      calculationMethod === 'WEIGHTED' && comp.weightagePct !== undefined
        ? Math.round(comp.maxMarks * (comp.weightagePct / 100) * 100) / 100
        : comp.maxMarks;
    totalMarks += awarded;
    maxMarks += compMax;
    return {
      componentId: comp.id,
      name: comp.name,
      componentType: comp.componentType,
      maxMarks: compMax,
      marksAwarded: awarded,
    };
  });
  return {
    totalMarks: Math.round(totalMarks * 100) / 100,
    maxMarks: Math.round(maxMarks * 100) / 100,
    breakdown,
  };
}

export type CurriculumSemesterStructureType = 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR';

export function defaultCurriculumSemesterType(semesterNumber: number): CurriculumSemesterStructureType {
  if (semesterNumber >= 8) return 'FINAL_YEAR';
  if (semesterNumber >= 5 && semesterNumber <= 7) return 'ELECTIVE';
  return 'REGULAR';
}

export function validateElectiveSelectionRules(input: {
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
    selectionStartDate?: string | null;
    selectionEndDate?: string | null;
  };
  selectedOptionIds: string[];
  options: Array<{
    id: string;
    subjectId: string;
    maxCapacity?: number | null;
    currentCount: number;
    prerequisiteSubjectIds: string[];
    alreadySelectedByStudent?: boolean;
  }>;
  completedSubjectIds: string[];
  todayIso?: string;
}): { ok: boolean; reason?: string } {
  if (!input.curriculumAllowsElectives) {
    return { ok: false, reason: 'Elective selection is only enabled for Elective semesters (Semesters 5–7)' };
  }
  if (input.studentSemesterId !== input.group.semesterId) {
    return { ok: false, reason: 'Student does not belong to the elective group semester' };
  }
  if (input.studentCourseId !== input.group.courseId || input.studentBranchId !== input.group.branchId) {
    return { ok: false, reason: 'Elective group is not offered for the student course and branch' };
  }
  const today = input.todayIso ?? new Date().toISOString().slice(0, 10);
  if (input.group.selectionStartDate && today < input.group.selectionStartDate) {
    return { ok: false, reason: `Elective selection opens on ${input.group.selectionStartDate}` };
  }
  if (input.group.selectionEndDate && today > input.group.selectionEndDate) {
    return { ok: false, reason: `Elective selection window closed on ${input.group.selectionEndDate}` };
  }
  const uniqueIds = Array.from(new Set(input.selectedOptionIds));
  if (uniqueIds.length < input.group.minSelections || uniqueIds.length > input.group.maxSelections) {
    return {
      ok: false,
      reason: `Select between ${input.group.minSelections} and ${input.group.maxSelections} elective(s)`,
    };
  }
  const completed = new Set(input.completedSubjectIds);
  for (const optId of uniqueIds) {
    const opt = input.options.find((o) => o.id === optId);
    if (!opt) return { ok: false, reason: `Invalid elective option ${optId}` };
    const missingPre = opt.prerequisiteSubjectIds.filter((p) => !completed.has(p));
    if (missingPre.length > 0) {
      return { ok: false, reason: 'Configured prerequisite subject requirement is not satisfied' };
    }
    if (opt.maxCapacity != null && !opt.alreadySelectedByStudent && opt.currentCount >= opt.maxCapacity) {
      return { ok: false, reason: 'Elective capacity reached; no remaining seats available' };
    }
  }
  return { ok: true };
}

export interface SeatingCandidateInput {
  studentId: string;
  slotId: string;
  subjectId: string;
  rollNumber: string;
  branchId?: string;
}

export interface SeatingRoomInput {
  id: string;
  roomNumber: string;
  rowsCount: number;
  columnsCount: number;
  capacity: number;
  unavailableSeats?: string[];
  blockedSeats?: string[];
}

export interface AllocatedSeatOutput {
  studentId: string;
  slotId: string;
  subjectId: string;
  roomId: string;
  roomNumber: string;
  seatNumber: string;
  rowLabel: string;
  colNumber: number;
}

export function parseGridSeatCode(
  seatCodeOrNumber: string,
  fallbackCols = 6
): { rowLabel: string; colNumber: number } {
  const token = seatCodeOrNumber.includes('-') ? seatCodeOrNumber.split('-').pop() ?? seatCodeOrNumber : seatCodeOrNumber;
  const match = /^([A-Z]+)(\d+)$/i.exec(token.trim());
  if (match) {
    return { rowLabel: match[1].toUpperCase(), colNumber: Math.max(1, Number(match[2])) };
  }
  const numeric = Number(token.replace(/\D+/g, '')) || 1;
  const g = computeGridSeat(numeric, fallbackCols);
  return { rowLabel: g.rowLabel, colNumber: g.colNumber };
}

export function validateHorizontalSeatAdjacency(
  assignments: Array<{ studentId: string; subjectId: string; roomId: string; rowLabel: string; colNumber: number }>,
  mode: 'HORIZONTAL' | 'CHECKERBOARD_2D' = 'HORIZONTAL'
): {
  valid: boolean;
  conflicts: Array<{ roomId: string; rowLabel: string; colA: number; colB: number; subjectId: string; axis?: 'HORIZONTAL' | 'VERTICAL' }>;
} {
  const byCoord = new Map<string, { studentId: string; subjectId: string }>();
  const conflicts: Array<{ roomId: string; rowLabel: string; colA: number; colB: number; subjectId: string; axis?: 'HORIZONTAL' | 'VERTICAL' }> = [];
  for (const item of assignments) {
    const key = `${item.roomId}::${item.rowLabel}::${item.colNumber}`;
    byCoord.set(key, { studentId: item.studentId, subjectId: item.subjectId });
  }
  const seenPairs = new Set<string>();
  for (const item of assignments) {
    const rightKey = `${item.roomId}::${item.rowLabel}::${item.colNumber + 1}`;
    const right = byCoord.get(rightKey);
    if (right && right.subjectId === item.subjectId) {
      const pairKey = `${item.roomId}:${item.rowLabel}:${item.colNumber}-${item.colNumber + 1}`;
      if (!seenPairs.has(pairKey)) {
        seenPairs.add(pairKey);
        conflicts.push({
          roomId: item.roomId,
          rowLabel: item.rowLabel,
          colA: item.colNumber,
          colB: item.colNumber + 1,
          subjectId: item.subjectId,
          axis: 'HORIZONTAL',
        });
      }
    }
    if (mode === 'CHECKERBOARD_2D') {
      const nextRow = String.fromCharCode(item.rowLabel.charCodeAt(0) + 1);
      const belowKey = `${item.roomId}::${nextRow}::${item.colNumber}`;
      const below = byCoord.get(belowKey);
      if (below && below.subjectId === item.subjectId) {
        conflicts.push({
          roomId: item.roomId,
          rowLabel: `${item.rowLabel}->${nextRow}`,
          colA: item.colNumber,
          colB: item.colNumber,
          subjectId: item.subjectId,
          axis: 'VERTICAL',
        });
      }
    }
  }
  return { valid: conflicts.length === 0, conflicts };
}

/**
 * Allocates exam candidates across room grids guaranteeing that no two horizontally
 * adjacent seats (same room & row, col ± 1) — and optionally vertical row ± 1 in
 * CHECKERBOARD_2D mode — host candidates writing the same subject, while skipping
 * any blocked/unavailable room seats.
 */
export function allocateNonAdjacentSeating(
  candidates: SeatingCandidateInput[],
  rooms: SeatingRoomInput[],
  policy: 'CONSECUTIVE' | 'RANDOM' | 'ALTERNATE' | 'INTERLEAVED' = 'INTERLEAVED',
  adjacencyMode: 'HORIZONTAL' | 'CHECKERBOARD_2D' = 'HORIZONTAL'
): {
  ok: boolean;
  allocations: AllocatedSeatOutput[];
  unplacedCount: number;
  unplacedStudentIds: string[];
  usableCapacity: number;
  reason?: string;
} {
  const ordered = [...candidates];
  if (policy === 'CONSECUTIVE' || policy === 'ALTERNATE') {
    ordered.sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));
  } else if (policy === 'RANDOM') {
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = (ordered[i].studentId.charCodeAt(0) + i) % (i + 1);
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
  }

  const queues = new Map<string, SeatingCandidateInput[]>();
  for (const c of ordered) {
    const q = queues.get(c.subjectId) ?? [];
    q.push(c);
    queues.set(c.subjectId, q);
  }
  let remaining = ordered.length;
  const forceAlternateGap = policy === 'ALTERNATE';

  const allocations: AllocatedSeatOutput[] = [];
  const placedAt = new Map<string, string>(); // roomId::row::col -> subjectId
  let usableCapacity = 0;

  for (const room of rooms) {
    const blockedSet = new Set([
      ...(room.unavailableSeats ?? []).map((s: string) => s.toUpperCase()),
      ...(room.blockedSeats ?? []).map((s: string) => s.toUpperCase()),
    ]);
    const maxSeats = Math.max(0, Math.min(room.capacity, Math.max(1, room.rowsCount) * Math.max(1, room.columnsCount)));
    for (let seatNo = 1; seatNo <= maxSeats; seatNo++) {
      const grid = computeGridSeat(seatNo, Math.max(1, room.columnsCount));
      const fullCode = `${room.roomNumber}-${grid.seatCode}`.toUpperCase();
      if (blockedSet.has(grid.seatCode.toUpperCase()) || blockedSet.has(fullCode)) {
        continue;
      }
      usableCapacity++;
      if (remaining === 0) continue;
      if (forceAlternateGap && grid.colNumber % 2 === 0) {
        continue;
      }
      const leftSubjectId = grid.colNumber > 1 ? placedAt.get(`${room.id}::${grid.rowLabel}::${grid.colNumber - 1}`) : undefined;
      const topRow = grid.rowLabel.charCodeAt(0) > 65 ? String.fromCharCode(grid.rowLabel.charCodeAt(0) - 1) : null;
      const topSubjectId =
        adjacencyMode === 'CHECKERBOARD_2D' && topRow
          ? placedAt.get(`${room.id}::${topRow}::${grid.colNumber}`)
          : undefined;

      const availableSubjectIds = Array.from(queues.entries())
        .filter(([, q]) => q.length > 0)
        .sort((a, b) => b[1].length - a[1].length)
        .map(([sid]) => sid)
        .filter((sid) => sid !== leftSubjectId && sid !== topSubjectId);

      if (availableSubjectIds.length === 0) {
        continue;
      }
      const chosenSubject = availableSubjectIds[0];
      const candidate = queues.get(chosenSubject)!.shift()!;
      remaining--;

      placedAt.set(`${room.id}::${grid.rowLabel}::${grid.colNumber}`, candidate.subjectId);
      allocations.push({
        studentId: candidate.studentId,
        slotId: candidate.slotId,
        subjectId: candidate.subjectId,
        roomId: room.id,
        roomNumber: room.roomNumber,
        seatNumber: `${room.roomNumber}-${grid.seatCode}`,
        rowLabel: grid.rowLabel,
        colNumber: grid.colNumber,
      });
    }
  }

  if (remaining > 0) {
    const unplacedStudentIds = Array.from(queues.values()).flat().map((c) => c.studentId);
    return {
      ok: false,
      allocations,
      unplacedCount: remaining,
      unplacedStudentIds,
      usableCapacity,
      reason: `Insufficient non-adjacent room capacity: ${remaining} of ${candidates.length} candidate(s) could not be seated without violating same-subject adjacency.`,
    };
  }
  return { ok: true, allocations, unplacedCount: 0, unplacedStudentIds: [], usableCapacity };
}

export function evaluateHallTicketSubjectPolicy(
  subjectEligibilities: Array<{ subjectId: string; eligible: boolean; reasonCode?: string }>,
  policy: 'BLOCK_ALL' | 'PARTIAL_ELIGIBLE_SUBJECTS' = 'BLOCK_ALL'
): {
  issueTicket: boolean;
  permittedSubjectIds: string[];
  blockedSubjectIds: string[];
  summary: string;
} {
  if (subjectEligibilities.length === 0) {
    return { issueTicket: false, permittedSubjectIds: [], blockedSubjectIds: [], summary: 'No eligibility records evaluated' };
  }
  const permittedSubjectIds = subjectEligibilities.filter((s) => s.eligible).map((s) => s.subjectId);
  const blockedSubjectIds = subjectEligibilities.filter((s) => !s.eligible).map((s) => s.subjectId);
  if (blockedSubjectIds.length === 0) {
    return { issueTicket: true, permittedSubjectIds, blockedSubjectIds: [], summary: 'Eligible for all registered subjects' };
  }
  if (policy === 'PARTIAL_ELIGIBLE_SUBJECTS') {
    return {
      issueTicket: permittedSubjectIds.length > 0,
      permittedSubjectIds,
      blockedSubjectIds,
      summary:
        permittedSubjectIds.length > 0
          ? `Partial hall ticket permitted (${permittedSubjectIds.length} eligible, ${blockedSubjectIds.length} excluded)`
          : 'All registered subjects ineligible',
    };
  }
  return {
    issueTicket: false,
    permittedSubjectIds: [],
    blockedSubjectIds,
    summary: `Full hall ticket held (${blockedSubjectIds.length} subject(s) ineligible under strict policy)`,
  };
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

export function computeCombinedSubjectMarks(input: {
  internalMarks?: number | null;
  internalMaxMarks: number;
  externalMarks: number;
  externalMaxMarks: number;
  internalWeightPct: number;
  externalWeightPct: number;
  maxMarks: number;
}): { combinedMarks: number; internalApplied: number | null; externalApplied: number } {
  const extMax = Math.max(1, input.externalMaxMarks || input.maxMarks || 100);
  const extRatio = Math.min(1, Math.max(0, input.externalMarks / extMax));
  if (input.internalMarks == null || input.internalMaxMarks <= 0) {
    const scaled = Math.round(extRatio * input.maxMarks);
    return { combinedMarks: Math.min(input.maxMarks, scaled), internalApplied: null, externalApplied: input.externalMarks };
  }
  const intMax = Math.max(1, input.internalMaxMarks);
  const intRatio = Math.min(1, Math.max(0, input.internalMarks / intMax));
  const wInt = Math.max(0, input.internalWeightPct);
  const wExt = Math.max(0, input.externalWeightPct);
  const wSum = wInt + wExt > 0 ? wInt + wExt : 100;
  const combinedPct = (intRatio * wInt + extRatio * wExt) / wSum;
  const combinedMarks = Math.min(input.maxMarks, Math.round(combinedPct * input.maxMarks));
  return {
    combinedMarks,
    internalApplied: Math.round(input.internalMarks * 100) / 100,
    externalApplied: Math.round(input.externalMarks * 100) / 100,
  };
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

/**
 * Cumulative CGPA across published semester memos, credit-weighted by each
 * semester's total credits. A memo with no credits/SGPA contributes nothing;
 * returns null when the student has no published memo yet.
 */
export function computeCgpa(
  memos: Array<{ sgpa?: number | null; totalCredits?: number | null }>
): number | null {
  let weighted = 0;
  let credits = 0;
  for (const memo of memos) {
    const sgpa = memo.sgpa ?? null;
    const totalCredits = Math.max(0, memo.totalCredits ?? 0);
    if (sgpa == null || totalCredits <= 0) continue;
    weighted += sgpa * totalCredits;
    credits += totalCredits;
  }
  return credits > 0 ? Math.round((weighted / credits) * 100) / 100 : null;
}

export interface BulkResultMarkInput {
  studentId: string;
  subjectId: string;
  grade?: string | null;
  status?: string | null;
  marksObtained?: number | null;
  maxMarks?: number | null;
  credits?: number | null;
  gradePoints?: number | null;
  passed?: boolean | null;
  resultCase?: string | null;
  malpracticeFlag?: boolean | null;
  withheldFlag?: boolean | null;
  subject?: { credits?: number | null } | null;
}

export interface BulkResultAttendanceInput {
  studentId: string;
  subjectId: string;
  status?: string | null;
}

export interface BulkResultException {
  studentId: string;
  rollNumber: string;
  studentName: string;
  subjectId: string;
  type: 'ABSENT' | 'INCOMPLETE' | 'MALPRACTICE' | 'WITHHELD';
  reason: string;
}

export interface BulkResultStudentSummary {
  studentId: string;
  rollNumber: string;
  studentName: string;
  subjectCount: number;
  totalMarks: number;
  maxMarks: number;
  sgpa: number;
  earnedCredits: number;
  totalCredits: number;
  backlogCount: number;
  overallPass: boolean;
  outcome: 'PASS' | 'FAIL' | 'INCOMPLETE' | 'MALPRACTICE' | 'WITHHELD' | 'BLOCKED';
  readyToProcess: boolean;
  exceptions: BulkResultException[];
}

/**
 * Regulation classification for bulk result processing: joins each confirmed
 * registration's subjects against marks records and exam-day attendance and
 * classifies edge cases (ABSENT / INCOMPLETE / MALPRACTICE / WITHHELD) before
 * approval, computing per-student SGPA alongside.
 */
export function classifyBulkResults(input: {
  registrations: Array<{ studentId: string; subjectIds: string[]; rollNumber: string; studentName: string }>;
  marksRecords: BulkResultMarkInput[];
  attendance?: BulkResultAttendanceInput[];
  blockedStudentIds?: Iterable<string>;
}): {
  students: BulkResultStudentSummary[];
  exceptions: {
    absent: BulkResultException[];
    incomplete: BulkResultException[];
    malpractice: BulkResultException[];
    withheld: BulkResultException[];
  };
  counts: {
    totalStudents: number;
    ready: number;
    blocked: number;
    absentStudents: number;
    incompleteStudents: number;
    malpracticeStudents: number;
    withheldStudents: number;
  };
} {
  const markByKey = new Map<string, BulkResultMarkInput>();
  for (const record of input.marksRecords) {
    markByKey.set(`${record.studentId}:${record.subjectId}`, record);
  }
  const attendanceByKey = new Map<string, BulkResultAttendanceInput>();
  for (const row of input.attendance ?? []) {
    attendanceByKey.set(`${row.studentId}:${row.subjectId}`, row);
  }
  const marksByStudent = new Map<string, BulkResultMarkInput[]>();
  for (const record of input.marksRecords) {
    const list = marksByStudent.get(record.studentId) ?? [];
    list.push(record);
    marksByStudent.set(record.studentId, list);
  }
  const blocked = new Set(input.blockedStudentIds ?? []);

  const exceptions: {
    absent: BulkResultException[];
    incomplete: BulkResultException[];
    malpractice: BulkResultException[];
    withheld: BulkResultException[];
  } = { absent: [], incomplete: [], malpractice: [], withheld: [] };

  const students: BulkResultStudentSummary[] = [];
  const counts = {
    totalStudents: input.registrations.length,
    ready: 0,
    blocked: 0,
    absentStudents: 0,
    incompleteStudents: 0,
    malpracticeStudents: 0,
    withheldStudents: 0,
  };

  for (const reg of input.registrations) {
    const studentExceptions: BulkResultException[] = [];
    const subjectIds =
      reg.subjectIds && reg.subjectIds.length > 0
        ? reg.subjectIds
        : Array.from(new Set((marksByStudent.get(reg.studentId) ?? []).map((r) => r.subjectId)));

    let hasAbsent = false;
    let hasMalpractice = false;
    let hasWithheld = false;
    let hasIncomplete = false;

    for (const subjectId of subjectIds) {
      const record = markByKey.get(`${reg.studentId}:${subjectId}`);
      const attendance = attendanceByKey.get(`${reg.studentId}:${subjectId}`);
      const attendanceStatus = String(attendance?.status ?? '').trim().toUpperCase();
      const grade = String(record?.grade ?? '').trim().toUpperCase();
      const resultCase = String(record?.resultCase ?? '').trim().toUpperCase();

      if (attendanceStatus === 'ABSENT' || resultCase === 'ABSENT' || grade === 'AB') {
        hasAbsent = true;
        studentExceptions.push({
          studentId: reg.studentId,
          rollNumber: reg.rollNumber,
          studentName: reg.studentName,
          subjectId,
          type: 'ABSENT',
          reason: !record ? 'Absent (exam-day attendance) with no marks record' : 'Absent (AB)',
        });
      }
      if (record?.malpracticeFlag || grade === 'MP' || attendanceStatus === 'MALPRACTICE') {
        hasMalpractice = true;
        studentExceptions.push({
          studentId: reg.studentId,
          rollNumber: reg.rollNumber,
          studentName: reg.studentName,
          subjectId,
          type: 'MALPRACTICE',
          reason: 'Malpractice flagged — result withheld pending committee decision',
        });
      }
      if (record?.withheldFlag || grade === 'WH' || resultCase === 'WITHHELD') {
        hasWithheld = true;
        studentExceptions.push({
          studentId: reg.studentId,
          rollNumber: reg.rollNumber,
          studentName: reg.studentName,
          subjectId,
          type: 'WITHHELD',
          reason: 'Result withheld by Examination Cell',
        });
      }
      if (!record || !record.grade) {
        hasIncomplete = true;
        studentExceptions.push({
          studentId: reg.studentId,
          rollNumber: reg.rollNumber,
          studentName: reg.studentName,
          subjectId,
          type: 'INCOMPLETE',
          reason: !record ? 'No marks record entered for registered subject' : 'Marks record has no grade',
        });
      }
    }

    for (const exception of studentExceptions) {
      if (exception.type === 'ABSENT') exceptions.absent.push(exception);
      else if (exception.type === 'INCOMPLETE') exceptions.incomplete.push(exception);
      else if (exception.type === 'MALPRACTICE') exceptions.malpractice.push(exception);
      else exceptions.withheld.push(exception);
    }

    const studentMarks = marksByStudent.get(reg.studentId) ?? [];
    const sgpaSummary = computeWeightedSgpa(
      studentMarks.map((r) => ({
        credits: r.credits ?? r.subject?.credits ?? 3,
        grade: r.grade ?? 'F',
        gradePoints: r.gradePoints ?? undefined,
        passed: r.passed ?? undefined,
      }))
    );

    const isBlocked = blocked.has(reg.studentId);
    const readyToProcess = !isBlocked && !hasIncomplete && !hasMalpractice && !hasWithheld && subjectIds.length > 0;

    if (isBlocked) counts.blocked += 1;
    if (hasAbsent) counts.absentStudents += 1;
    if (hasIncomplete) counts.incompleteStudents += 1;
    if (hasMalpractice) counts.malpracticeStudents += 1;
    if (hasWithheld) counts.withheldStudents += 1;
    if (readyToProcess) counts.ready += 1;

    const outcome: BulkResultStudentSummary['outcome'] = isBlocked
      ? 'BLOCKED'
      : hasWithheld
        ? 'WITHHELD'
        : hasMalpractice
          ? 'MALPRACTICE'
          : hasIncomplete
            ? 'INCOMPLETE'
            : sgpaSummary.overallPass
              ? 'PASS'
              : 'FAIL';

    students.push({
      studentId: reg.studentId,
      rollNumber: reg.rollNumber,
      studentName: reg.studentName,
      subjectCount: studentMarks.length,
      totalMarks: studentMarks.reduce((sum, r) => sum + (r.marksObtained ?? 0), 0),
      maxMarks: studentMarks.reduce((sum, r) => sum + (r.maxMarks ?? 0), 0),
      sgpa: sgpaSummary.sgpa,
      earnedCredits: sgpaSummary.earnedCredits,
      totalCredits: sgpaSummary.totalCredits,
      backlogCount: sgpaSummary.backlogCount,
      overallPass: sgpaSummary.overallPass,
      outcome,
      readyToProcess,
      exceptions: studentExceptions,
    });
  }

  students.sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));
  return { students, exceptions, counts };
}

const ACADEMIC_CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{0,14}[A-Z0-9]$/;
const ACADEMIC_TITLE_REGEX = /^[\p{L}][\p{L}0-9\s&.,'()+/:_-]{1,119}$/u;
const SUBJECT_TITLE_REGEX = /^[\p{L}0-9][\p{L}0-9\s&.,'()+/:_-]{1,119}$/u;
const SECTION_NAME_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s._/()\-]{0,38}[A-Za-z0-9)]$|^[A-Za-z0-9]$/;

/**
 * Validates and normalizes short academic code + display name across Departments,
 * Courses, Branches, and Subjects.
 */
export function validateAcademicCodeAndName(
  input: { code: string; name: string },
  entityLabel = 'Record',
  options?: { allowNumericStartName?: boolean }
): {
  valid: boolean;
  field?: 'code' | 'name';
  message?: string;
  normalizedCode?: string;
  normalizedName?: string;
} {
  const code = (input.code ?? '').trim().toUpperCase();
  if (!code) {
    return { valid: false, field: 'code', message: `${entityLabel} code is required.` };
  }
  if (!ACADEMIC_CODE_REGEX.test(code)) {
    return {
      valid: false,
      field: 'code',
      message: `${entityLabel} code must be 2–16 characters (letters, digits, hyphens, or underscores, no spaces).`,
    };
  }
  const name = (input.name ?? '').trim();
  const titleRegex = options?.allowNumericStartName ? SUBJECT_TITLE_REGEX : ACADEMIC_TITLE_REGEX;
  const hasLetter = /\p{L}/u.test(name);
  if (!name) {
    return { valid: false, field: 'name', message: `${entityLabel} name is required.` };
  }
  if (name.length < 2 || name.length > 120 || !titleRegex.test(name) || !hasLetter) {
    return {
      valid: false,
      field: 'name',
      message: `${entityLabel} name must be 2–120 characters and include letters.`,
    };
  }
  return { valid: true, normalizedCode: code, normalizedName: name };
}

/**
 * Validates and normalizes department code and display name fields.
 */
export function validateDepartmentFields(input: {
  code: string;
  name: string;
}) {
  return validateAcademicCodeAndName(input, 'Department');
}

/**
 * Validates an academic year / cohort range string such as "2026-2027" or "2024-2028".
 */
export function validateAcademicYearLabel(raw: string): {
  valid: boolean;
  normalizedLabel?: string;
  message?: string;
} {
  const label = (raw ?? '').trim();
  const m = /^(\d{4})-(\d{4})$/.exec(label);
  if (!m) {
    return {
      valid: false,
      message: 'Academic year must be in YYYY-YYYY format (e.g., 2026-2027).',
    };
  }
  const start = Number(m[1]);
  const end = Number(m[2]);
  if (start < 2000 || end > 2100 || end <= start || end - start > 6) {
    return {
      valid: false,
      message: 'Academic year end year must be 1–6 years after start year (2000–2100).',
    };
  }
  return { valid: true, normalizedLabel: `${start}-${end}` };
}

/**
 * Parses and validates comma-separated or single section / batch names.
 */
export function validateSectionNamesInput(rawList: string[]): {
  valid: boolean;
  normalizedNames?: string[];
  message?: string;
} {
  const cleaned = rawList.map((v) => v.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    return { valid: false, message: 'At least one section / batch name is required.' };
  }
  if (cleaned.length > 20) {
    return { valid: false, message: 'Cannot create more than 20 sections in one batch.' };
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of cleaned) {
    if (name.length > 40 || !SECTION_NAME_REGEX.test(name)) {
      return {
        valid: false,
        message: `Invalid section / batch name "${name}". Use 1–40 letters, digits, spaces, ".", "-", "_", "/", or parentheses.`,
      };
    }
    const key = name.toUpperCase();
    if (seen.has(key)) {
      return { valid: false, message: `Duplicate section name "${name}" in submission.` };
    }
    seen.add(key);
    out.push(name);
  }
  return { valid: true, normalizedNames: out };
}

/**
 * Formats a clear conflict message when deleting an academic master entity
 * that still has linked records; returns null when all counts are zero.
 */
export function findBlockingLinksMessage(
  entityLabel: string,
  entityName: string,
  links: Array<[string, number]>
): string | null {
  const active = links.filter(([, count]) => count > 0);
  if (active.length === 0) return null;
  const summary = active.map(([label, count]) => `${count} ${label}`).join(', ');
  return `Cannot delete ${entityLabel} "${entityName}" because it is linked to ${summary}.`;
}
