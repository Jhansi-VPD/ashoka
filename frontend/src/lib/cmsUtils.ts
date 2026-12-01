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
