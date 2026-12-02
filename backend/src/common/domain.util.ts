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

export function validateStudentRowInput(row: {
  name?: string;
  email?: string;
  mobile?: string;
}): { valid: boolean; field?: string; message?: string } {
  if (!row.name || !row.name.trim()) return { valid: false, field: 'name', message: 'Full name is required' };
  const email = (row.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, field: 'email', message: 'Invalid institutional email format' };
  }
  const digits = (row.mobile ?? '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return { valid: false, field: 'mobile', message: 'Invalid mobile number (10-15 digits required)' };
  }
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
