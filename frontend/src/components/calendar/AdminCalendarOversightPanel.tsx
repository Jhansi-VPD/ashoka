'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  History,
  Plus,
  Printer,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AdminCalendarBuilderForm } from '@/components/calendar/AdminCalendarBuilderForm';
import { PublishedCalendarDetailView } from '@/components/calendar/PublishedCalendarDetailView';
import { Badge, Card, EmptyState, Modal, SectionHeader, StatCard, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  AcademicCalendarApi,
  AcademicCalendarEventApi,
  CalendarEventTypeApi,
  MasterRefsPayload,
  PlannedExaminationApi,
  TimetableVersionApi,
  addCalendarEventApi,
  createAcademicCalendarApi,
  deleteCalendarEventApi,
  fetchMasterRefsApi,
  getAdminExamOversightApi,
  listAcademicCalendarsApi,
  publishCalendarApi,
  publishTimetableVersionApi,
  reviewTimetableVersionApi,
  reviseCalendarApi,
  submitCalendarApi,
  updateAcademicCalendarApi,
  updateCalendarEventApi,
} from '@/lib/apiClient';

const EVENT_TYPE_OPTIONS: Array<{ value: CalendarEventTypeApi; label: string }> = [
  { value: 'SEMESTER_START', label: 'Semester Start' },
  { value: 'SEMESTER_END', label: 'Semester End' },
  { value: 'INTERNAL_ASSESSMENT', label: 'Internal Assessment' },
  { value: 'PRACTICAL_EXAMINATION', label: 'Practical Examination Period' },
  { value: 'SEMESTER_END_EXAMINATION', label: 'Semester-End Examination Period' },
  { value: 'SUPPLEMENTARY_EXAMINATION', label: 'Supplementary Examination Period' },
  { value: 'PROJECT_EVALUATION', label: 'Project Evaluation Period' },
  { value: 'REGISTRATION_PERIOD', label: 'Registration Period' },
  { value: 'HOLIDAY', label: 'Holiday' },
  { value: 'COLLEGE_EVENT', label: 'College Event' },
  { value: 'OTHER_ACADEMIC_ACTIVITY', label: 'Other Academic Activity' },
];

function statusTone(status: string): 'blue' | 'green' | 'amber' | 'red' | 'slate' {
  if (status === 'PUBLISHED' || status === 'APPROVED') return 'green';
  if (status === 'UNDER_REVIEW' || status === 'PENDING_APPROVAL') return 'amber';
  if (status === 'REJECTED' || status === 'REVISION_REQUIRED' || status === 'CANCELLED') return 'red';
  if (status === 'DRAFT') return 'blue';
  return 'slate';
}

export function AdminCalendarOversightPanel({
  onToast,
  institutionName,
}: {
  onToast: (msg: string) => void;
  institutionName?: string;
}) {
  const { apiToken, focusedCalendarId, setFocusedCalendarId } = useCms();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const retriedFocusIdRef = useRef<string | null>(null);
  const [refs, setRefs] = useState<MasterRefsPayload | null>(null);
  const [calendars, setCalendars] = useState<AcademicCalendarApi[]>([]);
  const [oversightExams, setOversightExams] = useState<PlannedExaminationApi[]>([]);
  const [approvalQueue, setApprovalQueue] = useState<TimetableVersionApi[]>([]);
  const [busyCalId, setBusyCalId] = useState<string | null>(null);

  const [selectedCalId, setSelectedCalId] = useState<string>('');
  const [subView, setSubView] = useState<'calendars' | 'approvals' | 'oversight'>('calendars');
  const [calMode, setCalMode] = useState<'list' | 'builder' | 'detail'>('list');
  const [builderCal, setBuilderCal] = useState<AcademicCalendarApi | null>(null);
  const [publishConfirmCal, setPublishConfirmCal] = useState<AcademicCalendarApi | null>(null);
  const [examSearch, setExamSearch] = useState('');
  const [examStatusFilter, setExamStatusFilter] = useState('ALL');

  // Create calendar form
  const [calName, setCalName] = useState('');
  const [calAyId, setCalAyId] = useState('');
  const [calCourseId, setCalCourseId] = useState('');
  const [calBranchId, setCalBranchId] = useState('');
  const [calSemId, setCalSemId] = useState('');
  const [calStart, setCalStart] = useState('2026-07-01');
  const [calEnd, setCalEnd] = useState('2027-01-05');
  const [calDesc, setCalDesc] = useState('');

  // Edit calendar modal
  const [editingCal, setEditingCal] = useState<AcademicCalendarApi | null>(null);

  // Add / edit event form
  const [evTitle, setEvTitle] = useState('');
  const [evType, setEvType] = useState<CalendarEventTypeApi>('SEMESTER_END_EXAMINATION');
  const [evStart, setEvStart] = useState('2026-12-10');
  const [evEnd, setEvEnd] = useState('2026-12-20');
  const [evBranchId, setEvBranchId] = useState('');
  const [evSemId, setEvSemId] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evInstructions, setEvInstructions] = useState('');
  const [editingEvent, setEditingEvent] = useState<AcademicCalendarEventApi | null>(null);
  const [evRevReason, setEvRevReason] = useState('');

  // History / Revision / Approval modals
  const [historyCal, setHistoryCal] = useState<AcademicCalendarApi | null>(null);
  const [reviseModalCal, setReviseModalCal] = useState<AcademicCalendarApi | null>(null);
  const [reviseReason, setReviseReason] = useState('');
  const [reviewTarget, setReviewTarget] = useState<TimetableVersionApi | null>(null);
  const [reviewComments, setReviewComments] = useState('');
  const [previewExam, setPreviewExam] = useState<PlannedExaminationApi | null>(null);

  const loadAll = useCallback(async () => {
    if (!apiToken) return;
    setErrorMsg(null);
    try {
      const [master, cals, ov] = await Promise.all([
        fetchMasterRefsApi(),
        listAcademicCalendarsApi(),
        getAdminExamOversightApi(),
      ]);
      setRefs(master);
      setCalendars(cals);
      setOversightExams(ov.examinations);
      setApprovalQueue(ov.approvals);
      setCalAyId((prev) => prev || master.academicYears.find((y) => y.isCurrent)?.id || master.academicYears[0]?.id || '');
      setCalCourseId((prev) => prev || master.courses[0]?.id || '');
      setSelectedCalId((prev) => (cals.some((c) => c.id === prev) ? prev : cals[0]?.id || ''));
    } catch (e) {
      setErrorMsg((e as Error).message || 'Failed to load backend Academic Calendar data');
    }
  }, [apiToken]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  useEffect(() => {
    if (!focusedCalendarId || calendars.length === 0) return;
    const hit = calendars.find((c) => c.id === focusedCalendarId);
    if (hit) {
      retriedFocusIdRef.current = null;
      const id = window.setTimeout(() => {
        setSubView('calendars');
        setSelectedCalId(hit.id);
        setCalMode('detail');
        setFocusedCalendarId(null);
      }, 0);
      return () => window.clearTimeout(id);
    }
    if (retriedFocusIdRef.current !== focusedCalendarId) {
      retriedFocusIdRef.current = focusedCalendarId;
      void loadAll();
    }
  }, [focusedCalendarId, calendars, setFocusedCalendarId, loadAll]);

  const selectedCal = useMemo(
    () => calendars.find((c) => c.id === selectedCalId) ?? calendars[0] ?? null,
    [calendars, selectedCalId],
  );

  const pendingApprovalsCount = useMemo(
    () => approvalQueue.filter((a) => a.status === 'UNDER_REVIEW').length,
    [approvalQueue],
  );

  const filteredOversightExams = useMemo(() => {
    return oversightExams.filter((ex) => {
      const latestVer = ex.timetableVersions?.[0];
      const matchesSearch =
        !examSearch.trim() ||
        ex.name.toLowerCase().includes(examSearch.toLowerCase()) ||
        (ex.examinationCode ?? '').toLowerCase().includes(examSearch.toLowerCase()) ||
        (ex.branch?.code ?? '').toLowerCase().includes(examSearch.toLowerCase());
      const matchesStatus =
        examStatusFilter === 'ALL' ||
        (examStatusFilter === 'FLAGGED' ? ex.calendarRevisionFlagged : latestVer?.status === examStatusFilter);
      return matchesSearch && matchesStatus;
    });
  }, [oversightExams, examSearch, examStatusFilter]);

  if (!apiToken) {
    return (
      <Card title="Backend Connection Required" topAccent="amber">
        <EmptyState
          title="Sign in with a live backend session"
          description="Academic Calendar, Examination Planning, and Timetable Approvals persist directly to PostgreSQL via the NestJS backend on port 4000. Ensure the backend server is running and sign in as admin@ashoka.edu."
        />
      </Card>
    );
  }

  const handleCreateCalendar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calName.trim() || !calAyId) {
      onToast('Enter calendar name and academic year.');
      return;
    }
    if (calStart && calEnd && calEnd < calStart) {
      onToast('Calendar end date cannot be earlier than start date.');
      return;
    }
    try {
      const created = await createAcademicCalendarApi({
        name: calName.trim(),
        academicYearId: calAyId,
        courseId: calCourseId || undefined,
        branchId: calBranchId || undefined,
        semesterId: calSemId || undefined,
        startDate: calStart,
        endDate: calEnd,
        description: calDesc.trim(),
      });
      setCalName('');
      setCalDesc('');
      setSelectedCalId(created.id);
      onToast(`Created draft Academic Calendar "${created.name}".`);
      await loadAll();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCal || !evTitle.trim()) return;
    if (evStart && evEnd && evEnd < evStart) {
      onToast('Event end date cannot be earlier than start date.');
      return;
    }
    try {
      await addCalendarEventApi(selectedCal.id, {
        title: evTitle.trim(),
        eventType: evType,
        startDate: evStart,
        endDate: evEnd,
        branchId: evBranchId || undefined,
        semesterId: evSemId || undefined,
        description: evDesc.trim(),
        instructions: evInstructions.trim() || undefined,
      });
      setEvTitle('');
      setEvDesc('');
      setEvInstructions('');
      onToast(`Added event "${evTitle.trim()}" to calendar.`);
      await loadAll();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleSaveEditedEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;
    if (!editingEvent.title.trim()) {
      onToast('Event title is required.');
      return;
    }
    if (editingEvent.startDate && editingEvent.endDate && editingEvent.endDate < editingEvent.startDate) {
      onToast('Event end date cannot be earlier than start date.');
      return;
    }
    try {
      await updateCalendarEventApi(editingEvent.id, {
        title: editingEvent.title.trim(),
        eventType: editingEvent.eventType,
        startDate: editingEvent.startDate,
        endDate: editingEvent.endDate,
        branchId: editingEvent.branchId ?? undefined,
        semesterId: editingEvent.semesterId ?? undefined,
        description: editingEvent.description,
        instructions: editingEvent.instructions ?? '',
        revisionReason: evRevReason.trim() || undefined,
      });
      setEditingEvent(null);
      setEvRevReason('');
      onToast('Updated calendar event; any linked examinations with changed dates were flagged for review.');
      await loadAll();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const handleReviewTimetable = async (action: 'APPROVED' | 'REJECTED' | 'MODIFICATION_REQUESTED') => {
    if (!reviewTarget) return;
    if (action !== 'APPROVED' && !reviewComments.trim()) {
      onToast('Provide rejection or modification comments.');
      return;
    }
    try {
      await reviewTimetableVersionApi(reviewTarget.id, {
        action,
        comments: reviewComments.trim() || undefined,
      });
      setReviewTarget(null);
      setReviewComments('');
      onToast(`Timetable v${reviewTarget.versionNumber} marked as ${action}.`);
      await loadAll();
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <SectionHeader
          title="Academic Calendar & Examination Governance"
          description="Admin defines institutional academic timelines, year-wise exam schedules, holidays & exam windows, and oversees Controller timetables."
        />
        <div className="flex flex-wrap items-center gap-2">
          {subView === 'calendars' && calMode === 'list' && (
            <button
              type="button"
              onClick={() => {
                setBuilderCal(null);
                setCalMode('builder');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0052CC]"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Academic Calendar
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center gap-2 no-print">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4 no-print">
        <StatCard
          tag="Calendars"
          label="Published Academic Calendars"
          value={calendars.filter((c) => c.status === 'PUBLISHED').length}
          subtext={`${calendars.length} total configured`}
          accent="blue"
          icon={<CalendarIcon className="h-5 w-5" />}
        />
        <StatCard
          tag="Approvals"
          label="Pending Timetable Approvals"
          value={pendingApprovalsCount}
          subtext="Submitted by Exam Controller"
          accent={pendingApprovalsCount > 0 ? 'amber' : 'green'}
          icon={<Clock className="h-5 w-5" />}
          onClick={() => setSubView('approvals')}
        />
        <StatCard
          tag="Exams"
          label="Total Planned Examinations"
          value={oversightExams.length}
          subtext={`${oversightExams.filter((e) => e.timetableVersions?.some((v) => v.status === 'PUBLISHED')).length} timetables live`}
          accent="green"
          icon={<ShieldCheck className="h-5 w-5" />}
          onClick={() => setSubView('oversight')}
        />
        <StatCard
          tag="Alerts"
          label="Calendar Revision Flags"
          value={oversightExams.filter((e) => e.calendarRevisionFlagged).length}
          subtext="Exams needing timetable review"
          accent="rose"
          icon={<AlertTriangle className="h-5 w-5" />}
          onClick={() => {
            setSubView('oversight');
            setExamStatusFilter('FLAGGED');
          }}
        />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 no-print">
        {[
          { id: 'calendars', label: '1. Academic Calendars & Events' },
          { id: 'approvals', label: `2. Timetable Approval Queue (${pendingApprovalsCount})` },
          { id: 'oversight', label: `3. Institution Examination Oversight (${oversightExams.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubView(t.id as typeof subView)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
              subView === t.id
                ? 'bg-[#0061F2] text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subView === 'calendars' && calMode === 'builder' && !refs && (
        <Card title="Loading Calendar Builder..." topAccent="blue">
          <div className="py-8 text-center text-xs text-slate-500">
            Loading courses, branches, semesters, and holiday types from backend...
          </div>
        </Card>
      )}

      {subView === 'calendars' && calMode === 'builder' && refs && (
        <AdminCalendarBuilderForm
          refs={refs}
          editingCalendar={builderCal}
          onCancel={() => {
            setBuilderCal(null);
            setCalMode('list');
          }}
          onSaved={async (saved) => {
            setSelectedCalId(saved.id);
            setBuilderCal(saved);
            await loadAll();
            setCalMode('list');
          }}
          onPublished={async (published) => {
            setSelectedCalId(published.id);
            setBuilderCal(null);
            await loadAll();
            setCalMode('detail');
          }}
          onRefsChanged={loadAll}
          onToast={onToast}
        />
      )}

      {subView === 'calendars' && calMode === 'detail' && selectedCal && (
        <PublishedCalendarDetailView
          calendar={selectedCal}
          institutionNameOverride={institutionName}
          onBack={() => setCalMode('list')}
        />
      )}

      {subView === 'calendars' && calMode === 'list' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Quick Create Calendar Shell" subtitle="Or use the full Structured Academic Calendar Builder above for 1st–4th year schedules, holidays & exam windows." topAccent="blue">
              <form onSubmit={handleCreateCalendar} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Calendar Name</label>
                  <input
                    required
                    value={calName}
                    onChange={(e) => setCalName(e.target.value)}
                    placeholder="e.g. Academic Calendar AY 2026-27 (Odd)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Academic Year</label>
                    <Select
                      aria-label="Academic Year"
                      value={calAyId}
                      onChange={(e) => setCalAyId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      {(refs?.academicYears ?? []).map((y) => (
                        <option key={y.id} value={y.id}>{y.label}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Course</label>
                    <Select
                      aria-label="Course"
                      value={calCourseId}
                      onChange={(e) => setCalCourseId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Courses</option>
                      {(refs?.courses ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Branch Scope</label>
                    <Select
                      aria-label="Branch Scope"
                      value={calBranchId}
                      onChange={(e) => setCalBranchId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Branches</option>
                      {(refs?.branches ?? []).map((b) => (
                        <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Semester Scope</label>
                    <Select
                      aria-label="Semester Scope"
                      value={calSemId}
                      onChange={(e) => setCalSemId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      <option value="">All Semesters</option>
                      {(refs?.semesters ?? []).map((s) => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Start Date</label>
                    <input type="date" value={calStart} onChange={(e) => setCalStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">End Date</label>
                    <input type="date" value={calEnd} onChange={(e) => setCalEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Description</label>
                  <textarea rows={2} value={calDesc} onChange={(e) => setCalDesc(e.target.value)} placeholder="Academic term dates, exam windows, and policy notes..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <button type="submit" className="w-full rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                  Save Calendar as Draft
                </button>
              </form>
            </Card>

            <div className="lg:col-span-2 space-y-4">
              <Card title="Institutional Academic Calendars" topAccent="cyan">
                {calendars.length === 0 ? (
                  <EmptyState title="No Academic Calendars" description="Create your first draft calendar to begin publishing academic & exam periods." />
                ) : (
                  <div className="space-y-3">
                    {calendars.map((cal) => {
                      const active = selectedCal?.id === cal.id;
                      return (
                        <div
                          key={cal.id}
                          className={`rounded-xl border p-4 text-xs transition-colors ${
                            active ? 'border-[#0061F2] bg-blue-50/40' : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedCalId(cal.id)}
                              className="text-left min-w-0 flex-1"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-slate-900">{cal.name}</span>
                                <Badge tone={statusTone(cal.status)}>{cal.status}</Badge>
                                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-mono text-slate-600">
                                  Rev #{cal.revisionNumber}
                                </span>
                              </div>
                              <p className="mt-1 text-slate-600">
                                {cal.academicYear?.label ?? ''} · {cal.startDate} → {cal.endDate} · {cal.events.length} event(s)
                                {cal.branch ? ` · ${cal.branch.code}` : ' · All Branches'}
                                {cal.semester ? ` · ${cal.semester.label}` : ''}
                              </p>
                              {cal.revisionReason && (
                                <p className="mt-1 text-[11px] text-amber-700">Revision note: {cal.revisionReason}</p>
                              )}
                            </button>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedCalId(cal.id);
                                  setCalMode('detail');
                                }}
                                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-100"
                              >
                                <Printer className="h-3 w-3" /> View &amp; Print
                              </button>
                              {cal.status !== 'PUBLISHED' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBuilderCal(cal);
                                    setCalMode('builder');
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3 w-3" /> {cal.status === 'DRAFT' ? 'Open Draft Builder' : 'Edit Structured'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setEditingCal(cal)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Metadata
                              </button>
                              <button
                                type="button"
                                onClick={() => setHistoryCal(cal)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <History className="h-3 w-3" /> History
                              </button>
                              {cal.status === 'DRAFT' && (
                                <button
                                  type="button"
                                  disabled={busyCalId === cal.id}
                                  onClick={async () => {
                                    setBusyCalId(cal.id);
                                    try {
                                      await submitCalendarApi(cal.id);
                                      onToast(`Submitted "${cal.name}" for approval.`);
                                      await loadAll();
                                    } catch (err) {
                                      onToast((err as Error).message);
                                    } finally {
                                      setBusyCalId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                                >
                                  <Send className="h-3 w-3" /> {busyCalId === cal.id ? 'Submitting...' : 'Submit'}
                                </button>
                              )}
                              {(cal.status === 'DRAFT' || cal.status === 'PENDING_APPROVAL' || cal.status === 'REVISION_REQUIRED') && (
                                <button
                                  type="button"
                                  onClick={() => setPublishConfirmCal(cal)}
                                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  <CheckCircle2 className="h-3 w-3" /> Publish
                                </button>
                              )}
                              {cal.status === 'PUBLISHED' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviseModalCal(cal);
                                    setReviseReason('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                >
                                  Revise / Unpublish
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              {selectedCal && (
                <Card
                  title={`Calendar Events — ${selectedCal.name}`}
                  subtitle="Exam periods inside published calendars automatically unlock Examination Controller planning."
                  topAccent="blue"
                >
                  <form onSubmit={handleAddEvent} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs mb-4">
                    <input
                      required
                      value={evTitle}
                      onChange={(e) => setEvTitle(e.target.value)}
                      placeholder="Event title (e.g. Sem 5 End-Sem Exam Period)"
                      className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <Select
                      aria-label="Event Type"
                      value={evType}
                      onChange={(e) => setEvType(e.target.value as CalendarEventTypeApi)}
                      className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      {EVENT_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </Select>
                    <input type="date" aria-label="Event Start Date" value={evStart} onChange={(e) => setEvStart(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1.5" />
                    <input type="date" aria-label="Event End Date" value={evEnd} onChange={(e) => setEvEnd(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1.5" />

                    <Select aria-label="Event Branch" value={evBranchId} onChange={(e) => setEvBranchId(e.target.value)} className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5">
                      <option value="">Default Calendar Branch</option>
                      {(refs?.branches ?? []).map((b) => (
                        <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
                      ))}
                    </Select>
                    <Select aria-label="Event Semester" value={evSemId} onChange={(e) => setEvSemId(e.target.value)} className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5">
                      <option value="">Default Calendar Semester</option>
                      {(refs?.semesters ?? []).map((s) => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                    </Select>
                    <input
                      value={evDesc}
                      onChange={(e) => setEvDesc(e.target.value)}
                      placeholder="Description / rules..."
                      className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <input
                      value={evInstructions}
                      onChange={(e) => setEvInstructions(e.target.value)}
                      placeholder="Optional student/exam instructions..."
                      className="sm:col-span-4 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <button type="submit" className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]">
                      <Plus className="h-3.5 w-3.5" /> Add Event
                    </button>
                  </form>

                  <TableWrap>
                    <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Event</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Scope</th>
                        <th className="px-3 py-2">Dates</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {selectedCal.events.length === 0 ? (
                        <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-500">No events in this calendar yet.</td></tr>
                      ) : (
                        selectedCal.events.map((ev) => (
                          <tr key={ev.id}>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              <p>{ev.title}</p>
                              {ev.description && <p className="text-[11px] text-slate-500">{ev.description}</p>}
                            </td>
                            <td className="px-3 py-2 text-[11px]">{EVENT_TYPE_OPTIONS.find((o) => o.value === ev.eventType)?.label ?? ev.eventType}</td>
                            <td className="px-3 py-2 text-[11px] text-slate-600">
                              {ev.branch?.code ?? 'All'} · {ev.semester?.label ?? 'All Sem'}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px]">{ev.startDate} → {ev.endDate}</td>
                            <td className="px-3 py-2"><Badge tone={statusTone(ev.status)}>{ev.status}</Badge></td>
                            <td className="px-3 py-2 text-right space-x-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEvent(ev);
                                  setEvRevReason('');
                                }}
                                className="text-[#0061F2] font-semibold hover:underline"
                              >
                                Edit
                              </button>
                              {(!ev.examinations || ev.examinations.length === 0) && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await deleteCalendarEventApi(ev.id);
                                      onToast('Removed calendar event.');
                                      await loadAll();
                                    } catch (err) {
                                      onToast((err as Error).message);
                                    }
                                  }}
                                  className="text-rose-600 font-semibold hover:underline inline-flex items-center gap-0.5"
                                >
                                  <Trash2 className="h-3 w-3" /> Remove
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </TableWrap>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      {subView === 'approvals' && (
        <Card
          title="Examination Timetable Approval Queue"
          subtitle="Review subject-wise timetables submitted by the Examination Controller before publication."
          topAccent="amber"
        >
          {approvalQueue.length === 0 ? (
            <EmptyState title="No timetables awaiting review" description="When the Examination Controller submits a validated timetable version, it appears here for Admin approval." />
          ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Examination</th>
                  <th className="px-3 py-2.5">Scope</th>
                  <th className="px-3 py-2.5">Version</th>
                  <th className="px-3 py-2.5">Sessions</th>
                  <th className="px-3 py-2.5">Submitted By</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {approvalQueue.map((ver) => (
                  <tr key={ver.id}>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      <p>{ver.examination?.name ?? ver.examinationId}</p>
                      {ver.revisionReason && <p className="text-[11px] text-amber-700 font-normal">Revision: {ver.revisionReason}</p>}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {ver.examination?.branch?.code} · {ver.examination?.semester?.label}
                    </td>
                    <td className="px-3 py-2.5 font-mono">v{ver.versionNumber}</td>
                    <td className="px-3 py-2.5">{ver.sessions.length} subject(s)</td>
                    <td className="px-3 py-2.5">{ver.submittedByName ?? '—'}</td>
                    <td className="px-3 py-2.5"><Badge tone={statusTone(ver.status)}>{ver.status}</Badge></td>
                    <td className="px-3 py-2.5 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReviewTarget(ver);
                          setReviewComments('');
                        }}
                        className="inline-flex items-center gap-1 rounded bg-[#0061F2] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0052CC]"
                      >
                        <Eye className="h-3 w-3" /> Inspect / Review
                      </button>
                      {ver.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await publishTimetableVersionApi(ver.id);
                              onToast(`Published Timetable v${ver.versionNumber} for "${ver.examination?.name}".`);
                              await loadAll();
                            } catch (err) {
                              onToast((err as Error).message);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Publish Now
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      )}

      {subView === 'oversight' && (
        <Card
          title="Institution-Wide Examination & Timetable Oversight"
          subtitle="Live lifecycle tracking across calendar alignment, draft/approval status, and official published schedules."
          topAccent="blue"
        >
          <div className="flex flex-wrap gap-3 mb-4">
            <input
              value={examSearch}
              onChange={(e) => setExamSearch(e.target.value)}
              placeholder="Search examination, code, or branch..."
              className="w-full sm:w-auto sm:flex-1 sm:min-w-52 rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <Select
              aria-label="Filter oversight status"
              value={examStatusFilter}
              onChange={(e) => setExamStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="DRAFT">Timetable Draft</option>
              <option value="UNDER_REVIEW">Awaiting Approval</option>
              <option value="APPROVED">Approved (Unpublished)</option>
              <option value="PUBLISHED">Published</option>
              <option value="REJECTED">Rejected</option>
              <option value="FLAGGED">Calendar Revision Flagged</option>
            </Select>
          </div>
          <TableWrap>
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Examination</th>
                <th className="px-3 py-2.5">Calendar Period</th>
                <th className="px-3 py-2.5">Dates</th>
                <th className="px-3 py-2.5">Subjects</th>
                <th className="px-3 py-2.5">Latest Timetable</th>
                <th className="px-3 py-2.5 text-right">View</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredOversightExams.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                    No examinations match the selected search or status filter.
                  </td>
                </tr>
              ) : (
                filteredOversightExams.map((ex) => {
                const activePub = ex.timetableVersions?.find((v) => v.status === 'PUBLISHED');
                const latestVer = activePub ?? ex.timetableVersions?.[0];
                return (
                  <tr key={ex.id}>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-slate-900">{ex.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {ex.type} · {ex.branch?.code} · {ex.semester?.label}
                        {ex.examinationCode ? ` · ${ex.examinationCode}` : ''}
                      </p>
                      {ex.calendarRevisionFlagged && (
                        <p className="mt-1 text-[11px] font-semibold text-rose-600">{ex.calendarRevisionNote ?? 'Flagged by calendar revision'}</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-600">
                      {ex.calendarEvent ? `${ex.calendarEvent.title} (${ex.calendarEvent.startDate} → ${ex.calendarEvent.endDate})` : 'Direct / Unlinked'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{ex.examStart} → {ex.examEnd}</td>
                    <td className="px-3 py-2.5">{ex.subjects?.length ?? 0}</td>
                    <td className="px-3 py-2.5">
                      {latestVer ? (
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px]">v{latestVer.versionNumber}</span>
                          <Badge tone={statusTone(latestVer.status)}>{latestVer.status}</Badge>
                        </div>
                      ) : (
                        <Badge tone="slate">NO TIMETABLE YET</Badge>
                      )}
                    </td>
                <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setPreviewExam(ex)}
                        className="rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-100"
                      >
                        Details & Timetable
                      </button>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </TableWrap>
        </Card>
      )}

      {/* Edit Calendar Modal */}
      <Modal open={!!editingCal} onClose={() => setEditingCal(null)} title="Edit Academic Calendar">
        {editingCal && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (editingCal.startDate && editingCal.endDate && editingCal.endDate < editingCal.startDate) {
                onToast('Calendar end date cannot be earlier than start date.');
                return;
              }
              try {
                await updateAcademicCalendarApi(editingCal.id, {
                  name: editingCal.name,
                  startDate: editingCal.startDate,
                  endDate: editingCal.endDate,
                  description: editingCal.description,
                });
                setEditingCal(null);
                onToast('Academic Calendar updated.');
                await loadAll();
              } catch (err) {
                onToast((err as Error).message);
              }
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Calendar Name</label>
              <input value={editingCal.name} onChange={(e) => setEditingCal({ ...editingCal, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Start Date</label>
                <input type="date" value={editingCal.startDate} onChange={(e) => setEditingCal({ ...editingCal, startDate: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">End Date</label>
                <input type="date" value={editingCal.endDate} onChange={(e) => setEditingCal({ ...editingCal, endDate: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Description</label>
              <textarea rows={2} value={editingCal.description} onChange={(e) => setEditingCal({ ...editingCal, description: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">Save Changes</button>
          </form>
        )}
      </Modal>

      {/* Edit Event Modal */}
      <Modal open={!!editingEvent} onClose={() => setEditingEvent(null)} title="Edit Calendar Event">
        {editingEvent && (
          <form onSubmit={handleSaveEditedEvent} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">Event Title</label>
                <input required value={editingEvent.title} onChange={(e) => setEditingEvent({ ...editingEvent, title: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Event Category</label>
                <Select
                  value={editingEvent.eventType}
                  onChange={(e) => setEditingEvent({ ...editingEvent, eventType: e.target.value as CalendarEventTypeApi })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {EVENT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Semester Scope</label>
                <Select
                  value={editingEvent.semesterId ?? ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, semesterId: e.target.value || undefined })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="">All Semesters</option>
                  {(refs?.semesters ?? []).map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Start Date</label>
                <input type="date" value={editingEvent.startDate} onChange={(e) => setEditingEvent({ ...editingEvent, startDate: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">End Date</label>
                <input type="date" value={editingEvent.endDate} onChange={(e) => setEditingEvent({ ...editingEvent, endDate: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            </div>
            <textarea rows={2} value={editingEvent.description} onChange={(e) => setEditingEvent({ ...editingEvent, description: e.target.value })} placeholder="Event description..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            <input value={editingEvent.instructions ?? ''} onChange={(e) => setEditingEvent({ ...editingEvent, instructions: e.target.value })} placeholder="Instructions (optional)" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            <input value={evRevReason} onChange={(e) => setEvRevReason(e.target.value)} placeholder="Revision note (shown on linked exams if dates change)" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">Save Event</button>
          </form>
        )}
      </Modal>

      {/* Revise / Unpublish Calendar Modal */}
      <Modal open={!!reviseModalCal} onClose={() => setReviseModalCal(null)} title="Revise Published Academic Calendar">
        {reviseModalCal && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Revising <strong>{reviseModalCal.name}</strong> increments its revision counter and flags any linked examinations for Examination Controller review.
            </p>
            <textarea
              rows={3}
              required
              value={reviseReason}
              onChange={(e) => setReviseReason(e.target.value)}
              placeholder="Mandatory reason for calendar revision..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (!reviseReason.trim()) {
                    onToast('Please enter a mandatory reason before recording revision.');
                    return;
                  }
                  try {
                    const res = await reviseCalendarApi(reviseModalCal.id, { reason: reviseReason.trim(), keepPublished: 'true' });
                    setReviseModalCal(null);
                    onToast(`Calendar revised (flagged ${res.flaggedExaminationIds.length} linked examination(s)).`);
                    await loadAll();
                  } catch (err) {
                    onToast((err as Error).message);
                  }
                }}
                className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]"
              >
                Record Revision (Keep Active)
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!reviseReason.trim()) {
                    onToast('Please enter a mandatory reason before unpublishing.');
                    return;
                  }
                  try {
                    await reviseCalendarApi(reviseModalCal.id, { reason: reviseReason.trim(), keepPublished: 'false' });
                    setReviseModalCal(null);
                    onToast('Calendar moved to REVISION_REQUIRED & unpublished from new planning.');
                    await loadAll();
                  } catch (err) {
                    onToast((err as Error).message);
                  }
                }}
                className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700"
              >
                Unpublish for Revision
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Calendar History Modal */}
      <Modal open={!!historyCal} onClose={() => setHistoryCal(null)} title={`Calendar History — ${historyCal?.name ?? ''}`} maxWidth="max-w-2xl">
        {historyCal && (
          <div className="space-y-2 text-xs">
            {historyCal.history.length === 0 ? (
              <p className="text-slate-500">No history entries.</p>
            ) : (
              historyCal.history.map((h) => (
                <div key={h.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex justify-between font-semibold text-slate-900">
                    <span>{h.action} ({h.previousStatus ?? '—'} → {h.newStatus})</span>
                    <span className="text-[11px] font-normal text-slate-500">{h.createdAt.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <p className="mt-1 text-slate-600">{h.notes}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">By {h.actorName}</p>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>

      {/* Review Timetable Modal */}
      <Modal
        open={!!reviewTarget}
        onClose={() => setReviewTarget(null)}
        title={`Timetable Review — ${reviewTarget?.examination?.name ?? ''} (v${reviewTarget?.versionNumber ?? 1})`}
        maxWidth="max-w-3xl"
      >
        {reviewTarget && (
          <div className="space-y-4 text-xs">
            {reviewTarget.revisionReason && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                <strong>Revision Reason:</strong> {reviewTarget.revisionReason}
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
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reviewTarget.sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-mono">{s.examinationDate}</td>
                    <td className="px-3 py-2 font-semibold">{s.subject?.code} — {s.subject?.name}</td>
                    <td className="px-3 py-2">{s.startTime} – {s.endTime}</td>
                    <td className="px-3 py-2">{s.reportingTime}</td>
                    <td className="px-3 py-2">{s.sessionName}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>

            {reviewTarget.approvals.length > 0 && (
              <div className="space-y-1">
                <p className="font-semibold text-slate-700">Approval History</p>
                {reviewTarget.approvals.map((a) => (
                  <p key={a.id} className="text-[11px] text-slate-600">
                    {a.actionAt.slice(0, 16).replace('T', ' ')} · <strong>{a.action}</strong> by {a.approverName} ({a.approverRole})
                    {a.comments ? ` — "${a.comments}"` : ''}
                  </p>
                ))}
              </div>
            )}

            {reviewTarget.status === 'UNDER_REVIEW' && (
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <textarea
                  rows={2}
                  value={reviewComments}
                  onChange={(e) => setReviewComments(e.target.value)}
                  placeholder="Approval notes or mandatory rejection/modification comments..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleReviewTimetable('APPROVED')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve Timetable
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReviewTimetable('MODIFICATION_REQUESTED')}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700"
                  >
                    Request Modifications
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReviewTimetable('REJECTED')}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Confirm Calendar Publication Modal */}
      <Modal
        open={!!publishConfirmCal}
        onClose={() => setPublishConfirmCal(null)}
        title="Confirm Academic Calendar Publication"
      >
        {publishConfirmCal && (
          <div className="space-y-4 text-xs text-slate-700">
            <p>
              Are you sure you want to publish <strong>{publishConfirmCal.name}</strong> ({publishConfirmCal.startDate} → {publishConfirmCal.endDate})?
            </p>
            <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-blue-900">
              All relevant dashboards (Student, Faculty, Exam Controller, Accounts, Admin) will receive the publication notification and access the official schedule.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPublishConfirmCal(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = publishConfirmCal;
                  try {
                    const published = await publishCalendarApi(target.id);
                    setPublishConfirmCal(null);
                    setSelectedCalId(published.id);
                    setCalMode('detail');
                    onToast(`Published "${published.name}". Notifications dispatched to all authorized dashboards.`);
                    await loadAll();
                  } catch (err) {
                    setPublishConfirmCal(null);
                    onToast((err as Error).message);
                  }
                }}
                className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
              >
                Confirm &amp; Publish
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Oversight Exam Details Modal */}
      <Modal
        open={!!previewExam}
        onClose={() => setPreviewExam(null)}
        title={previewExam?.name ?? 'Examination Oversight'}
        maxWidth="max-w-3xl"
      >
        {previewExam && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3">
              <div><span className="text-slate-500">Type:</span> <strong>{previewExam.type}</strong></div>
              <div><span className="text-slate-500">Branch / Sem:</span> <strong>{previewExam.branch?.code} · {previewExam.semester?.label}</strong></div>
              <div><span className="text-slate-500">Dates:</span> <strong>{previewExam.examStart} → {previewExam.examEnd}</strong></div>
            </div>
            {(previewExam.timetableVersions ?? []).map((v) => (
              <div key={v.id} className="rounded-lg border border-slate-200 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">Version v{v.versionNumber}</span>
                  <Badge tone={statusTone(v.status)}>{v.status}</Badge>
                </div>
                {v.revisionReason && <p className="text-amber-700">Revision: {v.revisionReason}</p>}
                <TableWrap>
                  <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-2.5 py-1.5">Date</th>
                      <th className="px-2.5 py-1.5">Subject</th>
                      <th className="px-2.5 py-1.5">Time</th>
                      <th className="px-2.5 py-1.5">Session</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {v.sessions.map((s) => (
                      <tr key={s.id}>
                        <td className="px-2.5 py-1.5 font-mono">{s.examinationDate}</td>
                        <td className="px-2.5 py-1.5">{s.subject?.code} — {s.subject?.name}</td>
                        <td className="px-2.5 py-1.5">{s.startTime} – {s.endTime}</td>
                        <td className="px-2.5 py-1.5">{s.sessionName}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
