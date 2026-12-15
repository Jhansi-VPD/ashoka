'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { Badge, Card, Modal, Select } from '@/components/ui/SharedUI';
import {
  AcademicCalendarApi,
  CalendarEventTypeApi,
  ExamWindowEntryPayload,
  HolidayEntryPayload,
  MasterRefsPayload,
  SaveStructuredCalendarPayload,
  YearScheduleSlotPayload,
  addRegulationApi,
  createAcademicCalendarApi,
  saveCalendarDraftApi,
  submitCalendarApi,
  validateCalendarApi,
} from '@/lib/apiClient';

interface SlotDraft {
  id?: string;
  scheduleSlot: 'MID_1' | 'MID_2' | 'SEMESTER_EXAM';
  title: string;
  startDate: string;
  endDate: string;
  description: string;
  instructions: string;
}

interface YearBlockDraft {
  yearNumber: 1 | 2 | 3 | 4;
  enabled: boolean;
  regulationName: string;
  semester1: [SlotDraft, SlotDraft, SlotDraft];
  semester2: [SlotDraft, SlotDraft, SlotDraft];
}

const EXAM_WINDOW_TYPE_OPTIONS: Array<{ value: CalendarEventTypeApi; label: string }> = [
  { value: 'INTERNAL_ASSESSMENT', label: 'Internal / Mid Examination Period' },
  { value: 'PRACTICAL_EXAMINATION', label: 'Practical Examination Period' },
  { value: 'SEMESTER_END_EXAMINATION', label: 'Semester-End Examination Period' },
  { value: 'SUPPLEMENTARY_EXAMINATION', label: 'Supplementary Examination Period' },
  { value: 'PROJECT_EVALUATION', label: 'Project Evaluation Period' },
  { value: 'REGISTRATION_PERIOD', label: 'Examination Registration Window' },
];

function yearLabel(yr: number) {
  if (yr === 1) return '1st Year';
  if (yr === 2) return '2nd Year';
  if (yr === 3) return '3rd Year';
  return `${yr}th Year`;
}

function defaultYearBlock(yearNumber: 1 | 2 | 3 | 4, regulationName: string): YearBlockDraft {
  return {
    yearNumber,
    enabled: true,
    regulationName,
    semester1: [
      { scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '', endDate: '', description: '', instructions: '' },
      { scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '', endDate: '', description: '', instructions: '' },
      { scheduleSlot: 'SEMESTER_EXAM', title: 'Semester 1 Examination', startDate: '', endDate: '', description: '', instructions: '' },
    ],
    semester2: [
      { scheduleSlot: 'MID_1', title: 'Mid 1', startDate: '', endDate: '', description: '', instructions: '' },
      { scheduleSlot: 'MID_2', title: 'Mid 2', startDate: '', endDate: '', description: '', instructions: '' },
      { scheduleSlot: 'SEMESTER_EXAM', title: 'Semester 2 Examination', startDate: '', endDate: '', description: '', instructions: '' },
    ],
  };
}

function initFromCalendar(
  existing: AcademicCalendarApi | null,
  refs: MasterRefsPayload,
): {
  name: string;
  academicYearId: string;
  startDate: string;
  endDate: string;
  description: string;
  courseIds: string[];
  regulations: string[];
  schedulesByCourse: Record<string, Record<number, YearBlockDraft>>;
  holidays: HolidayEntryPayload[];
  examWindows: ExamWindowEntryPayload[];
} {
  const defaultAyId = existing?.academicYearId || refs.academicYears.find((y) => y.isCurrent)?.id || refs.academicYears[0]?.id || '';
  const defaultCourseIds = existing
    ? Array.from(
        new Set(
          (existing.applicabilities ?? []).map((a) => a.courseId).concat(existing.courseId ? [existing.courseId] : []),
        ),
      )
    : refs.courses.slice(0, 1).map((c) => c.id);

  const availableRegs = refs.regulations.map((r) => r.code);
  const defaultRegs = existing?.applicableRegulations?.length
    ? existing.applicableRegulations
    : availableRegs.slice(0, 1);

  const primaryReg = defaultRegs[0] || availableRegs[0] || '';
  const schedulesByCourse: Record<string, Record<number, YearBlockDraft>> = {};
  const allCoursePool = Array.from(new Set([...defaultCourseIds, ...refs.courses.map((c) => c.id)]));

  for (const cid of allCoursePool) {
    const blocks: Record<number, YearBlockDraft> = {};
    for (const yr of [1, 2, 3, 4] as const) {
      const appReg =
        existing?.applicabilities?.find((a) => a.courseId === cid && a.academicYearLevel === yr)?.regulationName ||
        primaryReg;
      const block = defaultYearBlock(yr, appReg);
      if (existing) {
        const yearEvs = (existing.events ?? []).filter(
          (e) =>
            e.eventCategory === 'YEAR_EXAM_SCHEDULE' &&
            (e.courseId === cid || (!e.courseId && cid === existing.courseId)) &&
            e.yearNumber === yr,
        );
        if (yearEvs.length > 0 && yearEvs[0].regulationName) {
          block.regulationName = yearEvs[0].regulationName;
        }
        const applySem = (semInYear: 1 | 2, target: [SlotDraft, SlotDraft, SlotDraft]) => {
          (['MID_1', 'MID_2', 'SEMESTER_EXAM'] as const).forEach((slotCode, idx) => {
            const found = yearEvs.find((e) => (e.semesterInYear ?? 1) === semInYear && e.scheduleSlot === slotCode);
            if (found) {
              target[idx] = {
                id: found.id,
                scheduleSlot: slotCode,
                title: found.title,
                startDate: found.startDate,
                endDate: found.endDate,
                description: found.description ?? '',
                instructions: found.instructions ?? '',
              };
            }
          });
        };
        applySem(1, block.semester1);
        applySem(2, block.semester2);
      }
      blocks[yr] = block;
    }
    schedulesByCourse[cid] = blocks;
  }

  const holidays: HolidayEntryPayload[] = existing
    ? (existing.events ?? [])
        .filter((e) => e.eventCategory === 'HOLIDAY' || e.eventType === 'HOLIDAY')
        .map((e) => ({
          id: e.id,
          title: e.title,
          startDate: e.startDate,
          endDate: e.endDate,
          holidayType: e.holidayType || refs.holidayTypes[0] || 'Institutional',
          description: e.description ?? '',
        }))
    : [];

  const examWindows: ExamWindowEntryPayload[] = existing
    ? (existing.events ?? [])
        .filter(
          (e) =>
            e.eventCategory === 'EXAM_WINDOW' ||
            (e.eventCategory !== 'YEAR_EXAM_SCHEDULE' && e.eventCategory !== 'HOLIDAY' && e.eventType !== 'HOLIDAY'),
        )
        .map((e) => ({
          id: e.id,
          title: e.title,
          eventType: e.eventType,
          courseId: e.courseId ?? undefined,
          yearNumber: e.yearNumber ?? undefined,
          semesterId: e.semesterId ?? undefined,
          branchId: e.branchId ?? undefined,
          regulationName: e.regulationName ?? undefined,
          startDate: e.startDate,
          endDate: e.endDate,
          description: e.description ?? '',
          instructions: e.instructions ?? undefined,
        }))
    : [];

  const defaultAy = refs.academicYears.find((y) => y.id === defaultAyId);
  return {
    name: existing?.name ?? '',
    academicYearId: defaultAyId,
    startDate: existing?.startDate ?? defaultAy?.startDate ?? '',
    endDate: existing?.endDate ?? defaultAy?.endDate ?? '',
    description: existing?.description ?? '',
    courseIds: defaultCourseIds,
    regulations: defaultRegs,
    schedulesByCourse,
    holidays,
    examWindows,
  };
}

export function AdminCalendarBuilderForm({
  refs,
  editingCalendar,
  onSaved,
  onCancel,
  onToast,
  onRefsChanged,
}: {
  refs: MasterRefsPayload;
  editingCalendar: AcademicCalendarApi | null;
  onSaved: (cal: AcademicCalendarApi) => Promise<void> | void;
  onPublished?: (cal: AcademicCalendarApi) => Promise<void> | void;
  onCancel: () => void;
  onToast: (msg: string) => void;
  onRefsChanged: () => Promise<void>;
}) {
  const initial = useMemo(() => initFromCalendar(editingCalendar, refs), [editingCalendar, refs]);

  const [name, setName] = useState(initial.name);
  const [academicYearId, setAcademicYearId] = useState(initial.academicYearId);
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [description, setDescription] = useState(initial.description);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>(initial.courseIds);
  const [selectedRegulations, setSelectedRegulations] = useState<string[]>(initial.regulations);
  const [newRegulationCode, setNewRegulationCode] = useState('');
  const [addingReg, setAddingReg] = useState(false);

  const [activeCourseTabId, setActiveCourseTabId] = useState<string>(initial.courseIds[0] || refs.courses[0]?.id || '');
  const [schedulesByCourse, setSchedulesByCourse] = useState(initial.schedulesByCourse);
  const [holidays, setHolidays] = useState<HolidayEntryPayload[]>(initial.holidays);
  const [examWindows, setExamWindows] = useState<ExamWindowEntryPayload[]>(initial.examWindows);

  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);

  const regulationChoices = useMemo(() => {
    const all = new Set<string>([
      ...refs.regulations.map((r) => r.code),
      ...selectedRegulations,
    ]);
    return Array.from(all).sort();
  }, [refs.regulations, selectedRegulations]);

  const ensureCourseScheduleInitialized = (cid: string) => {
    setSchedulesByCourse((prev) => {
      if (prev[cid]) return prev;
      const primaryReg = selectedRegulations[0] || regulationChoices[0] || '';
      return {
        ...prev,
        [cid]: {
          1: defaultYearBlock(1, primaryReg),
          2: defaultYearBlock(2, primaryReg),
          3: defaultYearBlock(3, primaryReg),
          4: defaultYearBlock(4, primaryReg),
        },
      };
    });
  };

  const toggleCourse = (cid: string) => {
    ensureCourseScheduleInitialized(cid);
    setSelectedCourseIds((prev) => {
      const next = prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid];
      if (!next.includes(activeCourseTabId)) {
        setActiveCourseTabId(next[0] || '');
      } else if (!activeCourseTabId && next[0]) {
        setActiveCourseTabId(next[0]);
      }
      return next;
    });
  };

  const toggleRegulation = (reg: string) => {
    setSelectedRegulations((prev) => (prev.includes(reg) ? prev.filter((x) => x !== reg) : [...prev, reg]));
  };

  const handleAddRegulation = async () => {
    const code = newRegulationCode.trim().toUpperCase();
    if (!code) return;
    setAddingReg(true);
    try {
      await addRegulationApi(code);
      setNewRegulationCode('');
      await onRefsChanged();
      setSelectedRegulations((prev) => Array.from(new Set([...prev, code])));
      onToast(`Configured regulation ${code}.`);
    } catch (err) {
      onToast((err as Error).message);
    } finally {
      setAddingReg(false);
    }
  };

  const updateYearBlock = (
    courseId: string,
    yearNumber: 1 | 2 | 3 | 4,
    updater: (prev: YearBlockDraft) => YearBlockDraft,
  ) => {
    setSchedulesByCourse((prev) => {
      const courseBlocks = prev[courseId] ?? {
        1: defaultYearBlock(1, selectedRegulations[0] || ''),
        2: defaultYearBlock(2, selectedRegulations[0] || ''),
        3: defaultYearBlock(3, selectedRegulations[0] || ''),
        4: defaultYearBlock(4, selectedRegulations[0] || ''),
      };
      return {
        ...prev,
        [courseId]: {
          ...courseBlocks,
          [yearNumber]: updater(courseBlocks[yearNumber]),
        },
      };
    });
  };

  const updateSlot = (
    courseId: string,
    yearNumber: 1 | 2 | 3 | 4,
    semInYear: 1 | 2,
    idx: 0 | 1 | 2,
    patch: Partial<SlotDraft>,
  ) => {
    updateYearBlock(courseId, yearNumber, (blk) => {
      const listKey = semInYear === 1 ? 'semester1' : 'semester2';
      const arr = [...blk[listKey]] as [SlotDraft, SlotDraft, SlotDraft];
      arr[idx] = { ...arr[idx], ...patch };
      return { ...blk, [listKey]: arr };
    });
  };

  const buildPayload = (): SaveStructuredCalendarPayload => {
    const applicabilities: Array<{ courseId: string; regulationName?: string; academicYearLevel?: number }> = [];
    const yearSchedules: YearScheduleSlotPayload[] = [];
    const semByNum = new Map(refs.semesters.map((s) => [s.number, s.id]));

    for (const cid of selectedCourseIds) {
      const cBlocks = schedulesByCourse[cid];
      if (!cBlocks) {
        applicabilities.push({ courseId: cid, regulationName: selectedRegulations[0] || undefined });
        continue;
      }
      for (const yr of [1, 2, 3, 4] as const) {
        const blk = cBlocks[yr];
        if (!blk || !blk.enabled) continue;
        applicabilities.push({
          courseId: cid,
          regulationName: blk.regulationName || selectedRegulations[0] || undefined,
          academicYearLevel: yr,
        });

        const pushSemSlots = (semInYear: 1 | 2, slots: SlotDraft[]) => {
          const globalSemNum = (yr - 1) * 2 + semInYear;
          const semId = semByNum.get(globalSemNum);
          for (const slot of slots) {
            if (!slot.startDate || !slot.endDate) continue;
            yearSchedules.push({
              ...(slot.id ? { id: slot.id } : {}),
              courseId: cid,
              yearNumber: yr,
              semesterInYear: semInYear,
              regulationName: blk.regulationName || selectedRegulations[0] || undefined,
              scheduleSlot: slot.scheduleSlot,
              title: slot.title.trim() || slot.scheduleSlot,
              startDate: slot.startDate,
              endDate: slot.endDate,
              semesterId: semId,
              description: slot.description.trim(),
              instructions: slot.instructions.trim() || undefined,
            });
          }
        };

        pushSemSlots(1, blk.semester1);
        pushSemSlots(2, blk.semester2);
      }
    }

    return {
      name: name.trim(),
      academicYearId,
      startDate,
      endDate,
      description: description.trim(),
      courseId: selectedCourseIds[0] || undefined,
      applicableCourseIds: selectedCourseIds,
      applicableRegulations: selectedRegulations,
      applicabilities,
      yearSchedules,
      holidays: holidays
        .filter((h) => h.title.trim() && h.startDate)
        .map((h) => ({
          ...h,
          title: h.title.trim(),
          endDate: h.endDate || h.startDate,
        })),
      examWindows: examWindows
        .filter((w) => w.title.trim() && w.startDate && w.endDate)
        .map((w) => ({
          ...w,
          title: w.title.trim(),
        })),
    };
  };

  const validateClient = (mode: 'draft' | 'publish'): string[] => {
    const errors: string[] = [];
    if (!name.trim()) errors.push('Academic Calendar Name is required.');
    if (!academicYearId) errors.push('Academic Year selection is required.');
    if (!startDate || !endDate) errors.push('Academic Start Date and End Date are required.');
    if (startDate && endDate && endDate < startDate) {
      errors.push(`Academic End Date (${endDate}) cannot be earlier than Start Date (${startDate}).`);
    }

    if (mode === 'publish') {
      if (selectedCourseIds.length === 0) errors.push('Select at least one Applicable Course.');
      if (selectedRegulations.length === 0) errors.push('Select or add at least one Applicable Regulation.');
    }

    // Validate Holidays
    holidays.forEach((h, idx) => {
      const label = h.title.trim() || `Holiday #${idx + 1}`;
      if (!h.title.trim()) errors.push(`Holiday #${idx + 1}: Name is required.`);
      if (!h.startDate) errors.push(`${label}: Date is required.`);
      const hEnd = h.endDate || h.startDate;
      if (h.startDate && hEnd < h.startDate) errors.push(`${label}: End date precedes start date.`);
      if (h.startDate && startDate && h.startDate < startDate) errors.push(`${label}: Falls before Academic Start Date.`);
      if (hEnd && endDate && hEnd > endDate) errors.push(`${label}: Falls after Academic End Date.`);
    });

    // Validate Examination Windows
    examWindows.forEach((w, idx) => {
      const label = w.title.trim() || `Exam Window #${idx + 1}`;
      if (!w.title.trim()) errors.push(`Exam Window #${idx + 1}: Window Name is required.`);
      if (!w.startDate || !w.endDate) errors.push(`${label}: Start and End Dates are required.`);
      if (w.startDate && w.endDate && w.endDate < w.startDate) errors.push(`${label}: End date precedes start date.`);
      if (w.startDate && startDate && w.startDate < startDate) errors.push(`${label}: Outside calendar start date.`);
      if (w.endDate && endDate && w.endDate > endDate) errors.push(`${label}: Outside calendar end date.`);
    });

    // Validate Year-wise Semester 1 & Semester 2 Slots
    let totalFilledSlots = 0;
    for (const cid of selectedCourseIds) {
      const courseName = refs.courses.find((c) => c.id === cid)?.code ?? cid;
      const cBlocks = schedulesByCourse[cid];
      if (!cBlocks) continue;
      for (const yr of [1, 2, 3, 4] as const) {
        const blk = cBlocks[yr];
        if (!blk || !blk.enabled) continue;

        const checkSem = (semNum: 1 | 2, slots: SlotDraft[]) => {
          slots.forEach((sl) => {
            const hasOne = Boolean(sl.startDate || sl.endDate);
            if (hasOne && (!sl.startDate || !sl.endDate)) {
              errors.push(`${courseName} ${yearLabel(yr)} Sem ${semNum} ${sl.title}: Both start and end dates are required.`);
            }
            if (sl.startDate && sl.endDate) {
              totalFilledSlots++;
              if (sl.endDate < sl.startDate) {
                errors.push(`${courseName} ${yearLabel(yr)} Sem ${semNum} ${sl.title}: End date precedes start date.`);
              }
              if (startDate && sl.startDate < startDate) {
                errors.push(`${courseName} ${yearLabel(yr)} Sem ${semNum} ${sl.title}: Before calendar start date.`);
              }
              if (endDate && sl.endDate > endDate) {
                errors.push(`${courseName} ${yearLabel(yr)} Sem ${semNum} ${sl.title}: After calendar end date.`);
              }
              // Check Holiday collision
              for (const h of holidays) {
                const hEnd = h.endDate || h.startDate;
                if (!h.startDate) continue;
                const startsOn = sl.startDate >= h.startDate && sl.startDate <= hEnd;
                const endsOn = sl.endDate >= h.startDate && sl.endDate <= hEnd;
                const inside = sl.startDate >= h.startDate && sl.endDate <= hEnd;
                if (startsOn || endsOn || inside) {
                  errors.push(
                    `${courseName} ${yearLabel(yr)} Sem ${semNum} ${sl.title} overlaps Holiday "${h.title}" (${h.startDate}).`,
                  );
                }
              }
            }
          });
          if (mode === 'publish') {
            const [m1, m2, se] = slots;
            if (m1.startDate && m2.startDate && m2.startDate < m1.endDate) {
              errors.push(`${courseName} ${yearLabel(yr)} Sem ${semNum}: Mid 2 starts (${m2.startDate}) before Mid 1 ends (${m1.endDate}).`);
            }
            if (m2.startDate && se.startDate && se.startDate < m2.endDate) {
              errors.push(`${courseName} ${yearLabel(yr)} Sem ${semNum}: Exam starts (${se.startDate}) before Mid 2 ends (${m2.endDate}).`);
            }
            if (m1.startDate && se.startDate && se.startDate < m1.endDate) {
              errors.push(`${courseName} ${yearLabel(yr)} Sem ${semNum}: Exam starts before Mid 1 ends.`);
            }
          }
        };

        checkSem(1, blk.semester1);
        checkSem(2, blk.semester2);

        if (mode === 'publish') {
          const sem1MaxEnd = blk.semester1.reduce((acc, s) => (s.endDate > acc ? s.endDate : acc), '');
          const sem2MinStart = blk.semester2.reduce((acc, s) => (s.startDate && (!acc || s.startDate < acc) ? s.startDate : acc), '');
          if (sem1MaxEnd && sem2MinStart && sem2MinStart < sem1MaxEnd) {
            errors.push(`${courseName} ${yearLabel(yr)}: Semester 2 starts (${sem2MinStart}) before Semester 1 concludes (${sem1MaxEnd}).`);
          }
        }
      }
    }

    if (mode === 'publish' && totalFilledSlots === 0 && examWindows.length === 0 && holidays.length === 0) {
      errors.push('Add at least one examination schedule, examination window, or holiday before publishing.');
    }

    return Array.from(new Set(errors));
  };

  const isEditable =
    !editingCalendar ||
    editingCalendar.status === 'DRAFT' ||
    editingCalendar.status === 'REVISION_REQUIRED';

  const handleSaveDraft = async () => {
    if (!isEditable) {
      onToast(`Calendar is locked in ${editingCalendar?.status} status.`);
      return;
    }
    const errs = validateClient('draft');
    setFieldErrors(errs);
    if (errs.length > 0) {
      onToast(errs[0]);
      return;
    }
    setSubmitting(true);
    try {
      const payload = buildPayload();
      const saved = editingCalendar
        ? await saveCalendarDraftApi(editingCalendar.id, payload)
        : await createAcademicCalendarApi(payload);
      onToast(`Saved Academic Calendar "${saved.name}" as Draft.`);
      await onSaved(saved);
    } catch (err) {
      const msg = (err as Error).message || 'Failed to save draft calendar';
      setFieldErrors([msg]);
      onToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrePublishClick = () => {
    if (!isEditable) {
      onToast(`Calendar is locked in ${editingCalendar?.status} status.`);
      return;
    }
    const errs = validateClient('publish');
    setFieldErrors(errs);
    if (errs.length > 0) {
      onToast(errs[0]);
      return;
    }
    setConfirmPublishOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (!isEditable) return;
    setSubmitting(true);
    try {
      const payload = buildPayload();
      const saved = editingCalendar
        ? await saveCalendarDraftApi(editingCalendar.id, payload)
        : await createAcademicCalendarApi(payload);
      const validation = await validateCalendarApi(saved.id);
      if (!validation.valid) {
        const msgs = validation.errors.map((er) => `[${er.field}] ${er.message}`);
        setFieldErrors(msgs);
        setConfirmPublishOpen(false);
        onToast(msgs[0] || 'Calendar failed backend validation.');
        return;
      }
      const submitted = await submitCalendarApi(saved.id);
      setConfirmPublishOpen(false);
      onToast(`Validated and submitted "${submitted.name}" for institutional approval.`);
      await onSaved(submitted);
    } catch (err) {
      const msg = (err as Error).message || 'Submission failed validation checks';
      setFieldErrors([msg]);
      setConfirmPublishOpen(false);
      onToast(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const activeCourse = refs.courses.find((c) => c.id === activeCourseTabId) ?? null;
  const activeCourseBlocks = activeCourse ? schedulesByCourse[activeCourse.id] : undefined;

  const summaryCounts = useMemo(() => {
    let yearCount = 0;
    for (const cid of selectedCourseIds) {
      const cBlocks = schedulesByCourse[cid];
      if (!cBlocks) continue;
      for (const yr of [1, 2, 3, 4] as const) {
        const blk = cBlocks[yr];
        if (!blk || !blk.enabled) continue;
        blk.semester1.forEach((s) => {
          if (s.startDate && s.endDate) yearCount++;
        });
        blk.semester2.forEach((s) => {
          if (s.startDate && s.endDate) yearCount++;
        });
      }
    }
    return { yearCount, holidayCount: holidays.length, windowCount: examWindows.length };
  }, [selectedCourseIds, schedulesByCourse, holidays.length, examWindows.length]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Calendar List
          </button>
          <Badge tone={editingCalendar?.status === 'PUBLISHED' ? 'green' : 'blue'}>
            {editingCalendar ? `Editing ${editingCalendar.status} · Rev #${editingCalendar.revisionNumber}` : 'New Academic Calendar Draft'}
          </Badge>
        </div>
      </div>

      {fieldErrors.length > 0 && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 space-y-1">
          <p className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            Please resolve the following validation issues:
          </p>
          <ul className="list-disc pl-5 space-y-0.5">
            {fieldErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* SECTION A: Academic Year Information */}
      <Card
        title="A. Academic Year Information"
        subtitle="Define the official academic term bounds, applicable programs/courses, and governing academic regulations."
        topAccent="blue"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="sm:col-span-2">
            <label htmlFor="cal-builder-name" className="block font-semibold text-slate-700 mb-1">
              Academic Calendar Name <span className="text-rose-600">*</span>
            </label>
            <input
              id="cal-builder-name"
              name="calBuilderName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Institutional Academic Calendar 2026–2027"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-[#0061F2] focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Academic Year <span className="text-rose-600">*</span>
            </label>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900">
              {startDate && endDate
                ? `${startDate.slice(0, 4)}-${endDate.slice(0, 4)} (${startDate} → ${endDate})`
                : (() => {
                    const ay = refs.academicYears.find((y) => y.id === academicYearId);
                    return ay ? `${ay.label}${ay.isCurrent ? ' (Current)' : ''}` : 'Select Start & End Dates';
                  })()}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label htmlFor="cal-builder-start" className="block font-semibold text-slate-700 mb-1">
                Start Date <span className="text-rose-600">*</span>
              </label>
              <input
                id="cal-builder-start"
                name="calBuilderStart"
                type="date"
                aria-label="Academic Start Date"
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
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
              />
            </div>
            <div>
              <label htmlFor="cal-builder-end" className="block font-semibold text-slate-700 mb-1">
                End Date <span className="text-rose-600">*</span>
              </label>
              <input
                id="cal-builder-end"
                name="calBuilderEnd"
                type="date"
                aria-label="Academic End Date"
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
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
              />
            </div>
          </div>

          {/* Applicable Courses */}
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1.5">
              Applicable Courses <span className="text-rose-600">*</span>
            </label>
            {refs.courses.length === 0 ? (
              <p className="text-slate-500">No courses configured in Academic Configuration yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {refs.courses.map((c) => {
                  const checked = selectedCourseIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 cursor-pointer font-medium transition-colors ${
                        checked
                          ? 'border-[#0061F2] bg-blue-50 text-[#0052CC]'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCourse(c.id)}
                        className="rounded border-slate-300 text-[#0061F2]"
                      />
                      <span>{c.name} ({c.code})</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Applicable Regulations */}
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1.5">
              Applicable Regulations <span className="text-rose-600">*</span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {regulationChoices.map((reg) => {
                const checked = selectedRegulations.includes(reg);
                return (
                  <label
                    key={reg}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 cursor-pointer font-medium transition-colors ${
                      checked
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleRegulation(reg)}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>{reg}</span>
                  </label>
                );
              })}
              <div className="inline-flex items-center gap-1">
                <input
                  value={newRegulationCode}
                  onChange={(e) => setNewRegulationCode(e.target.value)}
                  placeholder="Add e.g. R23"
                  className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-xs uppercase"
                />
                <button
                  type="button"
                  disabled={addingReg || !newRegulationCode.trim()}
                  onClick={() => void handleAddRegulation()}
                  className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  + Add
                </button>
              </div>
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            <label className="block font-semibold text-slate-700 mb-1">Calendar Description (Optional)</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Institutional guidelines, semester commencement notes, attendance cutoff reminders..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
        </div>
      </Card>

      {/* SECTION B: Year-wise Examination Schedule */}
      <Card
        title="B. Year-wise Examination Schedule (1st – 4th Year)"
        subtitle="Configure Mid 1, Mid 2, and Semester Examination windows separately for Semester 1 and Semester 2 under each Course and Year."
        topAccent="cyan"
      >
        {selectedCourseIds.length === 0 ? (
          <p className="text-xs text-slate-500">Select at least one Applicable Course in Section A to configure its year-wise examination schedules.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
              {selectedCourseIds.map((cid) => {
                const c = refs.courses.find((x) => x.id === cid);
                if (!c) return null;
                const active = activeCourseTabId === cid;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => {
                      ensureCourseScheduleInitialized(cid);
                      setActiveCourseTabId(cid);
                    }}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#0061F2] text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {c.name} ({c.code})
                  </button>
                );
              })}
            </div>

            {activeCourse && activeCourseBlocks && (
              <div className="space-y-4">
                {([1, 2, 3, 4] as const).map((yr) => {
                  const blk = activeCourseBlocks[yr] ?? defaultYearBlock(yr, selectedRegulations[0] || '');
                  return (
                    <div
                      key={yr}
                      className="rounded-xl border border-slate-200 bg-slate-50/40 overflow-hidden"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                          <input
                            id={`cal-yr-${activeCourse.id}-${yr}-en`}
                            name={`calYr${yr}En`}
                            type="checkbox"
                            aria-label={`Enable ${yearLabel(yr)}`}
                            checked={blk.enabled}
                            onChange={(e) =>
                              updateYearBlock(activeCourse.id, yr, (prev) => ({ ...prev, enabled: e.target.checked }))
                            }
                            className="rounded border-slate-300 text-[#0061F2]"
                          />
                          <label htmlFor={`cal-yr-${activeCourse.id}-${yr}-en`} className="font-bold text-slate-900 text-sm cursor-pointer">
                            {activeCourse.name} — {yearLabel(yr)} — Regulation {blk.regulationName || 'Select'}
                          </label>
                        </div>

                        <div className="flex items-center gap-2">
                          <label htmlFor={`cal-yr-${activeCourse.id}-${yr}-reg`} className="text-[11px] font-semibold text-slate-600">Regulation:</label>
                          <Select
                            id={`cal-yr-${activeCourse.id}-${yr}-reg`}
                            aria-label={`${activeCourse.code} ${yearLabel(yr)} Regulation`}
                            value={blk.regulationName}
                            onChange={(e) =>
                              updateYearBlock(activeCourse.id, yr, (prev) => ({
                                ...prev,
                                regulationName: e.target.value,
                              }))
                            }
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                          >
                            <option value="">Select Regulation</option>
                            {regulationChoices.map((reg) => (
                              <option key={reg} value={reg}>{reg}</option>
                            ))}
                          </Select>
                        </div>
                      </div>

                      {blk.enabled && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                          {([
                            { semInYear: 1 as const, label: 'Semester 1 (Odd Semester)', slots: blk.semester1, accent: 'text-[#0052CC]' },
                            { semInYear: 2 as const, label: 'Semester 2 (Even Semester)', slots: blk.semester2, accent: 'text-emerald-700' },
                          ]).map((semPanel) => (
                            <div key={semPanel.semInYear} className="p-4 space-y-3 bg-white/80">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className={`text-xs font-bold uppercase tracking-wider ${semPanel.accent}`}>
                                  {semPanel.label}
                                </h4>
                                <span className="text-[10px] text-slate-500">
                                  Sem {(yr - 1) * 2 + semPanel.semInYear} context
                                </span>
                              </div>

                              <div className="space-y-2.5">
                                {semPanel.slots.map((slot, sIdx) => {
                                  const idxTyped = sIdx as 0 | 1 | 2;
                                  const badOrder = slot.startDate && slot.endDate && slot.endDate < slot.startDate;
                                  const outBounds =
                                    (slot.startDate && startDate && slot.startDate < startDate) ||
                                    (slot.endDate && endDate && slot.endDate > endDate);
                                  return (
                                    <div
                                      key={slot.scheduleSlot}
                                      className={`rounded-lg border p-2.5 text-xs space-y-2 ${
                                        badOrder || outBounds
                                          ? 'border-rose-300 bg-rose-50/40'
                                          : 'border-slate-200 bg-slate-50/70'
                                      }`}
                                    >
                                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                        <div className="sm:col-span-4">
                                          <label htmlFor={`cal-slot-${activeCourse.id}-y${yr}-s${semPanel.semInYear}-${sIdx}-title`} className="block text-[10px] font-semibold uppercase text-slate-500">
                                            Activity Name
                                          </label>
                                          <input
                                            id={`cal-slot-${activeCourse.id}-y${yr}-s${semPanel.semInYear}-${sIdx}-title`}
                                            name={`slotTitle_${yr}_${semPanel.semInYear}_${sIdx}`}
                                            value={slot.title}
                                            onChange={(e) =>
                                              updateSlot(activeCourse.id, yr, semPanel.semInYear, idxTyped, {
                                                title: e.target.value,
                                              })
                                            }
                                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-900"
                                          />
                                        </div>
                                        <div className="sm:col-span-4">
                                          <label htmlFor={`cal-slot-${activeCourse.id}-y${yr}-s${semPanel.semInYear}-${sIdx}-start`} className="block text-[10px] font-semibold uppercase text-slate-500">
                                            Start Date
                                          </label>
                                          <input
                                            id={`cal-slot-${activeCourse.id}-y${yr}-s${semPanel.semInYear}-${sIdx}-start`}
                                            name={`slotStart_${yr}_${semPanel.semInYear}_${sIdx}`}
                                            type="date"
                                            aria-label={`${activeCourse.code} Y${yr} S${semPanel.semInYear} ${slot.title} Start`}
                                            value={slot.startDate}
                                            onChange={(e) =>
                                              updateSlot(activeCourse.id, yr, semPanel.semInYear, idxTyped, {
                                                startDate: e.target.value,
                                                endDate: slot.endDate || e.target.value,
                                              })
                                            }
                                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1"
                                          />
                                        </div>
                                        <div className="sm:col-span-4">
                                          <label htmlFor={`cal-slot-${activeCourse.id}-y${yr}-s${semPanel.semInYear}-${sIdx}-end`} className="block text-[10px] font-semibold uppercase text-slate-500">
                                            End Date
                                          </label>
                                          <input
                                            id={`cal-slot-${activeCourse.id}-y${yr}-s${semPanel.semInYear}-${sIdx}-end`}
                                            name={`slotEnd_${yr}_${semPanel.semInYear}_${sIdx}`}
                                            type="date"
                                            aria-label={`${activeCourse.code} Y${yr} S${semPanel.semInYear} ${slot.title} End`}
                                            value={slot.endDate}
                                            onChange={(e) =>
                                              updateSlot(activeCourse.id, yr, semPanel.semInYear, idxTyped, {
                                                endDate: e.target.value,
                                              })
                                            }
                                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1"
                                          />
                                        </div>
                                      </div>
                                      <input
                                        id={`cal-slot-${activeCourse.id}-y${yr}-s${semPanel.semInYear}-${sIdx}-desc`}
                                        name={`slotDesc_${yr}_${semPanel.semInYear}_${sIdx}`}
                                        aria-label={`${activeCourse.code} Y${yr} S${semPanel.semInYear} ${slot.title} Instructions`}
                                        value={slot.description}
                                        onChange={(e) =>
                                          updateSlot(activeCourse.id, yr, semPanel.semInYear, idxTyped, {
                                            description: e.target.value,
                                          })
                                        }
                                        placeholder="Optional instructions or syllabus coverage notes..."
                                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700"
                                      />
                                      {(badOrder || outBounds) && (
                                        <p className="text-[11px] font-medium text-rose-700">
                                          {badOrder
                                            ? 'End date cannot precede start date.'
                                            : `Dates must fall within ${startDate} to ${endDate}.`}
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* SECTION C: Holidays */}
      <Card
        title="C. Holidays"
        subtitle="Add official national, state, festival, or institutional holidays within the academic year."
        topAccent="coral"
        action={
          <button
            type="button"
            onClick={() =>
              setHolidays((prev) => [
                ...prev,
                {
                  title: '',
                  startDate: startDate || '',
                  endDate: startDate || '',
                  holidayType: refs.holidayTypes[0] || 'National',
                  description: '',
                },
              ])
            }
            className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Holiday
          </button>
        }
      >
        {holidays.length === 0 ? (
          <p className="text-xs text-slate-500">No holidays added yet. Click &ldquo;Add Holiday&rdquo; to declare holidays inside {startDate} – {endDate}.</p>
        ) : (
          <div className="space-y-3 text-xs">
            {holidays.map((h, idx) => {
              const badBounds =
                (h.startDate && startDate && h.startDate < startDate) ||
                ((h.endDate || h.startDate) && endDate && (h.endDate || h.startDate) > endDate);
              return (
                <div
                  key={h.id ?? `hol-${idx}`}
                  className={`grid grid-cols-1 sm:grid-cols-12 gap-2.5 rounded-lg border p-3 items-start ${
                    badBounds ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="sm:col-span-3">
                    <label htmlFor={`cal-hol-${idx}-title`} className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Holiday Name</label>
                    <input
                      id={`cal-hol-${idx}-title`}
                      name={`holTitle_${idx}`}
                      value={h.title}
                      onChange={(e) =>
                        setHolidays((prev) => prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)))
                      }
                      placeholder="e.g. Republic Day"
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor={`cal-hol-${idx}-type`} className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Holiday Type</label>
                    <Select
                      id={`cal-hol-${idx}-type`}
                      aria-label={`Holiday ${idx + 1} Type`}
                      value={h.holidayType}
                      onChange={(e) =>
                        setHolidays((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, holidayType: e.target.value } : row)),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    >
                      {refs.holidayTypes.map((ht) => (
                        <option key={ht} value={ht}>{ht}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor={`cal-hol-${idx}-start`} className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Start Date</label>
                    <input
                      id={`cal-hol-${idx}-start`}
                      name={`holStart_${idx}`}
                      type="date"
                      value={h.startDate}
                      onChange={(e) =>
                        setHolidays((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, startDate: e.target.value, endDate: row.endDate || e.target.value } : row,
                          ),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">End Date</label>
                    <input
                      type="date"
                      value={h.endDate || h.startDate}
                      onChange={(e) =>
                        setHolidays((prev) => prev.map((row, i) => (i === idx ? { ...row, endDate: e.target.value } : row)))
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Description</label>
                    <input
                      value={h.description ?? ''}
                      onChange={(e) =>
                        setHolidays((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row)),
                        )
                      }
                      placeholder="Optional"
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                    />
                  </div>
                  <div className="sm:col-span-1 flex sm:justify-end sm:pt-5">
                    <button
                      type="button"
                      onClick={() => setHolidays((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-1.5 text-rose-600 hover:bg-rose-50"
                      aria-label="Remove holiday"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {badBounds && (
                    <p className="sm:col-span-12 text-[11px] font-semibold text-rose-700">
                      Holiday date must be within Academic Year ({startDate} to {endDate}).
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* SECTION D: Approved Examination Windows */}
      <Card
        title="D. Examination Windows"
        subtitle="Define approved examination periods. The Examination Controller uses these windows later to create detailed subject-wise timetables, shifts, and seating arrangements."
        topAccent="amber"
        action={
          <button
            type="button"
            onClick={() =>
              setExamWindows((prev) => [
                ...prev,
                {
                  title: '',
                  eventType: 'SEMESTER_END_EXAMINATION',
                  courseId: selectedCourseIds[0] || undefined,
                  yearNumber: undefined,
                  semesterId: undefined,
                  startDate: startDate || '',
                  endDate: startDate || '',
                  description: '',
                },
              ])
            }
            className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Examination Window
          </button>
        }
      >
        {examWindows.length === 0 ? (
          <p className="text-xs text-slate-500">
            No examination windows added yet. Add windows such as Internal, Practical, Semester-End, Supplementary, or Project Evaluation periods.
          </p>
        ) : (
          <div className="space-y-3 text-xs">
            {examWindows.map((w, idx) => {
              const badWinOrder = Boolean(w.startDate && w.endDate && w.endDate < w.startDate);
              const outOfWinRange = Boolean(
                (w.startDate && startDate && w.startDate < startDate) ||
                  (w.endDate && endDate && w.endDate > endDate),
              );
              return (
              <div
                key={w.id ?? `win-${idx}`}
                className={`grid grid-cols-1 sm:grid-cols-12 gap-2.5 rounded-lg border p-3 items-start ${
                  badWinOrder || outOfWinRange ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Window Name</label>
                  <input
                    value={w.title}
                    onChange={(e) =>
                      setExamWindows((prev) => prev.map((row, i) => (i === idx ? { ...row, title: e.target.value } : row)))
                    }
                    placeholder="e.g. Semester 3 End-Sem Window"
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Window Type</label>
                  <Select
                    aria-label={`Window ${idx + 1} Type`}
                    value={w.eventType}
                    onChange={(e) =>
                      setExamWindows((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, eventType: e.target.value as CalendarEventTypeApi } : row,
                        ),
                      )
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    {EXAM_WINDOW_TYPE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Course</label>
                  <Select
                    aria-label={`Window ${idx + 1} Course`}
                    value={w.courseId ?? ''}
                    onChange={(e) =>
                      setExamWindows((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, courseId: e.target.value || undefined } : row)),
                      )
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">All Courses</option>
                    {refs.courses.map((c) => (
                      <option key={c.id} value={c.id}>{c.code}</option>
                    ))}
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Academic Year</label>
                  <Select
                    aria-label={`Window ${idx + 1} Year`}
                    value={w.yearNumber ?? ''}
                    onChange={(e) =>
                      setExamWindows((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, yearNumber: e.target.value ? Number(e.target.value) : undefined } : row,
                        ),
                      )
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">All Years</option>
                    <option value="1">1st Year</option>
                    <option value="2">2nd Year</option>
                    <option value="3">3rd Year</option>
                    <option value="4">4th Year</option>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Semester</label>
                  <Select
                    aria-label={`Window ${idx + 1} Semester`}
                    value={w.semesterId ?? ''}
                    onChange={(e) =>
                      setExamWindows((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, semesterId: e.target.value || undefined } : row)),
                      )
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="">All Semesters</option>
                    {refs.semesters.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </Select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={w.startDate}
                    onChange={(e) =>
                      setExamWindows((prev) => prev.map((row, i) => (i === idx ? { ...row, startDate: e.target.value } : row)))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">End Date</label>
                  <input
                    type="date"
                    value={w.endDate}
                    onChange={(e) =>
                      setExamWindows((prev) => prev.map((row, i) => (i === idx ? { ...row, endDate: e.target.value } : row)))
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500 mb-1">Description (Optional)</label>
                  <input
                    value={w.description ?? ''}
                    onChange={(e) =>
                      setExamWindows((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row)),
                      )
                    }
                    placeholder="Controller instructions or window scope..."
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div className="sm:col-span-1 flex sm:justify-end sm:pt-5">
                  <button
                    type="button"
                    onClick={() => setExamWindows((prev) => prev.filter((_, i) => i !== idx))}
                    className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-1.5 text-rose-600 hover:bg-rose-50"
                    aria-label="Remove examination window"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {(badWinOrder || outOfWinRange) && (
                  <p className="sm:col-span-12 text-[11px] font-medium text-rose-600">
                    {badWinOrder
                      ? 'Window end date cannot be earlier than start date.'
                      : `Window dates must fall within Academic Year (${startDate} to ${endDate}).`}
                  </p>
                )}
              </div>
              );
            })}
          </div>
        )}
      </Card>

      {!isEditable && editingCalendar && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          This calendar is currently <strong>{editingCalendar.status}</strong> and is locked from direct edits. Withdraw a submitted calendar or use Authorized Amendment from the calendar list to make changes.
        </div>
      )}

      {/* Primary Bottom Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
        <div className="text-xs text-slate-600">
          <p className="font-semibold text-slate-900">Ready to save or submit for approval?</p>
          <p>Draft calendars can be edited freely. Submitting validates all required Mid-1, Mid-2, and Semester Examination windows before Admin approval and publication.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={submitting || !isEditable}
            onClick={() => void handleSaveDraft()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#0061F2] bg-white px-5 py-2.5 text-xs font-semibold text-[#0061F2] hover:bg-blue-50 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            Save Draft
          </button>
          <button
            type="button"
            disabled={submitting || !isEditable}
            onClick={handlePrePublishClick}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Validate &amp; Submit for Approval
          </button>
        </div>
      </div>

      {/* Confirmation Dialog before Submission */}
      <Modal
        open={confirmPublishOpen}
        onClose={() => !submitting && setConfirmPublishOpen(false)}
        title="Confirm Academic Calendar Submission"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4 text-xs text-slate-700">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">Submit for Institutional Approval</p>
              <p className="mt-0.5">
                Submitting <strong>{name}</strong> validates semester-wise Mid-1, Mid-2, and Semester Examination schedules and routes the calendar for Admin approval (Draft → Submitted → Approved → Published).
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
            <p><span className="text-slate-500">Calendar Name:</span> <strong>{name}</strong></p>
            <p>
              <span className="text-slate-500">Academic Year &amp; Bounds:</span>{' '}
              <strong>{refs.academicYears.find((y) => y.id === academicYearId)?.label ?? ''}</strong> ({startDate} → {endDate})
            </p>
            <p>
              <span className="text-slate-500">Applicable Courses:</span>{' '}
              <strong>
                {selectedCourseIds.map((cid) => refs.courses.find((c) => c.id === cid)?.code ?? cid).join(', ')}
              </strong>
            </p>
            <p>
              <span className="text-slate-500">Regulations:</span>{' '}
              <strong>{selectedRegulations.join(', ')}</strong>
            </p>
            <p>
              <span className="text-slate-500">Summary Counts:</span>{' '}
              <strong>{summaryCounts.yearCount}</strong> Year-wise Exam Entries ·{' '}
              <strong>{summaryCounts.holidayCount}</strong> Holidays ·{' '}
              <strong>{summaryCounts.windowCount}</strong> Examination Windows
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmPublishOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirmSubmit()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? 'Validating & Submitting...' : 'Confirm & Submit Calendar'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
