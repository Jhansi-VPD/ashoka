'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  GitBranch,
  History,
  Plus,
  Printer,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { PublishedCalendarDetailView } from '@/components/calendar/PublishedCalendarDetailView';
import { Badge, Card, EmptyState, Modal, SectionHeader, StatCard, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  AcademicCalendarApi,
  AcademicCalendarEventApi,
  ApplicableSubjectApi,
  ExamShiftConfigApi,
  MasterRefsPayload,
  PlannedExaminationApi,
  PlanningEventApi,
  TimetableValidationApi,
  TimetableVersionApi,
  addExamSubjectsApi,
  createPlannedExamApi,
  createTimetableVersionApi,
  deleteDraftExamApi,
  fetchMasterRefsApi,
  getExamApplicableSubjectsApi,
  getExamDetailsApi,
  getPlanningEventDetailsApi,
  getPublishedCalendarEventsApi,
  listBackendExaminationsApi,
  listExamShiftsApi,
  listPlanningEventsApi,
  listPublishedCalendarsApi,
  publishTimetableVersionApi,
  removeExamSubjectApi,
  saveTimetableSessionsApi,
  submitExamForTimetableApi,
  submitTimetableVersionApi,
  updatePlannedExamApi,
  validateTimetableVersionApi,
} from '@/lib/apiClient';

function badgeTone(status: string): 'blue' | 'green' | 'amber' | 'red' | 'slate' {
  if (status === 'PUBLISHED' || status === 'APPROVED') return 'green';
  if (status === 'AWAITING_APPROVAL' || status === 'UNDER_REVIEW' || status === 'PLANNING_REQUIRED') return 'amber';
  if (status === 'REVISION_REQUIRED' || status === 'REJECTED') return 'red';
  if (status === 'DRAFT' || status === 'EXAMINATION_CREATED' || status === 'TIMETABLE_UNDER_PREPARATION') return 'blue';
  return 'slate';
}

interface EditableSessionRow {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  examinationDate: string;
  startTime: string;
  endTime: string;
  reportingTime: string;
  durationMinutes: number;
  sessionName: string;
  instructions: string;
}

export function ExamPlanningTimetablePanel({
  mode,
  onToast,
  onSwitchMode,
  onExamChanged,
}: {
  mode: 'planning' | 'timetable';
  onToast: (msg: string) => void;
  onSwitchMode?: (next: 'planning' | 'timetable') => void;
  onExamChanged?: (examId?: string) => void | Promise<void>;
}) {
  const { apiToken, focusedCalendarId, setFocusedCalendarId } = useCms();
  const retriedFocusIdRef = useRef<string | null>(null);
  const [refs, setRefs] = useState<MasterRefsPayload | null>(null);
  const [publishedCalendars, setPublishedCalendars] = useState<AcademicCalendarApi[]>([]);
  const [viewingCalendar, setViewingCalendar] = useState<AcademicCalendarApi | null>(null);
  const [events, setEvents] = useState<PlanningEventApi[]>([]);
  const [allCalendarEvents, setAllCalendarEvents] = useState<AcademicCalendarEventApi[]>([]);
  const [exams, setExams] = useState<PlannedExaminationApi[]>([]);
  const [configuredShifts, setConfiguredShifts] = useState<ExamShiftConfigApi[]>([]);

  // Filters on Planning overview
  const [filterAy, setFilterAy] = useState('');
  const [filterCourse, setFilterCourse] = useState('');
  const [filterBranch, setFilterBranch] = useState('');
  const [filterSem, setFilterSem] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Wizard / Event detail modal
  const [activeEvent, setActiveEvent] = useState<(PlanningEventApi & { applicableSubjects: ApplicableSubjectApi[] }) | null>(null);
  const [wizStep, setWizStep] = useState<1 | 2>(1);
  const [wizName, setWizName] = useState('');
  const [wizCode, setWizCode] = useState('');
  const [wizCategory, setWizCategory] = useState('End-Semester');
  const [wizType, setWizType] = useState<'REGULAR' | 'SUPPLEMENTARY' | 'INTERNAL'>('REGULAR');
  const [wizRegStart, setWizRegStart] = useState('2026-11-15');
  const [wizRegEnd, setWizRegEnd] = useState('2026-12-05');
  const [wizStart, setWizStart] = useState('');
  const [wizEnd, setWizEnd] = useState('');
  const [wizTtDate, setWizTtDate] = useState('2026-12-01');
  const [wizHtDate, setWizHtDate] = useState('2026-12-06');
  const [wizMaxMarks, setWizMaxMarks] = useState(100);
  const [wizPassMarks, setWizPassMarks] = useState(40);
  const [wizInstructions, setWizInstructions] = useState('');
  const [wizOverride, setWizOverride] = useState(false);
  const [wizOverrideReason, setWizOverrideReason] = useState('');
  const [wizSelectedSubjects, setWizSelectedSubjects] = useState<Record<string, { selected: boolean; maxMarks: number; passingMarks: number }>>({});
  const [wizSaving, setWizSaving] = useState(false);

  // Subject management + timetable version workspace
  const [selectedExamId, setSelectedExamId] = useState('');
  const [examDetails, setExamDetails] = useState<PlannedExaminationApi | null>(null);
  const [applicableSubs, setApplicableSubs] = useState<ApplicableSubjectApi[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [sessionRows, setSessionRows] = useState<EditableSessionRow[]>([]);
  const [validationResult, setValidationResult] = useState<TimetableValidationApi | null>(null);
  const [reviseModalOpen, setReviseModalOpen] = useState(false);
  const [revisionReason, setRevisionReason] = useState('');
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [editExamModal, setEditExamModal] = useState(false);
  const [editExamStart, setEditExamStart] = useState('');
  const [editExamEnd, setEditExamEnd] = useState('');
  const [editExamOverride, setEditExamOverride] = useState(false);
  const [editExamOverrideReason, setEditExamOverrideReason] = useState('');

  const loadData = useCallback(async () => {
    if (!apiToken) return;
    try {
      const [master, pubCals, planningEvs, calEvs, examList, shiftList] = await Promise.all([
        fetchMasterRefsApi(),
        listPublishedCalendarsApi().catch(() => [] as AcademicCalendarApi[]),
        listPlanningEventsApi({
          academicYearId: filterAy,
          courseId: filterCourse,
          branchId: filterBranch,
          semesterId: filterSem,
          examType: filterType,
          eventDate: filterDate,
          planningStatus: filterStatus,
        }),
        getPublishedCalendarEventsApi(),
        listBackendExaminationsApi(),
        listExamShiftsApi().catch(() => [] as ExamShiftConfigApi[]),
      ]);
      setRefs(master);
      setPublishedCalendars(pubCals);
      setConfiguredShifts(shiftList.filter((s) => s.isActive));
      setEvents(
        [...planningEvs].sort((a, b) => {
          const semDiff = (a.semester?.number ?? 99) - (b.semester?.number ?? 99);
          if (semDiff !== 0) return semDiff;
          return a.startDate.localeCompare(b.startDate);
        }),
      );
      setAllCalendarEvents(calEvs);
      setExams(examList);
      setSelectedExamId((prev) => (examList.some((x) => x.id === prev) ? prev : examList[0]?.id || ''));
    } catch (err) {
      onToast((err as Error).message);
    }
  }, [apiToken, filterAy, filterCourse, filterBranch, filterSem, filterType, filterDate, filterStatus, onToast]);

  const buildEditableRows = (details: PlannedExaminationApi, version: TimetableVersionApi | null): EditableSessionRow[] => {
    if (version && version.sessions.length > 0) {
      return version.sessions.map((s) => ({
        subjectId: s.subjectId,
        subjectCode: s.subject?.code ?? s.subjectId,
        subjectName: s.subject?.name ?? '',
        examinationDate: s.examinationDate,
        startTime: s.startTime,
        endTime: s.endTime,
        reportingTime: s.reportingTime,
        durationMinutes: s.durationMinutes,
        sessionName: s.sessionName,
        instructions: s.instructions ?? '',
      }));
    }
    if (version) {
      return (details.subjects ?? []).map((es, i) => {
        const baseMs = Date.parse(`${details.examStart}T00:00:00Z`);
        const dt = Number.isFinite(baseMs)
          ? new Date(baseMs + i * 2 * 86400000).toISOString().slice(0, 10)
          : details.examStart;
        const clampedDate = dt <= details.examEnd ? dt : details.examEnd;
        return {
          subjectId: es.subjectId,
          subjectCode: es.subject.code,
          subjectName: es.subject.name,
          examinationDate: clampedDate,
          startTime: '09:30',
          endTime: '12:30',
          reportingTime: '09:00',
          durationMinutes: 180,
          sessionName: 'Morning Session',
          instructions: details.instructions ?? '',
        };
      });
    }
    return [];
  };

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadData]);

  const loadExamWorkspace = useCallback(async (examId: string, preferredVerId?: string) => {
    if (!apiToken || !examId) return;
    try {
      const [details, appSubs] = await Promise.all([
        getExamDetailsApi(examId),
        getExamApplicableSubjectsApi(examId),
      ]);
      setExamDetails(details);
      setApplicableSubs(appSubs);
      const versions = details.timetableVersions ?? [];
      const targetId = preferredVerId && versions.some((v) => v.id === preferredVerId)
        ? preferredVerId
        : versions[0]?.id || '';
      setSelectedVersionId(targetId);
      const targetVer = versions.find((v) => v.id === targetId) ?? versions[0] ?? null;
      setSessionRows(buildEditableRows(details, targetVer));
      setValidationResult(null);
    } catch (err) {
      onToast((err as Error).message);
    }
  }, [apiToken, onToast]);

  useEffect(() => {
    if (!focusedCalendarId || publishedCalendars.length === 0) return;
    const hit = publishedCalendars.find((c) => c.id === focusedCalendarId);
    if (hit) {
      retriedFocusIdRef.current = null;
      const id = window.setTimeout(() => {
        setViewingCalendar(hit);
        setFocusedCalendarId(null);
      }, 0);
      return () => window.clearTimeout(id);
    }
    if (retriedFocusIdRef.current !== focusedCalendarId) {
      retriedFocusIdRef.current = focusedCalendarId;
      void loadData();
    }
  }, [focusedCalendarId, publishedCalendars, setFocusedCalendarId, loadData]);

  useEffect(() => {
    if (!selectedExamId) return;
    const id = window.setTimeout(() => {
      void loadExamWorkspace(selectedExamId);
    }, 0);
    return () => window.clearTimeout(id);
  }, [selectedExamId, loadExamWorkspace]);

  const activeVersion: TimetableVersionApi | null = useMemo(() => {
    const versions = examDetails?.timetableVersions ?? [];
    return versions.find((v) => v.id === selectedVersionId) ?? versions[0] ?? null;
  }, [examDetails, selectedVersionId]);

  if (!apiToken) {
    return (
      <Card title="Backend Session Required" topAccent="amber">
        <EmptyState
          title="Sign in with Examination Controller credentials"
          description="Examination Planning & Subject-Wise Timetable Versioning connect live to the NestJS backend on port 4000. Sign in with your Examination Controller or Admin account."
        />
      </Card>
    );
  }

  const openCreateWizardForEvent = async (eventId: string) => {
    try {
      const full = await getPlanningEventDetailsApi(eventId);
      setActiveEvent(full);
      setWizStep(1);
      setWizName(`${full.branch?.code ?? 'B.Tech'} ${full.semester?.label ?? ''} ${full.title}`);
      setWizCode(`EX-${full.branch?.code ?? 'GEN'}-S${full.semester?.number ?? 'X'}-${String(exams.length + 1).padStart(2, '0')}`);
      setWizType(full.suggestedExamType);
      setWizCategory(full.eventType === 'INTERNAL_ASSESSMENT' ? 'Internal Assessment' : full.eventType === 'PRACTICAL_EXAMINATION' ? 'Practical' : 'Semester-End');
      setWizStart(full.startDate);
      setWizEnd(full.endDate);
      setWizRegStart(full.startDate);
      setWizRegEnd(full.startDate);
      setWizTtDate(full.startDate);
      setWizHtDate(full.startDate);
      const isInternal = full.eventType === 'INTERNAL_ASSESSMENT';
      setWizMaxMarks(isInternal ? 30 : 100);
      setWizPassMarks(isInternal ? 12 : 40);
      setWizInstructions(full.instructions ?? '');
      setWizOverride(false);
      setWizOverrideReason('');
      const subMap: Record<string, { selected: boolean; maxMarks: number; passingMarks: number }> = {};
      full.applicableSubjects.forEach((s) => {
        subMap[s.id] = { selected: true, maxMarks: s.maximumMarks, passingMarks: s.passingMarks };
      });
      setWizSelectedSubjects(subMap);
    } catch (err) {
      onToast((err as Error).message);
    }
  };

  const validateWizardStep1 = (): string | null => {
    if (!activeEvent) return 'No calendar event selected.';
    if (!wizName.trim()) return 'Enter an examination name.';
    if (!wizRegStart || !wizRegEnd) return 'Select registration start and end dates.';
    if (wizRegEnd < wizRegStart) return `Registration end date (${wizRegEnd}) cannot precede start date (${wizRegStart}).`;
    if (!wizStart || !wizEnd) return 'Select examination start and end dates.';
    if (wizEnd < wizStart) return `Examination end date (${wizEnd}) cannot precede start date (${wizStart}).`;
    if (!Number.isFinite(wizMaxMarks) || wizMaxMarks <= 0) return 'Enter a valid positive Max Marks value.';
    if (!Number.isFinite(wizPassMarks) || wizPassMarks < 0 || wizPassMarks > wizMaxMarks) {
      return 'Passing Marks must be between 0 and Max Marks.';
    }
    const outside = wizStart < activeEvent.startDate || wizEnd > activeEvent.endDate;
    if (outside && (!wizOverride || !wizOverrideReason.trim())) {
      return `Dates (${wizStart} to ${wizEnd}) fall outside the calendar period (${activeEvent.startDate} to ${activeEvent.endDate}). Check Exception Override and enter justification.`;
    }
    return null;
  };

  const handleSaveWizardExam = async (submitForTimetable: boolean) => {
    if (!activeEvent || wizSaving) return;
    const step1Err = validateWizardStep1();
    if (step1Err) {
      onToast(step1Err);
      return;
    }
    const courseId = activeEvent.courseId ?? activeEvent.academicCalendar.courseId ?? refs?.courses[0]?.id ?? '';
    const branchId = activeEvent.branchId ?? refs?.branches[0]?.id ?? '';
    const semesterId = activeEvent.semesterId ?? refs?.semesters[0]?.id ?? '';
    if (!courseId || !branchId || !semesterId) {
      onToast('Missing course, branch, or semester reference for this calendar event.');
      return;
    }
    const chosen = Object.entries(wizSelectedSubjects)
      .filter(([, v]) => v.selected)
      .map(([subjectId, v]) => {
        const maxM = Math.max(1, Math.round(Number(v.maxMarks) || wizMaxMarks || 100));
        const passM = Math.max(0, Math.min(maxM, Math.round(Number(v.passingMarks) || 0)));
        return { subjectId, maximumMarks: maxM, passingMarks: passM };
      });
    if (chosen.length === 0) {
      onToast('Select at least one applicable subject.');
      return;
    }
    setWizSaving(true);
    try {
      const created = await createPlannedExamApi({
        academicCalendarEventId: activeEvent.id,
        examinationCode: wizCode.trim() || undefined,
        name: wizName.trim(),
        type: wizType,
        category: wizCategory,
        academicYearId: activeEvent.academicCalendar.academicYearId,
        courseId,
        branchId,
        semesterId,
        regStart: wizRegStart,
        regEnd: wizRegEnd,
        examStart: wizStart,
        examEnd: wizEnd,
        timetablePublishDate: wizTtDate || undefined,
        hallTicketReleaseDate: wizHtDate || undefined,
        instructions: wizInstructions.trim() || undefined,
        defaultMaxMarks: Math.max(1, Math.round(wizMaxMarks)),
        defaultPassingMarks: Math.max(0, Math.round(wizPassMarks)),
        outsideCalendarOverride: wizOverride,
        overrideJustification: wizOverrideReason.trim() || undefined,
        status: 'DRAFT',
        subjects: chosen,
      });
      if (submitForTimetable) {
        await submitExamForTimetableApi(created.id);
      }
      setActiveEvent(null);
      setSelectedExamId(created.id);
      await loadData();
      await loadExamWorkspace(created.id);
      await onExamChanged?.(created.id);
      onToast(
        submitForTimetable
          ? `Created "${created.name}" & initialized Timetable v1 Draft.`
          : `Saved draft examination "${created.name}".`,
      );
      if (submitForTimetable && onSwitchMode) {
        onSwitchMode('timetable');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save examination.');
    } finally {
      setWizSaving(false);
    }
  };

  const outsideWizWindow = Boolean(activeEvent && (wizStart < activeEvent.startDate || wizEnd > activeEvent.endDate));
  const versionEditable =
    activeVersion &&
    (activeVersion.status === 'DRAFT' || activeVersion.status === 'REJECTED' || activeVersion.status === 'REVISION_REQUIRED');

  if (viewingCalendar) {
    return (
      <PublishedCalendarDetailView
        calendar={viewingCalendar}
        onBack={() => setViewingCalendar(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <SectionHeader
          title={mode === 'planning' ? 'Examination Planning (Approved Academic Calendars)' : 'Subject-Wise Timetable Management & Versioning'}
          description={
            mode === 'planning'
              ? 'Plan examinations strictly from published Academic Calendar windows with live curriculum & enrolment subject mapping.'
              : 'Configure subject-wise examination dates, reporting times, clash validation, Admin approval, and controlled revisions.'
          }
        />
      </div>

      {mode === 'planning' && (
        <div className="space-y-6">
          {/* Published Official Academic Calendars Banner & Foundation Reference */}
          <Card
            title="Published Academic Calendars (Foundation Reference)"
            subtitle="Official calendars released by Admin. Open to verify academic dates, holidays, and approved examination windows before planning exams."
            topAccent="cyan"
          >
            {publishedCalendars.length === 0 ? (
              <p className="text-xs text-slate-500">No published Academic Calendars yet. Wait for Admin to publish the institutional Academic Calendar.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {publishedCalendars.map((cal) => (
                  <div
                    key={cal.id}
                    className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">{cal.name}</span>
                        <Badge tone="green">PUBLISHED v{cal.revisionNumber}</Badge>
                      </div>
                      <p className="mt-0.5 text-slate-600">
                        {cal.academicYear?.label ?? ''} · {cal.startDate} → {cal.endDate} · {cal.events.length} event(s)
                      </p>
                      {cal.publishedAt && (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Released {cal.publishedAt.slice(0, 10)} by {cal.publishedBy}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setViewingCalendar(cal)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0052CC]"
                    >
                      <Printer className="h-3.5 w-3.5" /> Open &amp; Print Calendar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <StatCard
              tag="Calendar Periods"
              label="Approved Exam Periods"
              value={events.length}
              subtext="From published Academic Calendars"
              accent="blue"
              icon={<CalendarIcon className="h-5 w-5" />}
            />
            <StatCard
              tag="Action Needed"
              label="Planning Required"
              value={events.filter((e) => e.planningStatus === 'PLANNING_REQUIRED').length}
              subtext="Exam period without created exam"
              accent="amber"
              icon={<Clock className="h-5 w-5" />}
            />
            <StatCard
              tag="Live"
              label="Published Timetables"
              value={events.filter((e) => e.planningStatus === 'PUBLISHED').length}
              subtext="Visible to Students & Faculty"
              accent="green"
              icon={<ShieldCheck className="h-5 w-5" />}
            />
            <StatCard
              tag="Revisions"
              label="Revision Required"
              value={events.filter((e) => e.planningStatus === 'REVISION_REQUIRED').length}
              subtext="Rejected or Calendar updated"
              accent="rose"
              icon={<AlertTriangle className="h-5 w-5" />}
            />
          </div>

          <Card title="Filter Approved Academic Calendar Exam Periods" topAccent="cyan">
            <div className="grid grid-cols-1 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
              <Select aria-label="Academic Year Filter" value={filterAy} onChange={(e) => setFilterAy(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">All Years</option>
                {(refs?.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
              </Select>
              <Select aria-label="Course Filter" value={filterCourse} onChange={(e) => setFilterCourse(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">All Courses</option>
                {(refs?.courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
              </Select>
              <Select aria-label="Branch Filter" value={filterBranch} onChange={(e) => setFilterBranch(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">All Branches</option>
                {(refs?.branches ?? []).map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
              </Select>
              <Select aria-label="Semester Filter" value={filterSem} onChange={(e) => setFilterSem(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">All Semesters</option>
                {(refs?.semesters ?? []).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </Select>
              <Select aria-label="Exam Type Filter" value={filterType} onChange={(e) => setFilterType(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">All Types</option>
                <option value="REGULAR">Regular</option>
                <option value="INTERNAL">Internal</option>
                <option value="SUPPLEMENTARY">Supplementary</option>
              </Select>
              <input type="date" aria-label="Filter by Date" value={filterDate} onChange={(e) => setFilterDate(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2" />
              <Select aria-label="Planning Status Filter" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">All Statuses</option>
                <option value="UPCOMING">Upcoming</option>
                <option value="PLANNING_REQUIRED">Planning Required</option>
                <option value="EXAMINATION_CREATED">Examination Created</option>
                <option value="TIMETABLE_UNDER_PREPARATION">Timetable Under Prep</option>
                <option value="AWAITING_APPROVAL">Awaiting Approval</option>
                <option value="PUBLISHED">Published</option>
                <option value="REVISION_REQUIRED">Revision Required</option>
              </Select>
            </div>
          </Card>

          <Card title="Approved Examination Windows & Planning Status" topAccent="blue">
            {events.length === 0 ? (
              <EmptyState title="No published exam periods found" description="Admin must publish an Academic Calendar with examination period events before planning." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Calendar Event</th>
                    <th className="px-3 py-2.5">Academic Scope</th>
                    <th className="px-3 py-2.5">Approved Window</th>
                    <th className="px-3 py-2.5">Linked Examinations</th>
                    <th className="px-3 py-2.5">Planning Status</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-slate-900">{ev.title}</p>
                        <p className="text-[11px] text-slate-500">{ev.academicCalendar.name} · {ev.eventType.replace(/_/g, ' ')}</p>
                        {ev.description && <p className="text-[11px] text-slate-500 mt-0.5">{ev.description}</p>}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {ev.academicCalendar.academicYear?.label ?? ''} · {ev.branch?.code ?? 'All'} · {ev.semester?.label ?? 'All'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px]">{ev.startDate} → {ev.endDate}</td>
                      <td className="px-3 py-2.5">
                        {ev.examinations.length === 0 ? (
                          <span className="text-slate-400">None created</span>
                        ) : (
                          <div className="space-y-1">
                            {ev.examinations.map((ex) => (
                              <div key={ex.id} className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedExamId(ex.id);
                                    onSwitchMode?.('timetable');
                                  }}
                                  className="text-[#0061F2] font-semibold hover:underline text-left"
                                >
                                  {ex.name}
                                </button>
                                {ex.calendarRevisionFlagged && (
                                  <Badge tone="red">Calendar Flag</Badge>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5"><Badge tone={badgeTone(ev.planningStatus)}>{ev.planningStatus.replace(/_/g, ' ')}</Badge></td>
                      <td className="px-3 py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => void openCreateWizardForEvent(ev.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0052CC]"
                        >
                          <Plus className="h-3 w-3" /> Create Examination
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card title="Full Academic Calendar Reference (Holidays & Milestones)" topAccent="cyan">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {allCalendarEvents.map((ce) => (
                <div key={ce.id} className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">{ce.title}</span>
                    <Badge tone={ce.eventType === 'HOLIDAY' ? 'red' : 'blue'}>{ce.eventType.replace(/_/g, ' ')}</Badge>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-600">{ce.startDate} → {ce.endDate}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {mode === 'timetable' && (
        <div className="space-y-6">
          <Card title="Select Planned Examination" topAccent="blue">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                aria-label="Planned Examination"
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full sm:w-auto sm:flex-1 sm:min-w-64 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name} ({ex.type} · {ex.branch?.code ?? ''} · {ex.semester?.label ?? ''}) — {ex.status}
                  </option>
                ))}
              </Select>
              {examDetails && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditExamStart(examDetails.examStart);
                      setEditExamEnd(examDetails.examEnd);
                      setEditExamOverride(examDetails.outsideCalendarOverride);
                      setEditExamOverrideReason(examDetails.overrideJustification ?? '');
                      setEditExamModal(true);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Edit Window / Dates
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuditModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <History className="h-3.5 w-3.5" /> Audit History ({examDetails.auditLogs?.length ?? 0})
                  </button>
                  {examDetails.status === 'DRAFT' && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteDraftExamApi(examDetails.id);
                          onToast(`Deleted draft examination "${examDetails.name}".`);
                          setExamDetails(null);
                          await loadData();
                        } catch (err) {
                          onToast((err as Error).message);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete Draft
                    </button>
                  )}
                </>
              )}
            </div>
            {examDetails?.outsideCalendarOverride && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
                <p>
                  <strong>Calendar Window Exception Override Recorded:</strong>{' '}
                  {examDetails.overrideJustification || 'Authorized override'}
                </p>
                {(examDetails.overrideAuthorizedBy || examDetails.overrideAuthorizedAt) && (
                  <p className="mt-0.5 text-[11px] text-amber-800">
                    Authorized by {examDetails.overrideAuthorizedBy ?? 'Authorized Officer'}
                    {examDetails.overrideAuthorizedAt ? ` at ${examDetails.overrideAuthorizedAt.slice(0, 16).replace('T', ' ')}` : ''}
                  </p>
                )}
              </div>
            )}
            {examDetails?.calendarRevisionFlagged && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>Calendar Revision Flag:</strong> {examDetails.calendarRevisionNote}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await updatePlannedExamApi(examDetails.id, { clearRevisionFlag: true });
                      await loadExamWorkspace(examDetails.id);
                      onToast('Cleared calendar revision review flag.');
                    } catch (err) {
                      onToast((err as Error).message);
                    }
                  }}
                  className="rounded bg-rose-700 px-3 py-1 text-[11px] font-semibold text-white hover:bg-rose-800"
                >
                  Mark Reviewed
                </button>
              </div>
            )}
          </Card>

          {examDetails && (
            <>
              <Card
                title={`Examination Subjects (${examDetails.subjects?.length ?? 0} selected)`}
                subtitle="Curriculum and active student subject enrolments determine applicable subjects and counts."
                topAccent="cyan"
              >
                <div className="flex flex-wrap gap-2 mb-3">
                  {applicableSubs.map((s) => (
                    <div key={s.id} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                      <span className="font-semibold text-slate-900">{s.code} — {s.name}</span>
                      <span className="text-[11px] text-slate-500">({s.subjectType} · {s.applicableStudentCount} stu)</span>
                      {s.alreadySelected ? (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await removeExamSubjectApi(examDetails.id, s.id);
                              await loadExamWorkspace(examDetails.id);
                              onToast(`Removed ${s.code} from examination.`);
                            } catch (err) {
                              onToast((err as Error).message);
                            }
                          }}
                          className="text-rose-600 font-semibold hover:underline"
                        >
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await addExamSubjectsApi(examDetails.id, [{ subjectId: s.id, maximumMarks: s.maximumMarks, passingMarks: s.passingMarks }]);
                              await loadExamWorkspace(examDetails.id);
                              onToast(`Added ${s.code} to examination.`);
                            } catch (err) {
                              onToast((err as Error).message);
                            }
                          }}
                          className="text-[#0061F2] font-semibold hover:underline"
                        >
                          + Add
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </Card>

              <Card
                title="Timetable Versions & Controlled Revision Workflow"
                subtitle={`Calendar Event Bounds: ${examDetails.calendarEvent ? `${examDetails.calendarEvent.startDate} → ${examDetails.calendarEvent.endDate}` : `${examDetails.examStart} → ${examDetails.examEnd}`}`}
                topAccent="amber"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex flex-wrap gap-2">
                    {(examDetails.timetableVersions ?? []).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setSelectedVersionId(v.id);
                          setSessionRows(buildEditableRows(examDetails, v));
                          setValidationResult(null);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                          activeVersion?.id === v.id
                            ? 'border-[#0061F2] bg-blue-50 text-[#0052CC]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        v{v.versionNumber}
                        <Badge tone={badgeTone(v.status)}>{v.status}</Badge>
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(!examDetails.timetableVersions || examDetails.timetableVersions.length === 0) && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const ver = await createTimetableVersionApi(examDetails.id, {});
                            await loadExamWorkspace(examDetails.id, ver.id);
                            onToast(`Created Timetable Draft v${ver.versionNumber}.`);
                          } catch (err) {
                            onToast((err as Error).message);
                          }
                        }}
                        className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                      >
                        + Create Timetable v1 Draft
                      </button>
                    )}
                    {activeVersion?.status === 'PUBLISHED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevisionReason('');
                          setReviseModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                      >
                        Revise Published Timetable
                      </button>
                    )}
                  </div>
                </div>

                {activeVersion && (
                  <div className="space-y-4">
                    {activeVersion.rejectedReason && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
                        <strong>Approver Feedback ({activeVersion.status}):</strong> {activeVersion.rejectedReason}
                      </div>
                    )}
                    {activeVersion.revisionReason && (
                      <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
                        <strong>Revision Reason (v{activeVersion.versionNumber}):</strong> {activeVersion.revisionReason}
                      </div>
                    )}

                    <TableWrap>
                      <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                        <tr>
                          <th className="px-2.5 py-2">Subject</th>
                          <th className="px-2.5 py-2">Exam Date</th>
                          {versionEditable && configuredShifts.length > 0 && <th className="px-2.5 py-2">Shift Preset</th>}
                          <th className="px-2.5 py-2">Start</th>
                          <th className="px-2.5 py-2">End</th>
                          <th className="px-2.5 py-2">Reporting</th>
                          <th className="px-2.5 py-2">Duration (m)</th>
                          <th className="px-2.5 py-2">Session</th>
                          <th className="px-2.5 py-2">Instructions</th>
                          {versionEditable && <th className="px-2.5 py-2 text-right">Remove</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {sessionRows.map((row, idx) => (
                          <tr key={row.subjectId}>
                            <td className="px-2.5 py-2 font-semibold text-slate-900">{row.subjectCode} — {row.subjectName}</td>
                            <td className="px-2.5 py-2">
                              <input
                                type="date"
                                disabled={!versionEditable}
                                value={row.examinationDate}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setSessionRows((p) => p.map((r, i) => (i === idx ? { ...r, examinationDate: v } : r)));
                                }}
                                className="rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                              />
                            </td>
                            {versionEditable && configuredShifts.length > 0 && (
                              <td className="px-2.5 py-2">
                                <Select
                                  aria-label={`Shift Preset for ${row.subjectCode}`}
                                  value=""
                                  onChange={(e) => {
                                    const shift = configuredShifts.find((s) => s.id === e.target.value);
                                    if (!shift) return;
                                    setSessionRows((p) =>
                                      p.map((r, i) =>
                                        i === idx
                                          ? {
                                              ...r,
                                              startTime: shift.startTime,
                                              endTime: shift.endTime,
                                              reportingTime: shift.reportingTime,
                                              durationMinutes: shift.durationMinutes,
                                              sessionName: shift.label,
                                            }
                                          : r,
                                      ),
                                    );
                                  }}
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                >
                                  <option value="">Apply shift...</option>
                                  {configuredShifts.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.shiftCode} · {s.label}
                                    </option>
                                  ))}
                                </Select>
                              </td>
                            )}
                            <td className="px-2.5 py-2">
                              <input
                                type="time"
                                disabled={!versionEditable}
                                value={row.startTime}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setSessionRows((p) => p.map((r, i) => (i === idx ? { ...r, startTime: v } : r)));
                                }}
                                className="rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="time"
                                disabled={!versionEditable}
                                value={row.endTime}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setSessionRows((p) => p.map((r, i) => (i === idx ? { ...r, endTime: v } : r)));
                                }}
                                className="rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="time"
                                disabled={!versionEditable}
                                value={row.reportingTime}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setSessionRows((p) => p.map((r, i) => (i === idx ? { ...r, reportingTime: v } : r)));
                                }}
                                className="rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                type="number"
                                min={15}
                                max={480}
                                disabled={!versionEditable}
                                value={row.durationMinutes}
                                onChange={(e) => {
                                  const v = Number(e.target.value) || 0;
                                  setSessionRows((p) => p.map((r, i) => (i === idx ? { ...r, durationMinutes: v } : r)));
                                }}
                                className="w-16 rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                disabled={!versionEditable}
                                value={row.sessionName}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setSessionRows((p) => p.map((r, i) => (i === idx ? { ...r, sessionName: v } : r)));
                                }}
                                className="w-32 rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                              />
                            </td>
                            <td className="px-2.5 py-2">
                              <input
                                disabled={!versionEditable}
                                value={row.instructions}
                                placeholder="Instructions..."
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setSessionRows((p) => p.map((r, i) => (i === idx ? { ...r, instructions: v } : r)));
                                }}
                                className="w-36 rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                              />
                            </td>
                            {versionEditable && (
                              <td className="px-2.5 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => setSessionRows((p) => p.filter((_, i) => i !== idx))}
                                  className="text-rose-600 font-semibold hover:underline"
                                >
                                  Remove
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </TableWrap>

                    {versionEditable && (
                      <div className="flex flex-wrap items-center gap-2.5 pt-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const bad = sessionRows.find((r) => !r.startTime || !r.endTime || r.endTime <= r.startTime || r.durationMinutes < 15);
                            if (bad) {
                              onToast(`Invalid session timing for ${bad.subjectCode}: end time must exceed start time and duration >= 15 mins.`);
                              return;
                            }
                            const seenSubjects = new Set<string>();
                            const duplicateRow = sessionRows.find((r) => {
                              if (seenSubjects.has(r.subjectId)) return true;
                              seenSubjects.add(r.subjectId);
                              return false;
                            });
                            if (duplicateRow) {
                              onToast(`Duplicate session for ${duplicateRow.subjectCode}: only one session per subject is allowed in a timetable version. Remove the duplicate row.`);
                              return;
                            }
                            try {
                              await saveTimetableSessionsApi(
                                activeVersion.id,
                                sessionRows.map((r) => ({
                                  subjectId: r.subjectId,
                                  examinationDate: r.examinationDate,
                                  startTime: r.startTime,
                                  endTime: r.endTime,
                                  reportingTime: r.reportingTime,
                                  durationMinutes: r.durationMinutes,
                                  sessionName: r.sessionName,
                                  instructions: r.instructions || undefined,
                                })),
                              );
                              await loadExamWorkspace(examDetails.id);
                              onToast(`Saved Draft v${activeVersion.versionNumber} sessions.`);
                            } catch (err) {
                              onToast((err as Error).message);
                            }
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Save Timetable Draft
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const bad = sessionRows.find((r) => !r.startTime || !r.endTime || r.endTime <= r.startTime || r.durationMinutes < 15);
                            if (bad) {
                              onToast(`Invalid session timing for ${bad.subjectCode}: end time must exceed start time and duration >= 15 mins.`);
                              return;
                            }
                            const seenSubjects = new Set<string>();
                            const duplicateRow = sessionRows.find((r) => {
                              if (seenSubjects.has(r.subjectId)) return true;
                              seenSubjects.add(r.subjectId);
                              return false;
                            });
                            if (duplicateRow) {
                              onToast(`Duplicate session for ${duplicateRow.subjectCode}: only one session per subject is allowed in a timetable version. Remove the duplicate row.`);
                              return;
                            }
                            try {
                              await saveTimetableSessionsApi(
                                activeVersion.id,
                                sessionRows.map((r) => ({
                                  subjectId: r.subjectId,
                                  examinationDate: r.examinationDate,
                                  startTime: r.startTime,
                                  endTime: r.endTime,
                                  reportingTime: r.reportingTime,
                                  durationMinutes: r.durationMinutes,
                                  sessionName: r.sessionName,
                                  instructions: r.instructions || undefined,
                                })),
                              );
                              const val = await validateTimetableVersionApi(activeVersion.id);
                              setValidationResult(val);
                              onToast(val.valid ? `Validation passed (${val.checkedStudents} enrolled students checked).` : `${val.errors.length} conflict(s) detected.`);
                            } catch (err) {
                              onToast((err as Error).message);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" /> Save & Validate Timetable
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const bad = sessionRows.find((r) => !r.startTime || !r.endTime || r.endTime <= r.startTime || r.durationMinutes < 15);
                            if (bad) {
                              onToast(`Invalid session timing for ${bad.subjectCode}: end time must exceed start time and duration >= 15 mins.`);
                              return;
                            }
                            const seenSubjects = new Set<string>();
                            const duplicateRow = sessionRows.find((r) => {
                              if (seenSubjects.has(r.subjectId)) return true;
                              seenSubjects.add(r.subjectId);
                              return false;
                            });
                            if (duplicateRow) {
                              onToast(`Duplicate session for ${duplicateRow.subjectCode}: only one session per subject is allowed in a timetable version. Remove the duplicate row.`);
                              return;
                            }
                            try {
                              await saveTimetableSessionsApi(
                                activeVersion.id,
                                sessionRows.map((r) => ({
                                  subjectId: r.subjectId,
                                  examinationDate: r.examinationDate,
                                  startTime: r.startTime,
                                  endTime: r.endTime,
                                  reportingTime: r.reportingTime,
                                  durationMinutes: r.durationMinutes,
                                  sessionName: r.sessionName,
                                  instructions: r.instructions || undefined,
                                })),
                              );
                              await submitTimetableVersionApi(activeVersion.id);
                              await loadExamWorkspace(examDetails.id);
                              await loadData();
                              onToast(`Submitted Timetable v${activeVersion.versionNumber} for Admin Approval.`);
                            } catch (err) {
                              const payload = (err as { payload?: { message?: { validation?: TimetableValidationApi } } })?.payload;
                              if (payload?.message?.validation) setValidationResult(payload.message.validation);
                              onToast((err as Error).message);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
                        >
                          <Send className="h-3.5 w-3.5" /> Submit for Approval
                        </button>
                      </div>
                    )}

                    {activeVersion.status === 'APPROVED' && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <span className="font-semibold text-emerald-900">
                          Approved by {activeVersion.approvedByName ?? 'Admin'}. Ready to publish official schedule to Faculty & Students.
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await publishTimetableVersionApi(activeVersion.id);
                              await loadExamWorkspace(examDetails.id);
                              await loadData();
                              onToast(`Published Timetable v${activeVersion.versionNumber}! Students & Faculty notified.`);
                            } catch (err) {
                              onToast((err as Error).message);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Publish Approved Timetable
                        </button>
                      </div>
                    )}

                    {validationResult && (
                      <div
                        className={`rounded-lg border p-3 text-xs ${
                          validationResult.valid
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                            : 'border-rose-200 bg-rose-50 text-rose-900'
                        }`}
                      >
                        <p className="font-bold">
                          {validationResult.valid
                            ? `Validation Passed (${validationResult.sessionCount} sessions · ${validationResult.checkedStudents} students checked · window ${validationResult.windowStart} to ${validationResult.windowEnd})`
                            : `Validation Failed (${validationResult.errors.length} error(s))`}
                        </p>
                        {!validationResult.valid && (
                          <ul className="mt-2 list-disc pl-5 space-y-1">
                            {validationResult.errors.map((er, i) => (
                              <li key={i}>{er.reason}</li>
                            ))}
                          </ul>
                        )}
                        {(validationResult.capacityWarnings?.length ?? 0) > 0 && (
                          <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-amber-900">
                            <p className="font-semibold">Room Capacity Warnings:</p>
                            <ul className="list-disc pl-5 mt-1">
                              {validationResult.capacityWarnings!.map((w, i) => (
                                <li key={i}>
                                  {w.date} {w.shift}: {w.requiredCandidates} candidate(s) exceed total room capacity ({w.usableCapacity})
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* Create Examination Wizard Modal */}
      <Modal
        open={!!activeEvent}
        onClose={() => setActiveEvent(null)}
        title={`Create Examination from Calendar — ${activeEvent?.title ?? ''}`}
        maxWidth="max-w-3xl"
      >
        {activeEvent && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-blue-900">
              <span>
                Approved Calendar Period: <strong>{activeEvent.startDate} → {activeEvent.endDate}</strong> ({activeEvent.branch?.code ?? 'All'} · {activeEvent.semester?.label ?? 'All'})
              </span>
              <span className="font-bold">Step {wizStep} of 2</span>
            </div>

            {wizStep === 1 && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-600 mb-1">Examination Name</label>
                    <input value={wizName} onChange={(e) => setWizName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Exam Code</label>
                    <input value={wizCode} onChange={(e) => setWizCode(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Exam Type</label>
                    <Select value={wizType} onChange={(e) => setWizType(e.target.value as typeof wizType)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="REGULAR">Regular</option>
                      <option value="INTERNAL">Internal</option>
                      <option value="SUPPLEMENTARY">Supplementary</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Category</label>
                    <input value={wizCategory} onChange={(e) => setWizCategory(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Max Marks</label>
                    <input type="number" value={wizMaxMarks} onChange={(e) => setWizMaxMarks(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Passing Marks</label>
                    <input type="number" value={wizPassMarks} onChange={(e) => setWizPassMarks(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Reg Start</label>
                    <input type="date" value={wizRegStart} onChange={(e) => setWizRegStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Reg End</label>
                    <input type="date" value={wizRegEnd} onChange={(e) => setWizRegEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Exam Start</label>
                    <input type="date" value={wizStart} onChange={(e) => setWizStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Exam End</label>
                    <input type="date" value={wizEnd} onChange={(e) => setWizEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Proposed Timetable Date</label>
                    <input type="date" value={wizTtDate} onChange={(e) => setWizTtDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Hall Ticket Release Date</label>
                    <input type="date" value={wizHtDate} onChange={(e) => setWizHtDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Instructions</label>
                  <textarea rows={2} value={wizInstructions} onChange={(e) => setWizInstructions(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>

                {outsideWizWindow && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-amber-900">
                    <p className="font-semibold">
                      Warning: Selected dates ({wizStart} → {wizEnd}) extend outside the approved Academic Calendar window ({activeEvent.startDate} → {activeEvent.endDate}).
                    </p>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={wizOverride} onChange={(e) => setWizOverride(e.target.checked)} />
                      Authorize Calendar Window Exception Override
                    </label>
                    {wizOverride && (
                      <input
                        value={wizOverrideReason}
                        onChange={(e) => setWizOverrideReason(e.target.value)}
                        placeholder="Mandatory exception approval justification..."
                        className="w-full rounded border border-amber-300 bg-white px-2.5 py-1.5"
                      />
                    )}
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const err = validateWizardStep1();
                      if (err) {
                        onToast(err);
                        return;
                      }
                      setWizStep(2);
                    }}
                    className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]"
                  >
                    Next: Select Applicable Subjects →
                  </button>
                </div>
              </div>
            )}

            {wizStep === 2 && (
              <div className="space-y-3">
                <p className="text-slate-600">
                  Subjects below are fetched from the curriculum & live student enrolments for this Course, Branch & Semester.
                </p>
                <TableWrap>
                  <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Select</th>
                      <th className="px-3 py-2">Subject</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2 text-right">Students</th>
                      <th className="px-3 py-2 text-right">Max Marks</th>
                      <th className="px-3 py-2 text-right">Pass Marks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeEvent.applicableSubjects.map((s) => {
                      const entry = wizSelectedSubjects[s.id] ?? { selected: false, maxMarks: s.maximumMarks, passingMarks: s.passingMarks };
                      return (
                        <tr key={s.id}>
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={entry.selected}
                              onChange={() =>
                                setWizSelectedSubjects((p) => ({
                                  ...p,
                                  [s.id]: { ...entry, selected: !entry.selected },
                                }))
                              }
                            />
                          </td>
                          <td className="px-3 py-2 font-semibold">{s.code} — {s.name}</td>
                          <td className="px-3 py-2"><Badge tone={s.isElective ? 'amber' : 'blue'}>{s.subjectType}</Badge></td>
                          <td className="px-3 py-2 text-right">{s.applicableStudentCount}</td>
                          <td className="px-3 py-2 text-right">
                            <input
                              type="number"
                              value={entry.maxMarks}
                              onChange={(e) =>
                                setWizSelectedSubjects((p) => ({
                                  ...p,
                                  [s.id]: { ...entry, maxMarks: Number(e.target.value) },
                                }))
                              }
                              className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right"
                            />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <input
                              type="number"
                              value={entry.passingMarks}
                              onChange={(e) =>
                                setWizSelectedSubjects((p) => ({
                                  ...p,
                                  [s.id]: { ...entry, passingMarks: Number(e.target.value) },
                                }))
                              }
                              className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>
                <div className="flex flex-wrap justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setWizStep(1)}
                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ← Back
                  </button>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={wizSaving}
                      onClick={() => void handleSaveWizardExam(false)}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {wizSaving ? 'Saving...' : 'Save as Draft'}
                    </button>
                    <button
                      type="button"
                      disabled={wizSaving}
                      onClick={() => void handleSaveWizardExam(true)}
                      className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
                    >
                      {wizSaving ? 'Saving...' : 'Save & Prepare Timetable'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Revise Published Timetable Modal */}
      <Modal open={reviseModalOpen} onClose={() => setReviseModalOpen(false)} title="Revise Published Timetable">
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">
            Creating a new revision preserves the currently published schedule in version history and requires Admin re-approval before publication.
          </p>
          <textarea
            rows={3}
            value={revisionReason}
            onChange={(e) => setRevisionReason(e.target.value)}
            placeholder="Mandatory revision reason (e.g. Rescheduled CS301 due to institutional event)..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <button
            type="button"
            onClick={async () => {
              if (!examDetails || !activeVersion || !revisionReason.trim()) {
                onToast('Enter a revision reason.');
                return;
              }
              try {
                const ver = await createTimetableVersionApi(examDetails.id, {
                  revisionReason: revisionReason.trim(),
                  copyFromVersionId: activeVersion.id,
                });
                setReviseModalOpen(false);
                await loadExamWorkspace(examDetails.id, ver.id);
                onToast(`Created Timetable Revision Draft v${ver.versionNumber}. Edit dates & submit for approval.`);
              } catch (err) {
                onToast((err as Error).message);
              }
            }}
            className="rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700"
          >
            Create Revision Draft
          </button>
        </div>
      </Modal>

      {/* Edit Exam Dates Modal */}
      <Modal open={editExamModal} onClose={() => setEditExamModal(false)} title="Update Examination Dates">
        {examDetails && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await updatePlannedExamApi(examDetails.id, {
                  examStart: editExamStart,
                  examEnd: editExamEnd,
                  outsideCalendarOverride: editExamOverride,
                  overrideJustification: editExamOverrideReason.trim() || undefined,
                });
                setEditExamModal(false);
                await loadExamWorkspace(examDetails.id);
                await loadData();
                onToast('Updated examination dates.');
              } catch (err) {
                onToast((err as Error).message);
              }
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Exam Start</label>
                <input type="date" value={editExamStart} onChange={(e) => setEditExamStart(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Exam End</label>
                <input type="date" value={editExamEnd} onChange={(e) => setEditExamEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={editExamOverride} onChange={(e) => setEditExamOverride(e.target.checked)} />
              Outside Calendar Window Exception Override
            </label>
            {editExamOverride && (
              <input value={editExamOverrideReason} onChange={(e) => setEditExamOverrideReason(e.target.value)} placeholder="Exception justification..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            )}
            <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">Update Dates</button>
          </form>
        )}
      </Modal>

      {/* Exam Audit History Modal */}
      <Modal open={auditModalOpen} onClose={() => setAuditModalOpen(false)} title="Examination & Timetable Audit History" maxWidth="max-w-2xl">
        <div className="space-y-2 text-xs">
          {(examDetails?.auditLogs ?? []).map((log) => (
            <div key={log.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-wrap justify-between gap-1 font-semibold text-slate-900">
                <span>{log.action}</span>
                <span className="text-[11px] font-normal text-slate-500">{log.performedAt.slice(0, 16).replace('T', ' ')}</span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">By {log.performedByName}</p>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
