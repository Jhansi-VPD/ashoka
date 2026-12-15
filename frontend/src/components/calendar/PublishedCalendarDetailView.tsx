'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  GraduationCap,
} from 'lucide-react';
import { Badge, Card } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { AcademicCalendarApi, AcademicCalendarEventApi, downloadBackendFile } from '@/lib/apiClient';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

function formatDateRange(start: string, end: string) {
  if (!start && !end) return '-';
  if (!end || start === end) return formatDate(start);
  return `${formatDate(start)} to ${formatDate(end)}`;
}

function formatDate(iso?: string | null) {
  if (!iso) return '-';
  const clean = iso.slice(0, 10);
  const d = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return clean;
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function daysInclusive(start: string, end: string) {
  const ms = Date.parse(`${end.slice(0, 10)}T00:00:00Z`) - Date.parse(`${start.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(ms) || ms < 0) return 1;
  return Math.round(ms / 86400000) + 1;
}

function yearOrdinal(y: number) {
  if (y === 1) return '1st Year';
  if (y === 2) return '2nd Year';
  if (y === 3) return '3rd Year';
  return `${y}th Year`;
}

function yearRoman(y: number) {
  return ROMAN[y - 1] ?? String(y);
}

function formatEventTypeLabel(type: string) {
  return type
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function examSlotLabel(ev: AcademicCalendarEventApi) {
  switch (ev.scheduleSlot) {
    case 'MID_1':
      return 'Mid-I Examination';
    case 'MID_2':
      return 'Mid-II Examination';
    case 'PRACTICAL':
      return 'Practical Examination';
    case 'SEMESTER_EXAM':
      return 'Semester-End Examination';
    default:
      return formatEventTypeLabel(ev.eventType);
  }
}

const PERIOD_EVENT_TYPES = new Set(['HOLIDAY', 'VACATION', 'ACADEMIC_BREAK', 'COLLEGE_EVENT']);
const PERIOD_CATEGORIES = new Set(['HOLIDAY', 'VACATION', 'BREAK', 'COLLEGE_EVENT']);
const EXAM_EVENT_TYPES = new Set([
  'INTERNAL_ASSESSMENT',
  'SEMESTER_END_EXAMINATION',
  'PRACTICAL_EXAMINATION',
  'MID_TERM_EXAMINATION',
  'SUPPLEMENTARY_EXAMINATION',
]);

function isPeriodEvent(ev: AcademicCalendarEventApi) {
  return PERIOD_EVENT_TYPES.has(ev.eventType) || PERIOD_CATEGORIES.has(ev.eventCategory ?? '');
}

function isExaminationEvent(ev: AcademicCalendarEventApi) {
  if (isPeriodEvent(ev)) return false;
  if (ev.scheduleSlot) return true;
  if (ev.eventCategory === 'YEAR_EXAM_SCHEDULE' || ev.eventCategory === 'EXAM_WINDOW') return true;
  return EXAM_EVENT_TYPES.has(ev.eventType) || /EXAM|ASSESSMENT/i.test(ev.eventType);
}

function eventYear(ev: AcademicCalendarEventApi) {
  if (ev.yearNumber) return ev.yearNumber;
  const sn = ev.semester?.number ?? null;
  return sn ? Math.ceil(sn / 2) : null;
}

function eventSemesterInYear(ev: AcademicCalendarEventApi): 1 | 2 | null {
  if (ev.yearNumber && ev.semesterInYear) return ev.semesterInYear === 2 ? 2 : 1;
  const sn = ev.semester?.number ?? null;
  if (sn) return sn % 2 === 1 ? 1 : 2;
  return null;
}

interface YearScheduleBlock {
  yearNumber: number;
  semester1: AcademicCalendarEventApi[];
  semester2: AcademicCalendarEventApi[];
  examEvents: AcademicCalendarEventApi[];
  startDate: string | null;
  endDate: string | null;
}

function byDate(a: AcademicCalendarEventApi, b: AcademicCalendarEventApi) {
  return a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate);
}

export function PublishedCalendarDetailView({
  calendar,
  onBack,
  institutionNameOverride,
}: {
  calendar: AcademicCalendarApi;
  onBack?: () => void;
  institutionNameOverride?: string;
}) {
  const { state } = useCms();
  const institutionName = institutionNameOverride || state.settings.institutionName || 'Ashoka Institute of Technology & Management';
  const [viewMode, setViewMode] = useState<'sheet' | 'semester' | 'monthly' | 'timeline'>('sheet');
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const events = useMemo(() => calendar.events ?? [], [calendar.events]);

  const monthOptions = useMemo(() => {
    const start = calendar.startDate?.slice(0, 7);
    const end = calendar.endDate?.slice(0, 7);
    if (!start || !end || start > end) return [] as string[];
    const [sy, sm] = start.split('-').map(Number);
    const [ey, em] = end.split('-').map(Number);
    const out: string[] = [];
    let y = sy;
    let m = sm;
    while (y < ey || (y === ey && m <= em)) {
      out.push(`${y}-${String(m).padStart(2, '0')}`);
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
      if (out.length > 36) break;
    }
    return out;
  }, [calendar.startDate, calendar.endDate]);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => calendar.startDate?.slice(0, 7) || '');
  const activeMonth = monthOptions.includes(selectedMonth) ? selectedMonth : (monthOptions[0] ?? calendar.startDate?.slice(0, 7) ?? '');

  const semesterWiseCards = useMemo(() => {
    const map = new Map<number, AcademicCalendarEventApi[]>();
    for (const ev of events) {
      const semNum =
        ev.semester?.number ??
        (ev.yearNumber && ev.semesterInYear ? (ev.yearNumber - 1) * 2 + ev.semesterInYear : ev.semesterInYear ?? null);
      if (!semNum) continue;
      const arr = map.get(semNum) ?? [];
      arr.push(ev);
      map.set(semNum, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a - b)
      .map(([semNum, list]) => ({
        semNum,
        parity: semNum % 2 === 1 ? 'Odd Semester' : 'Even Semester',
        items: [...list].sort(byDate),
      }));
  }, [events]);

  const sortedTimeline = useMemo(() => [...events].sort(byDate), [events]);

  const monthCells = useMemo(() => {
    if (!activeMonth || !/^\d{4}-\d{2}$/.test(activeMonth)) return [] as Array<{ date: string | null; day: number | null; items: AcademicCalendarEventApi[] }>;
    const [y, m] = activeMonth.split('-').map(Number);
    const firstDay = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: Array<{ date: string | null; day: number | null; items: AcademicCalendarEventApi[] }> = [];
    for (let i = 0; i < firstDay; i++) cells.push({ date: null, day: null, items: [] });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${activeMonth}-${String(d).padStart(2, '0')}`;
      const items = events.filter((ev) => ev.startDate <= iso && ev.endDate >= iso);
      cells.push({ date: iso, day: d, items });
    }
    return cells;
  }, [activeMonth, events]);

  const periodEvents = useMemo(
    () =>
      events
        .filter((e) => e.eventCategory === 'HOLIDAY' || e.eventType === 'HOLIDAY' || e.eventType === 'VACATION' || e.eventType === 'ACADEMIC_BREAK' || e.eventCategory === 'VACATION' || e.eventCategory === 'BREAK')
        .sort(byDate),
    [events],
  );

  const collegeEvents = useMemo(
    () =>
      events
        .filter((e) => e.eventCategory !== 'YEAR_EXAM_SCHEDULE' && e.eventCategory !== 'EXAM_WINDOW' && e.eventType === 'COLLEGE_EVENT')
        .sort(byDate),
    [events],
  );

  const yearBlocks = useMemo<YearScheduleBlock[]>(() => {
    const scheduleEvents = events.filter((ev) => !isPeriodEvent(ev) && ev.eventType !== 'COLLEGE_EVENT');
    const yearNumbers = new Set<number>();
    for (const ev of scheduleEvents) {
      const y = eventYear(ev);
      if (y) yearNumbers.add(y);
    }
    return Array.from(yearNumbers)
      .sort((a, b) => a - b)
      .map((y) => {
        const all = scheduleEvents.filter((ev) => eventYear(ev) === y);
        const semester1 = all.filter((ev) => eventSemesterInYear(ev) === 1).sort(byDate);
        const semester2 = all.filter((ev) => eventSemesterInYear(ev) === 2).sort(byDate);
        const examEvents = all.filter(isExaminationEvent).sort(byDate);
        const starts = all.map((e) => e.startDate).filter(Boolean).sort();
        const ends = all.map((e) => e.endDate).filter(Boolean).sort();
        return {
          yearNumber: y,
          semester1,
          semester2,
          examEvents,
          startDate: starts[0] ?? null,
          endDate: ends[ends.length - 1] ?? null,
        };
      });
  }, [events]);

  const maxYear = useMemo(() => yearBlocks.reduce((m, b) => Math.max(m, b.yearNumber), 0), [yearBlocks]);

  const uniqueCourseLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of calendar.applicabilities ?? []) {
      if (a.course) map.set(a.courseId, `${a.course.code} (${a.course.name})`);
    }
    if (map.size === 0 && calendar.course) {
      map.set(calendar.course.id, `${calendar.course.code} (${calendar.course.name})`);
    }
    return map.size > 0 ? Array.from(map.values()) : ['All Configured Courses'];
  }, [calendar.applicabilities, calendar.course]);

  const regulationsList = useMemo(() => {
    const set = new Set<string>(calendar.applicableRegulations ?? []);
    for (const a of calendar.applicabilities ?? []) {
      if (a.regulationName) set.add(a.regulationName);
    }
    return set.size > 0 ? Array.from(set) : ['Configured Institutional Regulations'];
  }, [calendar.applicableRegulations, calendar.applicabilities]);

  const ayLabelRaw = calendar.academicYear?.label ?? calendar.startDate?.slice(0, 4) ?? 'Academic Year';
  const ayLabel = ayLabelRaw.trim().replace(/\s*-\s*/g, '-').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-') || 'Academic-Year';
  const courseCode = (calendar.course?.code ?? 'Institution').trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-') || 'Institution';

  const downloadCalendarPdf = async (year?: number) => {
    const key = year ? `year-${year}` : 'all';
    setPdfBusy(key);
    setPdfError(null);
    try {
      const fileName = year
        ? `${yearOrdinal(year).replace(/\s+/g, '-')}_${courseCode}_${ayLabel}_Academic-Timetable.pdf`
        : `${courseCode}_${ayLabel}_Academic-Calendar-and-Timetable.pdf`;
      const query = year ? `?year=${year}` : '';
      await downloadBackendFile(`/academic-calendars/${encodeURIComponent(calendar.id)}/pdf${query}`, fileName);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Could not download the PDF.');
    } finally {
      setPdfBusy(null);
    }
  };

  const renderSemesterTable = (semesterNumber: number, rows: AcademicCalendarEventApi[]) => (
    <div className="print-avoid-break mt-4">
      <h4 className="flex items-baseline justify-between border-b border-slate-700 pb-1 text-[13px] font-bold uppercase tracking-wide text-slate-900">
        <span>Semester {semesterNumber} &mdash; Examination &amp; Assessment Schedule</span>
        <span className="text-[10px] font-normal normal-case tracking-normal text-slate-600">
          {rows.length === 0 ? 'No activities notified' : `${rows.length} scheduled item(s)`}
        </span>
      </h4>
      <table className="mt-2 w-full border-collapse text-[11px] leading-snug">
        <thead>
          <tr className="bg-slate-100 text-left">
            <th className="w-10 border border-slate-500 px-1.5 py-1 text-center font-bold">Sl.</th>
            <th className="border border-slate-500 px-1.5 py-1 font-bold">Examination / Activity</th>
            <th className="w-24 border border-slate-500 px-1.5 py-1 font-bold">From</th>
            <th className="w-24 border border-slate-500 px-1.5 py-1 font-bold">To</th>
            <th className="w-12 border border-slate-500 px-1.5 py-1 text-center font-bold">Days</th>
            <th className="w-56 border border-slate-500 px-1.5 py-1 font-bold">Instructions / Remarks</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="border border-slate-500 px-2 py-2 text-center italic text-slate-500">
                No activities configured for this semester.
              </td>
            </tr>
          ) : (
            rows.map((ev, idx) => (
              <tr key={ev.id} className="align-top">
                <td className="border border-slate-500 px-1.5 py-1 text-center">{idx + 1}</td>
                <td className="border border-slate-500 px-1.5 py-1 font-semibold text-slate-900">
                  {ev.title}
                  <span className="block text-[10px] font-normal text-slate-600">
                    {ev.scheduleSlot ? examSlotLabel(ev) : formatEventTypeLabel(ev.eventType)}
                  </span>
                </td>
                <td className="border border-slate-500 px-1.5 py-1 whitespace-nowrap">{formatDate(ev.startDate)}</td>
                <td className="border border-slate-500 px-1.5 py-1 whitespace-nowrap">{formatDate(ev.endDate)}</td>
                <td className="border border-slate-500 px-1.5 py-1 text-center">{daysInclusive(ev.startDate, ev.endDate)}</td>
                <td className="border border-slate-500 px-1.5 py-1 text-slate-700">{ev.instructions || ev.description || '-'}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Calendars
            </button>
          )}
          <Badge tone={calendar.status === 'PUBLISHED' ? 'green' : 'amber'}>
            {calendar.status} · Rev #{calendar.revisionNumber}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
            {[
              { id: 'sheet', label: 'Official Sheet' },
              { id: 'semester', label: 'Semester-Wise' },
              { id: 'monthly', label: 'Monthly Calendar' },
              { id: 'timeline', label: 'Exam Timeline' },
            ].map((vm) => (
              <button
                key={vm.id}
                type="button"
                onClick={() => setViewMode(vm.id as typeof viewMode)}
                className={`rounded-md px-2.5 py-1 transition-colors ${viewMode === vm.id ? 'bg-[#0061F2] text-white' : 'text-slate-600 hover:bg-white'}`}
              >
                {vm.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void downloadCalendarPdf()}
            disabled={pdfBusy !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0052CC] disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            {pdfBusy === 'all' ? 'Preparing PDF...' : 'Download PDF'}
          </button>
        </div>
      </div>
      {pdfError && (
        <div className="no-print rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {pdfError}
        </div>
      )}

      {/* Semester-Wise View */}
      {viewMode === 'semester' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 no-print">
          {semesterWiseCards.length === 0 ? (
            <Card title="Semester-Wise Schedule" topAccent="blue">
              <p className="text-xs text-slate-500">No semester-mapped activities configured in this calendar yet.</p>
            </Card>
          ) : (
            semesterWiseCards.map((grp) => (
              <Card key={grp.semNum} title={`Semester ${grp.semNum} (${grp.parity})`} topAccent={grp.semNum % 2 === 1 ? 'blue' : 'green'}>
                <div className="space-y-1.5 text-xs">
                  {grp.items.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                      <div>
                        <p className="font-semibold text-slate-900">{ev.title}</p>
                        <p className="text-[11px] text-slate-500">{formatEventTypeLabel(ev.eventType)}{ev.regulationName ? ` · ${ev.regulationName}` : ''}</p>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-[#0052CC] whitespace-nowrap">
                        {formatDateRange(ev.startDate, ev.endDate)}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Monthly Calendar View */}
      {viewMode === 'monthly' && (
        <Card title="Monthly Academic Calendar Grid" topAccent="cyan">
          <div className="space-y-3 no-print text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const idx = monthOptions.indexOf(activeMonth);
                    if (idx > 0) setSelectedMonth(monthOptions[idx - 1]);
                  }}
                  className="rounded border border-slate-300 bg-white p-1.5 hover:bg-slate-50"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <select
                  value={activeMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-900"
                >
                  {monthOptions.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const idx = monthOptions.indexOf(activeMonth);
                    if (idx >= 0 && idx < monthOptions.length - 1) setSelectedMonth(monthOptions[idx + 1]);
                  }}
                  className="rounded border border-slate-300 bg-white p-1.5 hover:bg-slate-50"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase text-slate-500">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {monthCells.map((cell, idx) => (
                <div
                  key={idx}
                  className={`min-h-[82px] rounded-lg border p-1.5 ${cell.date ? 'border-slate-200 bg-white' : 'border-transparent bg-slate-50/40'}`}
                >
                  {cell.day !== null && (
                    <>
                      <p className="text-[11px] font-bold text-slate-700">{cell.day}</p>
                      <div className="mt-1 space-y-0.5">
                        {cell.items.slice(0, 3).map((ev) => (
                          <div key={ev.id} title={`${ev.title} (${ev.startDate}..${ev.endDate})`} className="truncate rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-800">
                            {ev.title}
                          </div>
                        ))}
                        {cell.items.length > 3 && (
                          <p className="text-[10px] font-semibold text-slate-500">+{cell.items.length - 3} more</p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Chronological Examination & Activity Timeline */}
      {viewMode === 'timeline' && (
        <Card title="Academic & Examination Timeline" topAccent="amber">
          <div className="space-y-2.5 text-xs no-print">
            {sortedTimeline.length === 0 ? (
              <p className="text-slate-500">No activities scheduled.</p>
            ) : (
              sortedTimeline.map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock className="h-4 w-4 text-[#0061F2] shrink-0" />
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">{ev.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {formatEventTypeLabel(ev.eventType)}
                        {ev.scheduleSlot ? ` · ${ev.scheduleSlot}` : ''}
                        {ev.course ? ` · ${ev.course.code}` : ''}
                        {ev.semester ? ` · ${ev.semester.label}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-700">
                      {formatDateRange(ev.startDate, ev.endDate)}
                    </span>
                    <Badge tone={ev.status === 'PUBLISHED' ? 'green' : ev.status === 'APPROVED' ? 'blue' : 'slate'}>
                      {ev.status}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {/* Printable Official Document (multi-page, one page per year) */}
      <div
        className={`print-calendar-sheet bg-white text-slate-900 ${viewMode !== 'sheet' ? 'hidden print:block' : ''}`}
        style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
      >
        {/* ============ COVER PAGE ============ */}
        <section className="print-calendar-page print-cover-page mb-8 rounded-md border border-slate-300 bg-white p-6 sm:p-10 shadow-xs">
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border-2 border-slate-800">
              <GraduationCap className="h-6 w-6 text-slate-800" />
            </div>
            <p className="text-[15px] font-bold uppercase tracking-[0.14em] text-slate-900">{institutionName}</p>
            <p className="mt-1 text-[10px] uppercase tracking-[0.22em] text-slate-600">
              Office of the Controller of Examinations
            </p>
            <div className="my-5 border-y-2 border-slate-800 py-4">
              <h1 className="text-[26px] font-bold uppercase leading-tight tracking-[0.06em] text-slate-900">
                Academic Calendar &amp; Examination Timetable
              </h1>
              <p className="mt-2 text-[15px] font-semibold tracking-wide text-slate-800">{ayLabelRaw}</p>
            </div>
            <p className="text-[14px] font-semibold text-slate-800">{calendar.name}</p>
          </div>

          <table className="mx-auto mt-6 w-full max-w-2xl border-collapse text-[12px]">
            <tbody>
              {[
                ['Academic Year', ayLabelRaw],
                ['Calendar Period', formatDateRange(calendar.startDate, calendar.endDate)],
                ['Programme(s)', uniqueCourseLabels.join(', ')],
                ['Regulation(s)', regulationsList.join(', ')],
                ['Document Status', `${calendar.status} (Revision ${calendar.revisionNumber})`],
                ['Published On', calendar.publishedAt ? formatDate(calendar.publishedAt) : 'Pending publication'],
              ].map(([label, value]) => (
                <tr key={label}>
                  <th className="w-44 border border-slate-500 bg-slate-100 px-2.5 py-1.5 text-left font-bold">{label}</th>
                  <td className="border border-slate-500 px-2.5 py-1.5">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {calendar.description && (
            <div className="mt-5">
              <p className="mb-1 text-[12px] font-bold uppercase tracking-wide">Notes</p>
              <p className="text-[11.5px] leading-relaxed text-slate-800">{calendar.description}</p>
            </div>
          )}

          <div className="mt-6">
            <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide">Contents</p>
            <table className="w-full border-collapse text-[11.5px]">
              <thead>
                <tr className="bg-slate-100 text-left">
                  <th className="w-16 border border-slate-500 px-2 py-1 text-center font-bold">Page</th>
                  <th className="border border-slate-500 px-2 py-1 font-bold">Section</th>
                  <th className="border border-slate-500 px-2 py-1 font-bold">Semesters</th>
                  <th className="border border-slate-500 px-2 py-1 font-bold">Examination &amp; Assessment Items</th>
                  <th className="border border-slate-500 px-2 py-1 font-bold">Scheduled Period</th>
                </tr>
              </thead>
              <tbody>
                {yearBlocks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="border border-slate-500 px-2 py-2 text-center italic text-slate-500">
                      No year-wise schedule entries are configured in this calendar.
                    </td>
                  </tr>
                ) : (
                  yearBlocks.map((yb, idx) => (
                    <tr key={yb.yearNumber}>
                      <td className="border border-slate-500 px-2 py-1 text-center">{idx + 2}</td>
                      <td className="border border-slate-500 px-2 py-1 font-semibold">
                        {yearRoman(yb.yearNumber)} Year &mdash; {yearOrdinal(yb.yearNumber)}
                      </td>
                      <td className="border border-slate-500 px-2 py-1">
                        Semester {yb.yearNumber * 2 - 1} &amp; Semester {yb.yearNumber * 2}
                      </td>
                      <td className="border border-slate-500 px-2 py-1 text-center">
                        {yb.semester1.length + yb.semester2.length}
                      </td>
                      <td className="border border-slate-500 px-2 py-1">
                        {yb.startDate && yb.endDate ? formatDateRange(yb.startDate, yb.endDate) : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <p className="mt-2 text-[10px] italic text-slate-600">
              Each year is presented on a separate page. Use the year-wise download button on each page to save that year&apos;s timetable as a PDF.
            </p>
          </div>
        </section>

        {/* ============ ONE PAGE PER YEAR ============ */}
        {yearBlocks.map((yb) => {
          const sem1Number = yb.yearNumber * 2 - 1;
          const sem2Number = yb.yearNumber * 2;
          return (
            <section
              key={yb.yearNumber}
              data-year={yb.yearNumber}
              className="print-calendar-page print-year-page mb-8 rounded-md border border-slate-300 bg-white p-6 sm:p-10 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-slate-800 pb-2.5">
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-slate-700">{institutionName}</p>
                  <h2 className="mt-0.5 text-[19px] font-bold uppercase tracking-wide text-slate-900">
                    {yearRoman(yb.yearNumber)} Year &mdash; Academic &amp; Examination Timetable
                  </h2>
                  <p className="mt-0.5 text-[12px] text-slate-700">
                    Academic Year {ayLabelRaw} &nbsp;·&nbsp; Semester {sem1Number} &amp; Semester {sem2Number}
                    {calendar.course ? ` \u00b7 ${calendar.course.code} ${calendar.course.name}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void downloadCalendarPdf(yb.yearNumber)}
                  disabled={pdfBusy !== null}
                  className="no-print inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  style={{ fontFamily: 'system-ui, sans-serif' }}
                >
                  <Download className="h-3.5 w-3.5" />
                  {pdfBusy === `year-${yb.yearNumber}` ? 'Preparing PDF...' : `Download ${yearOrdinal(yb.yearNumber)} PDF`}
                </button>
              </div>

              {renderSemesterTable(sem1Number, yb.semester1)}
              {renderSemesterTable(sem2Number, yb.semester2)}

              <div className="print-avoid-break mt-5">
                <h4 className="border-b border-slate-700 pb-1 text-[13px] font-bold uppercase tracking-wide text-slate-900">
                  Detailed Examination Dates
                </h4>
                {yb.examEvents.length === 0 ? (
                  <p className="mt-2 text-[11px] italic text-slate-600">
                    No examination windows are notified for this year in this calendar.
                  </p>
                ) : (
                  <table className="mt-2 w-full border-collapse text-[11px] leading-snug">
                    <thead>
                      <tr className="bg-slate-100 text-left">
                        <th className="w-10 border border-slate-500 px-1.5 py-1 text-center font-bold">Sl.</th>
                        <th className="border border-slate-500 px-1.5 py-1 font-bold">Examination</th>
                        <th className="w-36 border border-slate-500 px-1.5 py-1 font-bold">Type</th>
                        <th className="w-24 border border-slate-500 px-1.5 py-1 font-bold">From</th>
                        <th className="w-24 border border-slate-500 px-1.5 py-1 font-bold">To</th>
                        <th className="w-12 border border-slate-500 px-1.5 py-1 text-center font-bold">Days</th>
                      </tr>
                    </thead>
                    <tbody>
                      {yb.examEvents.map((ev, idx) => (
                        <tr key={ev.id} className="align-top">
                          <td className="border border-slate-500 px-1.5 py-1 text-center">{idx + 1}</td>
                          <td className="border border-slate-500 px-1.5 py-1 font-semibold">{ev.title}</td>
                          <td className="border border-slate-500 px-1.5 py-1">{examSlotLabel(ev)}</td>
                          <td className="border border-slate-500 px-1.5 py-1 whitespace-nowrap">{formatDate(ev.startDate)}</td>
                          <td className="border border-slate-500 px-1.5 py-1 whitespace-nowrap">{formatDate(ev.endDate)}</td>
                          <td className="border border-slate-500 px-1.5 py-1 text-center">{daysInclusive(ev.startDate, ev.endDate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-400 pt-2 text-[10px] text-slate-600">
                <span>
                  {calendar.name} &nbsp;·&nbsp; Academic Year {ayLabelRaw}
                </span>
                <span>
                  {yearOrdinal(yb.yearNumber)} &nbsp;·&nbsp; {calendar.status} &nbsp;·&nbsp; Revision {calendar.revisionNumber}
                </span>
              </div>
            </section>
          );
        })}

        {/* ============ ANNEXURE: HOLIDAYS, NOTES, WORKING DAYS ============ */}
        <section className="print-calendar-page print-annexure-page mb-4 rounded-md border border-slate-300 bg-white p-6 sm:p-10 shadow-xs">
          <div className="border-b-2 border-slate-800 pb-2">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-slate-700">{institutionName}</p>
            <h2 className="mt-0.5 text-[18px] font-bold uppercase tracking-wide text-slate-900">
              Annexure &mdash; Holidays, Notes &amp; Working Days
            </h2>
            <p className="text-[12px] text-slate-700">Academic Year {ayLabelRaw}</p>
          </div>

          {/* Declared Holidays & Breaks */}
          <div className="mt-4">
            <h3 className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-wide text-slate-900">
              <CheckCircle2 className="h-4 w-4" /> Declared Holidays &amp; Breaks
            </h3>
            {periodEvents.length === 0 ? (
              <p className="mt-1.5 text-[11px] italic text-slate-600">No holidays or breaks are declared in this calendar.</p>
            ) : (
              <table className="mt-2 w-full border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-left">
                    <th className="w-10 border border-slate-500 px-1.5 py-1 text-center font-bold">Sl.</th>
                    <th className="border border-slate-500 px-1.5 py-1 font-bold">Holiday / Break</th>
                    <th className="w-36 border border-slate-500 px-1.5 py-1 font-bold">Type</th>
                    <th className="w-24 border border-slate-500 px-1.5 py-1 font-bold">From</th>
                    <th className="w-24 border border-slate-500 px-1.5 py-1 font-bold">To</th>
                    <th className="w-12 border border-slate-500 px-1.5 py-1 text-center font-bold">Days</th>
                    <th className="w-48 border border-slate-500 px-1.5 py-1 font-bold">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {periodEvents.map((h, idx) => (
                    <tr key={h.id} className="align-top">
                      <td className="border border-slate-500 px-1.5 py-1 text-center">{idx + 1}</td>
                      <td className="border border-slate-500 px-1.5 py-1 font-semibold">{h.title}</td>
                      <td className="border border-slate-500 px-1.5 py-1">{h.holidayType || formatEventTypeLabel(h.eventType)}</td>
                      <td className="border border-slate-500 px-1.5 py-1 whitespace-nowrap">{formatDate(h.startDate)}</td>
                      <td className="border border-slate-500 px-1.5 py-1 whitespace-nowrap">{formatDate(h.endDate)}</td>
                      <td className="border border-slate-500 px-1.5 py-1 text-center">{daysInclusive(h.startDate, h.endDate)}</td>
                      <td className="border border-slate-500 px-1.5 py-1 text-slate-700">{h.description || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Month-wise Working Days */}
          {(calendar.monthlyWorkingDays ?? []).map((semSummary, idx) => {
            const totalDays = semSummary.months.reduce((a, m) => a + m.totalDays, 0);
            const totalHolidays = semSummary.months.reduce((a, m) => a + m.holidays, 0);
            const totalWorking = semSummary.months.reduce((a, m) => a + m.workingDays, 0);
            const totalSecondSat = semSummary.months.reduce((a, m) => a + m.secondSaturdays, 0);
            const extraHourDays = Math.round((totalWorking + totalSecondSat) / 6);
            const totalInstructional = totalWorking + totalSecondSat + extraHourDays;
            return (
              <div key={`${semSummary.semesterLabel}-${idx}`} className="print-avoid-break mt-5">
                <h3 className="mb-1.5 text-[13px] font-bold uppercase tracking-wide text-slate-900">
                  Month-wise Working Days &mdash; {semSummary.semesterLabel}
                </h3>
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-500 px-1.5 py-1 text-left font-bold">Particulars</th>
                      {semSummary.months.map((m) => (
                        <th key={m.monthLabel} className="border border-slate-500 px-1.5 py-1 text-center font-bold">{m.monthLabel}</th>
                      ))}
                      <th className="border border-slate-500 px-1.5 py-1 text-center font-bold">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-slate-500 px-1.5 py-1">Total Days</td>
                      {semSummary.months.map((m) => <td key={m.monthLabel} className="border border-slate-500 px-1.5 py-1 text-center">{m.totalDays}</td>)}
                      <td className="border border-slate-500 px-1.5 py-1 text-center font-bold">{totalDays}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-500 px-1.5 py-1">Holidays</td>
                      {semSummary.months.map((m) => <td key={m.monthLabel} className="border border-slate-500 px-1.5 py-1 text-center">{m.holidays}</td>)}
                      <td className="border border-slate-500 px-1.5 py-1 text-center font-bold">{totalHolidays}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-500 px-1.5 py-1">Working Days</td>
                      {semSummary.months.map((m) => <td key={m.monthLabel} className="border border-slate-500 px-1.5 py-1 text-center">{m.workingDays}</td>)}
                      <td className="border border-slate-500 px-1.5 py-1 text-center font-bold">{totalWorking}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-500 px-1.5 py-1">Second Saturdays (working)</td>
                      {semSummary.months.map((m) => <td key={m.monthLabel} className="border border-slate-500 px-1.5 py-1 text-center">{m.secondSaturdays}</td>)}
                      <td className="border border-slate-500 px-1.5 py-1 text-center font-bold">{totalSecondSat}</td>
                    </tr>
                    <tr>
                      <td colSpan={semSummary.months.length + 1} className="border border-slate-500 px-1.5 py-1 text-center">
                        Extra-hour days (6 hours = 1 instructional day): ({totalWorking} + {totalSecondSat}) / 6 = {extraHourDays}
                      </td>
                    </tr>
                    <tr className="bg-slate-50 font-bold">
                      <td colSpan={semSummary.months.length + 1} className="border border-slate-500 px-1.5 py-1 text-center">
                        Total Instructional Days
                      </td>
                      <td className="border border-slate-500 px-1.5 py-1 text-center">{totalInstructional}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })}

          {/* Annual Activities */}
          {(calendar.annualActivities ?? []).length > 0 && (
            <div className="print-avoid-break mt-5">
              <h3 className="mb-1.5 text-[13px] font-bold uppercase tracking-wide text-slate-900">
                Annual Academic &amp; Co-Curricular Activities
              </h3>
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="w-12 border border-slate-500 px-1.5 py-1 text-center font-bold">S.No.</th>
                    <th className="border border-slate-500 px-1.5 py-1 text-left font-bold">Activity</th>
                    <th className="w-48 border border-slate-500 px-1.5 py-1 text-left font-bold">Indicative Date / Period</th>
                  </tr>
                </thead>
                <tbody>
                  {(calendar.annualActivities ?? []).map((act, idx) => (
                    <tr key={idx}>
                      <td className="border border-slate-500 px-1.5 py-1 text-center">{act.sNo ?? idx + 1}</td>
                      <td className="border border-slate-500 px-1.5 py-1">{act.activity}</td>
                      <td className="border border-slate-500 px-1.5 py-1">{act.indicativePeriod}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Other College Events */}
          {collegeEvents.length > 0 && (
            <div className="print-avoid-break mt-5">
              <h3 className="mb-1.5 text-[13px] font-bold uppercase tracking-wide text-slate-900">
                Institutional Events
              </h3>
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="w-10 border border-slate-500 px-1.5 py-1 text-center font-bold">Sl.</th>
                    <th className="border border-slate-500 px-1.5 py-1 text-left font-bold">Event</th>
                    <th className="w-44 border border-slate-500 px-1.5 py-1 text-left font-bold">Date(s)</th>
                    <th className="border border-slate-500 px-1.5 py-1 text-left font-bold">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {collegeEvents.map((ev, idx) => (
                    <tr key={ev.id}>
                      <td className="border border-slate-500 px-1.5 py-1 text-center">{idx + 1}</td>
                      <td className="border border-slate-500 px-1.5 py-1 font-semibold">{ev.title}</td>
                      <td className="border border-slate-500 px-1.5 py-1">{formatDateRange(ev.startDate, ev.endDate)}</td>
                      <td className="border border-slate-500 px-1.5 py-1 text-slate-700">{ev.description || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* General Notes */}
          {(calendar.generalNotes ?? []).length > 0 && (
            <div className="mt-5">
              <h3 className="mb-1.5 text-[13px] font-bold uppercase tracking-wide text-slate-900">General Notes</h3>
              <ol className="list-decimal space-y-1 pl-5 text-[11.5px] text-slate-800">
                {(calendar.generalNotes ?? []).map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ol>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-400 pt-2 text-[10px] text-slate-600">
            <span>{calendar.name} &nbsp;·&nbsp; Academic Year {ayLabelRaw}</span>
            <span>Status: {calendar.status} &nbsp;·&nbsp; Revision {calendar.revisionNumber}</span>
          </div>
        </section>

        {/* Document footer (screen only, not printed) */}
        <div className="no-print mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
          <span>
            {institutionName} &nbsp;·&nbsp; Official Academic Calendar &amp; Examination Timetable
          </span>
          <span>
            Generated from Ashoka CMS &nbsp;·&nbsp; {maxYear > 0 ? `${maxYear} year(s) on separate pages` : 'No year schedule'}
          </span>
        </div>
      </div>
    </div>
  );
}
