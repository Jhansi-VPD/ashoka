import type {
  AttendanceRecordStatus,
  AttendanceStatusConfig,
  EligibilityStatus,
  InstitutionSettings,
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

export function getStudentOutstandingFee(feeRecords: Pick<StudentFeeRecord, 'studentId' | 'outstandingAmount'>[], studentId: string): number {
  return feeRecords
    .filter((f) => f.studentId === studentId)
    .reduce((sum, f) => sum + Math.max(0, f.outstandingAmount), 0);
}

export function isEligibilityPassingStatus(status: EligibilityStatus): boolean {
  return status === 'Eligible' || status === 'Approved Override';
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

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (v: string | number) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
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

export function validateStudentRegistrationFields(input: {
  name: string;
  email: string;
  mobile: string;
}): { valid: boolean; field?: string; message?: string } {
  if (!input.name.trim()) return { valid: false, field: 'name', message: 'Full name is required' };
  const cleanEmail = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { valid: false, field: 'email', message: 'Valid institutional email is required' };
  }
  const digits = input.mobile.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return { valid: false, field: 'mobile', message: 'Mobile number must be 10-15 digits' };
  }
  return { valid: true };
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

export async function parseSpreadsheetMatrix(file: File): Promise<string[][]> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx')) {
    const text = await file.text();
    return text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => line.split(',').map((c) => c.trim()));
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

export async function parseStudentSpreadsheetFile(file: File): Promise<
  Array<{
    name: string;
    email: string;
    mobile: string;
    admissionNumber: string;
    branchCode: string;
    semesterNumber: string;
    gender: string;
  }>
> {
  const rows = await parseSpreadsheetMatrix(file);
  const dataRows = rows[0]?.some((c) => c.toLowerCase().includes('email') || c.toLowerCase().includes('name'))
    ? rows.slice(1)
    : rows;
  return dataRows.map((c) => ({
    name: c[0] ?? '',
    email: c[1] ?? '',
    mobile: c[2] ?? '',
    admissionNumber: c[3] ?? '',
    branchCode: c[4] || 'CSE',
    semesterNumber: c[5] || '1',
    gender: c[6] || 'Male',
  }));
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
