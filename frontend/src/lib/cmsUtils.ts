import type { EligibilityStatus, InstitutionSettings, StudentFeeRecord } from '../types/cms';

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

export function computeGrade(marksObtained: number, maxMarks: number): { grade: string; passed: boolean } {
  if (maxMarks <= 0) return { grade: 'F', passed: false };
  const pct = (marksObtained / maxMarks) * 100;
  if (pct >= 90) return { grade: 'O', passed: true };
  if (pct >= 80) return { grade: 'A+', passed: true };
  if (pct >= 70) return { grade: 'A', passed: true };
  if (pct >= 60) return { grade: 'B+', passed: true };
  if (pct >= 50) return { grade: 'B', passed: true };
  if (pct >= 40) return { grade: 'C', passed: true };
  return { grade: 'F', passed: false };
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
