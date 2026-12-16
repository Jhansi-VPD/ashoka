'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar as CalendarIcon, Clock, History, Printer } from 'lucide-react';
import { PublishedCalendarDetailView } from '@/components/calendar/PublishedCalendarDetailView';
import { Badge, Card, EmptyState, Modal, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  AcademicCalendarApi,
  AcademicCalendarEventApi,
  PublishedScheduleCardApi,
  getFacultyExamScheduleApi,
  getPublishedCalendarEventsApi,
  getStudentExamScheduleApi,
  listPublishedCalendarsApi,
} from '@/lib/apiClient';

export function PublishedScheduleAndCalendarPanel({
  persona,
}: {
  persona: 'faculty' | 'student' | 'accounts' | 'examination';
}) {
  const { apiToken, focusedCalendarId, setFocusedCalendarId } = useCms();
  const retriedFocusIdRef = useRef<string | null>(null);
  const [schedules, setSchedules] = useState<PublishedScheduleCardApi[]>([]);
  const [publishedCalendars, setPublishedCalendars] = useState<AcademicCalendarApi[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<AcademicCalendarEventApi[]>([]);
  const [selectedCalendar, setSelectedCalendar] = useState<AcademicCalendarApi | null>(null);
  const [compareExam, setCompareExam] = useState<PublishedScheduleCardApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!apiToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [scheds, cals, calEvs] = await Promise.all([
        persona === 'faculty'
          ? getFacultyExamScheduleApi()
          : persona === 'student'
            ? getStudentExamScheduleApi()
            : Promise.resolve([] as PublishedScheduleCardApi[]),
        listPublishedCalendarsApi().catch(() => [] as AcademicCalendarApi[]),
        getPublishedCalendarEventsApi().catch(() => [] as AcademicCalendarEventApi[]),
      ]);
      setSchedules(scheds);
      setPublishedCalendars(cals);
      setCalendarEvents(calEvs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load published schedules');
    } finally {
      setLoading(false);
    }
  }, [apiToken, persona]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [load]);

  useEffect(() => {
    if (!focusedCalendarId || publishedCalendars.length === 0) return;
    const hit = publishedCalendars.find((c) => c.id === focusedCalendarId);
    if (hit) {
      retriedFocusIdRef.current = null;
      const id = window.setTimeout(() => {
        setSelectedCalendar(hit);
        setFocusedCalendarId(null);
      }, 0);
      return () => window.clearTimeout(id);
    }
    if (retriedFocusIdRef.current !== focusedCalendarId) {
      retriedFocusIdRef.current = focusedCalendarId;
      void load();
    }
  }, [focusedCalendarId, publishedCalendars, setFocusedCalendarId, load]);

  if (!apiToken) return null;

  if (selectedCalendar) {
    return (
      <PublishedCalendarDetailView
        calendar={selectedCalendar}
        onBack={() => setSelectedCalendar(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {error}
        </div>
      )}
      <Card
        title="Official Published Academic Calendars"
        subtitle={
          persona === 'accounts'
            ? 'Approved institutional academic calendar timelines, exam windows, and holidays.'
            : 'Official published academic calendars scoped to your applicable course, branch, academic year, and semester.'
        }
        topAccent="cyan"
      >
        {loading ? (
          <div className="py-6 text-center text-xs text-slate-500">Loading published calendars...</div>
        ) : publishedCalendars.length === 0 ? (
          <EmptyState
            title="No published Academic Calendar yet"
            description="Once the Admin publishes an official Academic Calendar for your program, it will appear here with printable details."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {publishedCalendars.map((cal) => (
              <div
                key={cal.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{cal.name}</span>
                    <Badge tone="green">PUBLISHED v{cal.revisionNumber}</Badge>
                  </div>
                  <p className="mt-1 text-slate-600">
                    {cal.academicYear?.label ?? ''} · {cal.startDate} → {cal.endDate}
                  </p>
                  {cal.applicableRegulations && cal.applicableRegulations.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Regulations: {cal.applicableRegulations.join(', ')}
                    </p>
                  )}
                  <p className="mt-1 text-[11px] text-slate-500">
                    {cal.events.length} scheduled activity/window(s)
                    {cal.publishedAt ? ` · Released ${cal.publishedAt.slice(0, 10)}` : ''}
                  </p>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSelectedCalendar(cal)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0052CC]"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    View &amp; Print Calendar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {persona !== 'accounts' && (
        <Card
          title={persona === 'faculty' ? 'Official Published Examination Schedule (Assigned Subjects)' : 'Official Published Examination Schedule'}
          subtitle={
            persona === 'faculty'
              ? 'Read-only official schedules published for your assigned subjects. Draft or pending revisions are never exposed.'
              : 'Read-only official schedule tailored to your enrolment, registration, eligibility, and hall ticket status.'
          }
          topAccent="blue"
        >
          {schedules.length === 0 ? (
            <EmptyState
              title="No published examination schedule yet"
              description={
                persona === 'faculty'
                  ? 'Published official examination timetables for your assigned subjects will appear here once Admin approves and publishes them.'
                  : 'Your official subject-wise exam timetable appears here after Examination Controller submission and Admin approval/publication.'
              }
            />
          ) : (
            <div className="space-y-4">
              {schedules.map((ex) => (
                <div key={ex.examinationId} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{ex.examinationName}</h3>
                        <Badge tone="green">Published v{ex.versionNumber}</Badge>
                        {ex.isRevised && <Badge tone="amber">Revised Schedule</Badge>}
                        {ex.examinationCode && (
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">{ex.examinationCode}</span>
                        )}
                      </div>
                      <p className="mt-1 text-slate-600">
                        {ex.examType} · {ex.academicYear} · {ex.branchName} · {ex.semesterLabel}
                      </p>
                      {ex.revisionReason && (
                        <p className="mt-1 text-[11px] font-medium text-amber-800">
                          Revision Notice: {ex.revisionReason}
                        </p>
                      )}
                      {ex.instructions && (
                        <p className="mt-1 text-[11px] text-slate-500">Instructions: {ex.instructions}</p>
                      )}
                    </div>
                    {ex.previousVersion && (
                      <button
                        type="button"
                        onClick={() => setCompareExam(ex)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        <History className="h-3 w-3" /> Compare Previous (v{ex.previousVersion.versionNumber})
                      </button>
                    )}
                  </div>

                  {persona === 'student' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
                      <div>
                        <span className="text-slate-500">Registration:</span>{' '}
                        <strong className="text-slate-900">
                          {ex.registrationStatus}
                          {ex.applicationNo ? ` (${ex.applicationNo})` : ''}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Eligibility:</span>{' '}
                        <strong className="text-slate-900">{ex.eligibilitySummary ?? 'PENDING'}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Hall Ticket:</span>{' '}
                        <strong className="text-slate-900">{ex.hallTicketStatus ?? 'NOT_GENERATED'}</strong>
                      </div>
                    </div>
                  )}

                  <TableWrap>
                    <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Subject</th>
                        <th className="px-3 py-2">Time</th>
                        <th className="px-3 py-2">Reporting</th>
                        <th className="px-3 py-2">Session</th>
                        {persona === 'faculty' && <th className="px-3 py-2">Classes / Duty</th>}
                        <th className="px-3 py-2">Instructions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ex.sessions.map((s) => (
                        <tr key={s.id}>
                          <td className="px-3 py-2 font-mono font-semibold text-slate-900">{s.examinationDate}</td>
                          <td className="px-3 py-2 font-semibold">{s.subject?.code} — {s.subject?.name}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3 text-slate-400" /> {s.startTime} – {s.endTime}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono">{s.reportingTime}</td>
                          <td className="px-3 py-2">{s.sessionName}</td>
                          {persona === 'faculty' && (
                            <td className="px-3 py-2 text-slate-600">{(s.assignedClasses ?? []).join(', ') || 'Subject Faculty'}</td>
                          )}
                          <td className="px-3 py-2 text-slate-500">{s.instructions || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <Card
        title="Published Academic Calendar Events & Milestones"
        subtitle="Approved academic dates, assessment windows, exam periods, and holidays."
        topAccent="blue"
      >
        {calendarEvents.length === 0 ? (
          <EmptyState title="No published academic calendar events" description="Published institutional academic dates appear here once released by Admin." />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {calendarEvents.map((ev) => (
              <div key={ev.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="min-w-0 font-semibold text-slate-900 flex items-center gap-1.5">
                    <CalendarIcon className="h-3.5 w-3.5 text-[#0061F2] shrink-0" />
                    <span className="break-words">{ev.title}</span>
                  </span>
                  <Badge tone={ev.eventType === 'HOLIDAY' ? 'red' : 'blue'}>{ev.eventType.replace(/_/g, ' ')}</Badge>
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-700">{ev.startDate} → {ev.endDate}</p>
                {ev.description && <p className="mt-1 text-[11px] text-slate-500">{ev.description}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={!!compareExam}
        onClose={() => setCompareExam(null)}
        title={`Schedule Revision History — ${compareExam?.examinationName ?? ''}`}
        maxWidth="max-w-3xl"
      >
        {compareExam && compareExam.previousVersion && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-bold text-slate-700 mb-2">Previous Published (v{compareExam.previousVersion.versionNumber})</p>
                <div className="space-y-1.5">
                  {compareExam.previousVersion.sessions.map((s) => (
                    <div key={s.id} className="flex flex-wrap justify-between gap-1 border-b border-slate-200 pb-1">
                      <span>{s.subject?.code}</span>
                      <span className="font-mono">{s.examinationDate} · {s.startTime}–{s.endTime}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                <p className="font-bold text-emerald-900 mb-2">Current Official (v{compareExam.versionNumber})</p>
                <div className="space-y-1.5">
                  {compareExam.sessions.map((s) => (
                    <div key={s.id} className="flex flex-wrap justify-between gap-1 border-b border-emerald-200 pb-1">
                      <span>{s.subject?.code}</span>
                      <span className="font-mono">{s.examinationDate} · {s.startTime}–{s.endTime}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {compareExam.auditHistory && compareExam.auditHistory.length > 0 && (
              <div>
                <p className="font-semibold text-slate-700 mb-1">Audit History</p>
                <div className="space-y-1">
                  {compareExam.auditHistory.map((h) => (
                    <p key={h.id} className="text-[11px] text-slate-600">
                      {h.performedAt.slice(0, 16).replace('T', ' ')} · <strong>{h.action}</strong> by {h.performedByName}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
