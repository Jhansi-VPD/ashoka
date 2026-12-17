'use client';

import React from 'react';
import { Calendar, Coffee, Sparkles, UtensilsCrossed } from 'lucide-react';

export interface WeeklyTimetableEntry {
  id: string;
  dayOfWeek: string;
  periodNumbers: number[];
  startTime?: string | null;
  endTime?: string | null;
  roomLabel: string;
  classType?: string | null;
  subject: { id?: string; code: string; name: string };
  faculty?: { id?: string; name: string } | null;
  batch?: { id?: string; name: string } | null;
}

export interface WeeklyTimetablePeriod {
  periodNumber: number;
  name?: string;
  label?: string;
  startTime: string;
  endTime: string;
  periodType?: string;
}

const BASE_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DEFAULT_PERIODS: WeeklyTimetablePeriod[] = [
  { periodNumber: 1, name: 'Period 1', startTime: '08:00', endTime: '09:00', periodType: 'CLASS' },
  { periodNumber: 2, name: 'Period 2', startTime: '09:00', endTime: '10:00', periodType: 'CLASS' },
  { periodNumber: 3, name: 'Period 3', startTime: '10:00', endTime: '11:00', periodType: 'CLASS' },
  { periodNumber: 8, name: 'Morning Break', startTime: '11:00', endTime: '11:15', periodType: 'BREAK' },
  { periodNumber: 4, name: 'Period 4', startTime: '11:15', endTime: '12:15', periodType: 'CLASS' },
  { periodNumber: 9, name: 'Lunch Break', startTime: '12:15', endTime: '13:15', periodType: 'BREAK' },
  { periodNumber: 5, name: 'Period 5', startTime: '13:15', endTime: '14:15', periodType: 'CLASS' },
  { periodNumber: 6, name: 'Period 6', startTime: '14:15', endTime: '15:15', periodType: 'CLASS' },
  { periodNumber: 10, name: 'Afternoon Break', startTime: '15:15', endTime: '15:30', periodType: 'BREAK' },
  { periodNumber: 7, name: 'Period 7', startTime: '15:30', endTime: '16:30', periodType: 'CLASS' },
];

const CARD_TONES = [
  'border-[#9FE3C3] bg-[#C7F5DF]',
  'border-[#A6D8FB] bg-[#CDEBFF]',
  'border-[#F5D679] bg-[#FFE9A8]',
  'border-[#C3B2F6] bg-[#DDD4FF]',
  'border-[#F5B3BE] bg-[#FFD3DA]',
  'border-[#9CE0E2] bg-[#C7F2F4]',
];

function toneForSubject(code: string) {
  let hash = 0;
  for (let i = 0; i < code.length; i++) {
    hash = (hash * 31 + code.charCodeAt(i)) >>> 0;
  }
  return CARD_TONES[hash % CARD_TONES.length];
}

function normalizeDay(day: string) {
  const raw = (day || '').trim();
  if (!raw) return '';
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
}

function formatClock(value?: string | null) {
  if (!value) return '';
  const [hRaw, mRaw = '00'] = value.split(':');
  const hour = parseInt(hRaw, 10);
  if (!Number.isFinite(hour)) return value;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${mRaw.slice(0, 2)} ${suffix}`;
}

function toMinutes(value: string) {
  const [h, m] = value.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isBreakPeriod(period: WeeklyTimetablePeriod) {
  return (period.periodType || '').toUpperCase() === 'BREAK' || /break/i.test(period.name ?? period.label ?? '');
}

function periodLabel(period: WeeklyTimetablePeriod) {
  return period.name || period.label || (isBreakPeriod(period) ? 'Break' : `Period ${period.periodNumber}`);
}

export function WeeklyTimetable<T extends WeeklyTimetableEntry>({
  entries,
  role,
  periods,
  badgeText = 'Published',
  subtitle,
  onMarkAttendance,
}: {
  entries: T[];
  role: 'student' | 'faculty';
  periods?: WeeklyTimetablePeriod[];
  badgeText?: string;
  subtitle?: string;
  onMarkAttendance?: (entry: T) => void;
}) {
  const sourcePeriods = periods && periods.length > 0 ? periods : DEFAULT_PERIODS;
  const hasBreaks = sourcePeriods.some(isBreakPeriod);
  const mergedPeriods = hasBreaks
    ? sourcePeriods
    : [...sourcePeriods, ...DEFAULT_PERIODS.filter(isBreakPeriod)];
  const sortedPeriods = [...mergedPeriods]
    .filter((p) => p && p.startTime && p.endTime)
    .sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime) || toMinutes(a.endTime) - toMinutes(b.endTime));

  const rowByPeriod = new Map<number, number>();
  sortedPeriods.forEach((period, index) => rowByPeriod.set(period.periodNumber, index + 1));

  const normalized = entries.map((entry) => ({ entry, day: normalizeDay(entry.dayOfWeek) }));
  const days = [...BASE_DAYS];
  for (const item of normalized) {
    if (item.day && !days.includes(item.day)) days.push(item.day);
  }

  type Placement = {
    entry: T;
    startRow: number;
    span: number;
    column: number;
    periodStart: string;
    periodEnd: string;
  };

  const placementByStart = new Map<string, Placement>();
  const coveredCells = new Set<string>();

  for (const { entry, day } of normalized) {
    if (!day) continue;
    const pNums = [...(entry.periodNumbers ?? [])].sort((a, b) => a - b);
    let firstRow = pNums.length > 0 ? rowByPeriod.get(pNums[0]) : undefined;
    let lastRow = pNums.length > 0 ? rowByPeriod.get(pNums[pNums.length - 1]) : undefined;

    if (firstRow === undefined) {
      const byStart = sortedPeriods.find((p) => !isBreakPeriod(p) && p.startTime === entry.startTime);
      firstRow = byStart ? rowByPeriod.get(byStart.periodNumber) : undefined;
      lastRow = firstRow;
    }
    if (firstRow === undefined) continue;
    if (lastRow === undefined) lastRow = firstRow;

    const span = Math.max(1, lastRow - firstRow + 1);
    const dayIndex = days.indexOf(day);
    if (dayIndex < 0) continue;

    const firstPeriod = sortedPeriods[firstRow - 1];
    const lastPeriod = sortedPeriods[lastRow - 1];
    const placement: Placement = {
      entry,
      startRow: firstRow,
      span,
      column: dayIndex + 2,
      periodStart: firstPeriod?.startTime ?? entry.startTime ?? '',
      periodEnd: lastPeriod?.endTime ?? entry.endTime ?? '',
    };
    placementByStart.set(`${day}|${firstRow}`, placement);
    for (let r = firstRow + 1; r <= lastRow; r++) {
      coveredCells.add(`${day}|${r}`);
    }
  }

  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: `84px repeat(${days.length}, minmax(0, 1fr))`,
    gridAutoRows: 'auto',
  };

  const rows: React.ReactNode[] = [];
  sortedPeriods.forEach((period, index) => {
    const row = index + 1;
    const breakRow = isBreakPeriod(period);
    const label = periodLabel(period);
    const BreakIcon = /lunch/i.test(label) ? UtensilsCrossed : Coffee;

    rows.push(
      <div
        key={`time-${period.periodNumber}`}
        style={{ gridRow: row, gridColumn: 1 }}
        className={`flex flex-col justify-start rounded-lg px-1.5 text-[10px] font-semibold leading-tight text-slate-600 ${breakRow ? 'py-1.5' : 'py-2'}`}
      >
        <span className="whitespace-nowrap">{formatClock(period.startTime)}</span>
        <span className="mt-0.5 whitespace-nowrap text-[8px] font-medium text-slate-400">
          to {formatClock(period.endTime)}
        </span>
      </div>,
    );

    if (breakRow) {
      rows.push(
        <div
          key={`break-${period.periodNumber}`}
          style={{ gridRow: row, gridColumn: `2 / span ${days.length}` }}
          className="flex flex-wrap items-center justify-center gap-1 rounded-lg bg-[#E7F1FE] px-2 py-1.5 text-[10px] font-semibold leading-tight text-slate-600"
        >
          <BreakIcon className="h-3 w-3 text-[#3B82F6]" />
          <span>{label}</span>
          <span className="font-mono text-[9px] font-medium text-slate-500">
            {formatClock(period.startTime)} – {formatClock(period.endTime)}
          </span>
        </div>,
      );
      return;
    }

    days.forEach((day, dayIndex) => {
      const column = dayIndex + 2;
      const cellKey = `${day}|${row}`;
      if (coveredCells.has(cellKey)) return;

      const placement = placementByStart.get(cellKey);
      if (!placement) {
        rows.push(
          <div
            key={`empty-${day}-${row}`}
            style={{ gridRow: row, gridColumn: column }}
            className="min-h-[58px] rounded-lg bg-[#F1F6FD] p-1"
          />,
        );
        return;
      }

      const { entry, span, periodStart, periodEnd } = placement;
      const tone = toneForSubject(entry.subject.code);
      const isLab = entry.classType === 'LAB' || entry.classType === 'PRACTICAL';
      const startLabel = formatClock(entry.startTime || periodStart);
      const endLabel = formatClock(entry.endTime || periodEnd);
      const timeRange = startLabel && endLabel ? `${startLabel} - ${endLabel}` : '';
      const tooltip = [
        `${entry.subject.code} — ${entry.subject.name}`,
        timeRange,
        `Room ${entry.roomLabel}`,
        entry.faculty?.name,
        entry.batch?.name,
      ]
        .filter(Boolean)
        .join(' · ');

      rows.push(
        <div
          key={`entry-${entry.id}-${day}`}
          title={tooltip}
          style={{ gridRow: `${row} / span ${span}`, gridColumn: column }}
          className={`flex h-full min-h-[58px] flex-col rounded-lg border px-2 py-1.5 ${tone}`}
        >
          <p className="text-[11px] font-bold leading-tight text-slate-800">{entry.subject.code}</p>
          <p className="line-clamp-1 text-[9px] font-medium leading-tight text-slate-700">
            {entry.subject.name}
          </p>
          <p className="mt-0.5 truncate text-[9px] font-semibold leading-tight text-slate-600">
            Room {entry.roomLabel}
          </p>
          {role === 'student' && entry.faculty?.name && (
            <p className="truncate text-[9px] font-medium leading-tight text-slate-600">
              {entry.faculty.name}
            </p>
          )}
          {isLab && (
            <p className={`mt-0.5 text-[8px] font-semibold leading-tight text-slate-600 ${role === 'student' ? '' : 'uppercase tracking-wide'}`}>
              {entry.classType}
              {span > 1 ? ` · ${span} hrs` : ''}
              {startLabel && endLabel ? ` · ${startLabel} – ${endLabel}` : ''}
            </p>
          )}
          {role === 'faculty' && (
            <>
              {entry.batch?.name && (
                <p className="truncate text-[9px] font-medium leading-tight text-slate-700">
                  {entry.batch.name}
                </p>
              )}
              {!isLab && entry.classType && (
                <p className="text-[8px] font-semibold uppercase leading-tight tracking-wide text-slate-500">
                  {entry.classType}
                </p>
              )}
              {onMarkAttendance && (
                <button
                  type="button"
                  onClick={() => onMarkAttendance(entry)}
                  className="mt-1 w-full rounded-md border border-white/80 bg-white/75 px-1 py-0.5 text-[8px] font-bold leading-tight text-[#0052CC] hover:bg-white"
                >
                  Mark Attendance
                </button>
              )}
            </>
          )}
        </div>,
      );
    });
  });

  return (
    <section className="rounded-[24px] border border-[#BBD9FF] bg-gradient-to-br from-[#E9F4FF] via-[#F8FBFF] to-[#DFEEFF] p-2.5 shadow-[0_20px_50px_-24px_rgba(37,99,235,0.5)] sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#2563EB] shadow-sm ring-4 ring-[#CFE3FF]">
            <Calendar className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">Weekly Timetable</h3>
            {subtitle && <p className="text-[10px] font-medium text-slate-500">{subtitle}</p>}
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/80 bg-white/85 px-2.5 py-1 text-[10px] font-bold text-[#1D4ED8] shadow-sm">
          <Sparkles className="h-3 w-3" />
          {badgeText}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-white/70 bg-white/55 p-2">
        <div className="min-w-[980px]">
          <div className="grid gap-1 px-1 pb-1.5" style={gridStyle}>
            <div className="px-1.5 text-[10px] font-bold text-slate-700">Time</div>
            {days.map((day) => (
              <div key={day} className="text-center text-[10px] font-bold text-slate-700">
                {day}
              </div>
            ))}
          </div>
          <div className="grid gap-1 px-1" style={gridStyle}>{rows}</div>
        </div>
      </div>
    </section>
  );
}
