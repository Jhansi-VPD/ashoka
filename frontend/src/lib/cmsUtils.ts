import type { InstitutionSettings } from '../types/cms';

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
