import assert from 'node:assert/strict';
import {
  computeAttendancePct,
  computeGrade,
  computeRoomGridSeat,
  computeWeightedOverallAttendance,
  detectClassTimetableConflicts,
  evaluateDualEligibility,
  formatRollNumberFromConfig,
  validateStudentRegistrationFields,
} from '../src/lib/cmsUtils.ts';
import { INITIAL_CMS_STATE } from '../src/data/seed.ts';

// Verify attendance percentage & rounding rules
assert.equal(computeAttendancePct(3, 4, 'Round Nearest'), 75);
assert.equal(computeAttendancePct(2, 3, 'Floor'), 66);
assert.equal(computeAttendancePct(2, 3, 'Ceil'), 67);
assert.equal(computeAttendancePct(0, 0, 'Round Nearest'), 100);
assert.equal(
  computeWeightedOverallAttendance(
    [
      { attended: 36, conducted: 45 },
      { attended: 30, conducted: 40 },
      { attended: 45, conducted: 50 },
    ],
    'Round Nearest'
  ).percentage,
  82.2
);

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

// Verify Student Management roll number format & validation rules
assert.equal(
  formatRollNumberFromConfig({ prefix: 'CS', yearCode: '26', branchCode: 'CSE', sequenceLength: 3 }, 1),
  'CS26-CSE-001'
);
assert.throws(() =>
  formatRollNumberFromConfig({ prefix: 'CS', yearCode: '26', branchCode: 'CSE', sequenceLength: 2 }, 100)
);
assert.equal(validateStudentRegistrationFields({ name: 'Aarav', email: 'a@ashoka.edu', mobile: '9876543210' }).valid, true);
assert.equal(validateStudentRegistrationFields({ name: 'Aarav', email: 'bad', mobile: '9876543210' }).field, 'email');
assert.equal(validateStudentRegistrationFields({ name: 'Aarav', email: 'a@ashoka.edu', mobile: '123' }).field, 'mobile');
assert.deepEqual(computeRoomGridSeat(1, 6), { rowLabel: 'A', colNumber: 1, seatCode: 'A1' });
assert.deepEqual(computeRoomGridSeat(7, 6), { rowLabel: 'B', colNumber: 1, seatCode: 'B1' });

const ttConflicts = detectClassTimetableConflicts([
  { id: '1', dayOfWeek: 'Monday', periodNumbers: [1, 2], facultyId: 'fac-1', batchId: 'bat-1', roomLabel: 'Room 101', classType: 'LAB' },
  { id: '2', dayOfWeek: 'Monday', periodNumbers: [2], facultyId: 'fac-1', batchId: 'bat-2', roomLabel: 'Room 101', classType: 'THEORY' },
  { id: '3', dayOfWeek: 'Tuesday', periodNumbers: [1, 3], facultyId: 'fac-2', batchId: 'bat-1', roomLabel: 'Lab 1', classType: 'LAB' },
]);
assert.deepEqual(
  ttConflicts.map((c) => c.type),
  ['FACULTY_CLASH', 'ROOM_CLASH', 'NON_CONSECUTIVE_LAB']
);

console.log('CMS self-check assertions passed: attendance rounding, grading, dual eligibility, roll config, student validation, and 5 roles verified.');
