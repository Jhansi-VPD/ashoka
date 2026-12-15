'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  GitBranch,
  History,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AcademicCalendarGeneratorModal } from '@/components/calendar/AcademicCalendarGeneratorModal';
import { AdminCalendarBuilderForm } from '@/components/calendar/AdminCalendarBuilderForm';
import { PublishedCalendarDetailView } from '@/components/calendar/PublishedCalendarDetailView';
import { Badge, Card, EmptyState, Modal, SectionHeader, StatCard, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  AcademicCalendarApi,
  AcademicCalendarEventApi,
  CalendarEventTypeApi,
  CalendarValidationResultApi,
  MasterRefsPayload,
  PlannedExaminationApi,
  TimetableVersionApi,
  addCalendarEventApi,
  amendCalendarApi,
  approveCalendarApi,
  createAcademicCalendarApi,
  deleteCalendarEventApi,
  fetchMasterRefsApi,
  getAdminExamOversightApi,
  listAcademicCalendarsApi,
  publishCalendarApi,
  publishTimetableVersionApi,
  returnCalendarApi,
  reviewTimetableVersionApi,
  reviseCalendarApi,
  submitCalendarApi,
  updateAcademicCalendarApi,
  updateCalendarEventApi,
  validateCalendarApi,
  withdrawCalendarApi,
} from '@/lib/apiClient';

const EVENT_TYPE_OPTIONS: Array<{ value: CalendarEventTypeApi; label: string }> = [
  { value: 'SEMESTER_START', label: 'Semester Commencement' },
  { value: 'CLASS_COMMENCEMENT', label: 'Class Commencement' },
  { value: 'SEMESTER_END', label: 'Semester End' },
  { value: 'INTERNAL_ASSESSMENT', label: 'Internal Assessment (Mid-1 / Mid-2)' },
  { value: 'PRACTICAL_EXAMINATION', label: 'Practical Examination Period' },
  { value: 'SEMESTER_END_EXAMINATION', label: 'Semester-End Examination Period' },
  { value: 'RESULT_PUBLICATION', label: 'Result Publication' },
  { value: 'SUPPLEMENTARY_EXAMINATION', label: 'Supplementary Examination Period' },
  { value: 'PROJECT_EVALUATION', label: 'Project Evaluation Period' },
  { value: 'REGISTRATION_PERIOD', label: 'Registration Period' },
  { value: 'HOLIDAY', label: 'Holiday' },
  { value: 'VACATION', label: 'Vacation' },
  { value: 'ACADEMIC_BREAK', label: 'Academic Break' },
  { value: 'REOPENING_DATE', label: 'Reopening Date' },
  { value: 'COLLEGE_EVENT', label: 'College Event' },
  { value: 'OTHER_ACADEMIC_ACTIVITY', label: 'Other Academic Activity' },
];

function statusTone(status: string): 'blue' | 'green' | 'amber' | 'red' | 'slate' {
  if (status === 'PUBLISHED' || status === 'APPROVED') return 'green';
  if (status === 'SUBMITTED' || status === 'UNDER_REVIEW' || status === 'PENDING_APPROVAL') return 'amber';
  if (status === 'REJECTED' || status === 'REVISION_REQUIRED' || status === 'CANCELLED') return 'red';
  if (status === 'DRAFT') return 'blue';
  return 'slate';
}

function isCalendarEditableStatus(status: string): boolean {
  return status === 'DRAFT' || status === 'REVISION_REQUIRED' || status === 'REJECTED';
}

function isCalendarSubmittedStatus(status: string): boolean {
  return status === 'SUBMITTED' || status === 'PENDING_APPROVAL';
}

function formatOversightStatus(status: string): string {
  const map: Record<string, string> = {
    DRAFT: 'Draft',
    UNDER_REVIEW: 'Under Review',
    PENDING_APPROVAL: 'Pending Approval',
    APPROVED: 'Approved',
    PUBLISHED: 'Published',
    REJECTED: 'Rejected',
    REVISION_REQUIRED: 'Revision Required',
    MODIFICATION_REQUESTED: 'Modification Requested',
    CANCELLED: 'Cancelled',
  };
  return map[status] ?? status.replaceAll('_', ' ');
}

function dedupeConsecutiveExamTitle(title: string): string {
  // Collapses accidental duplicated prefixes such as "Semester 1 Semester 1" -> "Semester 1".
  return title.replace(/\b(Semester\s+\d+)\s+\1\b/gi, '$1').trim();
}

export function AdminCalendarOversightPanel({
  onToast,
  institutionName,
  mode = 'admin',
}: {
  onToast: (msg: string) => void;
  institutionName?: string;
  mode?: 'admin' | 'exam';
}) {
  const { apiToken, focusedCalendarId, setFocusedCalendarId } = useCms();
  const isAdminMode = mode === 'admin';
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const retriedFocusIdRef = useRef<string | null>(null);
  const [refs, setRefs] = useState<MasterRefsPayload | null>(null);
  const [calendars, setCalendars] = useState<AcademicCalendarApi[]>([]);
  const [oversightExams, setOversightExams] = useState<PlannedExaminationApi[]>([]);
  const [approvalQueue, setApprovalQueue] = useState<TimetableVersionApi[]>([]);
  const [oversightLoading, setOversightLoading] = useState(true);
  const [busyCalId, setBusyCalId] = useState<string | null>(null);

  const [selectedCalId, setSelectedCalId] = useState<string>('');
  const [ayFilter, setAyFilter] = useState<string>('ALL');
  const [subView, setSubView] = useState<'calendars' | 'approvals' | 'oversight'>('calendars');
  const [calMode, setCalMode] = useState<'list' | 'builder' | 'detail'>('list');
  const [builderCal, setBuilderCal] = useState<AcademicCalendarApi | null>(null);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [generatorTargetCal, setGeneratorTargetCal] = useState<AcademicCalendarApi | null>(null);
  const [validationMap, setValidationMap] = useState<Record<string, CalendarValidationResultApi>>({});
  const [publishConfirmCal, setPublishConfirmCal] = useState<AcademicCalendarApi | null>(null);
  const [approveModalCal, setApproveModalCal] = useState<AcademicCalendarApi | null>(null);
  const [approveNotes, setApproveNotes] = useState('');
  const [returnModalCal, setReturnModalCal] = useState<AcademicCalendarApi | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [amendModalCal, setAmendModalCal] = useState<AcademicCalendarApi | null>(null);
  const [amendReason, setAmendReason] = useState('');
  const [amendKeepPublished, setAmendKeepPublished] = useState(false);
  const [examSearch, setExamSearch] = useState('');
  const [examStatusFilter, setExamStatusFilter] = useState('ALL');

  // Create calendar form
  const [calName, setCalName] = useState('');
  const [calAyId, setCalAyId] = useState('');
  const [calCourseId, setCalCourseId] = useState('');
  const [calBranchId, setCalBranchId] = useState('');
  const [calSemId, setCalSemId] = useState('');
  const [calStart, setCalStart] = useState('');
  const [calEnd, setCalEnd] = useState('');
  const [calDesc, setCalDesc] = useState('');

  // Edit calendar modal
  const [editingCal, setEditingCal] = useState<AcademicCalendarApi | null>(null);

  // Add / edit event form
  const [evTitle, setEvTitle] = useState('');
  const [evType, setEvType] = useState<CalendarEventTypeApi>('SEMESTER_END_EXAMINATION');
  const [evStart, setEvStart] = useState('');
  const [evEnd, setEvEnd] = useState('');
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
        isAdminMode ? getAdminExamOversightApi() : Promise.resolve({ examinations: [], approvals: [] }),
      ]);
      setRefs(master);
      setCalendars(cals);
      setOversightExams(ov.examinations);
      setApprovalQueue(ov.approvals);
      const defaultAy = master.academicYears.find((y) => y.isCurrent) ?? master.academicYears[0];
      setCalAyId((prev) => prev || defaultAy?.id || '');
      if (defaultAy) {
        setCalStart((prev) => prev || defaultAy.startDate || '');
        setCalEnd((prev) => prev || defaultAy.endDate || '');
      }
      setCalCourseId((prev) => prev || master.courses[0]?.id || '');
      setSelectedCalId((prev) => (cals.some((c) => c.id === prev) ? prev : cals[0]?.id || ''));
    } catch (e) {
      setErrorMsg((e as Error).message || 'Failed to load backend Academic Calendar data');
    } finally {
      setOversightLoading(false);
    }
  }, [apiToken, isAdminMode]);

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

  const filteredCalendars = useMemo(
    () => (ayFilter === 'ALL' ? calendars : calendars.filter((c) => c.academicYearId === ayFilter)),
    [calendars, ayFilter],
  );

  const selectedCal = useMemo(
    () => filteredCalendars.find((c) => c.id === selectedCalId) ?? filteredCalendars[0] ?? null,
    [filteredCalendars, selectedCalId],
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
    if (!calName.trim() || !calAyId || !calStart || !calEnd) {
      onToast('Enter calendar name, academic year, start date, and end date.');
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
    if (!evStart || !evEnd) {
      onToast('Select both start date and end date for the calendar event.');
      return;
    }
    if (evEnd < evStart) {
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

  const runValidateCalendar = async (cal: AcademicCalendarApi) => {
    try {
      const res = await validateCalendarApi(cal.id);
      setValidationMap((prev) => ({ ...prev, [cal.id]: res }));
      if (res.valid) {
        onToast(`Validation passed for "${cal.name}"${res.warnings.length > 0 ? ` (${res.warnings.length} warning(s))` : ''}.`);
      } else {
        onToast(`Validation found ${res.errors.length} error(s) in "${cal.name}".`);
      }
      return res;
    } catch (err) {
      onToast((err as Error).message);
      return null;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <SectionHeader
          title={isAdminMode ? 'Academic Calendar & Examination Governance' : 'Academic Calendar Generation & Management'}
          description="Two-Mid + One-Semester calendar generation (Mid-1, Mid-2, Semester Examination), semester-wise validation, and Draft → Submitted → Approved → Published workflow."
        />
        <div className="flex flex-wrap items-center gap-2">
          {subView === 'calendars' && calMode === 'list' && (
            <>
              {refs && (
                <button
                  type="button"
                  onClick={() => {
                    setGeneratorTargetCal(null);
                    setGeneratorOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Generate Academic Calendar
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setBuilderCal(null);
                  setCalMode('builder');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0052CC]"
              >
                <Plus className="h-3.5 w-3.5" />
                Manual Draft Builder
              </button>
            </>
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
          loading={oversightLoading}
          tag="Calendars"
          label="Published Academic Calendars"
          value={calendars.filter((c) => c.status === 'PUBLISHED').length}
          subtext={`${calendars.filter((c) => c.status === 'APPROVED').length} approved · ${calendars.length} total`}
          accent="blue"
          icon={<CalendarIcon className="h-5 w-5" />}
        />
        <StatCard
          loading={oversightLoading}
          tag="Submitted"
          label="Calendars Awaiting Approval"
          value={calendars.filter((c) => isCalendarSubmittedStatus(c.status)).length}
          subtext={`${calendars.filter((c) => isCalendarEditableStatus(c.status)).length} draft/editable`}
          accent={calendars.some((c) => isCalendarSubmittedStatus(c.status)) ? 'amber' : 'green'}
          icon={<Clock className="h-5 w-5" />}
          onClick={() => setSubView('calendars')}
        />
        {isAdminMode ? (
          <>
            <StatCard
              loading={oversightLoading}
              tag="Approvals"
              label="Pending Timetable Approvals"
              value={pendingApprovalsCount}
              subtext="Submitted by Exam Controller"
              accent={pendingApprovalsCount > 0 ? 'amber' : 'green'}
              icon={<Clock className="h-5 w-5" />}
              onClick={() => setSubView('approvals')}
            />
            <StatCard
              loading={oversightLoading}
              tag="Alerts"
              label="Calendar Revision Flags"
              value={oversightExams.filter((e) => e.calendarRevisionFlagged).length}
              subtext={`${oversightExams.length} total planned exams`}
              accent="rose"
              icon={<AlertTriangle className="h-5 w-5" />}
              onClick={() => {
                setSubView('oversight');
                setExamStatusFilter('FLAGGED');
              }}
            />
          </>
        ) : (
          <>
            <StatCard
              loading={oversightLoading}
              tag="Approved"
              label="Approved Exam Windows"
              value={calendars.filter((c) => c.status === 'APPROVED' || c.status === 'PUBLISHED').reduce((acc, c) => acc + c.events.filter((e) => e.eventType === 'INTERNAL_ASSESSMENT' || e.eventType === 'SEMESTER_END_EXAMINATION' || e.eventType === 'PRACTICAL_EXAMINATION').length, 0)}
              subtext="Mid-1, Mid-2, Practical & Semester"
              accent="green"
              icon={<ShieldCheck className="h-5 w-5" />}
            />
            <StatCard
              loading={oversightLoading}
              tag="Drafts"
              label="Editable Drafts"
              value={calendars.filter((c) => isCalendarEditableStatus(c.status)).length}
              subtext="Configure & validate before submit"
              accent="amber"
              icon={<Edit3 className="h-5 w-5" />}
            />
          </>
        )}
      </div>

      {isAdminMode && (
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
      )}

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
                  <label htmlFor="quick-cal-name" className="block font-semibold text-slate-600 mb-1">Calendar Name</label>
                  <input
                    id="quick-cal-name"
                    name="calName"
                    required
                    value={calName}
                    onChange={(e) => setCalName(e.target.value)}
                    placeholder="e.g. Academic Calendar AY 2026-27 (Odd)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="quick-cal-ay" className="block font-semibold text-slate-600 mb-1">Academic Year</label>
                    <Select
                      id="quick-cal-ay"
                      aria-label="Academic Year"
                      value={calAyId || refs?.academicYears.find((y) => y.isCurrent)?.id || refs?.academicYears[0]?.id || ''}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setCalAyId(nextId);
                        const ayObj = refs?.academicYears.find((y) => y.id === nextId);
                        if (ayObj?.startDate) setCalStart(ayObj.startDate);
                        if (ayObj?.endDate) setCalEnd(ayObj.endDate);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                    >
                      {(!refs || refs.academicYears.length === 0) && (
                        <option value="">Loading academic years...</option>
                      )}
                      {(refs?.academicYears ?? []).map((y) => (
                        <option key={y.id} value={y.id}>{y.label}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label htmlFor="quick-cal-course" className="block font-semibold text-slate-600 mb-1">Course</label>
                    <Select
                      id="quick-cal-course"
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
                    <label htmlFor="quick-cal-branch" className="block font-semibold text-slate-600 mb-1">Branch Scope</label>
                    <Select
                      id="quick-cal-branch"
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
                    <label htmlFor="quick-cal-sem" className="block font-semibold text-slate-600 mb-1">Semester Scope</label>
                    <Select
                      id="quick-cal-sem"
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
                    <label htmlFor="quick-cal-start" className="block font-semibold text-slate-600 mb-1">Start Date</label>
                    <input id="quick-cal-start" name="calStart" type="date" value={calStart} onChange={(e) => setCalStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label htmlFor="quick-cal-end" className="block font-semibold text-slate-600 mb-1">End Date</label>
                    <input id="quick-cal-end" name="calEnd" type="date" value={calEnd} onChange={(e) => setCalEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                </div>
                <div>
                  <label htmlFor="quick-cal-desc" className="block font-semibold text-slate-600 mb-1">Description</label>
                  <textarea id="quick-cal-desc" name="calDesc" rows={2} value={calDesc} onChange={(e) => setCalDesc(e.target.value)} placeholder="Academic term dates, exam windows, and policy notes..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <button type="submit" className="w-full rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                  Save Calendar as Draft
                </button>
              </form>
            </Card>

            <div className="lg:col-span-2 space-y-4">
              <Card
                title="Institutional Academic Calendars"
                topAccent="cyan"
                action={
                  <Select
                    aria-label="Filter by Academic Year"
                    value={ayFilter}
                    onChange={(e) => setAyFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="ALL">All Academic Years</option>
                    {(refs?.academicYears ?? []).map((ay) => (
                      <option key={ay.id} value={ay.id}>{ay.label}</option>
                    ))}
                  </Select>
                }
              >
                {oversightLoading && calendars.length === 0 ? (
                  <div className="space-y-3 py-4">
                    <div className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                    <div className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                  </div>
                ) : filteredCalendars.length === 0 ? (
                  <EmptyState title="No Academic Calendars" description="Use Generate Academic Calendar above to generate a Two-Mid + Semester Examination schedule." />
                ) : (
                  <div className="space-y-3">
                    {filteredCalendars.map((cal) => {
                      const active = selectedCal?.id === cal.id;
                      const editable = isCalendarEditableStatus(cal.status);
                      const submitted = isCalendarSubmittedStatus(cal.status);
                      const approved = cal.status === 'APPROVED';
                      const published = cal.status === 'PUBLISHED';
                      const vResult = validationMap[cal.id];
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
                                {!editable && (
                                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                    <Lock className="h-2.5 w-2.5" /> Locked
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-slate-600">
                                {cal.academicYear?.label ?? ''} · {cal.startDate} → {cal.endDate} · {cal.events.length} event(s)
                                {cal.branch ? ` · ${cal.branch.code}` : ' · All Branches'}
                                {cal.semester ? ` · ${cal.semester.label}` : ''}
                              </p>
                              {cal.revisionReason && (
                                <p className="mt-1 text-[11px] text-amber-700">Note: {cal.revisionReason}</p>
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
                              <button
                                type="button"
                                onClick={() => void runValidateCalendar(cal)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <ShieldCheck className="h-3 w-3" /> Validate
                              </button>
                              {editable && refs && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGeneratorTargetCal(cal);
                                    setGeneratorOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                >
                                  <Sparkles className="h-3 w-3" /> Regenerate
                                </button>
                              )}
                              {editable && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBuilderCal(cal);
                                      setCalMode('builder');
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    <Edit3 className="h-3 w-3" /> Draft Builder
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingCal(cal)}
                                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    Metadata
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => setHistoryCal(cal)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <History className="h-3 w-3" /> History
                              </button>
                              {editable && (
                                <button
                                  type="button"
                                  disabled={busyCalId === cal.id}
                                  onClick={async () => {
                                    setBusyCalId(cal.id);
                                    try {
                                      const v = await validateCalendarApi(cal.id);
                                      setValidationMap((prev) => ({ ...prev, [cal.id]: v }));
                                      if (!v.valid) {
                                        onToast(`Cannot publish: fix ${v.errors.length} validation error(s) first.`);
                                        return;
                                      }
                                      await publishCalendarApi(cal.id);
                                      onToast(`Published "${cal.name}" to all dashboards.`);
                                      await loadAll();
                                    } catch (err) {
                                      onToast((err as Error).message);
                                    } finally {
                                      setBusyCalId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  <Send className="h-3 w-3" /> {busyCalId === cal.id ? 'Publishing...' : 'Publish'}
                                </button>
                              )}
                              {submitted && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await withdrawCalendarApi(cal.id, 'Withdrawn for edits prior to approval');
                                      onToast(`Withdrew "${cal.name}" back to Draft.`);
                                      await loadAll();
                                    } catch (err) {
                                      onToast((err as Error).message);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <RotateCcw className="h-3 w-3" /> Withdraw
                                </button>
                              )}
                              {submitted && isAdminMode && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setApproveModalCal(cal);
                                      setApproveNotes('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded bg-[#0061F2] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0052CC]"
                                  >
                                    <CheckCircle2 className="h-3 w-3" /> Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReturnModalCal(cal);
                                      setReturnReason('');
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                  >
                                    Return
                                  </button>
                                </>
                              )}
                              {approved && isAdminMode && (
                                <button
                                  type="button"
                                  onClick={() => setPublishConfirmCal(cal)}
                                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                >
                                  <CheckCircle2 className="h-3 w-3" /> Publish
                                </button>
                              )}
                              {(approved || published) && isAdminMode && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAmendModalCal(cal);
                                    setAmendReason('');
                                    setAmendKeepPublished(false);
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                                >
                                  <GitBranch className="h-3 w-3" /> Amend (New Version)
                                </button>
                              )}
                              {published && isAdminMode && (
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

                          {vResult && (
                            <div className={`mt-3 rounded-lg border p-2.5 text-[11px] ${vResult.valid ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>
                              <p className="font-semibold">
                                {vResult.valid
                                  ? `Validation Passed (${cal.events.length} event(s) checked)`
                                  : `Validation Failed — ${vResult.errors.length} error(s)`}
                              </p>
                              {vResult.errors.length > 0 && (
                                <ul className="mt-1 list-disc pl-4 space-y-0.5">
                                  {vResult.errors.map((er, idx) => (
                                    <li key={`${er.code}-${idx}`}>
                                      <span className="font-mono font-semibold">[{er.field}]</span> {er.message}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {vResult.warnings.length > 0 && (
                                <ul className="mt-1 list-disc pl-4 text-amber-800 space-y-0.5">
                                  {vResult.warnings.map((w, idx) => (
                                    <li key={`w-${w.code}-${idx}`}>{w.message}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              {selectedCal && (() => {
                const selectedEditable = isCalendarEditableStatus(selectedCal.status);
                return (
                  <Card
                    title={`Calendar Events — ${selectedCal.name}`}
                    subtitle={
                      selectedEditable
                        ? 'Draft calendars are editable. Configure dates before submission.'
                        : `Locked in ${selectedCal.status} status. Approved/Published calendars require an authorized amendment (new version) to modify.`
                    }
                    topAccent="blue"
                  >
                    {selectedEditable ? (
                      <form onSubmit={handleAddEvent} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs mb-4">
                        <div className="lg:col-span-2 space-y-1">
                          <label htmlFor="ev-title" className="block text-[11px] font-semibold text-slate-600">Event Title</label>
                          <input
                            id="ev-title"
                            name="evTitle"
                            required
                            value={evTitle}
                            onChange={(e) => setEvTitle(e.target.value)}
                            placeholder="Event title (e.g. Sem 5 Mid-1 Examination)"
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                          />
                        </div>
                        <div className="lg:col-span-2 space-y-1">
                          <label htmlFor="ev-type" className="block text-[11px] font-semibold text-slate-600">Event Category</label>
                          <Select
                            id="ev-type"
                            aria-label="Event Type"
                            value={evType}
                            onChange={(e) => setEvType(e.target.value as CalendarEventTypeApi)}
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                          >
                            {EVENT_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="ev-start-date" className="block text-[11px] font-semibold text-slate-600">Start Date</label>
                          <input id="ev-start-date" name="evStart" type="date" aria-label="Event Start Date" value={evStart} onChange={(e) => setEvStart(e.target.value)} className="w-full min-w-[140px] rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="ev-end-date" className="block text-[11px] font-semibold text-slate-600">End Date</label>
                          <input id="ev-end-date" name="evEnd" type="date" aria-label="Event End Date" value={evEnd} onChange={(e) => setEvEnd(e.target.value)} className="w-full min-w-[140px] rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="ev-branch" className="block text-[11px] font-semibold text-slate-600">Branch Scope</label>
                          <Select id="ev-branch" aria-label="Event Branch" value={evBranchId} onChange={(e) => setEvBranchId(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                            <option value="">Default Calendar Branch</option>
                            {(refs?.branches ?? []).map((b) => (
                              <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
                            ))}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="ev-sem" className="block text-[11px] font-semibold text-slate-600">Semester Scope</label>
                          <Select id="ev-sem" aria-label="Event Semester" value={evSemId} onChange={(e) => setEvSemId(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                            <option value="">Default Calendar Semester</option>
                            {(refs?.semesters ?? []).map((s) => (
                              <option key={s.id} value={s.id}>{s.label}</option>
                            ))}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="ev-desc" className="block text-[11px] font-semibold text-slate-600">Description / Rules</label>
                          <input
                            id="ev-desc"
                            name="evDesc"
                            value={evDesc}
                            onChange={(e) => setEvDesc(e.target.value)}
                            placeholder="Description / rules..."
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                          />
                        </div>
                        <div className="lg:col-span-2 space-y-1">
                          <label htmlFor="ev-instructions" className="block text-[11px] font-semibold text-slate-600">Instructions</label>
                          <input
                            id="ev-instructions"
                            name="evInstructions"
                            value={evInstructions}
                            onChange={(e) => setEvInstructions(e.target.value)}
                            placeholder="Optional student/exam instructions..."
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                          />
                        </div>
                        <div className="flex items-end">
                          <button type="submit" className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]">
                            <Plus className="h-3.5 w-3.5" /> Add Event
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        <Lock className="h-4 w-4 shrink-0" />
                        <span>
                          Direct edits are disabled while status is <strong>{selectedCal.status}</strong>.
                          {isCalendarSubmittedStatus(selectedCal.status)
                            ? ' Withdraw submission to edit.'
                            : ' Use Amend (New Version) with an authorized reason to modify.'}
                        </span>
                      </div>
                    )}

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
                              <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">{ev.startDate} → {ev.endDate}</td>
                              <td className="px-3 py-2"><Badge tone={statusTone(ev.status)}>{ev.status}</Badge></td>
                              <td className="px-3 py-2 text-right space-x-2">
                                {selectedEditable ? (
                                  <>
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
                                  </>
                                ) : (
                                  <span className="text-[11px] text-slate-400">Locked</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </TableWrap>
                  </Card>
                );
              })()}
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
                      <p>{dedupeConsecutiveExamTitle(ver.examination?.name ?? ver.examinationId)}</p>
                      {ver.revisionReason && <p className="text-[11px] text-amber-700 font-normal">Revision: {ver.revisionReason}</p>}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {ver.examination?.branch?.code} · {ver.examination?.semester?.label}
                    </td>
                    <td className="px-3 py-2.5 font-mono">v{ver.versionNumber}</td>
                    <td className="px-3 py-2.5">{ver.sessions.length} subject(s)</td>
                    <td className="px-3 py-2.5">{ver.submittedByName ?? '—'}</td>
                    <td className="px-3 py-2.5"><Badge tone={statusTone(ver.status)}>{formatOversightStatus(ver.status)}</Badge></td>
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
              id="oversight-exam-search"
              name="examSearch"
              aria-label="Search examination, code, or branch"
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
                      <p className="font-semibold text-slate-900">{dedupeConsecutiveExamTitle(ex.name)}</p>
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
                    <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap">{ex.examStart} → {ex.examEnd}</td>
                    <td className="px-3 py-2.5">{ex.subjects?.length ?? 0}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {latestVer ? (
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px]">v{latestVer.versionNumber}</span>
                          <Badge tone={statusTone(latestVer.status)}>{formatOversightStatus(latestVer.status)}</Badge>
                        </div>
                      ) : (
                        <Badge tone="slate">No Timetable Yet</Badge>
                      )}
                    </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setPreviewExam(ex)}
                        className="whitespace-nowrap rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0052CC] hover:bg-blue-100"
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

      {/* Calendar History & Snapshots Modal */}
      <Modal open={!!historyCal} onClose={() => setHistoryCal(null)} title={`Version History & Audit Log — ${historyCal?.name ?? ''}`} maxWidth="max-w-2xl">
        {historyCal && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <Badge tone={statusTone(historyCal.status)}>{historyCal.status}</Badge>
              <span>Revision #{historyCal.revisionNumber}</span>
              {Boolean(historyCal.approvedSnapshot) && (
                <Badge tone="green">Approved Snapshot Preserved</Badge>
              )}
              {Boolean(historyCal.publishedSnapshot) && (
                <Badge tone="blue">Published Snapshot Preserved</Badge>
              )}
            </div>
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

      {/* Approve Calendar Modal */}
      <Modal open={!!approveModalCal} onClose={() => setApproveModalCal(null)} title="Approve Academic Calendar">
        {approveModalCal && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Approve <strong>{approveModalCal.name}</strong>? Once approved, examination windows unlock for Examination Cell planning and the calendar cannot be edited silently without an authorized amendment.
            </p>
            <textarea
              rows={2}
              value={approveNotes}
              onChange={(e) => setApproveNotes(e.target.value)}
              placeholder="Optional approval notes..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveModalCal(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await approveCalendarApi(approveModalCal.id, approveNotes.trim() || undefined);
                    setApproveModalCal(null);
                    onToast(`Approved "${approveModalCal.name}" (snapshot preserved).`);
                    await loadAll();
                  } catch (err) {
                    onToast((err as Error).message);
                  }
                }}
                className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]"
              >
                Confirm Approval
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Return Calendar Modal */}
      <Modal open={!!returnModalCal} onClose={() => setReturnModalCal(null)} title="Return Submitted Calendar for Revision">
        {returnModalCal && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Return <strong>{returnModalCal.name}</strong> to editable status. Examination Cell can update dates and resubmit.
            </p>
            <textarea
              rows={3}
              required
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Mandatory reason for returning calendar..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReturnModalCal(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await returnCalendarApi(returnModalCal.id, returnReason.trim());
                    setReturnModalCal(null);
                    onToast(`Returned "${returnModalCal.name}" for revision.`);
                    await loadAll();
                  } catch (err) {
                    onToast((err as Error).message);
                  }
                }}
                className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700"
              >
                Return for Revision
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Authorized Amendment Modal (Approved / Published) */}
      <Modal open={!!amendModalCal} onClose={() => setAmendModalCal(null)} title="Authorized Calendar Amendment (New Version)">
        {amendModalCal && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Amending <strong>{amendModalCal.name}</strong> preserves its approved/published snapshot in history, increments the revision number, and logs the amendment reason.
            </p>
            <textarea
              rows={3}
              required
              value={amendReason}
              onChange={(e) => setAmendReason(e.target.value)}
              placeholder="Mandatory authorized amendment reason..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            {amendModalCal.status === 'PUBLISHED' && (
              <label className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={amendKeepPublished}
                  onChange={(e) => setAmendKeepPublished(e.target.checked)}
                />
                <span>Keep published version live while recording revision (uncheck to reopen new Draft version)</span>
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAmendModalCal(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await amendCalendarApi(amendModalCal.id, {
                      reason: amendReason.trim(),
                      keepPublished: amendKeepPublished ? 'true' : 'false',
                    });
                    setAmendModalCal(null);
                    onToast(`Authorized amendment recorded for "${amendModalCal.name}".`);
                    await loadAll();
                  } catch (err) {
                    onToast((err as Error).message);
                  }
                }}
                className="rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700"
              >
                Record Authorized Amendment
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Generate / Regenerate Academic Calendar Modal */}
      {refs && (
        <AcademicCalendarGeneratorModal
          key={generatorTargetCal?.id ?? (generatorOpen ? 'new-gen' : 'closed-gen')}
          open={generatorOpen}
          onClose={() => {
            setGeneratorOpen(false);
            setGeneratorTargetCal(null);
          }}
          refs={refs}
          targetCalendar={generatorTargetCal}
          onGenerated={async (cal) => {
            setSelectedCalId(cal.id);
            setGeneratorOpen(false);
            setGeneratorTargetCal(null);
            await loadAll();
          }}
          onToast={onToast}
        />
      )}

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
        title={previewExam ? dedupeConsecutiveExamTitle(previewExam.name) : 'Examination Oversight'}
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
                  <Badge tone={statusTone(v.status)}>{formatOversightStatus(v.status)}</Badge>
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
                    {v.sessions.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-5 text-center text-slate-500">
                          No timetable sessions scheduled yet for this version.
                        </td>
                      </tr>
                    ) : (
                      v.sessions.map((s) => (
                        <tr key={s.id}>
                          <td className="px-2.5 py-1.5 font-mono">{s.examinationDate}</td>
                          <td className="px-2.5 py-1.5">{s.subject?.code} — {s.subject?.name}</td>
                          <td className="px-2.5 py-1.5">{s.startTime} – {s.endTime}</td>
                          <td className="px-2.5 py-1.5">{s.sessionName}</td>
                        </tr>
                      ))
                    )}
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
