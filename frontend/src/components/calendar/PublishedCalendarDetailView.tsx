'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { Badge, Card } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { AcademicCalendarApi, AcademicCalendarEventApi } from '@/lib/apiClient';

function formatDateRange(start: string, end: string) {
  return start === end ? start : `${start} → ${end}`;
}

function yearOrdinal(y: number) {
  if (y === 1) return '1st Year';
  if (y === 2) return '2nd Year';
  if (y === 3) return '3rd Year';
  return `${y}th Year`;
}

function formatEventTypeLabel(type: string) {
  return type
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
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
        items: [...list].sort((a, b) => a.startDate.localeCompare(b.startDate)),
      }));
  }, [events]);

  const sortedTimeline = useMemo(
    () => [...events].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate)),
    [events],
  );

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

  const holidays = useMemo(
    () => events.filter((e) => e.eventCategory === 'HOLIDAY' || e.eventType === 'HOLIDAY'),
    [events],
  );

  const examWindows = useMemo(
    () =>
      events.filter(
        (e) =>
          e.eventCategory === 'EXAM_WINDOW' ||
          (e.eventCategory !== 'YEAR_EXAM_SCHEDULE' &&
            e.eventCategory !== 'HOLIDAY' &&
            e.eventType !== 'HOLIDAY' &&
            e.eventType !== 'COLLEGE_EVENT'),
      ),
    [events],
  );

  const otherEvents = useMemo(
    () =>
      events.filter(
        (e) =>
          e.eventCategory !== 'YEAR_EXAM_SCHEDULE' &&
          e.eventCategory !== 'EXAM_WINDOW' &&
          e.eventCategory !== 'HOLIDAY' &&
          e.eventType === 'COLLEGE_EVENT',
      ),
    [events],
  );

  const groupedYearSchedules = useMemo(() => {
    const yearEvents = events.filter((e) => e.eventCategory === 'YEAR_EXAM_SCHEDULE');
    const groups = new Map<
      string,
      {
        key: string;
        courseName: string;
        courseCode: string;
        yearNumber: number;
        regulationName: string;
        semester1: AcademicCalendarEventApi[];
        semester2: AcademicCalendarEventApi[];
      }
    >();

    for (const ev of yearEvents) {
      const cCode = ev.course?.code ?? calendar.course?.code ?? 'INST';
      const cName = ev.course?.name ?? calendar.course?.name ?? 'All Courses';
      const yr = ev.yearNumber ?? 1;
      const reg = ev.regulationName ?? calendar.applicableRegulations?.[0] ?? 'Standard';
      const key = `${ev.courseId ?? 'ALL'}-${yr}-${reg}`;
      const row = groups.get(key) ?? {
        key,
        courseCode: cCode,
        courseName: cName,
        yearNumber: yr,
        regulationName: reg,
        semester1: [],
        semester2: [],
      };
      if ((ev.semesterInYear ?? 1) === 2) row.semester2.push(ev);
      else row.semester1.push(ev);
      groups.set(key, row);
    }

    const slotOrder: Record<string, number> = { MID_1: 1, MID_2: 2, SEMESTER_EXAM: 3 };
    for (const g of groups.values()) {
      g.semester1.sort((a, b) => (slotOrder[a.scheduleSlot ?? ''] ?? 9) - (slotOrder[b.scheduleSlot ?? ''] ?? 9));
      g.semester2.sort((a, b) => (slotOrder[a.scheduleSlot ?? ''] ?? 9) - (slotOrder[b.scheduleSlot ?? ''] ?? 9));
    }

    return Array.from(groups.values()).sort(
      (a, b) => a.courseCode.localeCompare(b.courseCode) || a.yearNumber - b.yearNumber,
    );
  }, [events, calendar.course, calendar.applicableRegulations]);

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
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0052CC]"
          >
            <Printer className="h-4 w-4" />
            Print Calendar / Save as PDF
          </button>
        </div>
      </div>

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
              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="rounded bg-blue-100 px-2 py-0.5 font-semibold text-blue-800">Internal / Sem Exam</span>
                <span className="rounded bg-purple-100 px-2 py-0.5 font-semibold text-purple-800">Practicals</span>
                <span className="rounded bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">Holiday / Vacation / Break</span>
                <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">Commencement / Result / Reopen</span>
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
                        {cell.items.slice(0, 3).map((ev) => {
                          const toneClass =
                            ev.eventType === 'HOLIDAY' || ev.eventType === 'VACATION' || ev.eventType === 'ACADEMIC_BREAK'
                              ? 'bg-rose-100 text-rose-800'
                              : ev.eventType === 'PRACTICAL_EXAMINATION'
                                ? 'bg-purple-100 text-purple-800'
                                : ev.eventType === 'INTERNAL_ASSESSMENT' || ev.eventType === 'SEMESTER_END_EXAMINATION'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-emerald-100 text-emerald-800';
                          return (
                            <div key={ev.id} title={`${ev.title} (${ev.startDate}..${ev.endDate})`} className={`truncate rounded px-1 py-0.5 text-[10px] font-medium ${toneClass}`}>
                              {ev.title}
                            </div>
                          );
                        })}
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

      {/* Printable Official Sheet */}
      <div className={`print-calendar-sheet rounded-xl border border-slate-200 bg-white p-5 sm:p-8 space-y-6 shadow-xs ${viewMode !== 'sheet' ? 'hidden print:block' : ''}`}>
        {/* Official Institutional Header */}
        <div className="border-b-2 border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#14233C] text-white print:border print:border-slate-800">
              <GraduationCap className="h-6 w-6" />
            </div>
            <div>
              <p className="text-base sm:text-lg font-bold uppercase tracking-wide text-slate-900">
                {institutionName}
              </p>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#0052CC]">
                Official Academic &amp; Examination Calendar
              </p>
              <h2 className="mt-1 text-base font-bold text-slate-900">{calendar.name}</h2>
            </div>
          </div>
          <div className="text-xs sm:text-right space-y-1 text-slate-700">
            <p>
              <span className="text-slate-500">Academic Year:</span>{' '}
              <strong className="text-slate-900">{calendar.academicYear?.label ?? 'Configured AY'}</strong>
            </p>
            <p>
              <span className="text-slate-500">Term Duration:</span>{' '}
              <strong className="font-mono text-slate-900">
                {calendar.startDate} to {calendar.endDate}
              </strong>
            </p>
            <p>
              <span className="text-slate-500">Published:</span>{' '}
              <strong className="text-slate-900">
                {calendar.publishedAt ? calendar.publishedAt.slice(0, 10) : 'Draft / Pending'}
                {calendar.publishedBy ? ` by ${calendar.publishedBy}` : ''}
              </strong>
            </p>
          </div>
        </div>

        {/* Metadata Summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs break-inside-avoid">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Applicable Courses</p>
            <p className="mt-1 font-semibold text-slate-900">{uniqueCourseLabels.join(', ')}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Applicable Regulations</p>
            <p className="mt-1 font-semibold text-slate-900">{regulationsList.join(', ')}</p>
          </div>
          {calendar.description && (
            <div className="md:col-span-2 pt-2 border-t border-slate-200">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Calendar Notes</p>
              <p className="mt-1 text-slate-700">{calendar.description}</p>
            </div>
          )}
        </div>

        {/* Year-wise Examination Schedules */}
        {groupedYearSchedules.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
              <CalendarIcon className="h-4 w-4 text-[#0061F2]" />
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                Year-wise Academic &amp; Examination Schedule
              </h3>
            </div>
            <div className="space-y-4">
              {groupedYearSchedules.map((group) => (
                <div
                  key={group.key}
                  className="rounded-lg border border-slate-300 overflow-hidden break-inside-avoid"
                >
                  <div className="bg-slate-100 border-b border-slate-300 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-900">
                      {group.courseName} ({group.courseCode}) — {yearOrdinal(group.yearNumber)} — Regulation {group.regulationName}
                    </span>
                    <span className="text-[11px] font-medium text-slate-600">
                      Semester 1 &amp; Semester 2
                    </span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                    {[
                      { label: 'Semester 1', items: group.semester1 },
                      { label: 'Semester 2', items: group.semester2 },
                    ].map((semCol) => (
                      <div key={semCol.label} className="p-3">
                        <p className="text-xs font-bold uppercase tracking-wider text-[#0052CC] mb-2">
                          {semCol.label}
                        </p>
                        {semCol.items.length === 0 ? (
                          <p className="text-[11px] text-slate-400 italic">No schedule entries configured.</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs border-collapse">
                              <thead>
                                <tr className="border-b border-slate-200 text-left text-[11px] text-slate-500">
                                  <th className="py-1.5 pr-2">Activity / Exam</th>
                                  <th className="py-1.5 pr-2">Dates</th>
                                  <th className="py-1.5">Instructions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {semCol.items.map((item) => (
                                  <tr key={item.id}>
                                    <td className="py-1.5 pr-2 font-semibold text-slate-900">{item.title}</td>
                                    <td className="py-1.5 pr-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                      {formatDateRange(item.startDate, item.endDate)}
                                    </td>
                                    <td className="py-1.5 text-[11px] text-slate-600">
                                      {item.instructions || item.description || '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Approved Examination Windows */}
        {examWindows.length > 0 && (
          <div className="space-y-3 break-inside-avoid">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                  Approved Examination Windows (Controller Planning Reference)
                </h3>
              </div>
              <span className="text-[11px] text-slate-500">
                Subject-wise timetables are prepared separately by the Examination Controller
              </span>
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Window Name</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Applicability</th>
                    <th className="px-3 py-2">Approved Window</th>
                    <th className="px-3 py-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {examWindows.map((w) => (
                    <tr key={w.id}>
                      <td className="px-3 py-2 font-semibold text-slate-900">{w.title}</td>
                      <td className="px-3 py-2 text-slate-700">{formatEventTypeLabel(w.eventType)}</td>
                      <td className="px-3 py-2 text-slate-700">
                        {w.course?.code ?? calendar.course?.code ?? 'All Courses'}
                        {w.yearNumber ? ` · ${yearOrdinal(w.yearNumber)}` : ''}
                        {w.semester ? ` · ${w.semester.label}` : ''}
                        {w.branch ? ` · ${w.branch.code}` : ''}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">
                        {formatDateRange(w.startDate, w.endDate)}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{w.description || w.instructions || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Holidays */}
        <div className="space-y-3 break-inside-avoid">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
            <CheckCircle2 className="h-4 w-4 text-rose-600" />
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
              Declared Holidays ({holidays.length})
            </h3>
          </div>
          {holidays.length === 0 ? (
            <p className="text-xs text-slate-500">No holidays declared in this calendar.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-left text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Holiday Name</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Date(s)</th>
                    <th className="px-3 py-2">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {holidays.map((h) => (
                    <tr key={h.id}>
                      <td className="px-3 py-2 font-semibold text-slate-900">{h.title}</td>
                      <td className="px-3 py-2">{h.holidayType || 'Institutional'}</td>
                      <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">
                        {formatDateRange(h.startDate, h.endDate)}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{h.description || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {otherEvents.length > 0 && (
          <Card title="Other Academic Activities" topAccent="blue">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {otherEvents.map((ev) => (
                <div key={ev.id} className="rounded border border-slate-200 p-2.5">
                  <p className="font-semibold text-slate-900">{ev.title}</p>
                  <p className="font-mono text-[11px] text-slate-600">{formatDateRange(ev.startDate, ev.endDate)}</p>
                  {ev.description && <p className="text-slate-500 mt-0.5">{ev.description}</p>}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* JNTUA-Style Month-wise Working Days & Instructional Days */}
        {(calendar.monthlyWorkingDays ?? []).map((semSummary, idx) => {
          const totalDays = semSummary.months.reduce((a, m) => a + m.totalDays, 0);
          const totalHolidays = semSummary.months.reduce((a, m) => a + m.holidays, 0);
          const totalWorking = semSummary.months.reduce((a, m) => a + m.workingDays, 0);
          const totalSecondSat = semSummary.months.reduce((a, m) => a + m.secondSaturdays, 0);
          const extraHourDays = Math.round((totalWorking + totalSecondSat) / 6);
          const totalInstructional = totalWorking + totalSecondSat + extraHourDays;
          return (
            <div key={`${semSummary.semesterLabel}-${idx}`} className="overflow-x-auto rounded border border-slate-400">
              <div className="bg-slate-100 border-b border-slate-400 px-3 py-1.5 text-center text-xs font-bold text-slate-900">
                Month-wise Working Days for {semSummary.semesterLabel}
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-800">
                    <th className="border border-slate-300 px-2.5 py-1.5 text-left">Month</th>
                    {semSummary.months.map((m) => (
                      <th key={m.monthLabel} className="border border-slate-300 px-2 py-1.5 text-center">{m.monthLabel}</th>
                    ))}
                    <th className="border border-slate-300 px-2.5 py-1.5 text-center font-bold">Total</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-slate-300 px-2.5 py-1.5">Total Days</td>
                    {semSummary.months.map((m) => <td key={m.monthLabel} className="border border-slate-300 px-2 py-1.5 text-center">{m.totalDays}</td>)}
                    <td className="border border-slate-300 px-2.5 py-1.5 text-center font-bold">{totalDays}</td>
                  </tr>
                  <tr>
                    <td className="border border-slate-300 px-2.5 py-1.5">Number of Holidays</td>
                    {semSummary.months.map((m) => <td key={m.monthLabel} className="border border-slate-300 px-2 py-1.5 text-center">{m.holidays}</td>)}
                    <td className="border border-slate-300 px-2.5 py-1.5 text-center font-bold">{totalHolidays}</td>
                  </tr>
                  <tr>
                    <td className="border border-slate-300 px-2.5 py-1.5">Number of Working Days</td>
                    {semSummary.months.map((m) => <td key={m.monthLabel} className="border border-slate-300 px-2 py-1.5 text-center">{m.workingDays}</td>)}
                    <td className="border border-slate-300 px-2.5 py-1.5 text-center font-bold">{totalWorking}</td>
                  </tr>
                  <tr>
                    <td className="border border-slate-300 px-2.5 py-1.5">Second Saturdays as Working Days</td>
                    {semSummary.months.map((m) => <td key={m.monthLabel} className="border border-slate-300 px-2 py-1.5 text-center">{m.secondSaturdays}</td>)}
                    <td className="border border-slate-300 px-2.5 py-1.5 text-center font-bold">{totalSecondSat}</td>
                  </tr>
                  <tr>
                    <td colSpan={semSummary.months.length + 1} className="border border-slate-300 px-2.5 py-1.5 text-center">
                      Add one hour per day (6 hours = 1 instructional day): ({totalWorking}+{totalSecondSat})/6 = {extraHourDays}
                    </td>
                  </tr>
                  <tr className="bg-slate-50 font-bold">
                    <td colSpan={semSummary.months.length + 1} className="border border-slate-300 px-2.5 py-1.5 text-center">
                      Total Instructional Days (Working Days + Second Saturdays + Extra-hour Days)
                    </td>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-center">{totalInstructional}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })}

        {/* General Notes */}
        {(calendar.generalNotes ?? []).length > 0 && (
          <div className="space-y-1.5 text-xs text-slate-800">
            <p className="font-bold">Note:</p>
            <ol className="list-decimal pl-5 space-y-1">
              {(calendar.generalNotes ?? []).map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ol>
          </div>
        )}

        {/* Annual Activities */}
        {(calendar.annualActivities ?? []).length > 0 && (
          <div className="overflow-x-auto rounded border border-slate-400">
            <div className="bg-slate-100 border-b border-slate-400 px-3 py-1.5 text-center text-xs font-bold text-slate-900">
              Annual Academic &amp; Co-Curricular Activities
            </div>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50">
                  <th className="border border-slate-300 px-2.5 py-1.5 text-center w-14">S.No.</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Activity</th>
                  <th className="border border-slate-300 px-2.5 py-1.5 text-left">Indicative date / period</th>
                </tr>
              </thead>
              <tbody>
                {(calendar.annualActivities ?? []).map((act, idx) => (
                  <tr key={idx}>
                    <td className="border border-slate-300 px-2.5 py-1.5 text-center font-semibold">{act.sNo ?? idx + 1}.</td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{act.activity}</td>
                    <td className="border border-slate-300 px-2.5 py-1.5">{act.indicativePeriod}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Print Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 pt-3 text-[11px] text-slate-500">
          <span>
            Status: <strong className="text-slate-800">{calendar.status}</strong> (Revision #{calendar.revisionNumber})
          </span>
          <span>
            Published: {calendar.publishedAt ? calendar.publishedAt.slice(0, 16).replace('T', ' ') : 'Pending Publication'}
          </span>
        </div>
      </div>
    </div>
  );
}
