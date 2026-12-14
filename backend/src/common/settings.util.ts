// PRD §8: institutional rules are configurable — defaults below are used only
// until the corresponding InstitutionSetting row exists (admin settings API).
import { PrismaService } from '../prisma/prisma.service';

export interface GradeBand {
  minPct: number;
  grade: string;
  passed: boolean;
}

export const SETTING_KEYS = {
  minAttendancePct: 'attendance.minAttendancePct',
  examFeePaise: 'fees.examFeePaise',
  condonationFeePaise: 'fees.condonationFeePaise',
  revaluationFeePaise: 'fees.revaluationFeePaise',
  revaluationWindowDays: 'exams.revaluationWindowDays',
  revaluationDiffThreshold: 'exams.revaluationDiffThreshold',
  notificationChannels: 'notifications.channels',
  gradeBands: 'grading.gradeBands',
  hallTicketShortagePolicy: 'exams.hallTicketShortagePolicy',
  seatingAdjacencyMode: 'exams.seatingAdjacencyMode',
  electiveAttendanceTransitionPolicy: 'attendance.electiveTransitionPolicy',
  zeroSessionPolicy: 'attendance.zeroSessionPolicy',
  maxSupplementaryAttempts: 'exams.maxSupplementaryAttempts',
  // P5-05 examiner remuneration rates (paise per completed work unit). Unlike the
  // student-fee keys above there is NO default: no institution-approved examiner
  // remuneration rate exists in the codebase/docs, so an absent/invalid setting
  // means "not configured" and claims must use a manually entered approved amount.
  examinerRemunerationInvigilationPerDutyPaise: 'examinerRemuneration.invigilationPerDutyPaise',
  examinerRemunerationEvaluationPerScriptPaise: 'examinerRemuneration.evaluationPerScriptPaise',
  examinerRemunerationPracticalPerSessionPaise: 'examinerRemuneration.practicalPerSessionPaise',
} as const;

export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { minPct: 90, grade: 'O', passed: true },
  { minPct: 80, grade: 'A+', passed: true },
  { minPct: 70, grade: 'A', passed: true },
  { minPct: 60, grade: 'B+', passed: true },
  { minPct: 50, grade: 'B', passed: true },
  { minPct: 40, grade: 'C', passed: true },
  { minPct: 0, grade: 'F', passed: false },
];

export const DEFAULT_MIN_ATTENDANCE_PCT = 75;
export const DEFAULT_EXAM_FEE_PAISE = 250000;
export const DEFAULT_CONDONATION_FEE_PAISE = 150000;
export const DEFAULT_REVALUATION_FEE_PAISE = 150000;
export const DEFAULT_REVALUATION_WINDOW_DAYS = 7;

export type NotificationChannel = 'IN_APP' | 'EMAIL' | 'SMS' | 'PUSH';

// Deployment is in-portal only: external providers are not integrated, so only
// IN_APP deliveries actually occur; other channels record 'Skipped' status rows.
export interface NotificationChannelsConfig {
  IN_APP: boolean;
  EMAIL: boolean;
  SMS: boolean;
  PUSH: boolean;
}

export const DEFAULT_NOTIFICATION_CHANNELS: NotificationChannelsConfig = {
  IN_APP: true,
  EMAIL: false,
  SMS: false,
  PUSH: false,
};

async function getSetting<T>(prisma: PrismaService, key: string, fallback: T): Promise<T> {
  try {
    const row = await prisma.institutionSetting.findUnique({ where: { key } });
    if (row?.value === null || row?.value === undefined) return fallback;
    return row.value as T;
  } catch {
    return fallback;
  }
}

export function getMinAttendancePct(prisma: PrismaService): Promise<number> {
  return getSetting<number>(prisma, SETTING_KEYS.minAttendancePct, DEFAULT_MIN_ATTENDANCE_PCT);
}

export function getExamFeePaise(prisma: PrismaService): Promise<number> {
  return getSetting<number>(prisma, SETTING_KEYS.examFeePaise, DEFAULT_EXAM_FEE_PAISE);
}

export function getCondonationFeePaise(prisma: PrismaService): Promise<number> {
  return getSetting<number>(prisma, SETTING_KEYS.condonationFeePaise, DEFAULT_CONDONATION_FEE_PAISE);
}

export function getRevaluationFeePaise(prisma: PrismaService): Promise<number> {
  return getSetting<number>(prisma, SETTING_KEYS.revaluationFeePaise, DEFAULT_REVALUATION_FEE_PAISE);
}

export function getRevaluationWindowDays(prisma: PrismaService): Promise<number> {
  return getSetting<number>(prisma, SETTING_KEYS.revaluationWindowDays, DEFAULT_REVALUATION_WINDOW_DAYS);
}

export function getRevaluationDiffThreshold(prisma: PrismaService): Promise<number> {
  return getSetting<number>(prisma, SETTING_KEYS.revaluationDiffThreshold, 5);
}

export function getNotificationChannels(prisma: PrismaService): Promise<NotificationChannelsConfig> {
  return getSetting<NotificationChannelsConfig>(prisma, SETTING_KEYS.notificationChannels, DEFAULT_NOTIFICATION_CHANNELS);
}

export function getGradeBands(prisma: PrismaService): Promise<GradeBand[]> {
  return getSetting<GradeBand[]>(prisma, SETTING_KEYS.gradeBands, DEFAULT_GRADE_BANDS);
}

export function getHallTicketShortagePolicy(
  prisma: PrismaService
): Promise<'BLOCK_ALL' | 'PARTIAL_ELIGIBLE_SUBJECTS'> {
  return getSetting<'BLOCK_ALL' | 'PARTIAL_ELIGIBLE_SUBJECTS'>(
    prisma,
    SETTING_KEYS.hallTicketShortagePolicy,
    'BLOCK_ALL'
  );
}

export function getSeatingAdjacencyMode(
  prisma: PrismaService
): Promise<'HORIZONTAL' | 'CHECKERBOARD_2D'> {
  return getSetting<'HORIZONTAL' | 'CHECKERBOARD_2D'>(
    prisma,
    SETTING_KEYS.seatingAdjacencyMode,
    'HORIZONTAL'
  );
}

export function getElectiveAttendanceTransitionPolicy(
  prisma: PrismaService
): Promise<'SEPARATE_HISTORY' | 'CARRY_FORWARD'> {
  return getSetting<'SEPARATE_HISTORY' | 'CARRY_FORWARD'>(
    prisma,
    SETTING_KEYS.electiveAttendanceTransitionPolicy,
    'SEPARATE_HISTORY'
  );
}

export function getZeroSessionAttendancePolicy(
  prisma: PrismaService
): Promise<'REQUIRE_SESSIONS' | 'ELIGIBLE'> {
  return getSetting<'REQUIRE_SESSIONS' | 'ELIGIBLE'>(
    prisma,
    SETTING_KEYS.zeroSessionPolicy,
    'REQUIRE_SESSIONS'
  );
}

export function getMaxSupplementaryAttempts(prisma: PrismaService): Promise<number | null> {
  return getSetting<number | null>(prisma, SETTING_KEYS.maxSupplementaryAttempts, null);
}

export async function getInstitutionName(prisma: PrismaService): Promise<string> {
  const primary = await getSetting<string | null>(prisma, 'institution.name', null);
  if (typeof primary === 'string' && primary.trim()) return primary.trim();
  const legacy = await getSetting<string | null>(prisma, 'institutionName', null);
  if (typeof legacy === 'string' && legacy.trim()) return legacy.trim();
  return 'Ashoka Institute of Engineering';
}

/**
 * P5-05: institution-configured examiner remuneration rate (paise per unit) for a
 * duty type, or null when no positive-integer rate setting exists. Deliberately
 * has no fallback default - see SETTING_KEYS note above.
 */
export async function getExaminerRemunerationRatePaise(
  prisma: PrismaService,
  dutyType: 'INVIGILATION' | 'EVALUATION' | 'PRACTICAL_EXAMINER'
): Promise<number | null> {
  const key =
    dutyType === 'INVIGILATION'
      ? SETTING_KEYS.examinerRemunerationInvigilationPerDutyPaise
      : dutyType === 'EVALUATION'
        ? SETTING_KEYS.examinerRemunerationEvaluationPerScriptPaise
        : SETTING_KEYS.examinerRemunerationPracticalPerSessionPaise;
  const value = await getSetting<unknown>(prisma, key, null);
  const paise = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(paise) && paise > 0 ? paise : null;
}
