import { AcademicCalendarEventType } from '@prisma/client';

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface CalendarValidationIssue {
  field: string;
  message: string;
  semesterNumber?: number;
  yearNumber?: number;
  courseId?: string;
  eventId?: string;
  code: string;
}

export interface CalendarValidationResult {
  valid: boolean;
  errors: CalendarValidationIssue[];
  warnings: CalendarValidationIssue[];
}

export interface SemesterGenerationInput {
  semesterNumber: number; // 1..8
  semesterId?: string;
  yearNumber?: number; // 1..4
  semesterInYear?: number; // 1 (Odd) | 2 (Even)
  courseId?: string;
  departmentId?: string;
  branchId?: string;
  batchId?: string;
  regulationName?: string;
  semesterCommencementDate: string;
  classCommencementDate: string;
  mid1StartDate: string;
  mid1EndDate?: string;
  mid1DurationDays?: number;
  mid2StartDate: string;
  mid2EndDate?: string;
  mid2DurationDays?: number;
  practicalStartDate?: string;
  practicalEndDate?: string;
  practicalDurationDays?: number;
  semExamStartDate: string;
  semExamEndDate?: string;
  semExamDurationDays?: number;
  semesterEndDate?: string;
  resultPublicationDate?: string;
  resultPublicationEndDate?: string;
  academicBreakStartDate?: string;
  academicBreakEndDate?: string;
  academicBreakDurationDays?: number;
  academicBreakTitle?: string;
  vacationStartDate?: string;
  vacationEndDate?: string;
  vacationDurationDays?: number;
  vacationTitle?: string;
  reopeningDate?: string;
  reopeningTitle?: string;
}

export interface NamedPeriodInput {
  id?: string;
  title: string;
  startDate: string;
  endDate?: string;
  durationDays?: number;
  holidayType?: string;
  description?: string;
  courseId?: string;
  departmentId?: string;
  branchId?: string;
  semesterId?: string;
  batchId?: string;
}

export interface GenerateCalendarInput {
  name: string;
  academicYearId: string;
  startDate: string;
  endDate: string;
  description?: string;
  applicableCourseIds?: string[];
  applicableDepartmentIds?: string[];
  applicableBatchIds?: string[];
  applicableRegulations?: string[];
  semesters: SemesterGenerationInput[];
  holidays?: NamedPeriodInput[];
  vacations?: NamedPeriodInput[];
  academicBreaks?: NamedPeriodInput[];
  reopeningDates?: NamedPeriodInput[];
}

export interface GeneratedCalendarEventDraft {
  title: string;
  eventType: AcademicCalendarEventType;
  eventCategory: string;
  yearNumber: number | null;
  semesterInYear: number | null;
  regulationName: string | null;
  scheduleSlot: string | null;
  holidayType: string | null;
  courseId: string | null;
  departmentId: string | null;
  branchId: string | null;
  semesterId: string | null;
  batchId: string | null;
  startDate: string;
  endDate: string;
  description: string;
  instructions: string | null;
}

export function isValidIsoDate(value?: string | null): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const base = new Date(`${isoDate}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

/**
 * Resolves inclusive endDate from explicit endDate or durationDays (no hardcoded fallback durations).
 */
export function resolveEndDateFromDuration(
  startDate: string,
  endDate: string | undefined,
  durationDays: number | undefined,
  field: string,
  label: string,
  errors: CalendarValidationIssue[]
): string {
  if (endDate && endDate.trim()) {
    return endDate.trim();
  }
  if (durationDays !== undefined && durationDays !== null) {
    const d = Number(durationDays);
    if (!Number.isInteger(d) || d < 1) {
      errors.push({
        field,
        code: 'INVALID_DURATION',
        message: `${label} duration must be a positive integer of days.`,
      });
      return startDate;
    }
    if (!isValidIsoDate(startDate)) return startDate;
    return addDaysIso(startDate, d - 1);
  }
  errors.push({
    field,
    code: 'MISSING_END_DATE_OR_DURATION',
    message: `${label} requires either an explicit End Date or a Duration (days).`,
  });
  return startDate;
}

function datesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && aEnd >= bStart;
}

/**
 * Generates configurable Academic Calendar events from user-supplied dates and durations
 * across Semester Commencement, Class Commencement, Mid-1, Mid-2, Practicals, Semester Exam,
 * Result Publication, Holidays, Vacations, Academic Breaks, and Reopening Dates.
 */
export function generateAcademicCalendarEvents(
  input: GenerateCalendarInput,
  semIdByNumber: Map<number, string>
): { events: GeneratedCalendarEventDraft[]; errors: CalendarValidationIssue[] } {
  const errors: CalendarValidationIssue[] = [];
  const events: GeneratedCalendarEventDraft[] = [];

  if (!input.name?.trim()) {
    errors.push({ field: 'name', code: 'REQUIRED', message: 'Academic Calendar name is required.' });
  }
  if (!input.academicYearId?.trim()) {
    errors.push({ field: 'academicYearId', code: 'REQUIRED', message: 'Academic Year is required.' });
  }
  if (!isValidIsoDate(input.startDate)) {
    errors.push({ field: 'startDate', code: 'INVALID_DATE', message: 'Valid Academic Calendar start date is required.' });
  }
  if (!isValidIsoDate(input.endDate)) {
    errors.push({ field: 'endDate', code: 'INVALID_DATE', message: 'Valid Academic Calendar end date is required.' });
  }
  if (isValidIsoDate(input.startDate) && isValidIsoDate(input.endDate) && input.endDate <= input.startDate) {
    errors.push({
      field: 'endDate',
      code: 'INVALID_DATE_RANGE',
      message: `Calendar end date (${input.endDate}) must be later than start date (${input.startDate}).`,
    });
  }
  if (!Array.isArray(input.semesters) || input.semesters.length === 0) {
    errors.push({
      field: 'semesters',
      code: 'REQUIRED',
      message: 'Configure at least one applicable semester to generate the Academic Calendar.',
    });
  }

  const defaultCourseId = input.applicableCourseIds?.[0] ?? null;
  const defaultDeptId = input.applicableDepartmentIds?.[0] ?? null;
  const defaultBatchId = input.applicableBatchIds?.[0] ?? null;
  const defaultReg = input.applicableRegulations?.[0] ?? null;

  for (let i = 0; i < (input.semesters ?? []).length; i++) {
    const sem = input.semesters[i];
    const semNum = sem.semesterNumber;
    if (!Number.isInteger(semNum) || semNum < 1 || semNum > 12) {
      errors.push({
        field: `semesters.${i}.semesterNumber`,
        code: 'INVALID_SEMESTER',
        message: `Semester entry #${i + 1} has invalid semester number (${semNum}).`,
      });
      continue;
    }
    const yearNumber = sem.yearNumber ?? Math.ceil(semNum / 2);
    const semesterInYear = sem.semesterInYear ?? (semNum % 2 === 1 ? 1 : 2);
    const resolvedSemId = sem.semesterId || semIdByNumber.get(semNum) || null;
    const courseId = sem.courseId || defaultCourseId;
    const departmentId = sem.departmentId || defaultDeptId;
    const branchId = sem.branchId || null;
    const batchId = sem.batchId || defaultBatchId;
    const regulationName = sem.regulationName?.trim() || defaultReg;
    const prefix = `semesters.${semNum}`;
    const semTitlePrefix = `Semester ${semNum}`;

    const common = {
      yearNumber,
      semesterInYear,
      regulationName,
      courseId,
      departmentId,
      branchId,
      semesterId: resolvedSemId,
      batchId,
    };

    if (!isValidIsoDate(sem.semesterCommencementDate)) {
      errors.push({
        field: `${prefix}.semesterCommencementDate`,
        semesterNumber: semNum,
        yearNumber,
        code: 'REQUIRED',
        message: `${semTitlePrefix}: Semester commencement date is required.`,
      });
    } else {
      events.push({
        ...common,
        title: `${semTitlePrefix} Commencement`,
        eventType: AcademicCalendarEventType.SEMESTER_START,
        eventCategory: 'ACADEMIC_MILESTONE',
        scheduleSlot: null,
        holidayType: null,
        startDate: sem.semesterCommencementDate,
        endDate: sem.semesterCommencementDate,
        description: `Commencement of ${semTitlePrefix}`,
        instructions: null,
      });
    }

    if (!isValidIsoDate(sem.classCommencementDate)) {
      errors.push({
        field: `${prefix}.classCommencementDate`,
        semesterNumber: semNum,
        yearNumber,
        code: 'REQUIRED',
        message: `${semTitlePrefix}: Class commencement date is required.`,
      });
    } else {
      events.push({
        ...common,
        title: `${semTitlePrefix} Class Commencement`,
        eventType: AcademicCalendarEventType.CLASS_COMMENCEMENT,
        eventCategory: 'ACADEMIC_MILESTONE',
        scheduleSlot: null,
        holidayType: null,
        startDate: sem.classCommencementDate,
        endDate: sem.classCommencementDate,
        description: `Regular classwork begins for ${semTitlePrefix}`,
        instructions: null,
      });
    }

    if (!isValidIsoDate(sem.mid1StartDate)) {
      errors.push({
        field: `${prefix}.mid1StartDate`,
        semesterNumber: semNum,
        yearNumber,
        code: 'REQUIRED',
        message: `${semTitlePrefix}: Mid-1 examination start date is required.`,
      });
    } else {
      const mid1End = resolveEndDateFromDuration(
        sem.mid1StartDate,
        sem.mid1EndDate,
        sem.mid1DurationDays,
        `${prefix}.mid1DurationDays`,
        `${semTitlePrefix} Mid-1`,
        errors
      );
      events.push({
        ...common,
        title: `Mid 1 (${semTitlePrefix})`,
        eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT,
        eventCategory: 'YEAR_EXAM_SCHEDULE',
        scheduleSlot: 'MID_1',
        holidayType: null,
        startDate: sem.mid1StartDate,
        endDate: mid1End,
        description: `First Internal Examination (Mid-1) for ${semTitlePrefix}`,
        instructions: 'First Internal Examination window',
      });
    }

    if (!isValidIsoDate(sem.mid2StartDate)) {
      errors.push({
        field: `${prefix}.mid2StartDate`,
        semesterNumber: semNum,
        yearNumber,
        code: 'REQUIRED',
        message: `${semTitlePrefix}: Mid-2 examination start date is required.`,
      });
    } else {
      const mid2End = resolveEndDateFromDuration(
        sem.mid2StartDate,
        sem.mid2EndDate,
        sem.mid2DurationDays,
        `${prefix}.mid2DurationDays`,
        `${semTitlePrefix} Mid-2`,
        errors
      );
      events.push({
        ...common,
        title: `Mid 2 (${semTitlePrefix})`,
        eventType: AcademicCalendarEventType.INTERNAL_ASSESSMENT,
        eventCategory: 'YEAR_EXAM_SCHEDULE',
        scheduleSlot: 'MID_2',
        holidayType: null,
        startDate: sem.mid2StartDate,
        endDate: mid2End,
        description: `Second Internal Examination (Mid-2) for ${semTitlePrefix}`,
        instructions: 'Second Internal Examination window',
      });
    }

    if (sem.practicalStartDate?.trim()) {
      if (!isValidIsoDate(sem.practicalStartDate)) {
        errors.push({
          field: `${prefix}.practicalStartDate`,
          semesterNumber: semNum,
          yearNumber,
          code: 'INVALID_DATE',
          message: `${semTitlePrefix}: Practical examination start date is invalid.`,
        });
      } else {
        const pracEnd = resolveEndDateFromDuration(
          sem.practicalStartDate,
          sem.practicalEndDate,
          sem.practicalDurationDays,
          `${prefix}.practicalDurationDays`,
          `${semTitlePrefix} Practicals`,
          errors
        );
        events.push({
          ...common,
          title: `${semTitlePrefix} Practical Examinations`,
          eventType: AcademicCalendarEventType.PRACTICAL_EXAMINATION,
          eventCategory: 'EXAM_WINDOW',
          scheduleSlot: 'PRACTICAL',
          holidayType: null,
          startDate: sem.practicalStartDate,
          endDate: pracEnd,
          description: `Laboratory and practical viva-voce examinations for ${semTitlePrefix}`,
          instructions: null,
        });
      }
    }

    if (!isValidIsoDate(sem.semExamStartDate)) {
      errors.push({
        field: `${prefix}.semExamStartDate`,
        semesterNumber: semNum,
        yearNumber,
        code: 'REQUIRED',
        message: `${semTitlePrefix}: Semester Examination start date is required.`,
      });
    } else {
      const semExamEnd = resolveEndDateFromDuration(
        sem.semExamStartDate,
        sem.semExamEndDate,
        sem.semExamDurationDays,
        `${prefix}.semExamDurationDays`,
        `${semTitlePrefix} Semester Examination`,
        errors
      );
      events.push({
        ...common,
        title: `Semester ${semNum} Examination`,
        eventType: AcademicCalendarEventType.SEMESTER_END_EXAMINATION,
        eventCategory: 'YEAR_EXAM_SCHEDULE',
        scheduleSlot: 'SEMESTER_EXAM',
        holidayType: null,
        startDate: sem.semExamStartDate,
        endDate: semExamEnd,
        description: `End-Semester Examination for ${semTitlePrefix}`,
        instructions: 'End-Semester Examination window',
      });
    }

    if (sem.semesterEndDate?.trim()) {
      if (!isValidIsoDate(sem.semesterEndDate)) {
        errors.push({
          field: `${prefix}.semesterEndDate`,
          semesterNumber: semNum,
          yearNumber,
          code: 'INVALID_DATE',
          message: `${semTitlePrefix}: Semester end date is invalid.`,
        });
      } else {
        events.push({
          ...common,
          title: `${semTitlePrefix} Closure`,
          eventType: AcademicCalendarEventType.SEMESTER_END,
          eventCategory: 'ACADEMIC_MILESTONE',
          scheduleSlot: null,
          holidayType: null,
          startDate: sem.semesterEndDate,
          endDate: sem.semesterEndDate,
          description: `Conclusion of ${semTitlePrefix}`,
          instructions: null,
        });
      }
    }

    if (sem.resultPublicationDate?.trim()) {
      if (!isValidIsoDate(sem.resultPublicationDate)) {
        errors.push({
          field: `${prefix}.resultPublicationDate`,
          semesterNumber: semNum,
          yearNumber,
          code: 'INVALID_DATE',
          message: `${semTitlePrefix}: Result publication date is invalid.`,
        });
      } else {
        const resEnd = sem.resultPublicationEndDate?.trim() || sem.resultPublicationDate;
        events.push({
          ...common,
          title: `${semTitlePrefix} Result Publication`,
          eventType: AcademicCalendarEventType.RESULT_PUBLICATION,
          eventCategory: 'ACADEMIC_MILESTONE',
          scheduleSlot: null,
          holidayType: null,
          startDate: sem.resultPublicationDate,
          endDate: resEnd,
          description: `Target date for publishing ${semTitlePrefix} examination results`,
          instructions: null,
        });
      }
    }

    if (sem.academicBreakStartDate?.trim()) {
      if (!isValidIsoDate(sem.academicBreakStartDate)) {
        errors.push({
          field: `${prefix}.academicBreakStartDate`,
          semesterNumber: semNum,
          yearNumber,
          code: 'INVALID_DATE',
          message: `${semTitlePrefix}: Academic break start date is invalid.`,
        });
      } else {
        const breakEnd = resolveEndDateFromDuration(
          sem.academicBreakStartDate,
          sem.academicBreakEndDate,
          sem.academicBreakDurationDays,
          `${prefix}.academicBreakDurationDays`,
          `${semTitlePrefix} Academic Break`,
          errors
        );
        events.push({
          ...common,
          title: sem.academicBreakTitle?.trim() || `${semTitlePrefix} Academic Break`,
          eventType: AcademicCalendarEventType.ACADEMIC_BREAK,
          eventCategory: 'BREAK',
          scheduleSlot: null,
          holidayType: null,
          startDate: sem.academicBreakStartDate,
          endDate: breakEnd,
          description: `Academic break for ${semTitlePrefix}`,
          instructions: null,
        });
      }
    }

    if (sem.vacationStartDate?.trim()) {
      if (!isValidIsoDate(sem.vacationStartDate)) {
        errors.push({
          field: `${prefix}.vacationStartDate`,
          semesterNumber: semNum,
          yearNumber,
          code: 'INVALID_DATE',
          message: `${semTitlePrefix}: Vacation start date is invalid.`,
        });
      } else {
        const vacEnd = resolveEndDateFromDuration(
          sem.vacationStartDate,
          sem.vacationEndDate,
          sem.vacationDurationDays,
          `${prefix}.vacationDurationDays`,
          `${semTitlePrefix} Vacation`,
          errors
        );
        events.push({
          ...common,
          title: sem.vacationTitle?.trim() || `${semTitlePrefix} Vacation`,
          eventType: AcademicCalendarEventType.VACATION,
          eventCategory: 'VACATION',
          scheduleSlot: null,
          holidayType: null,
          startDate: sem.vacationStartDate,
          endDate: vacEnd,
          description: `Semester vacation after ${semTitlePrefix}`,
          instructions: null,
        });
      }
    }

    if (sem.reopeningDate?.trim()) {
      if (!isValidIsoDate(sem.reopeningDate)) {
        errors.push({
          field: `${prefix}.reopeningDate`,
          semesterNumber: semNum,
          yearNumber,
          code: 'INVALID_DATE',
          message: `${semTitlePrefix}: Reopening date is invalid.`,
        });
      } else {
        events.push({
          ...common,
          title: sem.reopeningTitle?.trim() || `Reopening After ${semTitlePrefix}`,
          eventType: AcademicCalendarEventType.REOPENING_DATE,
          eventCategory: 'ACADEMIC_MILESTONE',
          scheduleSlot: null,
          holidayType: null,
          startDate: sem.reopeningDate,
          endDate: sem.reopeningDate,
          description: `College reopening date following ${semTitlePrefix}`,
          instructions: null,
        });
      }
    }
  }

  const pushGlobalPeriods = (
    items: NamedPeriodInput[] | undefined,
    eventType: AcademicCalendarEventType,
    eventCategory: string,
    fieldPrefix: string,
    defaultHolidayType: string | null = null
  ) => {
    for (let i = 0; i < (items ?? []).length; i++) {
      const p = items![i];
      if (!p.title?.trim()) {
        errors.push({
          field: `${fieldPrefix}.${i}.title`,
          code: 'REQUIRED',
          message: `${fieldPrefix} #${i + 1}: Title is required.`,
        });
        continue;
      }
      if (!isValidIsoDate(p.startDate)) {
        errors.push({
          field: `${fieldPrefix}.${i}.startDate`,
          code: 'INVALID_DATE',
          message: `${p.title}: Valid start date is required.`,
        });
        continue;
      }
      const pEnd = p.endDate?.trim()
        ? p.endDate.trim()
        : p.durationDays !== undefined
          ? resolveEndDateFromDuration(
              p.startDate,
              p.endDate,
              p.durationDays,
              `${fieldPrefix}.${i}.durationDays`,
              p.title,
              errors
            )
          : p.startDate;
      events.push({
        title: p.title.trim(),
        eventType,
        eventCategory,
        yearNumber: null,
        semesterInYear: null,
        regulationName: null,
        scheduleSlot: null,
        holidayType: defaultHolidayType ? p.holidayType?.trim() || defaultHolidayType : null,
        courseId: p.courseId ?? null,
        departmentId: p.departmentId ?? null,
        branchId: p.branchId ?? null,
        semesterId: p.semesterId ?? null,
        batchId: p.batchId ?? null,
        startDate: p.startDate,
        endDate: pEnd,
        description: p.description?.trim() ?? '',
        instructions: null,
      });
    }
  };

  pushGlobalPeriods(input.holidays, AcademicCalendarEventType.HOLIDAY, 'HOLIDAY', 'holidays', 'Institutional');
  pushGlobalPeriods(input.vacations, AcademicCalendarEventType.VACATION, 'VACATION', 'vacations');
  pushGlobalPeriods(input.academicBreaks, AcademicCalendarEventType.ACADEMIC_BREAK, 'BREAK', 'academicBreaks');
  pushGlobalPeriods(input.reopeningDates, AcademicCalendarEventType.REOPENING_DATE, 'ACADEMIC_MILESTONE', 'reopeningDates');

  return { events, errors };
}

export interface ValidatableCalendarEvent {
  id?: string;
  title: string;
  eventType: AcademicCalendarEventType;
  eventCategory?: string | null;
  yearNumber?: number | null;
  semesterInYear?: number | null;
  regulationName?: string | null;
  scheduleSlot?: string | null;
  courseId?: string | null;
  branchId?: string | null;
  semesterId?: string | null;
  semester?: { number?: number; label?: string } | null;
  startDate: string;
  endDate: string;
}

/**
 * Performs comprehensive validation for an Academic Calendar:
 * - Mandatory metadata and ISO date order
 * - Academic Year date bounds (when defined on AcademicYear)
 * - Calendar date bounds for every event
 * - Presence of Mid-1, Mid-2, and Semester Examination events for every applicable semester
 * - Strict semester-wise activity sequence & Odd->Even chronology
 * - Overlapping examination & holiday/vacation/break collision checks
 */
export function validateAcademicCalendarData(params: {
  name?: string | null;
  academicYearId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  academicYearStartDate?: string | null;
  academicYearEndDate?: string | null;
  applicableRegulations?: string[];
  applicabilities?: Array<{ courseId: string; regulationName?: string | null; academicYearLevel?: number | null }>;
  expectedSemesterNumbers?: number[];
  requireExamCompleteness?: boolean;
  events: ValidatableCalendarEvent[];
}): CalendarValidationResult {
  const errors: CalendarValidationIssue[] = [];
  const warnings: CalendarValidationIssue[] = [];

  if (!params.name?.trim()) {
    errors.push({ field: 'name', code: 'REQUIRED', message: 'Academic Calendar name is required.' });
  }
  if (!params.academicYearId?.trim()) {
    errors.push({ field: 'academicYearId', code: 'REQUIRED', message: 'Academic Year selection is required.' });
  }
  if (!isValidIsoDate(params.startDate)) {
    errors.push({ field: 'startDate', code: 'INVALID_DATE', message: 'Academic Calendar start date must be a valid YYYY-MM-DD date.' });
  }
  if (!isValidIsoDate(params.endDate)) {
    errors.push({ field: 'endDate', code: 'INVALID_DATE', message: 'Academic Calendar end date must be a valid YYYY-MM-DD date.' });
  }
  if (isValidIsoDate(params.startDate) && isValidIsoDate(params.endDate) && params.endDate < params.startDate) {
    errors.push({
      field: 'endDate',
      code: 'INVALID_DATE_RANGE',
      message: `Calendar end date (${params.endDate}) cannot precede start date (${params.startDate}).`,
    });
  }

  if (
    isValidIsoDate(params.academicYearStartDate) &&
    isValidIsoDate(params.academicYearEndDate) &&
    isValidIsoDate(params.startDate) &&
    isValidIsoDate(params.endDate)
  ) {
    if (params.startDate < params.academicYearStartDate || params.endDate > params.academicYearEndDate) {
      errors.push({
        field: 'startDate',
        code: 'OUTSIDE_ACADEMIC_YEAR',
        message: `Calendar period (${params.startDate} to ${params.endDate}) must fall inside configured Academic Year dates (${params.academicYearStartDate} to ${params.academicYearEndDate}).`,
      });
    }
  }

  if (params.events.length === 0) {
    errors.push({
      field: 'events',
      code: 'NO_EVENTS',
      message: 'Academic Calendar must contain at least one generated or configured activity before proceeding.',
    });
  }

  // Validate individual event dates & bounds
  for (const ev of params.events) {
    if (!ev.title?.trim()) {
      errors.push({
        field: `events.${ev.id ?? ev.startDate}.title`,
        eventId: ev.id,
        code: 'REQUIRED',
        message: 'Every calendar activity must have a title.',
      });
    }
    if (!isValidIsoDate(ev.startDate) || !isValidIsoDate(ev.endDate)) {
      errors.push({
        field: `events.${ev.id ?? ev.title}`,
        eventId: ev.id,
        code: 'INVALID_DATE',
        message: `Activity "${ev.title}" has invalid start/end date (${ev.startDate} to ${ev.endDate}).`,
      });
      continue;
    }
    if (ev.endDate < ev.startDate) {
      errors.push({
        field: `events.${ev.id ?? ev.title}`,
        eventId: ev.id,
        code: 'INVALID_DATE_RANGE',
        message: `Activity "${ev.title}": end date (${ev.endDate}) cannot precede start date (${ev.startDate}).`,
      });
    }
    if (isValidIsoDate(params.startDate) && isValidIsoDate(params.endDate)) {
      if (ev.startDate < params.startDate || ev.endDate > params.endDate) {
        errors.push({
          field: `events.${ev.id ?? ev.title}`,
          eventId: ev.id,
          code: 'OUT_OF_CALENDAR_BOUNDS',
          message: `Activity "${ev.title}" (${ev.startDate} to ${ev.endDate}) falls outside calendar bounds (${params.startDate} to ${params.endDate}).`,
        });
      }
    }
  }

  const EXAM_TYPES = new Set<AcademicCalendarEventType>([
    AcademicCalendarEventType.INTERNAL_ASSESSMENT,
    AcademicCalendarEventType.PRACTICAL_EXAMINATION,
    AcademicCalendarEventType.SEMESTER_END_EXAMINATION,
  ]);

  const NON_WORKING_TYPES = new Set<AcademicCalendarEventType>([
    AcademicCalendarEventType.HOLIDAY,
    AcademicCalendarEventType.VACATION,
    AcademicCalendarEventType.ACADEMIC_BREAK,
  ]);

  const classifySlot = (ev: ValidatableCalendarEvent): 'MID_1' | 'MID_2' | 'SEMESTER_EXAM' | 'PRACTICAL' | null => {
    if (ev.scheduleSlot === 'MID_1' || ev.scheduleSlot === 'MID_2' || ev.scheduleSlot === 'SEMESTER_EXAM' || ev.scheduleSlot === 'PRACTICAL') {
      return ev.scheduleSlot;
    }
    if (ev.eventType === AcademicCalendarEventType.SEMESTER_END_EXAMINATION) return 'SEMESTER_EXAM';
    if (ev.eventType === AcademicCalendarEventType.PRACTICAL_EXAMINATION) return 'PRACTICAL';
    if (ev.eventType === AcademicCalendarEventType.INTERNAL_ASSESSMENT) {
      const t = ev.title.toLowerCase();
      if (t.includes('mid 2') || t.includes('mid-2') || t.includes('second')) return 'MID_2';
      if (t.includes('mid 1') || t.includes('mid-1') || t.includes('first') || t.includes('mid')) return 'MID_1';
    }
    return null;
  };

  // Group events by (course, year, reg) and also by global semester number to check Odd/Even sequences & completeness
  const getSemNumber = (ev: ValidatableCalendarEvent): number | null => {
    if (ev.semester?.number) return ev.semester.number;
    if (ev.yearNumber && ev.semesterInYear) return (ev.yearNumber - 1) * 2 + ev.semesterInYear;
    if (ev.semesterInYear) return ev.semesterInYear;
    return null;
  };

  // Collect distinct regulations per (courseId, yr) so regulation-less Exam Windows don't create phantom empty-regulation buckets
  const regsByCourseYear = new Map<string, Set<string>>();
  for (const ev of params.events) {
    const semNum = getSemNumber(ev);
    const yr = ev.yearNumber ?? (semNum ? Math.ceil(semNum / 2) : null);
    if (!yr && !semNum && !ev.courseId) continue;
    const reg = ev.regulationName?.trim() ?? '';
    if (!reg) continue;
    const cyKey = `${ev.courseId ?? 'ALL'}:${yr ?? 0}`;
    const set = regsByCourseYear.get(cyKey) ?? new Set<string>();
    set.add(reg);
    regsByCourseYear.set(cyKey, set);
  }

  const scopeGroups = new Map<string, ValidatableCalendarEvent[]>();
  for (const ev of params.events) {
    const semNum = getSemNumber(ev);
    const yr = ev.yearNumber ?? (semNum ? Math.ceil(semNum / 2) : null);
    if (!yr && !semNum && !ev.courseId) continue;
    const cyKey = `${ev.courseId ?? 'ALL'}:${yr ?? 0}`;
    const knownRegs = regsByCourseYear.get(cyKey);
    const targetRegs = ev.regulationName?.trim()
      ? [ev.regulationName.trim()]
      : knownRegs && knownRegs.size > 0
        ? Array.from(knownRegs)
        : [''];
    for (const reg of targetRegs) {
      const key = `${cyKey}:${reg}`;
      const arr = scopeGroups.get(key) ?? [];
      arr.push(ev);
      scopeGroups.set(key, arr);
    }
  }

  for (const [groupKey, groupEvents] of scopeGroups.entries()) {
    // Check each semester present in this course+year+reg group (1 and 2)
    for (const semIdx of [1, 2]) {
      const semEvents = groupEvents.filter((ev) => {
        const sInYr = ev.semesterInYear ?? (ev.semester?.number ? (ev.semester.number % 2 === 1 ? 1 : 2) : null);
        return sInYr === semIdx;
      });
      if (semEvents.length === 0) continue;

      const sampleYr = semEvents.find((e) => e.yearNumber)?.yearNumber ?? undefined;
      const semNum = sampleYr ? (sampleYr - 1) * 2 + semIdx : undefined;
      const label = `${groupKey} (Sem ${semNum ?? semIdx})`;

      const semStart = semEvents.find((e) => e.eventType === AcademicCalendarEventType.SEMESTER_START);
      const classStart = semEvents.find((e) => e.eventType === AcademicCalendarEventType.CLASS_COMMENCEMENT);
      const mid1 = semEvents.find((e) => classifySlot(e) === 'MID_1');
      const mid2 = semEvents.find((e) => classifySlot(e) === 'MID_2');
      const practical = semEvents.find((e) => classifySlot(e) === 'PRACTICAL');
      const semExam = semEvents.find((e) => classifySlot(e) === 'SEMESTER_EXAM');
      const resultPub = semEvents.find((e) => e.eventType === AcademicCalendarEventType.RESULT_PUBLICATION);

      const isProjectOnlyWindow = semEvents.every(
        (e) =>
          e.eventType === AcademicCalendarEventType.PROJECT_EVALUATION ||
          e.eventType === AcademicCalendarEventType.COLLEGE_EVENT ||
          e.eventType === AcademicCalendarEventType.OTHER_ACADEMIC_ACTIVITY ||
          e.eventType === AcademicCalendarEventType.SUPPLEMENTARY_EXAMINATION
      );
      const hasStructuredExamActivity = !isProjectOnlyWindow && Boolean(
        mid1 || mid2 || semExam || semStart || classStart
      );
      if (hasStructuredExamActivity && params.requireExamCompleteness) {
        if (!mid1) {
          errors.push({
            field: `semesters.${semNum ?? semIdx}.mid1`,
            semesterNumber: semNum,
            yearNumber: sampleYr,
            code: 'MISSING_MID_1',
            message: `${label}: Missing mandatory Mid-1 (First Internal Examination) event.`,
          });
        }
        if (!mid2) {
          errors.push({
            field: `semesters.${semNum ?? semIdx}.mid2`,
            semesterNumber: semNum,
            yearNumber: sampleYr,
            code: 'MISSING_MID_2',
            message: `${label}: Missing mandatory Mid-2 (Second Internal Examination) event.`,
          });
        }
        if (!semExam) {
          errors.push({
            field: `semesters.${semNum ?? semIdx}.semExam`,
            semesterNumber: semNum,
            yearNumber: sampleYr,
            code: 'MISSING_SEMESTER_EXAM',
            message: `${label}: Missing mandatory Semester Examination (End-Semester) event.`,
          });
        }
      }

      if (semStart && classStart && classStart.startDate < semStart.startDate) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.classCommencementDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'SEQUENCE_ERROR',
          message: `${label}: Class commencement (${classStart.startDate}) cannot precede semester commencement (${semStart.startDate}).`,
        });
      }
      if (classStart && mid1 && mid1.startDate < classStart.startDate) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.mid1StartDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'SEQUENCE_ERROR',
          message: `${label}: Mid-1 (${mid1.startDate}) cannot start before class commencement (${classStart.startDate}).`,
        });
      }
      if (mid1 && mid2 && mid2.startDate <= mid1.endDate) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.mid2StartDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'SEQUENCE_OVERLAP',
          message: `${label}: Mid 2 (${mid2.startDate}) cannot start on or before Mid 1 ends (${mid1.endDate}).`,
        });
      }
      if (mid2 && semExam && semExam.startDate <= mid2.endDate) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.semExamStartDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'SEQUENCE_OVERLAP',
          message: `${label}: Semester Examination (${semExam.startDate}) cannot start on or before Mid 2 ends (${mid2.endDate}).`,
        });
      }
      if (mid1 && semExam && semExam.startDate <= mid1.endDate) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.semExamStartDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'SEQUENCE_OVERLAP',
          message: `${label}: Semester Examination (${semExam.startDate}) cannot start on or before Mid 1 ends (${mid1.endDate}).`,
        });
      }
      if (practical && mid1 && datesOverlap(practical.startDate, practical.endDate, mid1.startDate, mid1.endDate)) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.practicalStartDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'OVERLAPPING_EXAMINATION',
          message: `${label}: Practical Examination (${practical.startDate} to ${practical.endDate}) overlaps Mid-1 (${mid1.startDate} to ${mid1.endDate}).`,
        });
      }
      if (practical && mid2 && datesOverlap(practical.startDate, practical.endDate, mid2.startDate, mid2.endDate)) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.practicalStartDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'OVERLAPPING_EXAMINATION',
          message: `${label}: Practical Examination (${practical.startDate} to ${practical.endDate}) overlaps Mid-2 (${mid2.startDate} to ${mid2.endDate}).`,
        });
      }
      if (practical && semExam && datesOverlap(practical.startDate, practical.endDate, semExam.startDate, semExam.endDate)) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.practicalStartDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'OVERLAPPING_EXAMINATION',
          message: `${label}: Practical Examination (${practical.startDate} to ${practical.endDate}) overlaps Semester Examination (${semExam.startDate} to ${semExam.endDate}).`,
        });
      }
      if (semExam && resultPub && resultPub.startDate < semExam.endDate) {
        errors.push({
          field: `semesters.${semNum ?? semIdx}.resultPublicationDate`,
          semesterNumber: semNum,
          yearNumber: sampleYr,
          code: 'SEQUENCE_ERROR',
          message: `${label}: Result publication (${resultPub.startDate}) cannot precede Semester Examination end (${semExam.endDate}).`,
        });
      }

      // Check overlapping examination windows within same semester (ignoring a matching EXAM_WINDOW paired with its own YEAR_EXAM_SCHEDULE of same type)
      const examEvents = semEvents.filter((e) => EXAM_TYPES.has(e.eventType));
      for (let i = 0; i < examEvents.length; i++) {
        for (let j = i + 1; j < examEvents.length; j++) {
          const a = examEvents[i];
          const b = examEvents[j];
          const isPairedWindow =
            a.eventType === b.eventType &&
            ((a.eventCategory === 'EXAM_WINDOW' && b.eventCategory === 'YEAR_EXAM_SCHEDULE') ||
              (b.eventCategory === 'EXAM_WINDOW' && a.eventCategory === 'YEAR_EXAM_SCHEDULE'));
          if (isPairedWindow) continue;
          if (datesOverlap(a.startDate, a.endDate, b.startDate, b.endDate)) {
            const msg = `${label}: Examination "${a.title}" (${a.startDate} to ${a.endDate}) overlaps "${b.title}" (${b.startDate} to ${b.endDate}).`;
            if (!errors.some((e) => e.message === msg)) {
              errors.push({
                field: `semesters.${semNum ?? semIdx}.overlap`,
                semesterNumber: semNum,
                yearNumber: sampleYr,
                code: 'OVERLAPPING_EXAMINATION',
                message: msg,
              });
            }
          }
        }
      }
    }

    // Check Odd semester (semesterInYear === 1) concludes before Even semester (semesterInYear === 2) starts
    const oddExams = groupEvents.filter(
      (e) => (e.semesterInYear ?? 1) === 1 && EXAM_TYPES.has(e.eventType)
    );
    const evenItems = groupEvents.filter((e) => e.semesterInYear === 2);
    const oddMaxExamEnd = oddExams.reduce((max, s) => (s.endDate > max ? s.endDate : max), '');
    const evenMinStart = evenItems.reduce((min, s) => (!min || s.startDate < min ? s.startDate : min), '');
    if (oddMaxExamEnd && evenMinStart && evenMinStart <= oddMaxExamEnd) {
      errors.push({
        field: `group.${groupKey}.semesterSequence`,
        code: 'SEMESTER_SEQUENCE_CONFLICT',
        message: `Semester sequence conflict (${groupKey}): Even semester starts (${evenMinStart}) before Odd semester examinations conclude (${oddMaxExamEnd}).`,
      });
    }
  }

  // Enforce missing expected semesters (e.g., all configured Semesters 1..8) when explicitly requested
  if (params.requireExamCompleteness && params.expectedSemesterNumbers?.length) {
    for (const semNum of params.expectedSemesterNumbers) {
      const yrNum = Math.ceil(semNum / 2);
      const semInYr = semNum % 2 === 1 ? 1 : 2;
      const semEvents = params.events.filter((e) => {
        const sNum = getSemNumber(e);
        return sNum === semNum || (e.yearNumber === yrNum && e.semesterInYear === semInYr);
      });
      if (semEvents.length === 0) {
        errors.push({
          field: `semesters.${semNum}`,
          semesterNumber: semNum,
          yearNumber: yrNum,
          code: 'MISSING_SEMESTER_SCHEDULE',
          message: `Semester ${semNum}: Missing Mid-1, Mid-2, and Semester Examination events.`,
        });
      }
    }
  }

  // Reject any examination overlapping declared Holidays, Vacations, or Academic Breaks
  const nonWorkingPeriods = params.events.filter((e) => NON_WORKING_TYPES.has(e.eventType));
  const allExamEvents = params.events.filter((e) => EXAM_TYPES.has(e.eventType));
  for (const examEv of allExamEvents) {
    for (const hol of nonWorkingPeriods) {
      if (datesOverlap(examEv.startDate, examEv.endDate, hol.startDate, hol.endDate)) {
        const typeLabel =
          hol.eventType === AcademicCalendarEventType.HOLIDAY
            ? 'Holiday'
            : hol.eventType === AcademicCalendarEventType.VACATION
              ? 'Vacation'
              : 'Academic Break';
        errors.push({
          field: `events.${examEv.id ?? examEv.title}`,
          eventId: examEv.id,
          code: 'NON_WORKING_COLLISION',
          message: `Date conflict: "${examEv.title}" (${examEv.startDate} to ${examEv.endDate}) overlaps ${typeLabel} "${hol.title}" (${hol.startDate} to ${hol.endDate}).`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
