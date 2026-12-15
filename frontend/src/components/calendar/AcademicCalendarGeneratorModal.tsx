'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calendar as CalendarIcon, CheckCircle2, Eye, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Badge, Modal, Select } from '@/components/ui/SharedUI';
import {
  AcademicCalendarApi,
  CalendarValidationIssueApi,
  GenerateCalendarPayloadApi,
  GeneratePreviewResponseApi,
  MasterRefsPayload,
  NamedPeriodPayloadApi,
  SemesterGenerationConfigApi,
  generateCalendarApi,
  previewGenerateCalendarApi,
  regenerateCalendarApi,
} from '@/lib/apiClient';

interface SemesterRowDraft {
  semesterNumber: number;
  enabled: boolean;
  semesterId?: string;
  courseId: string;
  departmentId: string;
  batchId: string;
  regulationName: string;
  semesterCommencementDate: string;
  classCommencementDate: string;
  mid1StartDate: string;
  mid1DurationDays: string;
  mid2StartDate: string;
  mid2DurationDays: string;
  practicalStartDate: string;
  practicalDurationDays: string;
  semExamStartDate: string;
  semExamDurationDays: string;
  semesterEndDate: string;
  resultPublicationDate: string;
  academicBreakStartDate: string;
  academicBreakDurationDays: string;
  vacationStartDate: string;
  vacationDurationDays: string;
  reopeningDate: string;
}

function buildInitialSemesterRows(
  refs: MasterRefsPayload,
  ayId: string,
  existing?: AcademicCalendarApi | null,
): SemesterRowDraft[] {
  const ay = refs.academicYears.find((y) => y.id === ayId);
  const tpl = (existing?.templateConfig ?? ay?.calendarTemplate ?? {}) as Record<string, unknown>;
  const existingSemConfigs = Array.isArray((tpl as { semesters?: unknown[] }).semesters)
    ? ((tpl as { semesters: Array<Partial<SemesterGenerationConfigApi>> }).semesters)
    : [];
  const mappedSems = Array.isArray((ay?.semesterMapping as { semesters?: number[] } | null)?.semesters)
    ? ((ay!.semesterMapping as { semesters: number[] }).semesters)
    : refs.semesters.filter((s) => s.number >= 1 && s.number <= 8).map((s) => s.number);

  const defaultCourse = existing?.courseId ?? ay?.applicableCourseIds?.[0] ?? refs.courses[0]?.id ?? '';
  const defaultDept = existing?.applicableDepartmentIds?.[0] ?? ay?.applicableDepartmentIds?.[0] ?? refs.departments?.[0]?.id ?? '';
  const defaultReg = existing?.applicableRegulations?.[0] ?? ay?.applicableRegulations?.[0] ?? refs.regulations[0]?.code ?? '';

  const numbers = Array.from(new Set(mappedSems.length > 0 ? mappedSems : [1, 2, 3, 4, 5, 6, 7, 8])).sort((a, b) => a - b);

  return numbers.map((num) => {
    const semObj = refs.semesters.find((s) => s.number === num);
    const saved = existingSemConfigs.find((x) => x.semesterNumber === num);
    const findEv = (slot?: string, evType?: string) =>
      existing?.events?.find(
        (ev) =>
          (ev.semester?.number === num ||
            (ev.yearNumber && ev.semesterInYear && (ev.yearNumber - 1) * 2 + ev.semesterInYear === num)) &&
          ((slot && ev.scheduleSlot === slot) || (evType && ev.eventType === evType)),
      );

    const diffDays = (a?: string, b?: string) => {
      if (!a || !b) return '';
      const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
      if (Number.isNaN(ms) || ms < 0) return '';
      return String(Math.round(ms / 86400000) + 1);
    };

    const m1Ev = findEv('MID_1');
    const m2Ev = findEv('MID_2');
    const pracEv = findEv('PRACTICAL', 'PRACTICAL_EXAMINATION');
    const semEv = findEv('SEMESTER_EXAM', 'SEMESTER_END_EXAMINATION');

    return {
      semesterNumber: num,
      enabled: saved ? true : existing ? Boolean(m1Ev || m2Ev || semEv) : num <= 2,
      semesterId: semObj?.id,
      courseId: saved?.courseId ?? defaultCourse,
      departmentId: saved?.departmentId ?? defaultDept,
      batchId: saved?.batchId ?? '',
      regulationName: saved?.regulationName ?? defaultReg,
      semesterCommencementDate: saved?.semesterCommencementDate ?? findEv(undefined, 'SEMESTER_START')?.startDate ?? '',
      classCommencementDate: saved?.classCommencementDate ?? findEv(undefined, 'CLASS_COMMENCEMENT')?.startDate ?? '',
      mid1StartDate: saved?.mid1StartDate ?? m1Ev?.startDate ?? '',
      mid1DurationDays: saved?.mid1DurationDays ? String(saved.mid1DurationDays) : diffDays(m1Ev?.startDate, m1Ev?.endDate) || (tpl.mid1DurationDays ? String(tpl.mid1DurationDays) : ''),
      mid2StartDate: saved?.mid2StartDate ?? m2Ev?.startDate ?? '',
      mid2DurationDays: saved?.mid2DurationDays ? String(saved.mid2DurationDays) : diffDays(m2Ev?.startDate, m2Ev?.endDate) || (tpl.mid2DurationDays ? String(tpl.mid2DurationDays) : ''),
      practicalStartDate: saved?.practicalStartDate ?? pracEv?.startDate ?? '',
      practicalDurationDays: saved?.practicalDurationDays ? String(saved.practicalDurationDays) : diffDays(pracEv?.startDate, pracEv?.endDate) || (tpl.practicalDurationDays ? String(tpl.practicalDurationDays) : ''),
      semExamStartDate: saved?.semExamStartDate ?? semEv?.startDate ?? '',
      semExamDurationDays: saved?.semExamDurationDays ? String(saved.semExamDurationDays) : diffDays(semEv?.startDate, semEv?.endDate) || (tpl.semExamDurationDays ? String(tpl.semExamDurationDays) : ''),
      semesterEndDate: saved?.semesterEndDate ?? findEv(undefined, 'SEMESTER_END')?.startDate ?? '',
      resultPublicationDate: saved?.resultPublicationDate ?? findEv(undefined, 'RESULT_PUBLICATION')?.startDate ?? '',
      academicBreakStartDate: saved?.academicBreakStartDate ?? findEv(undefined, 'ACADEMIC_BREAK')?.startDate ?? '',
      academicBreakDurationDays: saved?.academicBreakDurationDays ? String(saved.academicBreakDurationDays) : '',
      vacationStartDate: saved?.vacationStartDate ?? findEv(undefined, 'VACATION')?.startDate ?? '',
      vacationDurationDays: saved?.vacationDurationDays ? String(saved.vacationDurationDays) : '',
      reopeningDate: saved?.reopeningDate ?? findEv(undefined, 'REOPENING_DATE')?.startDate ?? '',
    };
  });
}

export function AcademicCalendarGeneratorModal({
  open,
  onClose,
  refs,
  targetCalendar,
  onGenerated,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  refs: MasterRefsPayload;
  targetCalendar?: AcademicCalendarApi | null;
  onGenerated: (cal: AcademicCalendarApi) => Promise<void> | void;
  onToast: (msg: string) => void;
}) {
  const defaultAy =
    refs.academicYears.find((y) => y.id === targetCalendar?.academicYearId) ??
    refs.academicYears.find((y) => y.isCurrent) ??
    refs.academicYears[0];

  const [academicYearId, setAcademicYearId] = useState(defaultAy?.id ?? '');
  const [name, setName] = useState(targetCalendar?.name ?? (defaultAy ? `Academic Calendar ${defaultAy.label}` : ''));
  const [startDate, setStartDate] = useState(targetCalendar?.startDate ?? defaultAy?.startDate ?? '');
  const [endDate, setEndDate] = useState(targetCalendar?.endDate ?? defaultAy?.endDate ?? '');
  const [description, setDescription] = useState(targetCalendar?.description ?? '');

  const [courseIds, setCourseIds] = useState<string[]>(
    targetCalendar?.applicabilities?.map((a) => a.courseId) ??
      defaultAy?.applicableCourseIds ??
      (refs.courses[0] ? [refs.courses[0].id] : []),
  );
  const [departmentIds, setDepartmentIds] = useState<string[]>(
    targetCalendar?.applicableDepartmentIds ?? defaultAy?.applicableDepartmentIds ?? [],
  );
  const [batchIds, setBatchIds] = useState<string[]>(targetCalendar?.applicableBatchIds ?? []);
  const [regulations, setRegulations] = useState<string[]>(
    targetCalendar?.applicableRegulations ?? defaultAy?.applicableRegulations ?? (refs.regulations[0] ? [refs.regulations[0].code] : []),
  );

  const [semesterRows, setSemesterRows] = useState<SemesterRowDraft[]>(() =>
    buildInitialSemesterRows(refs, defaultAy?.id ?? '', targetCalendar),
  );
  const [holidays, setHolidays] = useState<NamedPeriodPayloadApi[]>(
    () =>
      (targetCalendar?.events ?? [])
        .filter((e) => e.eventType === 'HOLIDAY')
        .map((e) => ({
          id: e.id,
          title: e.title,
          startDate: e.startDate,
          endDate: e.endDate,
          holidayType: e.holidayType ?? refs.holidayTypes[0] ?? 'Institutional',
          description: e.description,
        })),
  );
  const [vacations, setVacations] = useState<NamedPeriodPayloadApi[]>([]);
  const [academicBreaks, setAcademicBreaks] = useState<NamedPeriodPayloadApi[]>([]);
  const [reopeningDates, setReopeningDates] = useState<NamedPeriodPayloadApi[]>([]);

  const [previewData, setPreviewData] = useState<GeneratePreviewResponseApi | null>(null);
  const [validationErrors, setValidationErrors] = useState<CalendarValidationIssueApi[]>([]);
  const [busy, setBusy] = useState(false);

  const activeAy = useMemo(
    () => refs.academicYears.find((y) => y.id === academicYearId),
    [refs.academicYears, academicYearId],
  );

  const handleAcademicYearChange = (nextAyId: string) => {
    setAcademicYearId(nextAyId);
    const ay = refs.academicYears.find((y) => y.id === nextAyId);
    if (ay) {
      if (!targetCalendar) setName(`Academic Calendar ${ay.label}`);
      if (ay.startDate) setStartDate(ay.startDate);
      if (ay.endDate) setEndDate(ay.endDate);
      if (ay.applicableCourseIds?.length) setCourseIds(ay.applicableCourseIds);
      if (ay.applicableDepartmentIds?.length) setDepartmentIds(ay.applicableDepartmentIds);
      if (ay.applicableRegulations?.length) setRegulations(ay.applicableRegulations);
      setSemesterRows(buildInitialSemesterRows(refs, nextAyId, null));
    }
    setPreviewData(null);
    setValidationErrors([]);
  };

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const updateSemRow = (semNum: number, patch: Partial<SemesterRowDraft>) => {
    setSemesterRows((prev) => prev.map((r) => (r.semesterNumber === semNum ? { ...r, ...patch } : r)));
  };

  const buildPayload = (): GenerateCalendarPayloadApi => {
    const activeRows = semesterRows.filter((r) => r.enabled);
    return {
      name: name.trim(),
      academicYearId,
      startDate,
      endDate,
      description: description.trim(),
      applicableCourseIds: courseIds,
      applicableDepartmentIds: departmentIds,
      applicableBatchIds: batchIds,
      applicableRegulations: regulations,
      templateConfig: activeAy?.calendarTemplate ?? undefined,
      semesters: activeRows.map((r) => ({
        semesterNumber: r.semesterNumber,
        semesterId: r.semesterId,
        courseId: r.courseId || courseIds[0] || undefined,
        departmentId: r.departmentId || departmentIds[0] || undefined,
        batchId: r.batchId || batchIds[0] || undefined,
        regulationName: r.regulationName || regulations[0] || undefined,
        semesterCommencementDate: r.semesterCommencementDate,
        classCommencementDate: r.classCommencementDate,
        mid1StartDate: r.mid1StartDate,
        mid1DurationDays: r.mid1DurationDays ? Number(r.mid1DurationDays) : undefined,
        mid2StartDate: r.mid2StartDate,
        mid2DurationDays: r.mid2DurationDays ? Number(r.mid2DurationDays) : undefined,
        practicalStartDate: r.practicalStartDate || undefined,
        practicalDurationDays: r.practicalDurationDays ? Number(r.practicalDurationDays) : undefined,
        semExamStartDate: r.semExamStartDate,
        semExamDurationDays: r.semExamDurationDays ? Number(r.semExamDurationDays) : undefined,
        semesterEndDate: r.semesterEndDate || undefined,
        resultPublicationDate: r.resultPublicationDate || undefined,
        academicBreakStartDate: r.academicBreakStartDate || undefined,
        academicBreakDurationDays: r.academicBreakDurationDays ? Number(r.academicBreakDurationDays) : undefined,
        vacationStartDate: r.vacationStartDate || undefined,
        vacationDurationDays: r.vacationDurationDays ? Number(r.vacationDurationDays) : undefined,
        reopeningDate: r.reopeningDate || undefined,
      })),
      holidays: holidays.filter((h) => h.title.trim() || h.startDate),
      vacations: vacations.filter((v) => v.title.trim() || v.startDate),
      academicBreaks: academicBreaks.filter((b) => b.title.trim() || b.startDate),
      reopeningDates: reopeningDates.filter((r) => r.title.trim() || r.startDate),
    };
  };

  const errForField = (prefix: string) =>
    validationErrors.find((e) => e.field === prefix || e.field.startsWith(`${prefix}.`));

  const handlePreviewAndValidate = async () => {
    setBusy(true);
    setValidationErrors([]);
    try {
      const res = await previewGenerateCalendarApi(buildPayload());
      setPreviewData(res);
      setValidationErrors(res.errors);
      if (res.valid) {
        onToast(`Validated ${res.summary.totalEvents} generated activity event(s) with 0 errors.`);
      } else {
        onToast(`Validation found ${res.errors.length} issue(s). Review field messages before generating.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Preview validation failed';
      setValidationErrors([{ field: 'form', code: 'VALIDATION_FAILED', message: msg }]);
      onToast(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateAndSave = async () => {
    setBusy(true);
    setValidationErrors([]);
    try {
      const payload = buildPayload();
      const preview = await previewGenerateCalendarApi(payload);
      setPreviewData(preview);
      if (!preview.valid) {
        setValidationErrors(preview.errors);
        onToast(`Cannot proceed: ${preview.errors[0]?.message ?? 'Fix validation errors.'}`);
        return;
      }
      const saved = targetCalendar
        ? await regenerateCalendarApi(targetCalendar.id, payload)
        : await generateCalendarApi(payload);
      onToast(`Generated Academic Calendar "${saved.name}" as Draft (${saved.events.length} activities).`);
      await onGenerated(saved);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Calendar generation failed';
      setValidationErrors([{ field: 'form', code: 'GENERATION_FAILED', message: msg }]);
      onToast(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={targetCalendar ? `Regenerate Calendar Activities — ${targetCalendar.name}` : 'Generate Academic Calendar (Two-Mid & One Semester Exam Pattern)'}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-5 text-xs max-h-[80vh] overflow-y-auto pr-1">
        {validationErrors.length > 0 && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-rose-900 space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
              Validation Issues ({validationErrors.length})
            </p>
            <ul className="list-disc pl-5 space-y-0.5">
              {validationErrors.map((e, i) => (
                <li key={i}>
                  <span className="font-mono text-[10px] text-rose-700">[{e.field}]</span> {e.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Academic Year, Bounds & Scope */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
          <p className="font-bold text-slate-900 flex items-center gap-1.5">
            <CalendarIcon className="h-4 w-4 text-[#0061F2]" />
            1. Academic Year &amp; Scope Configuration
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Calendar Name *</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Institutional Academic Calendar 2026-2027"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Academic Year *</label>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800">
                {startDate && endDate
                  ? `${startDate.slice(0, 4)}-${endDate.slice(0, 4)} (${startDate} → ${endDate})`
                  : activeAy?.label
                    ? `${activeAy.label}${activeAy.isCurrent ? ' (Current)' : ''}`
                    : 'Select Start & End Dates'}
              </div>
              {activeAy?.startDate && activeAy?.endDate && (
                <p className="text-[10px] text-slate-500 mt-0.5">Matched AY: {activeAy.label}</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Start Date *</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setStartDate(nextStart);
                    if (nextStart && endDate) {
                      const span = `${nextStart.slice(0, 4)}-${endDate.slice(0, 4)}`;
                      const matched = refs.academicYears.find((y) => y.label.includes(span));
                      if (matched) setAcademicYearId(matched.id);
                      setName(`Academic Calendar ${span}`);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">End Date *</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    const nextEnd = e.target.value;
                    setEndDate(nextEnd);
                    if (startDate && nextEnd) {
                      const span = `${startDate.slice(0, 4)}-${nextEnd.slice(0, 4)}`;
                      const matched = refs.academicYears.find((y) => y.label.includes(span));
                      if (matched) setAcademicYearId(matched.id);
                      setName(`Academic Calendar ${span}`);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            <div>
              <p className="font-semibold text-slate-700 mb-1">Applicable Departments</p>
              <div className="flex flex-wrap gap-1">
                {(refs.departments ?? []).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => toggleId(departmentIds, d.id, setDepartmentIds)}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${departmentIds.includes(d.id) ? 'border-[#0061F2] bg-blue-50 text-[#0052CC]' : 'border-slate-300 bg-white text-slate-600'}`}
                  >
                    {d.code}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="font-semibold text-slate-700 mb-1">Applicable Courses *</p>
              <div className="flex flex-wrap gap-1">
                {refs.courses.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleId(courseIds, c.id, setCourseIds)}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${courseIds.includes(c.id) ? 'border-[#0061F2] bg-blue-50 text-[#0052CC]' : 'border-slate-300 bg-white text-slate-600'}`}
                  >
                    {c.code}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="font-semibold text-slate-700 mb-1">Regulations *</p>
              <div className="flex flex-wrap gap-1">
                {refs.regulations.map((r) => (
                  <button
                    key={r.code}
                    type="button"
                    onClick={() => toggleId(regulations, r.code, setRegulations)}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${regulations.includes(r.code) ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-600'}`}
                  >
                    {r.code}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="font-semibold text-slate-700 mb-1">Batches (Optional)</p>
              <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                {(refs.batches ?? []).slice(0, 12).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => toggleId(batchIds, b.id, setBatchIds)}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${batchIds.includes(b.id) ? 'border-purple-600 bg-purple-50 text-purple-800' : 'border-slate-300 bg-white text-slate-600'}`}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Description / Notes</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Academic regulations, two-mid + end-semester examination instructions..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
            />
          </div>
        </div>

        {/* Semester-wise Activity Generator (Sem 1..8, Odd/Even Pairs) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold text-slate-900">2. Semester Schedules (Odd &amp; Even · Two Mid + One Semester Exam)</p>
              <p className="text-[11px] text-slate-500">
                Select applicable semesters (1–8) and configure dates &amp; durations for Commencement, Mid-1, Mid-2, Practicals, Semester Examination, Results, Break, Vacation, and Reopening.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSemesterRows((prev) => prev.map((r) => ({ ...r, enabled: r.semesterNumber <= 8 })))}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                Enable All (Sem 1–8)
              </button>
              <button
                type="button"
                onClick={() => setSemesterRows((prev) => prev.map((r) => ({ ...r, enabled: r.semesterNumber % 2 === 1 })))}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                Odd Semesters Only
              </button>
              <button
                type="button"
                onClick={() => setSemesterRows((prev) => prev.map((r) => ({ ...r, enabled: r.semesterNumber % 2 === 0 })))}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                Even Semesters Only
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {semesterRows.map((row) => {
              const rowErr = errForField(`semesters.${row.semesterNumber}`);
              const isOdd = row.semesterNumber % 2 === 1;
              return (
                <div
                  key={row.semesterNumber}
                  className={`rounded-xl border p-3 space-y-2.5 ${
                    rowErr ? 'border-rose-300 bg-rose-50/30' : row.enabled ? 'border-slate-300 bg-white' : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 font-bold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={(e) => updateSemRow(row.semesterNumber, { enabled: e.target.checked })}
                      />
                      <span>
                        Semester {row.semesterNumber} ({isOdd ? 'Odd' : 'Even'} · Year {Math.ceil(row.semesterNumber / 2)})
                      </span>
                    </label>
                    {row.enabled && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          value={row.courseId}
                          onChange={(e) => updateSemRow(row.semesterNumber, { courseId: e.target.value })}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                        >
                          {refs.courses.map((c) => (
                            <option key={c.id} value={c.id}>{c.code}</option>
                          ))}
                        </Select>
                        <Select
                          value={row.regulationName}
                          onChange={(e) => updateSemRow(row.semesterNumber, { regulationName: e.target.value })}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="">Regulation</option>
                          {refs.regulations.map((r) => (
                            <option key={r.code} value={r.code}>{r.code}</option>
                          ))}
                        </Select>
                      </div>
                    )}
                  </div>

                  {row.enabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                      <div>
                        <label className="block font-semibold text-slate-600">Sem Commencement *</label>
                        <input type="date" value={row.semesterCommencementDate} onChange={(e) => updateSemRow(row.semesterNumber, { semesterCommencementDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1" />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600">Class Commencement *</label>
                        <input type="date" value={row.classCommencementDate} onChange={(e) => updateSemRow(row.semesterNumber, { classCommencementDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1" />
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <div className="col-span-2">
                          <label className="block font-semibold text-slate-600">Mid-1 Start *</label>
                          <input type="date" value={row.mid1StartDate} onChange={(e) => updateSemRow(row.semesterNumber, { mid1StartDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600">Days *</label>
                          <input type="number" min={1} max={60} value={row.mid1DurationDays} onChange={(e) => updateSemRow(row.semesterNumber, { mid1DurationDays: e.target.value })} placeholder="Days" className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <div className="col-span-2">
                          <label className="block font-semibold text-slate-600">Mid-2 Start *</label>
                          <input type="date" value={row.mid2StartDate} onChange={(e) => updateSemRow(row.semesterNumber, { mid2StartDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600">Days *</label>
                          <input type="number" min={1} max={60} value={row.mid2DurationDays} onChange={(e) => updateSemRow(row.semesterNumber, { mid2DurationDays: e.target.value })} placeholder="Days" className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <div className="col-span-2">
                          <label className="block font-semibold text-slate-600">Practicals Start</label>
                          <input type="date" value={row.practicalStartDate} onChange={(e) => updateSemRow(row.semesterNumber, { practicalStartDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600">Days</label>
                          <input type="number" min={1} max={60} value={row.practicalDurationDays} onChange={(e) => updateSemRow(row.semesterNumber, { practicalDurationDays: e.target.value })} placeholder="Days" className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <div className="col-span-2">
                          <label className="block font-semibold text-slate-600">Sem Exam Start *</label>
                          <input type="date" value={row.semExamStartDate} onChange={(e) => updateSemRow(row.semesterNumber, { semExamStartDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600">Days *</label>
                          <input type="number" min={1} max={90} value={row.semExamDurationDays} onChange={(e) => updateSemRow(row.semesterNumber, { semExamDurationDays: e.target.value })} placeholder="Days" className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600">Result Publication</label>
                        <input type="date" value={row.resultPublicationDate} onChange={(e) => updateSemRow(row.semesterNumber, { resultPublicationDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1" />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600">Reopening Date</label>
                        <input type="date" value={row.reopeningDate} onChange={(e) => updateSemRow(row.semesterNumber, { reopeningDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1" />
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <div className="col-span-2">
                          <label className="block font-semibold text-slate-600">Break Start</label>
                          <input type="date" value={row.academicBreakStartDate} onChange={(e) => updateSemRow(row.semesterNumber, { academicBreakStartDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600">Days</label>
                          <input type="number" min={1} max={90} value={row.academicBreakDurationDays} onChange={(e) => updateSemRow(row.semesterNumber, { academicBreakDurationDays: e.target.value })} placeholder="Days" className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <div className="col-span-2">
                          <label className="block font-semibold text-slate-600">Vacation Start</label>
                          <input type="date" value={row.vacationStartDate} onChange={(e) => updateSemRow(row.semesterNumber, { vacationStartDate: e.target.value })} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-600">Days</label>
                          <input type="number" min={1} max={120} value={row.vacationDurationDays} onChange={(e) => updateSemRow(row.semesterNumber, { vacationDurationDays: e.target.value })} placeholder="Days" className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Holidays, Vacations, Breaks & Reopening Dates */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-slate-900">3. Institutional Holidays, Vacations, Academic Breaks &amp; Reopening Dates</p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setHolidays((p) => [...p, { title: '', startDate: startDate || '', endDate: startDate || '', holidayType: refs.holidayTypes[0] ?? 'National' }])} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"><Plus className="h-3 w-3" /> Holiday</button>
              <button type="button" onClick={() => setVacations((p) => [...p, { title: '', startDate: startDate || '', endDate: startDate || '' }])} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"><Plus className="h-3 w-3" /> Vacation</button>
              <button type="button" onClick={() => setAcademicBreaks((p) => [...p, { title: '', startDate: startDate || '', endDate: startDate || '' }])} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"><Plus className="h-3 w-3" /> Academic Break</button>
              <button type="button" onClick={() => setReopeningDates((p) => [...p, { title: '', startDate: endDate || '' }])} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"><Plus className="h-3 w-3" /> Reopening Date</button>
            </div>
          </div>

          {[
            { label: 'Holiday', items: holidays, setter: setHolidays, hasEnd: true },
            { label: 'Vacation', items: vacations, setter: setVacations, hasEnd: true },
            { label: 'Academic Break', items: academicBreaks, setter: setAcademicBreaks, hasEnd: true },
            { label: 'Reopening Date', items: reopeningDates, setter: setReopeningDates, hasEnd: false },
          ].map((grp) =>
            grp.items.length > 0 ? (
              <div key={grp.label} className="space-y-1.5">
                {grp.items.map((item, idx) => (
                  <div key={`${grp.label}-${idx}`} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white border border-slate-200 rounded-lg p-2">
                    <span className="sm:col-span-2 font-semibold text-slate-600">{grp.label}</span>
                    <input
                      value={item.title}
                      onChange={(e) => grp.setter((p) => p.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                      placeholder={`${grp.label} title`}
                      className="sm:col-span-4 rounded border border-slate-300 px-2 py-1"
                    />
                    <input
                      type="date"
                      value={item.startDate}
                      onChange={(e) => grp.setter((p) => p.map((x, i) => (i === idx ? { ...x, startDate: e.target.value } : x)))}
                      className="sm:col-span-2 rounded border border-slate-300 px-2 py-1"
                    />
                    {grp.hasEnd ? (
                      <input
                        type="date"
                        value={item.endDate ?? ''}
                        onChange={(e) => grp.setter((p) => p.map((x, i) => (i === idx ? { ...x, endDate: e.target.value } : x)))}
                        className="sm:col-span-2 rounded border border-slate-300 px-2 py-1"
                      />
                    ) : (
                      <span className="sm:col-span-2 text-slate-400 text-[11px]">Single day</span>
                    )}
                    <button
                      type="button"
                      onClick={() => grp.setter((p) => p.filter((_, i) => i !== idx))}
                      className="sm:col-span-2 justify-self-end rounded border border-rose-200 px-2 py-1 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null,
          )}
        </div>

        {/* Live Preview Summary */}
        {previewData && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-slate-900">
                Generated Preview ({previewData.summary.totalEvents} events · Semesters: {previewData.summary.semestersCovered.join(', ')})
              </p>
              <Badge tone={previewData.valid ? 'green' : 'red'}>
                {previewData.valid ? 'VALIDATED' : `${previewData.errors.length} ERROR(S)`}
              </Badge>
            </div>
            <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 text-[11px]">
              {previewData.previewEvents.map((ev, idx) => (
                <div key={idx} className="rounded border border-slate-200 bg-white px-2.5 py-1.5">
                  <p className="font-semibold text-slate-900 truncate">{ev.title}</p>
                  <p className="font-mono text-slate-600">{ev.startDate}{ev.endDate !== ev.startDate ? ` → ${ev.endDate}` : ''}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
          <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePreviewAndValidate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0061F2] bg-white px-4 py-2 font-semibold text-[#0061F2] hover:bg-blue-50 disabled:opacity-50"
          >
            <Eye className="h-4 w-4" /> Preview &amp; Validate
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGenerateAndSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
          >
            {busy ? <Sparkles className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {targetCalendar ? 'Regenerate Draft Calendar' : 'Generate Academic Calendar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
