import assert from 'node:assert/strict';
import { computeAttendancePct, computeGrade, evaluateDualEligibility } from '../src/lib/cmsUtils.ts';
import { INITIAL_CMS_STATE } from '../src/data/seed.ts';

// Verify attendance percentage & rounding rules
assert.equal(computeAttendancePct(3, 4, 'Round Nearest'), 75);
assert.equal(computeAttendancePct(2, 3, 'Floor'), 66);
assert.equal(computeAttendancePct(2, 3, 'Ceil'), 67);
assert.equal(computeAttendancePct(0, 0, 'Round Nearest'), 100);

// Verify grading boundaries
assert.deepEqual(computeGrade(92, 100), { grade: 'O', passed: true });
assert.deepEqual(computeGrade(40, 100), { grade: 'C', passed: true });
assert.deepEqual(computeGrade(39, 100), { grade: 'F', passed: false });

// Verify all 5 roles have active login credentials
const roles = new Set(INITIAL_CMS_STATE.users.filter((u) => u.active).map((u) => u.role));
for (const required of ['student', 'faculty', 'exam', 'accounts', 'admin']) {
  assert.ok(roles.has(required), `Missing active user for role: ${required}`);
}

// Verify dual-condition eligibility engine (Attendance >= minPct AND Fee Clearance == 0)
assert.equal(
  evaluateDualEligibility({ attendancePct: 80, requiredPct: 75, outstandingFeeAmount: 0, isOverridePaid: false }).status,
  'Eligible'
);
assert.equal(
  evaluateDualEligibility({ attendancePct: 80, requiredPct: 75, outstandingFeeAmount: 2500, isOverridePaid: false }).reasonCode,
  'FEE_DUE'
);
assert.equal(
  evaluateDualEligibility({ attendancePct: 68, requiredPct: 75, outstandingFeeAmount: 0, isOverridePaid: false }).reasonCode,
  'ATTENDANCE_SHORTAGE'
);
assert.equal(
  evaluateDualEligibility({ attendancePct: 68, requiredPct: 75, outstandingFeeAmount: 65000, isOverridePaid: false }).reasonCode,
  'ATTENDANCE_AND_FEE_BLOCK'
);
assert.equal(
  evaluateDualEligibility({ attendancePct: 68, requiredPct: 75, outstandingFeeAmount: 65000, isOverridePaid: true }).reasonCode,
  'FEE_DUE'
);

console.log('CMS self-check assertions passed: attendance rounding, grading, dual-condition eligibility, and all 5 role credentials verified.');
