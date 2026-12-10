import { decryptSensitive, encryptSensitive, maskAadhaar } from './crypto.util';
import {
  addIsoDays,
  computeAttendancePct,
  computeEffectiveSeatingCapacity,
  computeGrade,
  computeGridSeat,
  computeInternalAssessmentSummary,
  computeWeightedOverallAttendance,
  computeWeightedSessionTotals,
  DEFAULT_ATTENDANCE_WEIGHTS,
  allocateNonAdjacentSeating,
  computeCombinedSubjectMarks,
  computeGradePoint,
  computeWeightedSgpa,
  defaultCurriculumSemesterType,
  derivePlanningStatus,
  detectClassTimetableConflicts,
  detectExamScheduleClashes,
  evaluateHallTicketSubjectPolicy,
  evaluateSubmissionWindow,
  findBlockingLinksMessage,
  formatRollNumber,
  normalizeAttendanceStatusCode,
  packExamSchedule,
  parseGridSeatCode,
  toCsv,
  validateAcademicCodeAndName,
  validateAcademicYearLabel,
  validateAssignmentFileUpload,
  validateDepartmentFields,
  validateElectiveSelectionRules,
  validateExaminationTimetable,
  validateHorizontalSeatAdjacency,
  validateSectionNamesInput,
  validateStudentRowInput,
} from './domain.util';

describe('CMS Domain & Security Utilities', () => {
  it('computes attendance percentages with configurable rounding', () => {
    expect(computeAttendancePct(3, 4, 'Round Nearest')).toBe(75);
    expect(computeAttendancePct(2, 3, 'Floor')).toBe(66);
    expect(computeAttendancePct(2, 3, 'Ceil')).toBe(67);
    expect(computeAttendancePct(0, 0, 'Round Nearest')).toBe(100);
    expect(
      computeWeightedOverallAttendance(
        [
          { attended: 36, conducted: 45 },
          { attended: 30, conducted: 40 },
          { attended: 45, conducted: 50 },
        ],
        'Round Nearest'
      ).percentage
    ).toBe(82.2);
  });

  it('computes grade and pass/fail boundaries accurately', () => {
    expect(computeGrade(95, 100)).toEqual({ grade: 'O', passed: true });
    expect(computeGrade(40, 100)).toEqual({ grade: 'C', passed: true });
    expect(computeGrade(39, 100)).toEqual({ grade: 'F', passed: false });
  });

  it('encrypts, decrypts, and masks Aadhaar numbers via AES-256-GCM', () => {
    const raw = '1234-5678-4821';
    const cipher = encryptSensitive(raw);
    expect(cipher).not.toContain('4821');
    expect(decryptSensitive(cipher)).toBe(raw);
    expect(maskAadhaar(raw)).toBe('XXXX-XXXX-4821');
  });

  it('exports properly escaped CSV strings', () => {
    const csv = toCsv(['Roll', 'Name'], [['24CSE001', 'Sharma, Aarav']]);
    expect(csv).toBe('Roll,Name\n24CSE001,"Sharma, Aarav"');
  });

  it('formats roll numbers and guards sequence exhaustion', () => {
    expect(
      formatRollNumber({ prefix: 'CS', yearCode: '26', branchCode: 'CSE', sequenceLength: 3 }, 1)
    ).toBe('CS26-CSE-001');
    expect(() =>
      formatRollNumber({ prefix: 'CS', yearCode: '26', branchCode: 'CSE', sequenceLength: 2 }, 100)
    ).toThrow(/exhausted/i);
  });

  it('validates student registration fields', () => {
    expect(validateStudentRowInput({ name: 'Aarav', email: 'a@ashoka.edu', mobile: '9876543210' }).valid).toBe(true);
    expect(validateStudentRowInput({ name: 'Aarav', email: 'bad', mobile: '9876543210' }).field).toBe('email');
    expect(validateStudentRowInput({ name: 'Aarav', email: 'a@ashoka.edu', mobile: '123' }).field).toBe('mobile');
  });

  it('computes row-column room grid seat coordinates', () => {
    expect(computeGridSeat(1, 6)).toEqual({ rowLabel: 'A', colNumber: 1, seatCode: 'A1' });
    expect(computeGridSeat(7, 6)).toEqual({ rowLabel: 'B', colNumber: 1, seatCode: 'B1' });
  });

  it('detects faculty, room, batch, and non-consecutive multi-period timetable clashes', () => {
    const conflicts = detectClassTimetableConflicts([
      { id: '1', dayOfWeek: 'Monday', periodNumbers: [1, 2], facultyId: 'f1', batchId: 'b1', roomLabel: 'Room 101', classType: 'LAB' },
      { id: '2', dayOfWeek: 'Monday', periodNumbers: [2], facultyId: 'f1', batchId: 'b2', roomLabel: 'Room 101', classType: 'THEORY' },
      { id: '3', dayOfWeek: 'Tuesday', periodNumbers: [1, 3], facultyId: 'f2', batchId: 'b1', roomLabel: 'Lab 1', classType: 'LAB' },
    ]);
    expect(conflicts.map((c) => c.type)).toEqual(['FACULTY_CLASH', 'ROOM_CLASH', 'NON_CONSECUTIVE_LAB']);
  });

  it('computes configurable status weights and PERIOD_WISE vs SESSION_WISE lab credits', () => {
    const sessions = [
      { status: 'ON_DUTY', periodCount: 1 },
      { status: 'MEDICAL_LEAVE', periodCount: 1 },
      { status: 'PRESENT', periodCount: 3 },
    ];
    expect(computeWeightedSessionTotals(sessions, DEFAULT_ATTENDANCE_WEIGHTS, 'PERIOD_WISE')).toEqual({
      attended: 4,
      conducted: 5,
      percentage: 80,
    });
    expect(computeWeightedSessionTotals(sessions, DEFAULT_ATTENDANCE_WEIGHTS, 'SESSION_WISE')).toEqual({
      attended: 2,
      conducted: 3,
      percentage: 66.7,
    });
    expect(normalizeAttendanceStatusCode('od')).toBe('ON_DUTY');
    expect(normalizeAttendanceStatusCode('ml')).toBe('MEDICAL_LEAVE');
  });

  it('validates assignment files, individual extensions, and capped internal assessment aggregation', () => {
    expect(validateAssignmentFileUpload('lab_report.pdf', 1024 * 1024, 10).valid).toBe(true);
    expect(validateAssignmentFileUpload('malware.exe', 1024, 10).valid).toBe(false);
    expect(validateAssignmentFileUpload('huge.png', 12 * 1024 * 1024, 10).valid).toBe(false);

    const lateWin = evaluateSubmissionWindow('2026-12-10', '2026-12-13', Date.parse('2026-12-11T10:00:00Z'));
    expect(lateWin).toEqual({ allowed: true, isLate: true, effectiveDeadline: '2026-12-13' });
    expect(evaluateSubmissionWindow('2026-12-10', null, Date.parse('2026-12-11T10:00:00Z')).allowed).toBe(false);

    const ia = computeInternalAssessmentSummary(
      [
        { id: 'c-assign', name: 'Assignment Component', componentType: 'ASSIGNMENT', maxMarks: 40 },
        { id: 'c-test', name: 'Internal Test', componentType: 'TEST', maxMarks: 30 },
      ],
      [
        { componentId: 'c-assign', marksAwarded: 18 },
        { componentId: 'c-assign', marksAwarded: 16 },
        { componentId: 'c-test', marksAwarded: 24 },
      ],
      'SUM_CAPPED'
    );
    expect(ia.totalMarks).toBe(58);
    expect(ia.maxMarks).toBe(70);
  });

  it('packs exam subjects into day/shift schedule cells in one pass (PRD §3.3)', () => {
    const cells = packExamSchedule(
      ['sub-a', 'sub-b', 'sub-c', 'sub-d', 'sub-e'],
      '2026-12-18',
      ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)']
    );
    expect(cells).toEqual([
      { subjectId: 'sub-a', date: '2026-12-18', shift: 'Morning (09:30 - 12:30)' },
      { subjectId: 'sub-b', date: '2026-12-18', shift: 'Afternoon (14:00 - 17:00)' },
      { subjectId: 'sub-c', date: '2026-12-19', shift: 'Morning (09:30 - 12:30)' },
      { subjectId: 'sub-d', date: '2026-12-19', shift: 'Afternoon (14:00 - 17:00)' },
      { subjectId: 'sub-e', date: '2026-12-20', shift: 'Morning (09:30 - 12:30)' },
    ]);
    expect(addIsoDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(packExamSchedule(['sub-a'], '2026-12-18', []).every((c) => c.shift === 'Morning (09:30 - 12:30)')).toBe(true);
  });

  it('flags generation-time schedule clashes only for shared registered candidates', () => {
    const cells = [
      { subjectId: 'sub-a', date: '2026-12-18', shift: 'Morning (09:30 - 12:30)' },
      { subjectId: 'sub-b', date: '2026-12-18', shift: 'Morning (09:30 - 12:30)' },
      { subjectId: 'sub-c', date: '2026-12-18', shift: 'Afternoon (14:00 - 17:00)' },
    ];
    const regs = [{ subjectIds: ['sub-a', 'sub-b'] }, { subjectIds: ['sub-b', 'sub-c'] }];
    const clashes = detectExamScheduleClashes(cells, regs);
    expect(clashes).toHaveLength(1);
    expect(clashes[0]).toMatchObject({ subjectIdA: 'sub-a', subjectIdB: 'sub-b', sharedRegistrants: 1 });
    expect(detectExamScheduleClashes(cells, [{ subjectIds: ['sub-a'] }, { subjectIds: ['sub-c'] }])).toHaveLength(0);
  });

  it('computes effective seating capacity with alternation step', () => {
    const rooms = [{ capacity: 30 }, { capacity: 25 }];
    expect(computeEffectiveSeatingCapacity(rooms, 1)).toBe(55);
    expect(computeEffectiveSeatingCapacity(rooms, 2)).toBe(28);
  });

  it('enforces Sem 1-4 Regular, Sem 5-7 Elective, Sem 8 Final Year & elective validation rules', () => {
    expect(defaultCurriculumSemesterType(1)).toBe('REGULAR');
    expect(defaultCurriculumSemesterType(4)).toBe('REGULAR');
    expect(defaultCurriculumSemesterType(5)).toBe('ELECTIVE');
    expect(defaultCurriculumSemesterType(7)).toBe('ELECTIVE');
    expect(defaultCurriculumSemesterType(8)).toBe('FINAL_YEAR');

    const baseInput = {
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
        selectionStartDate: '2026-12-01',
        selectionEndDate: '2026-12-15',
      },
      selectedOptionIds: ['opt-cloud'],
      options: [
        { id: 'opt-cloud', subjectId: 'sub-cloud', maxCapacity: 2, currentCount: 1, prerequisiteSubjectIds: ['sub-cn'] },
        { id: 'opt-ai', subjectId: 'sub-ai', maxCapacity: 1, currentCount: 1, prerequisiteSubjectIds: [] },
      ],
      completedSubjectIds: ['sub-cn'],
      todayIso: '2026-12-05',
    };
    expect(validateElectiveSelectionRules(baseInput)).toEqual({ ok: true });
    expect(validateElectiveSelectionRules({ ...baseInput, curriculumAllowsElectives: false }).ok).toBe(false);
    expect(validateElectiveSelectionRules({ ...baseInput, completedSubjectIds: [] }).ok).toBe(false);
    expect(validateElectiveSelectionRules({ ...baseInput, selectedOptionIds: ['opt-ai'] }).ok).toBe(false);
    expect(validateElectiveSelectionRules({ ...baseInput, todayIso: '2026-12-20' }).ok).toBe(false);
  });

  it('validates exam timetable window, time range, duplicate subjects, holiday clash, and student overlap conflicts', () => {
    const validRes = validateExaminationTimetable({
      sessions: [
        { subjectId: 'sub-1', subjectCode: 'CS501', examinationDate: '2026-12-10', startTime: '09:30', endTime: '12:30' },
        { subjectId: 'sub-2', subjectCode: 'CS502', examinationDate: '2026-12-12', startTime: '09:30', endTime: '12:30' },
      ],
      examSubjectIds: ['sub-1', 'sub-2'],
      windowStart: '2026-12-10',
      windowEnd: '2026-12-20',
      holidayWindows: [{ startDate: '2026-12-13', endDate: '2026-12-13', title: 'Founder Day' }],
      studentSubjectSets: [{ studentId: 'stu-1', subjectIds: ['sub-1', 'sub-2'] }],
    });
    expect(validRes.valid).toBe(true);
    expect(validRes.errors).toHaveLength(0);

    const invalidRes = validateExaminationTimetable({
      sessions: [
        { subjectId: 'sub-1', subjectCode: 'CS501', examinationDate: '2026-12-13', startTime: '13:00', endTime: '10:00' },
        { subjectId: 'sub-2', subjectCode: 'CS502', examinationDate: '2026-12-13', startTime: '09:30', endTime: '12:30' },
        { subjectId: 'sub-2', subjectCode: 'CS502', examinationDate: '2026-12-25', startTime: '09:30', endTime: '12:30' },
      ],
      examSubjectIds: ['sub-1', 'sub-2'],
      windowStart: '2026-12-10',
      windowEnd: '2026-12-20',
      holidayWindows: [{ startDate: '2026-12-13', endDate: '2026-12-13', title: 'Founder Day' }],
      studentSubjectSets: [{ studentId: 'stu-1', subjectIds: ['sub-1', 'sub-2'] }],
    });
    expect(invalidRes.valid).toBe(false);
    const errorTypes = invalidRes.errors.map((e) => e.type);
    expect(errorTypes).toContain('INVALID_TIME_RANGE');
    expect(errorTypes).toContain('HOLIDAY_CONFLICT');
    expect(errorTypes).toContain('DUPLICATE_SUBJECT');
    expect(errorTypes).toContain('DATE_OUTSIDE_WINDOW');
  });

  it('derives calendar event planning status from linked examinations and timetable versions', () => {
    expect(derivePlanningStatus({ eventStatus: 'PUBLISHED', startDate: '2026-12-10', todayIso: '2026-12-01', examinations: [] })).toBe('PLANNING_REQUIRED');
    expect(derivePlanningStatus({ eventStatus: 'PUBLISHED', startDate: '2027-05-10', todayIso: '2026-12-01', examinations: [] })).toBe('UPCOMING');
    expect(derivePlanningStatus({ eventStatus: 'PUBLISHED', startDate: '2026-12-10', examinations: [{ calendarRevisionFlagged: true }] })).toBe('REVISION_REQUIRED');
    expect(derivePlanningStatus({ eventStatus: 'PUBLISHED', startDate: '2026-12-10', examinations: [{ timetableVersions: [{ status: 'UNDER_REVIEW' }] }] })).toBe('AWAITING_APPROVAL');
    expect(derivePlanningStatus({ eventStatus: 'PUBLISHED', startDate: '2026-12-10', examinations: [{ timetableVersions: [{ status: 'PUBLISHED' }] }] })).toBe('PUBLISHED');
  });

  it('enforces horizontal non-adjacent same-subject seating allocation and manual edit checks', () => {
    const rooms = [{ id: 'room-1', roomNumber: 'R101', rowsCount: 2, columnsCount: 4, capacity: 8 }];
    const interleaved = allocateNonAdjacentSeating(
      [
        { studentId: 's1', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R001' },
        { studentId: 's2', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R002' },
        { studentId: 's3', slotId: 'sl-b', subjectId: 'sub-b', rollNumber: 'R003' },
        { studentId: 's4', slotId: 'sl-b', subjectId: 'sub-b', rollNumber: 'R004' },
      ],
      rooms,
      'INTERLEAVED'
    );
    expect(interleaved.ok).toBe(true);
    expect(interleaved.allocations).toHaveLength(4);
    expect(
      validateHorizontalSeatAdjacency(
        interleaved.allocations.map((a) => ({
          studentId: a.studentId,
          subjectId: a.subjectId,
          roomId: a.roomId,
          rowLabel: a.rowLabel,
          colNumber: a.colNumber,
        }))
      ).valid
    ).toBe(true);

    // Single-subject candidates automatically receive safe alternating desks
    const singleSubject = allocateNonAdjacentSeating(
      [
        { studentId: 's1', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R001' },
        { studentId: 's2', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R002' },
        { studentId: 's3', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R003' },
        { studentId: 's4', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R004' },
      ],
      rooms,
      'CONSECUTIVE'
    );
    expect(singleSubject.ok).toBe(true);
    expect(
      validateHorizontalSeatAdjacency(
        singleSubject.allocations.map((a) => ({
          studentId: a.studentId,
          subjectId: a.subjectId,
          roomId: a.roomId,
          rowLabel: a.rowLabel,
          colNumber: a.colNumber,
        }))
      ).valid
    ).toBe(true);

    // Exceeding non-adjacent capacity fails cleanly with unplaced count
    const overflow = allocateNonAdjacentSeating(
      [
        { studentId: 's1', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R001' },
        { studentId: 's2', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R002' },
        { studentId: 's3', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R003' },
        { studentId: 's4', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R004' },
        { studentId: 's5', slotId: 'sl-a', subjectId: 'sub-a', rollNumber: 'R005' },
      ],
      rooms,
      'CONSECUTIVE'
    );
    expect(overflow.ok).toBe(false);
    expect(overflow.unplacedCount).toBe(1);

    expect(parseGridSeatCode('R101-B3', 4)).toEqual({ rowLabel: 'B', colNumber: 3 });
    expect(
      validateHorizontalSeatAdjacency([
        { studentId: 's1', subjectId: 'sub-a', roomId: 'room-1', rowLabel: 'A', colNumber: 1 },
        { studentId: 's2', subjectId: 'sub-a', roomId: 'room-1', rowLabel: 'A', colNumber: 2 },
      ]).valid
    ).toBe(false);
  });

  it('combines configurable internal + external marks and computes weighted SGPA accurately', () => {
    const combined = computeCombinedSubjectMarks({
      internalMarks: 32,
      internalMaxMarks: 40,
      externalMarks: 48,
      externalMaxMarks: 60,
      internalWeightPct: 40,
      externalWeightPct: 60,
      maxMarks: 100,
    });
    expect(combined.combinedMarks).toBe(80);
    expect(computeGradePoint('A+')).toBe(9);
    expect(computeGradePoint('F')).toBe(0);

    const sgpaSummary = computeWeightedSgpa([
      { credits: 4, grade: 'O', gradePoints: 10, passed: true },
      { credits: 3, grade: 'A', gradePoints: 8, passed: true },
      { credits: 3, grade: 'F', gradePoints: 0, passed: false },
    ]);
    expect(sgpaSummary).toEqual({
      sgpa: 6.4,
      totalCredits: 10,
      earnedCredits: 7,
      backlogCount: 1,
      overallPass: false,
    });
  });

  it('skips unavailable room seats, supports CHECKERBOARD_2D adjacency, and evaluates partial vs full hall-ticket policy', () => {
    const rooms = [{ id: 'r1', roomNumber: 'R101', rowsCount: 2, columnsCount: 3, capacity: 6, unavailableSeats: ['A1'] }];
    const res = allocateNonAdjacentSeating(
      [
        { studentId: 's1', slotId: 'sl1', subjectId: 'sub1', rollNumber: 'R01' },
        { studentId: 's2', slotId: 'sl1', subjectId: 'sub1', rollNumber: 'R02' },
      ],
      rooms,
      'CONSECUTIVE',
      'CHECKERBOARD_2D'
    );
    expect(res.ok).toBe(true);
    expect(res.usableCapacity).toBe(5);
    expect(res.allocations.some((a) => a.seatNumber === 'R101-A1')).toBe(false);
    expect(
      validateHorizontalSeatAdjacency(
        res.allocations.map((a) => ({
          studentId: a.studentId,
          subjectId: a.subjectId,
          roomId: a.roomId,
          rowLabel: a.rowLabel,
          colNumber: a.colNumber,
        })),
        'CHECKERBOARD_2D'
      ).valid
    ).toBe(true);

    const subjStates = [
      { subjectId: 'math', eligible: true },
      { subjectId: 'physics', eligible: false, reasonCode: 'ATTENDANCE_BELOW_THRESHOLD' },
      { subjectId: 'chem', eligible: true },
    ];
    expect(evaluateHallTicketSubjectPolicy(subjStates, 'BLOCK_ALL')).toMatchObject({
      issueTicket: false,
      blockedSubjectIds: ['physics'],
    });
    expect(evaluateHallTicketSubjectPolicy(subjStates, 'PARTIAL_ELIGIBLE_SUBJECTS')).toMatchObject({
      issueTicket: true,
      permittedSubjectIds: ['math', 'chem'],
      blockedSubjectIds: ['physics'],
    });
  });

  it('validates and normalizes department code and display name fields', () => {
    expect(validateDepartmentFields({ code: ' cs-ai ', name: 'Artificial Intelligence & Data Science' })).toEqual({
      valid: true,
      normalizedCode: 'CS-AI',
      normalizedName: 'Artificial Intelligence & Data Science',
    });
    expect(validateDepartmentFields({ code: '  ', name: 'Computer Science' }).field).toBe('code');
    expect(validateDepartmentFields({ code: 'CS AI', name: 'Computer Science' }).field).toBe('code');
    expect(validateDepartmentFields({ code: 'CSE', name: '12345' }).field).toBe('name');
  });

  it('validates academic years, codes/names, and multi-section batches', () => {
    expect(validateAcademicYearLabel(' 2026-2027 ')).toEqual({
      valid: true,
      normalizedLabel: '2026-2027',
    });
    expect(validateAcademicYearLabel('2026-2025').valid).toBe(false);
    expect(validateAcademicYearLabel('2026').valid).toBe(false);

    expect(
      validateAcademicCodeAndName({ code: 'cs101', name: '101 C Programming' }, 'Subject', {
        allowNumericStartName: true,
      })
    ).toMatchObject({ valid: true, normalizedCode: 'CS101' });
    expect(validateAcademicCodeAndName({ code: 'BTECH', name: '1234' }, 'Course').field).toBe('name');

    expect(validateSectionNamesInput(['Sec A', 'Sec B', 'Sec C'])).toEqual({
      valid: true,
      normalizedNames: ['Sec A', 'Sec B', 'Sec C'],
    });
    expect(validateSectionNamesInput(['Sec A', 'sec a']).valid).toBe(false);
  });

  it('formats dependency blocking message for guarded academic deletes', () => {
    expect(
      findBlockingLinksMessage('Course', 'BTECH — Bachelor of Technology', [
        ['branch(es)', 0],
        ['student(s)', 0],
      ])
    ).toBeNull();
    expect(
      findBlockingLinksMessage('Branch', 'CSE — Computer Science', [
        ['section/batch(es)', 3],
        ['subject(s)', 0],
        ['student(s)', 8],
      ])
    ).toBe('Cannot delete Branch "CSE — Computer Science" because it is linked to 3 section/batch(es), 8 student(s).');
  });
});
