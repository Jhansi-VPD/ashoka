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
