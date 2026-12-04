import assert from 'node:assert/strict';
import {
  addIsoDays,
  checkAssignmentSubmissionWindow,
  computeAttendancePct,
  computeEffectiveSeatingCapacity,
  computeGrade,
  computeGradePoint,
  computeInternalAssessmentSummary,
  computeRoomGridSeat,
  computeWeightedOverallAttendance,
  computeWeightedSessionTotals,
  computeWeightedSgpa,
  DEFAULT_ATTENDANCE_STATUS_CONFIGS,
  DEFAULT_INITIAL_PASSWORD,
  defaultCurriculumSemesterType,
  detectClassTimetableConflicts,
  detectExamScheduleClashes,
  evaluateDualEligibility,
  findExamFeeRecord,
  formatRollNumberFromConfig,
  getUserAvatarPath,
  isNotificationVisibleToUser,
  normalizeAttendanceStatusLabel,
  packExamSchedule,
  validateAssignmentFile,
  validateElectiveSelectionClient,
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

const weightedAtt = computeWeightedSessionTotals(
  [
    { status: 'On Duty', periodCount: 1 },
    { status: 'Medical Leave', periodCount: 1 },
    { status: 'Present', periodCount: 3 },
  ],
  DEFAULT_ATTENDANCE_STATUS_CONFIGS,
  'PERIOD_WISE',
  'Round Nearest'
);
assert.deepEqual(weightedAtt, { attended: 4, conducted: 5, percentage: 80 });
assert.deepEqual(
  computeWeightedSessionTotals(
    [
      { status: 'On Duty', periodCount: 1 },
      { status: 'Medical Leave', periodCount: 1 },
      { status: 'Present', periodCount: 3 },
    ],
    DEFAULT_ATTENDANCE_STATUS_CONFIGS,
    'SESSION_WISE',
    'Round Nearest'
  ),
  { attended: 2, conducted: 3, percentage: 66.7 }
);
assert.equal(normalizeAttendanceStatusLabel('od'), 'On Duty');
assert.equal(normalizeAttendanceStatusLabel('ml'), 'Medical Leave');
assert.equal(getUserAvatarPath({ name: 'Dr. Priya Nair', gender: 'Female' }), '/avatars/female.svg');
assert.equal(getUserAvatarPath({ name: 'Vikram Desai', gender: 'Male' }), '/avatars/male.svg');
assert.equal(getUserAvatarPath({ name: 'Meera Kulkarni' }), '/avatars/female.svg');
assert.equal(DEFAULT_INITIAL_PASSWORD, 'Ashoka@123');
assert.equal(validateAssignmentFile('solution.pdf', 1024 * 500, 10).valid, true);
assert.equal(validateAssignmentFile('script.exe', 1024, 10).valid, false);
assert.deepEqual(
  checkAssignmentSubmissionWindow('2026-12-10', '2026-12-13', Date.parse('2026-12-11T10:00:00Z')),
  { allowed: true, isLate: true, effectiveDeadline: '2026-12-13' }
);
const iaRes = computeInternalAssessmentSummary(
  [
    { id: 'c1', name: 'Assignment', componentType: 'ASSIGNMENT', maxMarks: 40 },
    { id: 'c2', name: 'Test', componentType: 'TEST', maxMarks: 30 },
  ],
  [
    { componentId: 'c1', marksAwarded: 18 },
    { componentId: 'c1', marksAwarded: 16 },
    { componentId: 'c2', marksAwarded: 24 },
  ]
);
assert.equal(iaRes.totalMarks, 58);
assert.equal(iaRes.maxMarks, 70);

// Verify single-action exam schedule packing & generation-time clash detection (PRD §3.3)
const scheduleCells = packExamSchedule(
  ['sub-a', 'sub-b', 'sub-c', 'sub-d', 'sub-e'],
  '2026-12-18',
  ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)']
);
assert.deepEqual(scheduleCells, [
  { subjectId: 'sub-a', date: '2026-12-18', shift: 'Morning (09:30 - 12:30)' },
  { subjectId: 'sub-b', date: '2026-12-18', shift: 'Afternoon (14:00 - 17:00)' },
  { subjectId: 'sub-c', date: '2026-12-19', shift: 'Morning (09:30 - 12:30)' },
  { subjectId: 'sub-d', date: '2026-12-19', shift: 'Afternoon (14:00 - 17:00)' },
  { subjectId: 'sub-e', date: '2026-12-20', shift: 'Morning (09:30 - 12:30)' },
]);
assert.equal(addIsoDays('2026-12-31', 1), '2027-01-01');
assert.equal(
  detectExamScheduleClashes(
    [
      { subjectId: 'sub-a', date: '2026-12-18', shift: 'Morning (09:30 - 12:30)' },
      { subjectId: 'sub-b', date: '2026-12-18', shift: 'Morning (09:30 - 12:30)' },
      { subjectId: 'sub-c', date: '2026-12-18', shift: 'Afternoon (14:00 - 17:00)' },
    ],
    [{ subjectIds: ['sub-a', 'sub-b'] }, { subjectIds: ['sub-b', 'sub-c'] }]
  ).length,
  1
);
assert.equal(
  detectExamScheduleClashes(
    [
      { subjectId: 'sub-a', date: '2026-12-18', shift: 'Morning (09:30 - 12:30)' },
      { subjectId: 'sub-b', date: '2026-12-18', shift: 'Morning (09:30 - 12:30)' },
    ],
    [{ subjectIds: ['sub-a'] }, { subjectIds: ['sub-b'] }]
  ).length,
  0
);
assert.equal(computeEffectiveSeatingCapacity([{ capacity: 30 }, { capacity: 25 }], 1), 55);
assert.equal(computeEffectiveSeatingCapacity([{ capacity: 30 }, { capacity: 25 }], 2), 28);

assert.equal(defaultCurriculumSemesterType(4), 'REGULAR');
assert.equal(defaultCurriculumSemesterType(5), 'ELECTIVE');
assert.equal(defaultCurriculumSemesterType(8), 'FINAL_YEAR');
assert.equal(INITIAL_CMS_STATE.semesters.length, 8);
assert.equal(
  validateElectiveSelectionClient({
    studentSemesterId: 'sem-5',
    studentCourseId: 'crs-btech',
    studentBranchId: 'br-cse',
    curriculumAllowsElectives: true,
    group: {
      semesterId: 'sem-5',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      minSelections: 1,
      maxSelections: 1,
      selectionStartDate: '2026-11-01',
      selectionEndDate: '2026-12-31',
    },
    selectedOptionIds: ['eopt-1'],
    options: [{ id: 'eopt-1', subjectId: 'sub-sem5-cloud', maxCapacity: 10, currentCount: 2, prerequisiteSubjectIds: [] }],
    completedSubjectIds: [],
    todayIso: '2026-12-02',
  }).ok,
  true
);
assert.equal(
  validateElectiveSelectionClient({
    studentSemesterId: 'sem-3',
    studentCourseId: 'crs-btech',
    studentBranchId: 'br-cse',
    curriculumAllowsElectives: false,
    group: { semesterId: 'sem-3', courseId: 'crs-btech', branchId: 'br-cse', minSelections: 1, maxSelections: 1 },
    selectedOptionIds: ['eopt-1'],
    options: [{ id: 'eopt-1', subjectId: 'sub-sem5-cloud', currentCount: 0, prerequisiteSubjectIds: [] }],
    completedSubjectIds: [],
  }).ok,
  false
);

// Verify notification scoping for respective students & faculty + per-exam fee resolution
const examCircular = {
  id: 'notif-exam-test',
  title: 'Sem 3 Mid-Term',
  message: 'Open',
  type: 'Exam',
  targetRoles: ['student', 'faculty', 'exam'],
  targetCourseId: 'crs-btech',
  targetBranchId: 'br-cse',
  targetSemesterId: 'sem-3',
  createdBy: 'Exam Controller',
  createdAt: '2026-12-02 10:00',
  readBy: [],
};
assert.equal(
  isNotificationVisibleToUser(examCircular, {
    role: 'student',
    student: { id: 'stu-new', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-3', batchId: 'bat-cse-a', admissionDate: '2026-12-02' },
  }),
  true
);
assert.equal(
  isNotificationVisibleToUser(examCircular, {
    role: 'student',
    student: { id: 'stu-sem5', courseId: 'crs-btech', branchId: 'br-cse', semesterId: 'sem-5', batchId: 'bat-cse-5a' },
  }),
  false
);
assert.equal(
  isNotificationVisibleToUser(examCircular, {
    role: 'faculty',
    faculty: { id: 'fac-1', departmentId: 'dept-cse' },
    facultyAllocations: [{ facultyId: 'fac-1', semesterId: 'sem-3', branchId: 'br-cse', status: 'Active' }],
    branches: INITIAL_CMS_STATE.branches,
  }),
  true
);
assert.equal(
  isNotificationVisibleToUser(examCircular, {
    role: 'faculty',
    faculty: { id: 'fac-ece', departmentId: 'dept-ece' },
    facultyAllocations: [],
    branches: INITIAL_CMS_STATE.branches,
  }),
  false
);
const matchedNewFee = findExamFeeRecord(
  [
    {
      id: 'sfr-old',
      studentId: 'stu-1',
      feeStructureId: 'fs-exam3',
      feeName: 'Semester 3 End-Sem Exam Fee',
      category: 'Examination Fee',
      academicYearId: 'ay-26',
      semesterId: 'sem-3',
      assignedAmount: 2500,
      paidAmount: 2500,
      outstandingAmount: 0,
      dueDate: '2026-12-05',
      status: 'Paid',
      createdAt: '2026-11-15',
    },
    {
      id: 'sfr-mid',
      studentId: 'stu-1',
      feeStructureId: 'fs-exam-sem-3',
      feeName: 'Sem 3 Mid-Term Fee',
      category: 'Examination Fee',
      academicYearId: 'ay-26',
      semesterId: 'sem-3',
      examId: 'exam-mid',
      assignedAmount: 1500,
      paidAmount: 0,
      outstandingAmount: 1500,
      dueDate: '2026-12-10',
      status: 'Unpaid',
      createdAt: '2026-12-02',
    },
  ],
  'stu-1',
  { id: 'exam-mid', name: 'Sem 3 Mid-Term' }
);
assert.equal(matchedNewFee?.id, 'sfr-mid');

assert.equal(computeGradePoint('O'), 10);
assert.equal(computeGradePoint('AB'), 0);
const sgpaOut = computeWeightedSgpa([
  { credits: 4, grade: 'O' },
  { credits: 3, grade: 'A+' },
  { credits: 3, grade: 'F' },
]);
assert.equal(sgpaOut.totalCredits, 10);
assert.equal(sgpaOut.earnedCredits, 7);
assert.equal(sgpaOut.backlogCount, 1);
assert.equal(sgpaOut.overallPass, false);
assert.equal(sgpaOut.sgpa, 6.7);

console.log('CMS self-check assertions passed: attendance rounding, grading, SGPA, dual eligibility, roll config, student validation, schedule packing/clashes, curriculum Sem 1-8, and 5 roles verified.');
