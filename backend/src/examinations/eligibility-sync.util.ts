import {
  CondonationStatus,
  EligibilityStatus,
  ExamRegistrationStatus,
  ExamStatus,
  ExamType,
  SessionStatus,
} from '@prisma/client';
import {
  computeWeightedSessionTotals,
  DEFAULT_ATTENDANCE_WEIGHTS,
} from '../common/domain.util';
import {
  getElectiveAttendanceTransitionPolicy,
  getZeroSessionAttendancePolicy,
} from '../common/settings.util';
import { PrismaService } from '../prisma/prisma.service';

export async function recalculateEligibilityForExam(
  prisma: PrismaService,
  examId: string,
  filterStudentIds?: string[],
) {
  const exam = await prisma.examination.findUnique({ where: { id: examId } });
  if (!exam) return [];

  const [
    roundingSetting,
    zeroSessionPolicy,
    rule,
    statusTypes,
    transitionPolicy,
    adjustments,
  ] = await Promise.all([
    prisma.institutionSetting.findUnique({ where: { key: 'roundingMethod' } }),
    getZeroSessionAttendancePolicy(prisma),
    prisma.attendanceRule.findFirst({ where: { isActive: true }, orderBy: { updatedAt: 'desc' } }),
    prisma.attendanceStatusType.findMany({ where: { isActive: true } }),
    getElectiveAttendanceTransitionPolicy(prisma),
    typeof prisma.attendanceAdjustment?.findMany === 'function'
      ? prisma.attendanceAdjustment.findMany({ where: { policyMode: 'CARRY_FORWARD' } })
      : Promise.resolve([]),
  ]);

  const weights: Record<string, number> = { ...DEFAULT_ATTENDANCE_WEIGHTS };
  statusTypes.forEach((st) => {
    weights[st.code] = st.countsAsAttended ? st.weight : 0;
  });
  const roundingMethod = rule?.roundingMethod ?? String(roundingSetting?.value ?? 'Round Nearest');
  const practicalMode = rule?.practicalCountingMode === 'SESSION_WISE' ? 'SESSION_WISE' : 'PERIOD_WISE';

  const regs = await prisma.examRegistration.findMany({
    where: {
      examId,
      status: { not: ExamRegistrationStatus.WITHDRAWN },
      ...(filterStudentIds?.length ? { studentId: { in: filterStudentIds } } : {}),
    },
  });
  if (regs.length === 0) return [];

  const [allRecords, allFees] = await Promise.all([
    prisma.attendanceRecord.findMany({
      where: {
        session: { status: { in: [SessionStatus.SUBMITTED, SessionStatus.LOCKED] } },
        ...(filterStudentIds?.length ? { studentId: { in: filterStudentIds } } : {}),
      },
      include: { session: true },
    }),
    prisma.studentFeeRecord.findMany(
      filterStudentIds?.length ? { where: { studentId: { in: filterStudentIds } } } : undefined,
    ),
  ]);

  const results = [];
  for (const reg of regs) {
    const studentFees = allFees.filter((f) => f.studentId === reg.studentId);
    const outstandingFeePaise = studentFees.reduce((acc, f) => acc + f.outstandingPaise, 0);
    const feeCleared = outstandingFeePaise === 0;

    for (const subjectId of reg.subjectIds) {
      const subRecs = allRecords.filter((r) => r.studentId === reg.studentId && r.session.subjectId === subjectId);
      const totals = computeWeightedSessionTotals(
        subRecs.map((r) => ({ status: r.status, periodCount: r.session.periodCount })),
        weights,
        practicalMode,
        roundingMethod,
      );
      const adjRows =
        transitionPolicy === 'CARRY_FORWARD'
          ? adjustments.filter((a) => a.studentId === reg.studentId && a.targetSubjectId === subjectId)
          : [];
      const adjConducted = adjRows.reduce((s, a) => s + a.creditedConductedSessions, 0);
      const adjAttended = adjRows.reduce((s, a) => s + a.creditedWeightedSessions, 0);
      const conducted = totals.conducted + adjConducted;
      const attended = Math.round(totals.attended + adjAttended);
      const pct =
        conducted > 0 && adjConducted > 0
          ? Math.min(100, Math.round(((totals.attended + adjAttended) / conducted) * 1000) / 10)
          : totals.percentage;
      const reqPct =
        exam.type === ExamType.SUPPLEMENTARY ? 0 : (rule?.minimumAttendancePercentage ?? exam.minAttendancePct);

      const prev = await prisma.eligibilityRecord.findUnique({
        where: { examId_studentId_subjectId: { examId, studentId: reg.studentId, subjectId } },
      });
      const overridePaid = prev?.condonationStatus === CondonationStatus.APPROVED_AND_PAID;
      const hasZeroSessions = exam.type !== ExamType.SUPPLEMENTARY && conducted === 0;
      const attendanceOk =
        overridePaid ||
        (hasZeroSessions ? zeroSessionPolicy === 'ELIGIBLE' : pct >= reqPct);

      let status: EligibilityStatus;
      let reasonCode: string;
      if (attendanceOk && feeCleared) {
        status = overridePaid ? EligibilityStatus.APPROVED_OVERRIDE : EligibilityStatus.ELIGIBLE;
        reasonCode = overridePaid ? 'CONDONATION_AND_FEE_CLEARED' : 'ALL_CONDITIONS_PASSED';
      } else if (hasZeroSessions && !overridePaid && zeroSessionPolicy !== 'ELIGIBLE') {
        status = EligibilityStatus.REVIEW_REQUIRED;
        reasonCode = 'ATTENDANCE_NOT_RECORDED';
      } else if (!attendanceOk && !feeCleared) {
        status = EligibilityStatus.ATTENDANCE_AND_FEE_BLOCK;
        reasonCode = 'ATTENDANCE_SHORTAGE_AND_FEE_DUE';
      } else if (!attendanceOk) {
        status =
          prev?.condonationStatus === CondonationStatus.REQUESTED
            ? EligibilityStatus.REVIEW_REQUIRED
            : EligibilityStatus.ATTENDANCE_SHORTAGE;
        reasonCode =
          prev?.condonationStatus === CondonationStatus.REQUESTED
            ? 'AWAITING_CONDONATION_PAYMENT'
            : 'ATTENDANCE_BELOW_THRESHOLD';
      } else {
        status = EligibilityStatus.FEE_DUE;
        reasonCode = 'ACCOUNTS_OUTSTANDING_BALANCE';
      }

      const saved = await prisma.eligibilityRecord.upsert({
        where: { examId_studentId_subjectId: { examId, studentId: reg.studentId, subjectId } },
        update: {
          attendedClasses: attended,
          conductedClasses: conducted,
          attendancePct: pct,
          requiredPct: reqPct,
          outstandingFeePaise,
          feeCleared,
          status,
          reasonCode,
          evaluatedAt: new Date(),
        },
        create: {
          examId,
          studentId: reg.studentId,
          subjectId,
          attendedClasses: attended,
          conductedClasses: conducted,
          attendancePct: pct,
          requiredPct: reqPct,
          outstandingFeePaise,
          feeCleared,
          status,
          reasonCode,
        },
      });
      results.push(saved);
    }
  }
  return results;
}

export async function syncActiveExamEligibilityForScope(
  prisma: PrismaService,
  scope: { studentId?: string; studentIds?: string[]; subjectId?: string },
) {
  if (typeof (prisma as unknown as { examination?: { findMany?: unknown } }).examination?.findMany !== 'function') {
    return;
  }
  if (typeof (prisma as unknown as { examRegistration?: { findMany?: unknown } }).examRegistration?.findMany !== 'function') {
    return;
  }
  const targetStudentIds = scope.studentIds ?? (scope.studentId ? [scope.studentId] : undefined);
  const exams = await prisma.examination.findMany({
    where: {
      status: { in: [ExamStatus.REGISTRATION_OPEN, ExamStatus.REGISTRATION_CLOSED] },
      ...(scope.subjectId ? { subjects: { some: { subjectId: scope.subjectId } } } : {}),
    },
    select: { id: true },
  });
  for (const ex of exams) {
    await recalculateEligibilityForExam(prisma, ex.id, targetStudentIds);
  }
}
