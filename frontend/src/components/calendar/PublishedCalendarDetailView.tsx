'use client';

import React, { useMemo } from 'react';
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  CheckCircle2,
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

  const events = useMemo(() => calendar.events ?? [], [calendar.events]);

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

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0052CC]"
        >
          <Printer className="h-4 w-4" />
          Print Calendar / Save as PDF
        </button>
      </div>

      {/* Printable Official Sheet */}
      <div className="print-calendar-sheet rounded-xl border border-slate-200 bg-white p-5 sm:p-8 space-y-6 shadow-xs">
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
