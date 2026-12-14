import {
  PrismaClient,
  UserRole,
  StudentStatus,
  FeeCategory,
  ExamType,
  ExamStatus,
  ExamRegistrationStatus,
  ExamTimetableVersionStatus,
  MarksWorkflowStatus,
  RevaluationType,
  NotificationType,
  SessionStatus,
  AttendanceStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Ashoka CMS Supabase PostgreSQL database...');

  // 1. Institution Settings (PRD §8 configurable policies)
  const settings = [
    { key: 'institutionName', value: 'Ashoka Institute of Technology & Management' },
    { key: 'academicYear', value: '2026-2027' },
    { key: 'minAttendancePct', value: 75 },
    { key: 'condonationThresholdPct', value: 65 },
    { key: 'roundingMethod', value: 'Round Nearest' },
    { key: 'facultyDirectCorrection', value: false },
    { key: 'editWindowHours', value: 24 },
    { key: 'resultApprovalRequired', value: true },
    // §8 canonical keys read by settings.util (defaults until institution overrides)
    { key: 'attendance.minAttendancePct', value: 75 },
    { key: 'fees.examFeePaise', value: 250000 },
    { key: 'fees.condonationFeePaise', value: 150000 },
    { key: 'exams.revaluationDiffThreshold', value: 5 },
    { key: 'academics.regulations', value: ['R23', 'R24', 'R26'] },
    { key: 'academics.holidayTypes', value: ['National', 'State', 'Festival', 'Institutional'] },
    {
      key: 'grading.gradeBands',
      value: [
        { minPct: 90, grade: 'O', passed: true },
        { minPct: 80, grade: 'A+', passed: true },
        { minPct: 70, grade: 'A', passed: true },
        { minPct: 60, grade: 'B+', passed: true },
        { minPct: 50, grade: 'B', passed: true },
        { minPct: 40, grade: 'C', passed: true },
        { minPct: 0, grade: 'F', passed: false },
      ],
    },
  ];
  for (const s of settings) {
    await prisma.institutionSetting.upsert({
      where: { key: s.key },
      update: { value: s.value },
      create: { key: s.key, value: s.value, updatedBy: 'seed' },
    });
  }

  // 2. Departments & Academic Structure
  const deptCse = await prisma.department.upsert({
    where: { code: 'CSE' },
    update: {},
    create: { code: 'CSE', name: 'Computer Science & Engineering' },
  });
  const deptEce = await prisma.department.upsert({
    where: { code: 'ECE' },
    update: {},
    create: { code: 'ECE', name: 'Electronics & Communication' },
  });
  const deptCai = await prisma.department.upsert({
    where: { code: 'CAI' },
    update: {},
    create: { code: 'CAI', name: 'Computer Science & Artificial Intelligence' },
  });
  const deptCivil = await prisma.department.upsert({
    where: { code: 'CIVIL' },
    update: {},
    create: { code: 'CIVIL', name: 'Civil Engineering' },
  });
  const deptMech = await prisma.department.upsert({
    where: { code: 'MECH' },
    update: {},
    create: { code: 'MECH', name: 'Mechanical Engineering' },
  });
  const deptEee = await prisma.department.upsert({
    where: { code: 'EEE' },
    update: {},
    create: { code: 'EEE', name: 'Electrical & Electronics Engineering' },
  });

  const ay25 = await prisma.academicYear.upsert({
    where: { label: '2025-2026' },
    update: {},
    create: { label: '2025-2026', isCurrent: false },
  });
  const ay26 = await prisma.academicYear.upsert({
    where: { label: '2026-2027' },
    update: {},
    create: { label: '2026-2027', isCurrent: true },
  });

  const courseBtech = await prisma.course.upsert({
    where: { code: 'BTECH' },
    update: {},
    create: { code: 'BTECH', name: 'B.Tech', departmentId: deptCse.id },
  });

  const branchCse = await prisma.branch.upsert({
    where: { code: 'CSE' },
    update: {},
    create: { code: 'CSE', name: 'Computer Science', courseId: courseBtech.id, departmentId: deptCse.id },
  });
  await prisma.branch.upsert({
    where: { code: 'ECE' },
    update: {},
    create: { code: 'ECE', name: 'Electronics & Communication', courseId: courseBtech.id, departmentId: deptEce.id },
  });
  await prisma.branch.upsert({
    where: { code: 'CAI' },
    update: {},
    create: { code: 'CAI', name: 'Computer Science & Artificial Intelligence', courseId: courseBtech.id, departmentId: deptCai.id },
  });
  await prisma.branch.upsert({
    where: { code: 'CIVIL' },
    update: {},
    create: { code: 'CIVIL', name: 'Civil Engineering', courseId: courseBtech.id, departmentId: deptCivil.id },
  });
  await prisma.branch.upsert({
    where: { code: 'MECH' },
    update: {},
    create: { code: 'MECH', name: 'Mechanical Engineering', courseId: courseBtech.id, departmentId: deptMech.id },
  });
  await prisma.branch.upsert({
    where: { code: 'EEE' },
    update: {},
    create: { code: 'EEE', name: 'Electrical & Electronics Engineering', courseId: courseBtech.id, departmentId: deptEee.id },
  });

  const sem1 = await prisma.semester.upsert({
    where: { number: 1 },
    update: {},
    create: { number: 1, label: 'Semester 1' },
  });
  const sem2 = await prisma.semester.upsert({
    where: { number: 2 },
    update: {},
    create: { number: 2, label: 'Semester 2' },
  });
  const sem3 = await prisma.semester.upsert({
    where: { number: 3 },
    update: {},
    create: { number: 3, label: 'Semester 3' },
  });
  const sem4 = await prisma.semester.upsert({
    where: { number: 4 },
    update: {},
    create: { number: 4, label: 'Semester 4' },
  });
  const sem5 = await prisma.semester.upsert({
    where: { number: 5 },
    update: {},
    create: { number: 5, label: 'Semester 5' },
  });
  const extraSems = [];
  for (const n of [6, 7, 8]) {
    extraSems.push(
      await prisma.semester.upsert({
        where: { number: n },
        update: {},
        create: { number: n, label: `Semester ${n}` },
      }),
    );
  }
  const [sem6, sem7, sem8] = extraSems;
  const allSemesters = [sem1, sem2, sem3, sem4, sem5, sem6, sem7, sem8];

  const batchA = await prisma.batch.upsert({
    where: {
      name_branchId_semesterId_academicYearId: {
        name: 'Batch A',
        branchId: branchCse.id,
        semesterId: sem3.id,
        academicYearId: ay26.id,
      },
    },
    update: {},
    create: { name: 'Batch A', branchId: branchCse.id, semesterId: sem3.id, academicYearId: ay26.id },
  });

  const subDbms = await prisma.subject.upsert({
    where: { code: 'CS301' },
    update: {},
    create: { code: 'CS301', name: 'Database Management Systems', credits: 4, branchId: branchCse.id, semesterId: sem3.id, isElective: false },
  });
  const subOs = await prisma.subject.upsert({
    where: { code: 'CS302' },
    update: {},
    create: { code: 'CS302', name: 'Operating Systems', credits: 4, branchId: branchCse.id, semesterId: sem3.id, isElective: false },
  });
  const subCn = await prisma.subject.upsert({
    where: { code: 'CS303' },
    update: {},
    create: { code: 'CS303', name: 'Computer Networks', credits: 3, branchId: branchCse.id, semesterId: sem3.id, isElective: false },
  });
  const subAi = await prisma.subject.upsert({
    where: { code: 'CS304E' },
    update: {},
    create: { code: 'CS304E', name: 'Artificial Intelligence (Elective)', credits: 3, branchId: branchCse.id, semesterId: sem3.id, isElective: true },
  });
  await prisma.subject.upsert({
    where: { code: 'CS305E' },
    update: {},
    create: { code: 'CS305E', name: 'Cloud Architecture (Elective)', credits: 3, branchId: branchCse.id, semesterId: sem3.id, isElective: true },
  });
  const subSem5Cn = await prisma.subject.upsert({
    where: { code: 'CS501' },
    update: {},
    create: { code: 'CS501', name: 'Computer Networks & Security', credits: 4, branchId: branchCse.id, semesterId: sem5.id, isElective: false },
  });
  const subSem5Cloud = await prisma.subject.upsert({
    where: { code: 'CS501E' },
    update: {},
    create: { code: 'CS501E', name: 'Cloud Computing', credits: 3, branchId: branchCse.id, semesterId: sem5.id, isElective: true },
  });
  await prisma.subject.upsert({
    where: { code: 'CS502E' },
    update: {},
    create: { code: 'CS502E', name: 'Cyber Security', credits: 3, branchId: branchCse.id, semesterId: sem5.id, isElective: true },
  });

  // 3. Users (5 PRD roles)
  const usersSeed = [
    {
      email: 'student@ashoka.edu',
      pass: 'Student@123',
      name: 'Aarav Sharma',
      role: UserRole.STUDENT,
      permissions: ['student.self.view', 'student.self.edit_contact', 'exam.register', 'fee.pay'],
    },
    {
      email: 'faculty@ashoka.edu',
      pass: 'Faculty@123',
      name: 'Dr. Priya Nair',
      role: UserRole.FACULTY,
      permissions: ['faculty.self.view', 'attendance.mark', 'attendance.correction.request', 'documents.review', 'faculty.hod.verify'],
    },
    {
      email: 'faculty2@ashoka.edu',
      pass: 'Faculty@123',
      name: 'Prof. Arjun Mehta',
      role: UserRole.FACULTY,
      permissions: ['faculty.self.view', 'attendance.mark', 'attendance.correction.request', 'documents.review'],
    },
    {
      email: 'exam@ashoka.edu',
      pass: 'Exam@123',
      name: 'Prof. Rajesh Verma',
      role: UserRole.EXAMINATION,
      permissions: ['exam.configure', 'exam.eligibility', 'exam.schedule', 'exam.hallticket', 'marks.manage', 'results.verify', 'results.submit'],
    },
    {
      email: 'accounts@ashoka.edu',
      pass: 'Accounts@123',
      name: 'Meera Kulkarni',
      role: UserRole.ACCOUNTS,
      permissions: ['fee.configure', 'fee.assign', 'payment.verify', 'payment.reconcile', 'receipt.generate'],
    },
    {
      email: 'admin@ashoka.edu',
      pass: 'Admin@123',
      name: 'Vikram Desai',
      role: UserRole.SUPER_ADMIN,
      permissions: ['student.view', 'student.create', 'student.sensitive.read', 'faculty.manage', 'faculty.allocate', 'academic.configure', 'attendance.monitor', 'attendance.approve', 'request.approve', 'results.approve', 'results.publish', 'fee.oversight', 'user.manage', 'system.manage'],
    },
  ];

  const userByEmail: Record<string, string> = {};
  for (const u of usersSeed) {
    const hash = await bcrypt.hash(u.pass, 10);
    const saved = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role, permissions: u.permissions },
      create: { email: u.email, passwordHash: hash, name: u.name, role: u.role, permissions: u.permissions },
    });
    userByEmail[u.email] = saved.id;
  }

  // 4. Students & Enrolments
  const aarav = await prisma.student.upsert({
    where: { rollNumber: '24CSE001' },
    update: {},
    create: {
      userId: userByEmail['student@ashoka.edu'],
      rollNumber: '24CSE001',
      registrationNumber: 'REG20241001',
      name: 'Aarav Sharma',
      institutionalEmail: 'aarav.sharma@ashoka.edu',
      personalEmail: 'aarav.s@gmail.com',
      mobile: '+91 98765 43210',
      emergencyContactName: 'Rajesh Sharma',
      emergencyContactRelation: 'Father',
      emergencyContactNumber: '+91 98765 00001',
      address: '42 Maple Enclave, Sector 14, Gurugram',
      aadhaarMasked: 'XXXX-XXXX-4821',
      departmentId: deptCse.id,
      courseId: courseBtech.id,
      branchId: branchCse.id,
      batchId: batchA.id,
      academicYearId: ay26.id,
      semesterId: sem3.id,
      status: StudentStatus.ACTIVE,
    },
  });

  const aaravEnrol = await prisma.academicEnrolment.upsert({
    where: { studentId_academicYearId: { studentId: aarav.id, academicYearId: ay26.id } },
    update: {},
    create: {
      studentId: aarav.id,
      academicYearId: ay26.id,
      courseId: courseBtech.id,
      branchId: branchCse.id,
      batchId: batchA.id,
      semesterId: sem3.id,
    },
  });

  await prisma.rollNumberConfig.upsert({
    where: { academicYearId_courseId_branchId: { academicYearId: ay26.id, courseId: courseBtech.id, branchId: branchCse.id } },
    update: {},
    create: {
      academicYearId: ay26.id,
      courseId: courseBtech.id,
      branchId: branchCse.id,
      prefix: 'ASH',
      yearCode: '26',
      branchCode: 'CSE',
      sequenceLength: 3,
      nextSequence: 10,
    },
  });

  for (const sub of [subDbms, subOs, subCn, subAi]) {
    const exists = await prisma.studentSubjectEnrolment.findFirst({
      where: { academicEnrolmentId: aaravEnrol.id, subjectId: sub.id },
    });
    if (!exists) {
      await prisma.studentSubjectEnrolment.create({
        data: {
          academicEnrolmentId: aaravEnrol.id,
          studentId: aarav.id,
          subjectId: sub.id,
          enrollmentType: sub.isElective ? 'ELECTIVE' : 'CORE',
        },
      });
    }
  }

  // 5. Faculty & Allocations
  const priya = await prisma.faculty.upsert({
    where: { facultyCode: 'FAC-CSE-01' },
    update: { isDepartmentHead: false, designation: 'Associate Professor' },
    create: {
      userId: userByEmail['faculty@ashoka.edu'],
      facultyCode: 'FAC-CSE-01',
      name: 'Dr. Priya Nair',
      institutionalEmail: 'priya.nair@ashoka.edu',
      mobile: '+91 99100 11223',
      departmentId: deptCse.id,
      designation: 'Associate Professor',
      isDepartmentHead: false,
    },
  });

  const arjun = await prisma.faculty.upsert({
    where: { facultyCode: 'FAC-CSE-02' },
    update: { isDepartmentHead: false },
    create: {
      userId: userByEmail['faculty2@ashoka.edu'],
      facultyCode: 'FAC-CSE-02',
      name: 'Prof. Arjun Mehta',
      institutionalEmail: 'arjun.mehta@ashoka.edu',
      mobile: '+91 99100 44556',
      departmentId: deptCse.id,
      designation: 'Assistant Professor',
      isDepartmentHead: false,
    },
  });

  // Additional Batch A students for realistic Marks / Gradebook / Seating / Analytics
  const extraStudents = [
    { roll: '24CSE002', reg: 'REG20241002', name: 'Diya Patel', email: 'diya.patel@ashoka.edu', mobile: '+91 98111 22334', aadhaar: 'XXXX-XXXX-7734', addr: '18 Lake View, Sector 9, Gurugram' },
    { roll: '24CSE003', reg: 'REG20241003', name: 'Rohan Mehta', email: 'rohan.mehta@ashoka.edu', mobile: '+91 98222 33445', aadhaar: 'XXXX-XXXX-1920', addr: '7 Green Park, New Delhi' },
    { roll: '24CSE004', reg: 'REG20241004', name: 'Sneha Iyer', email: 'sneha.iyer@ashoka.edu', mobile: '+91 98333 44556', aadhaar: 'XXXX-XXXX-5512', addr: '91 Rose Avenue, Noida' },
  ];
  const allBatchStudents = [aarav];
  for (const s of extraStudents) {
    const stu = await prisma.student.upsert({
      where: { rollNumber: s.roll },
      update: {},
      create: {
        rollNumber: s.roll,
        registrationNumber: s.reg,
        name: s.name,
        institutionalEmail: s.email,
        mobile: s.mobile,
        address: s.addr,
        aadhaarMasked: s.aadhaar,
        departmentId: deptCse.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        batchId: batchA.id,
        academicYearId: ay26.id,
        semesterId: sem3.id,
        status: StudentStatus.ACTIVE,
      },
    });
    allBatchStudents.push(stu);
    const enrol = await prisma.academicEnrolment.upsert({
      where: { studentId_academicYearId: { studentId: stu.id, academicYearId: ay26.id } },
      update: {},
      create: {
        studentId: stu.id,
        academicYearId: ay26.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        batchId: batchA.id,
        semesterId: sem3.id,
      },
    });
    for (const sub of [subDbms, subOs, subCn, subAi]) {
      const exists = await prisma.studentSubjectEnrolment.findFirst({
        where: { academicEnrolmentId: enrol.id, subjectId: sub.id },
      });
      if (!exists) {
        await prisma.studentSubjectEnrolment.create({
          data: {
            academicEnrolmentId: enrol.id,
            studentId: stu.id,
            subjectId: sub.id,
            enrollmentType: sub.isElective ? 'ELECTIVE' : 'CORE',
          },
        });
      }
    }
  }

  for (const sub of [subDbms, subOs, subAi]) {
    await prisma.facultyAllocation.upsert({
      where: {
        facultyId_subjectId_batchId_academicYearId_semesterId: {
          facultyId: priya.id,
          subjectId: sub.id,
          batchId: batchA.id,
          academicYearId: ay26.id,
          semesterId: sem3.id,
        },
      },
      update: {},
      create: {
        facultyId: priya.id,
        subjectId: sub.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        academicYearId: ay26.id,
        semesterId: sem3.id,
        batchId: batchA.id,
        className: 'CSE-3A',
      },
    });
  }

  // 6. Exam Centres, Rooms & Initial Examination
  const centreA = await prisma.examCentre.upsert({
    where: { code: 'CENTRE-A' },
    update: {},
    create: {
      code: 'CENTRE-A',
      name: 'Main Academic Block Centre',
      address: 'Ashoka Campus North Wing, Sector 14',
      city: 'Gurugram',
    },
  });
  const centreB = await prisma.examCentre.upsert({
    where: { code: 'CENTRE-B' },
    update: {},
    create: {
      code: 'CENTRE-B',
      name: 'Engineering Annexe Centre',
      address: 'Ashoka Campus East Wing, Sector 14',
      city: 'Gurugram',
    },
  });

  const roomsByNum: Record<string, { id: string }> = {};
  for (const r of [
    { roomNumber: 'A-101', building: 'Academic Block A', capacity: 30, accessible: true, centreId: centreA.id },
    { roomNumber: 'A-102', building: 'Academic Block A', capacity: 30, accessible: false, centreId: centreA.id },
    { roomNumber: 'B-201', building: 'Academic Block B', capacity: 45, accessible: true, centreId: centreB.id },
  ]) {
    roomsByNum[r.roomNumber] = await prisma.examRoom.upsert({
      where: { roomNumber: r.roomNumber },
      update: { centreId: r.centreId },
      create: r,
    });
  }

  // Demo dates are relative to the seed run so the student journey is always testable.
  const seedDate = (offsetDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
  };
  const examWindow = {
    regStart: seedDate(-10),
    regEnd: seedDate(10),
    examStart: seedDate(20),
    examEnd: seedDate(28),
  };
  const addDaysIso = (iso: string, days: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  // The semester break starts after the last exam and ends before the next term.
  const semesterBreak = {
    startDate: addDaysIso(examWindow.examEnd, 1),
    endDate: addDaysIso(examWindow.examEnd, 17),
  };

  let examSem3 = await prisma.examination.findFirst({
    where: { name: 'B.Tech CSE Semester 3 End-Sem Exam (Dec 2026)' },
  });
  if (!examSem3) {
    examSem3 = await prisma.examination.create({
      data: {
        name: 'B.Tech CSE Semester 3 End-Sem Exam (Dec 2026)',
        type: ExamType.REGULAR,
        academicYearId: ay26.id,
        semesterId: sem3.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        ...examWindow,
        shifts: ['Morning (09:30 - 12:30)', 'Afternoon (14:00 - 17:00)'],
        minAttendancePct: 75,
        condonationAllowed: true,
        condonationFeePaise: 150000,
        examFeePaise: 250000,
        status: ExamStatus.REGISTRATION_OPEN,
        subjects: {
          create: [subDbms, subOs, subCn, subAi].map((s) => ({ subjectId: s.id })),
        },
      },
    });
  }

  // Keep the demo examination usable. A stuck pre-exam status with no registrations
  // (for example after a failed eligibility run) hides the whole student journey.
  const examRegistrations = await prisma.examRegistration.count({
    where: { examId: examSem3.id, status: { not: ExamRegistrationStatus.WITHDRAWN } },
  });
  const preExamStatuses: ExamStatus[] = [
    ExamStatus.DRAFT,
    ExamStatus.REGISTRATION_CLOSED,
    ExamStatus.ELIGIBILITY_EVALUATED,
  ];
  if (examRegistrations === 0 && preExamStatuses.includes(examSem3.status)) {
    examSem3 = await prisma.examination.update({
      where: { id: examSem3.id },
      data: { status: ExamStatus.REGISTRATION_OPEN, ...examWindow },
    });
    console.log('Repaired demo examination: registration window reopened');
  }

  // 6b. Exam Timetable Slots, Seating Allocations, Faculty Marks Authorization
  const slotDbms = await prisma.examTimetableSlot.upsert({
    where: { examId_subjectId: { examId: examSem3.id, subjectId: subDbms.id } },
    update: { date: seedDate(20) },
    create: {
      examId: examSem3.id,
      subjectId: subDbms.id,
      date: seedDate(20),
      shift: 'Morning (09:30 - 12:30)',
      approved: true,
      published: true,
    },
  });
  const slotOs = await prisma.examTimetableSlot.upsert({
    where: { examId_subjectId: { examId: examSem3.id, subjectId: subOs.id } },
    update: { date: seedDate(22) },
    create: {
      examId: examSem3.id,
      subjectId: subOs.id,
      date: seedDate(22),
      shift: 'Morning (09:30 - 12:30)',
      approved: true,
      published: true,
    },
  });
  const slotAi = await prisma.examTimetableSlot.upsert({
    where: { examId_subjectId: { examId: examSem3.id, subjectId: subAi.id } },
    update: { date: seedDate(24) },
    create: {
      examId: examSem3.id,
      subjectId: subAi.id,
      date: seedDate(24),
      shift: 'Afternoon (14:00 - 17:00)',
      approved: true,
      published: true,
    },
  });
  const slotCn = await prisma.examTimetableSlot.upsert({
    where: { examId_subjectId: { examId: examSem3.id, subjectId: subCn.id } },
    update: { date: seedDate(26) },
    create: {
      examId: examSem3.id,
      subjectId: subCn.id,
      date: seedDate(26),
      shift: 'Morning (09:30 - 12:30)',
      approved: true,
      published: true,
    },
  });

  // 6c. Published examination timetable version (drives the student "published schedule" panel)
  // Sessions mirror the slots above so dates and seat allocations always agree.
  const publishedTimetableVersion =
    (await prisma.examinationTimetableVersion.findFirst({
      where: { examinationId: examSem3.id, status: ExamTimetableVersionStatus.PUBLISHED },
    })) ??
    (await prisma.examinationTimetableVersion.upsert({
      where: { examinationId_versionNumber: { examinationId: examSem3.id, versionNumber: 1 } },
      update: { status: ExamTimetableVersionStatus.PUBLISHED, publishedAt: new Date(), publishedByName: 'Exam Cell' },
      create: {
        examinationId: examSem3.id,
        versionNumber: 1,
        status: ExamTimetableVersionStatus.PUBLISHED,
        publishedByName: 'Exam Cell',
        publishedAt: new Date(),
      },
    }));

  const examSubjectRows = await prisma.examinationSubject.findMany({
    where: { examId: examSem3.id, subjectId: { in: [subDbms.id, subOs.id, subCn.id, subAi.id] } },
  });
  const examSubjectBySubject = new Map(examSubjectRows.map((es) => [es.subjectId, es]));
  const timetableSessions = [
    { subject: subDbms, slot: slotDbms, sessionName: 'Morning', startTime: '09:30', endTime: '12:30', reportingTime: '09:00' },
    { subject: subOs, slot: slotOs, sessionName: 'Morning', startTime: '09:30', endTime: '12:30', reportingTime: '09:00' },
    { subject: subAi, slot: slotAi, sessionName: 'Afternoon', startTime: '14:00', endTime: '17:00', reportingTime: '13:30' },
    { subject: subCn, slot: slotCn, sessionName: 'Morning', startTime: '09:30', endTime: '12:30', reportingTime: '09:00' },
  ].filter((s) => examSubjectBySubject.has(s.subject.id));

  for (const s of timetableSessions) {
    const examSubject = examSubjectBySubject.get(s.subject.id)!;
    await prisma.examinationTimetableSession.upsert({
      where: { timetableVersionId_subjectId: { timetableVersionId: publishedTimetableVersion.id, subjectId: s.subject.id } },
      update: {
        examinationDate: s.slot.date,
        startTime: s.startTime,
        endTime: s.endTime,
        reportingTime: s.reportingTime,
        sessionName: s.sessionName,
      },
      create: {
        timetableVersionId: publishedTimetableVersion.id,
        examinationId: examSem3.id,
        examinationSubjectId: examSubject.id,
        subjectId: s.subject.id,
        examinationDate: s.slot.date,
        startTime: s.startTime,
        endTime: s.endTime,
        reportingTime: s.reportingTime,
        durationMinutes: 180,
        sessionName: s.sessionName,
      },
    });
  }

  // Link the legacy slots to the published version so schedule and seating share one source.
  await prisma.examTimetableSlot.updateMany({
    where: { examId: examSem3.id, subjectId: { in: [subDbms.id, subOs.id, subCn.id, subAi.id] } },
    data: { versionId: publishedTimetableVersion.id },
  });

  // Seating in A-101 for slotDbms, slotOs & slotCn.
  // Seat only students who hold a confirmed registration for this examination.
  const roomA101 = roomsByNum['A-101'];
  const roomA102 = roomsByNum['A-102'];
  const confirmedRegs = await prisma.examRegistration.findMany({
    where: { examId: examSem3.id, status: ExamRegistrationStatus.CONFIRMED },
    select: { studentId: true, subjectIds: true },
  });
  const registeredStudentIds = confirmedRegs.map((r) => r.studentId);
  // Remove seats that belong to students without a confirmed registration.
  await prisma.seatingAllocation.deleteMany({
    where: { examId: examSem3.id, studentId: { notIn: registeredStudentIds } },
  });
  for (const slot of [slotDbms, slotOs, slotCn]) {
    const seatedForSlot = confirmedRegs.filter((r) => (r.subjectIds ?? []).includes(slot.subjectId));
    for (let i = 0; i < seatedForSlot.length; i++) {
      const studentId = seatedForSlot[i].studentId;
      const seat = `A101-R1C${i + 1}`;
      await prisma.seatingAllocation.upsert({
        where: { slotId_studentId: { slotId: slot.id, studentId } },
        update: {},
        create: {
          examId: examSem3.id,
          slotId: slot.id,
          roomId: roomA101.id,
          studentId,
          seatNumber: seat,
          rowLabel: 'R1',
          colNumber: i + 1,
          policy: 'CONSECUTIVE',
          approved: true,
        },
      });
    }
  }

  // Authorize Dr. Priya Nair for CS301 external exam marks entry
  await prisma.examFacultyAuthorization.upsert({
    where: {
      examId_subjectId_facultyId: {
        examId: examSem3.id,
        subjectId: subDbms.id,
        facultyId: priya.id,
      },
    },
    update: {},
    create: {
      examId: examSem3.id,
      subjectId: subDbms.id,
      batchId: batchA.id,
      facultyId: priya.id,
      authorizedBy: 'Vikram Desai',
    },
  });

  // 7. Assessments, Marks, Evaluation Batches, Invigilation Duties, Revaluation, Syllabus, Queries
  const existingAssessments = await prisma.assessment.count({ where: { facultyId: priya.id } });
  if (existingAssessments === 0) {
    const a1 = await prisma.assessment.create({
      data: {
        title: 'DBMS Quiz 1: ER Model & Relational Algebra',
        type: 'QUIZ',
        facultyId: priya.id,
        subjectId: subDbms.id,
        batchId: batchA.id,
        maxMarks: 20,
        passMarks: 8,
        weightagePct: 15,
        date: '2026-10-12',
        durationMinutes: 30,
        syllabusCoverage: 'Unit 1 & Unit 2 (ER Diagrams, Relational Algebra)',
        status: 'LOCKED',
      },
    });
    const a2 = await prisma.assessment.create({
      data: {
        title: 'DBMS Mid-Term Examination',
        type: 'MID_TERM',
        facultyId: priya.id,
        subjectId: subDbms.id,
        batchId: batchA.id,
        maxMarks: 50,
        passMarks: 20,
        weightagePct: 35,
        date: '2026-11-05',
        durationMinutes: 90,
        syllabusCoverage: 'Units 1–3 (SQL, Normalization, Indexing)',
        status: 'MARKS_ENTERED',
      },
    });
    await prisma.assessment.create({
      data: {
        title: 'OS Practical Lab Evaluation 1',
        type: 'PRACTICAL',
        facultyId: priya.id,
        subjectId: subOs.id,
        batchId: batchA.id,
        maxMarks: 25,
        passMarks: 10,
        weightagePct: 25,
        date: '2026-11-28',
        durationMinutes: 60,
        syllabusCoverage: 'CPU Scheduling & Process Synchronization',
        status: 'CONDUCTED',
      },
    });
    await prisma.assessment.create({
      data: {
        title: 'AI Internal Test 1: Search & Heuristics',
        type: 'INTERNAL_TEST',
        facultyId: priya.id,
        subjectId: subAi.id,
        batchId: batchA.id,
        maxMarks: 30,
        passMarks: 12,
        weightagePct: 30,
        date: '2026-12-08',
        durationMinutes: 60,
        syllabusCoverage: 'Unit 1 & Unit 2 (A*, Minimax, CSP)',
        status: 'SCHEDULED',
      },
    });

    const q1Marks = [18, 16, 11, 19];
    const midMarks = [41, 45, 29, 44];
    for (let i = 0; i < allBatchStudents.length; i++) {
      const stu = allBatchStudents[i];
      await prisma.assessmentMark.create({
        data: {
          assessmentId: a1.id,
          studentId: stu.id,
          marksObtained: q1Marks[i],
          grade: q1Marks[i] >= 18 ? 'O' : q1Marks[i] >= 16 ? 'A+' : 'B',
          passed: true,
          status: 'APPROVED',
          submittedAt: new Date('2026-10-14T10:00:00Z'),
          verifiedBy: 'Dr. Priya Nair',
          verifiedAt: new Date('2026-10-15T10:00:00Z'),
        },
      });
      await prisma.assessmentMark.create({
        data: {
          assessmentId: a2.id,
          studentId: stu.id,
          marksObtained: midMarks[i],
          grade: midMarks[i] >= 45 ? 'O' : midMarks[i] >= 40 ? 'A+' : 'B',
          passed: true,
          status: 'SUBMITTED',
          submittedAt: new Date('2026-11-08T11:30:00Z'),
        },
      });
    }
  }

  // External exam MarksRecords (so HOD Verification + Revaluation have real records)
  const existingExamMarks = await prisma.marksRecord.count({ where: { examId: examSem3.id, subjectId: subDbms.id } });
  if (existingExamMarks === 0) {
    const extScores = [
      { marks: 74, grade: 'A', status: MarksWorkflowStatus.PUBLISHED },
      { marks: 88, grade: 'A+', status: MarksWorkflowStatus.SUBMITTED },
      { marks: 58, grade: 'B', status: MarksWorkflowStatus.SUBMITTED },
      { marks: 91, grade: 'O', status: MarksWorkflowStatus.SUBMITTED },
    ];
    for (let i = 0; i < allBatchStudents.length; i++) {
      await prisma.marksRecord.create({
        data: {
          examId: examSem3.id,
          studentId: allBatchStudents[i].id,
          subjectId: subDbms.id,
          batchId: batchA.id,
          enteredByFacultyId: priya.id,
          enteredByName: priya.name,
          maxMarks: 100,
          marksObtained: extScores[i].marks,
          grade: extScores[i].grade,
          passed: true,
          status: extScores[i].status,
        },
      });
    }
  }

  // Evaluation Batches (Blinded script evaluation)
  const existingEvalBatches = await prisma.evaluationBatch.count({ where: { facultyId: priya.id } });
  if (existingEvalBatches === 0) {
    const b1 = await prisma.evaluationBatch.create({
      data: {
        examId: examSem3.id,
        subjectId: subDbms.id,
        facultyId: priya.id,
        role: 'EVALUATOR',
        scriptCount: 4,
        deadline: '2026-12-20',
        status: 'IN_PROGRESS',
        assignedBy: 'Prof. Rajesh Verma',
      },
    });
    const scriptRows = [
      { barcode: 'BAR-CS301-1001', total: 78, status: 'SAVED', q: [{ qNo: 'Q1', max: 20, marks: 16 }, { qNo: 'Q2', max: 30, marks: 24 }, { qNo: 'Q3', max: 50, marks: 38 }] },
      { barcode: 'BAR-CS301-1002', total: 85, status: 'SAVED', q: [{ qNo: 'Q1', max: 20, marks: 18 }, { qNo: 'Q2', max: 30, marks: 26 }, { qNo: 'Q3', max: 50, marks: 41 }] },
      { barcode: 'BAR-CS301-1003', total: null, status: 'PENDING', q: [{ qNo: 'Q1', max: 20, marks: 0 }, { qNo: 'Q2', max: 30, marks: 0 }, { qNo: 'Q3', max: 50, marks: 0 }] },
      { barcode: 'BAR-CS301-1004', total: null, status: 'PENDING', q: [{ qNo: 'Q1', max: 20, marks: 0 }, { qNo: 'Q2', max: 30, marks: 0 }, { qNo: 'Q3', max: 50, marks: 0 }] },
    ];
    for (let i = 0; i < scriptRows.length; i++) {
      await prisma.scriptEvaluation.create({
        data: {
          batchId: b1.id,
          barcode: scriptRows[i].barcode,
          studentId: allBatchStudents[i]?.id,
          maxMarks: 100,
          questionMarks: scriptRows[i].q,
          totalMarks: scriptRows[i].total,
          status: scriptRows[i].status,
        },
      });
    }

    const b2 = await prisma.evaluationBatch.create({
      data: {
        examId: examSem3.id,
        subjectId: subOs.id,
        facultyId: priya.id,
        role: 'MODERATOR',
        scriptCount: 2,
        deadline: '2026-12-22',
        status: 'ASSIGNED',
        assignedBy: 'Prof. Rajesh Verma',
      },
    });
    for (const bc of ['BAR-CS302-2001', 'BAR-CS302-2002']) {
      await prisma.scriptEvaluation.create({
        data: {
          batchId: b2.id,
          barcode: bc,
          maxMarks: 100,
          questionMarks: [{ qNo: 'Q1', max: 25, marks: 0 }, { qNo: 'Q2', max: 25, marks: 0 }, { qNo: 'Q3', max: 50, marks: 0 }],
          status: 'PENDING',
        },
      });
    }

    await prisma.evaluationBatch.create({
      data: {
        examId: examSem3.id,
        subjectId: subAi.id,
        facultyId: priya.id,
        role: 'EVALUATOR',
        scriptCount: 1,
        deadline: '2026-12-23',
        status: 'ASSIGNED',
        conflictFlagged: true,
        conflictReason: 'Conflict of interest: faculty is current subject instructor for own-department batch CSE-3A.',
        assignedBy: 'Prof. Rajesh Verma',
      },
    });
  }

  // Invigilation Duties: date and shift come from the published timetable slot,
  // so a duty can never sit on a different day than its exam.
  const dutySeed = [
    {
      faculty: priya,
      subject: subDbms,
      slot: slotDbms,
      room: roomA101,
      role: 'CHIEF_INVIGILATOR',
      status: 'ASSIGNED',
      respondedAt: null as Date | null,
    },
    {
      faculty: priya,
      subject: subOs,
      slot: slotOs,
      room: roomA101,
      role: 'ROOM_INVIGILATOR',
      status: 'ACCEPTED',
      respondedAt: new Date('2026-12-01T09:00:00Z'),
    },
    {
      faculty: priya,
      subject: subAi,
      slot: slotAi,
      room: roomA102,
      role: 'ROOM_INVIGILATOR',
      status: 'ACCEPTED',
      respondedAt: new Date('2026-12-01T09:00:00Z'),
    },
    {
      faculty: arjun,
      subject: subOs,
      slot: slotOs,
      room: roomA102,
      role: 'ROOM_INVIGILATOR',
      status: 'ACCEPTED',
      respondedAt: null as Date | null,
    },
  ];
  for (const duty of dutySeed) {
    const dutyData = {
      examId: examSem3.id,
      subjectId: duty.subject.id,
      slotId: duty.slot.id,
      centreId: centreA.id,
      roomId: duty.room.id,
      date: duty.slot.date,
      shift: duty.slot.shift,
      role: duty.role,
      status: duty.status,
      respondedAt: duty.respondedAt,
      assignedBy: 'Prof. Rajesh Verma',
    };
    const existingDuty = await prisma.invigilationDuty.findFirst({
      where: {
        examId: examSem3.id,
        facultyId: duty.faculty.id,
        subjectId: duty.subject.id,
        role: duty.role,
      },
    });
    if (existingDuty) {
      await prisma.invigilationDuty.update({ where: { id: existingDuty.id }, data: dutyData });
    } else {
      await prisma.invigilationDuty.create({ data: { ...dutyData, facultyId: duty.faculty.id } });
    }
  }

  // Revaluation Request assigned to Dr. Priya Nair
  const dbMarkAarav = await prisma.marksRecord.findUnique({
    where: { examId_studentId_subjectId: { examId: examSem3.id, studentId: aarav.id, subjectId: subDbms.id } },
  });
  await prisma.revaluationRequest.upsert({
    where: {
      studentId_examId_subjectId_type: {
        studentId: aarav.id,
        examId: examSem3.id,
        subjectId: subDbms.id,
        type: RevaluationType.REVALUATION,
      },
    },
    update: { assignedFacultyId: priya.id },
    create: {
      studentId: aarav.id,
      examId: examSem3.id,
      subjectId: subDbms.id,
      marksRecordId: dbMarkAarav?.id,
      assignedFacultyId: priya.id,
      assignedAt: new Date(),
      revaluationDeadline: '2026-12-26',
      type: RevaluationType.REVALUATION,
      status: 'Assigned',
      originalMarks: 74,
      feeAmountPaise: 150000,
      feePaid: true,
      reason: 'Requesting re-check of Q3 normalization steps and total tally.',
    },
  });

  // Syllabus Units & Topics for CS301, CS302, CS304E
  const syllabusSeed = [
    {
      subjectId: subDbms.id,
      units: [
        {
          unitNumber: 1,
          title: 'Unit 1: Database System Architecture & ER Modeling',
          plannedDate: '2026-09-15',
          actualDate: '2026-09-14',
          topics: [
            { title: 'DBMS vs File Systems & Data Abstraction', completed: true, plannedDate: '2026-09-05', actualDate: '2026-09-05' },
            { title: 'Entity-Relationship Diagrams & Constraints', completed: true, plannedDate: '2026-09-15', actualDate: '2026-09-14' },
          ],
        },
        {
          unitNumber: 2,
          title: 'Unit 2: Relational Algebra, SQL & Normalization',
          plannedDate: '2026-10-15',
          actualDate: '2026-10-17',
          topics: [
            { title: 'Relational Algebra & Joins', completed: true, plannedDate: '2026-09-28', actualDate: '2026-09-29' },
            { title: '1NF, 2NF, 3NF & BCNF Decomposition', completed: true, plannedDate: '2026-10-15', actualDate: '2026-10-17' },
          ],
        },
        {
          unitNumber: 3,
          title: 'Unit 3: Transactions, Concurrency & Indexing',
          plannedDate: '2026-11-25',
          actualDate: null,
          topics: [
            { title: 'B+ Tree Indexing & Hashing', completed: true, plannedDate: '2026-11-10', actualDate: '2026-11-11' },
            { title: 'ACID Properties & Two-Phase Locking', completed: false, plannedDate: '2026-11-25', actualDate: null },
          ],
        },
      ],
    },
    {
      subjectId: subOs.id,
      units: [
        {
          unitNumber: 1,
          title: 'Unit 1: Process Management & CPU Scheduling',
          plannedDate: '2026-09-20',
          actualDate: '2026-09-19',
          topics: [
            { title: 'Process States, PCB & Context Switch', completed: true, plannedDate: '2026-09-10', actualDate: '2026-09-10' },
            { title: 'FCFS, SJF, Round Robin & Multilevel Queues', completed: true, plannedDate: '2026-09-20', actualDate: '2026-09-19' },
          ],
        },
        {
          unitNumber: 2,
          title: 'Unit 2: Deadlocks & Virtual Memory',
          plannedDate: '2026-11-20',
          actualDate: null,
          topics: [
            { title: 'Banker Algorithm & Deadlock Recovery', completed: false, plannedDate: '2026-11-12', actualDate: null },
            { title: 'Paging, Segmentation & Page Replacement', completed: false, plannedDate: '2026-11-20', actualDate: null },
          ],
        },
      ],
    },
    {
      subjectId: subAi.id,
      units: [
        {
          unitNumber: 1,
          title: 'Unit 1: Informed Search & Game Playing',
          plannedDate: '2026-10-05',
          actualDate: '2026-10-06',
          topics: [
            { title: 'BFS, DFS, A* & Admissible Heuristics', completed: true, plannedDate: '2026-09-24', actualDate: '2026-09-25' },
            { title: 'Minimax & Alpha-Beta Pruning', completed: false, plannedDate: '2026-10-05', actualDate: null },
          ],
        },
      ],
    },
  ];
  for (const s of syllabusSeed) {
    for (const u of s.units) {
      const existingUnit = await prisma.syllabusUnit.findUnique({
        where: { subjectId_unitNumber: { subjectId: s.subjectId, unitNumber: u.unitNumber } },
      });
      if (!existingUnit) {
        await prisma.syllabusUnit.create({
          data: {
            subjectId: s.subjectId,
            facultyId: priya.id,
            unitNumber: u.unitNumber,
            title: u.title,
            plannedDate: u.plannedDate,
            actualDate: u.actualDate,
            topics: {
              create: u.topics.map((t, idx) => ({
                title: t.title,
                completed: t.completed,
                plannedDate: t.plannedDate,
                actualDate: t.actualDate,
                sortOrder: idx + 1,
              })),
            },
          },
        });
      }
    }
  }

  // Student Queries & Canned Replies
  const existingQueries = await prisma.studentQuery.count({ where: { facultyId: priya.id } });
  if (existingQueries === 0) {
    const q1 = await prisma.studentQuery.create({
      data: {
        studentId: aarav.id,
        facultyId: priya.id,
        subjectId: subDbms.id,
        title: 'Clarification on BCNF decomposition steps in Mid-Term Q4',
        category: 'MARKS',
        priority: 'HIGH',
        status: 'OPEN',
        unreadByFaculty: true,
      },
    });
    await prisma.queryReply.create({
      data: {
        queryId: q1.id,
        senderUserId: userByEmail['student@ashoka.edu'],
        senderRole: 'STUDENT',
        senderName: 'Aarav Sharma',
        message: 'Ma’am, could you please confirm whether lossless join verification was required for full 10 marks in Q4?',
      },
    });

    const q2 = await prisma.studentQuery.create({
      data: {
        studentId: allBatchStudents[2].id,
        facultyId: priya.id,
        subjectId: subOs.id,
        title: 'Lab attendance update for Nov 18 medical leave',
        category: 'ATTENDANCE',
        priority: 'MEDIUM',
        status: 'OPEN',
        unreadByFaculty: true,
      },
    });
    await prisma.queryReply.create({
      data: {
        queryId: q2.id,
        senderUserId: userByEmail['student@ashoka.edu'],
        senderRole: 'STUDENT',
        senderName: 'Rohan Mehta',
        message: 'I submitted my medical certificate to the office. Could you check if my OS attendance % meets the 75% threshold?',
      },
    });

    await prisma.cannedReply.createMany({
      data: [
        { facultyId: priya.id, title: 'Office Hours Slot', content: 'Please visit Faculty Cabin CSE-204 during office hours (Mon/Wed 15:30–16:30) with your answer script/notes.' },
        { facultyId: priya.id, title: 'Revaluation Process', content: 'Please apply via Student Portal → Results → Revaluation Request within the announced deadline.' },
        { facultyId: priya.id, title: 'Attendance Correction', content: 'Attendance updates require an official Correction Request with supporting documentation for Admin review.' },
      ],
    });
  }

  // Attendance sessions for Analytics & At-Risk / Eligibility insights.
  // Upserts keep the demo data complete on every seed run, so every subject offered
  // in the examination has recorded attendance before registration is attempted.
  const sessConfigs = [
    { sub: subDbms, date: '2026-11-10', period: 'Period 1 (09:00 - 10:00)', statuses: [AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.ABSENT, AttendanceStatus.PRESENT] },
    { sub: subDbms, date: '2026-11-12', period: 'Period 1 (09:00 - 10:00)', statuses: [AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.ABSENT, AttendanceStatus.PRESENT] },
    { sub: subDbms, date: '2026-11-18', period: 'Period 2 (10:00 - 11:00)', statuses: [AttendanceStatus.PRESENT, AttendanceStatus.ABSENT, AttendanceStatus.ABSENT, AttendanceStatus.PRESENT] },
    { sub: subOs, date: '2026-11-19', period: 'Period 3 (11:15 - 12:15)', statuses: [AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.PRESENT] },
    { sub: subCn, date: seedDate(-9), period: 'Period 1 (09:00 - 10:00)', statuses: [AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.PRESENT] },
    { sub: subCn, date: seedDate(-7), period: 'Period 2 (10:00 - 11:00)', statuses: [AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.LATE, AttendanceStatus.PRESENT] },
    { sub: subAi, date: seedDate(-8), period: 'Period 1 (09:00 - 10:00)', statuses: [AttendanceStatus.PRESENT, AttendanceStatus.ABSENT, AttendanceStatus.PRESENT, AttendanceStatus.PRESENT] },
    { sub: subAi, date: seedDate(-6), period: 'Period 3 (11:15 - 12:15)', statuses: [AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.PRESENT, AttendanceStatus.PRESENT] },
  ];
  for (const sc of sessConfigs) {
    const sess = await prisma.attendanceSession.upsert({
      where: {
        subjectId_batchId_date_period: {
          subjectId: sc.sub.id,
          batchId: batchA.id,
          date: sc.date,
          period: sc.period,
        },
      },
      update: {},
      create: {
        facultyId: priya.id,
        subjectId: sc.sub.id,
        academicYearId: ay26.id,
        semesterId: sem3.id,
        batchId: batchA.id,
        date: sc.date,
        period: sc.period,
        periodCount: 1,
        status: SessionStatus.SUBMITTED,
        submittedAt: new Date(),
      },
    });
    for (let i = 0; i < allBatchStudents.length; i++) {
      await prisma.attendanceRecord.upsert({
        where: { sessionId_studentId: { sessionId: sess.id, studentId: allBatchStudents[i].id } },
        update: {},
        create: {
          sessionId: sess.id,
          studentId: allBatchStudents[i].id,
          status: sc.statuses[i],
          markedBy: priya.name,
        },
      });
    }
  }

  // Timetable periods & published class timetable entry for conflict checking (Dec 14 is Monday)
  const p1 = await prisma.timetablePeriod.upsert({
    where: { periodNumber: 1 },
    update: {},
    create: { periodNumber: 1, name: 'Period 1 (09:00 - 10:00)', startTime: '09:00', endTime: '10:00' },
  });
  const existingTt = await prisma.classTimetableVersion.count({ where: { batchId: batchA.id } });
  if (existingTt === 0) {
    const ttv = await prisma.classTimetableVersion.create({
      data: {
        academicYearId: ay26.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        semesterId: sem3.id,
        batchId: batchA.id,
        versionNumber: 1,
        status: 'PUBLISHED',
        effectiveFrom: '2026-08-01',
        effectiveTo: '2026-12-31',
        createdBy: 'Vikram Desai',
        approvedBy: 'Vikram Desai',
        publishedAt: new Date(),
      },
    });
    await prisma.classTimetableEntry.create({
      data: {
        versionId: ttv.id,
        batchId: batchA.id,
        dayOfWeek: 'Monday',
        periodNumbers: [p1.periodNumber],
        startTime: '09:00',
        endTime: '10:00',
        subjectId: subDbms.id,
        facultyId: priya.id,
        roomId: roomA101.id,
        roomLabel: 'A-101',
      },
    });
  }

  // Faculty Notifications for new events
  const existingFacultyNotifs = await prisma.notification.count({
    where: { targetRoles: { has: UserRole.FACULTY } },
  });
  if (existingFacultyNotifs === 0) {
    await prisma.notification.createMany({
      data: [
        {
          title: 'Evaluation Batch Assigned: CS301 (4 Scripts)',
          message: '4 blinded scripts for CS301 have been assigned to you. Submission deadline: 2026-12-20.',
          type: NotificationType.EXAM,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds: [priya.id],
          createdBy: 'Prof. Rajesh Verma',
        },
        {
          title: 'Revaluation Request Assigned (CS301)',
          message: 'A student revaluation request for CS301 has been assigned for your re-evaluation review.',
          type: NotificationType.EXAM,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds: [priya.id],
          createdBy: 'Prof. Rajesh Verma',
        },
        {
          title: 'New High-Priority Student Query',
          message: 'Aarav Sharma posted a query regarding Mid-Term Q4 BCNF decomposition.',
          type: NotificationType.GENERAL,
          targetRoles: [UserRole.FACULTY],
          targetFacultyIds: [priya.id],
          createdBy: 'Aarav Sharma',
        },
      ],
    });
  }

  // Duty notifications must show the same date as the published slot.
  // Delete stale duty notices, then write the current one, so a re-run never duplicates it.
  await prisma.notification.deleteMany({ where: { title: { contains: 'Invigilation Duty' } } });
  await prisma.notification.create({
    data: {
      title: 'Invigilation Duty Assigned (Room A-101)',
      message: `You are assigned Chief Invigilator for CS301 on ${slotDbms.date} (${slotDbms.shift}). Please accept or request swap.`,
      type: NotificationType.EXAM,
      targetRoles: [UserRole.FACULTY],
      targetFacultyIds: [priya.id],
      createdBy: 'Prof. Rajesh Verma',
    },
  });

  // UserPreference for Dr. Priya Nair
  await prisma.userPreference.upsert({
    where: { userId: userByEmail['faculty@ashoka.edu'] },
    update: {},
    create: {
      userId: userByEmail['faculty@ashoka.edu'],
      inAppNotifications: true,
      emailNotifications: false,
      defaultLandingView: 'overview',
      theme: 'light',
    },
  });

  // 7. Fee Structure & Student Fee Due
  const existingFs = await prisma.feeStructure.findFirst({
    where: { name: 'End-Semester Examination Fee (Nov-Dec 2026)' },
  });
  if (!existingFs) {
    const fs = await prisma.feeStructure.create({
      data: {
        name: 'End-Semester Examination Fee (Nov-Dec 2026)',
        category: FeeCategory.EXAMINATION_FEE,
        academicYearId: ay26.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        semesterId: sem3.id,
        amountPaise: 250000,
        dueDate: '2026-12-03',
        description: 'Regular examination registration & marks memo fee',
      },
    });
    await prisma.studentFeeRecord.create({
      data: {
        studentId: aarav.id,
        feeStructureId: fs.id,
        feeName: fs.name,
        category: fs.category,
        academicYearId: ay26.id,
        semesterId: sem3.id,
        assignedPaise: 250000,
        paidPaise: 0,
        outstandingPaise: 250000,
        dueDate: fs.dueDate,
      },
    });
  }

  let existingCal = await prisma.academicCalendar.findFirst({
    where: { name: 'Academic Calendar 2026-2027 (B.Tech CSE)' },
    include: { events: true },
  });
  if (!existingCal) {
    existingCal = await prisma.academicCalendar.create({
      data: {
        name: 'Academic Calendar 2026-2027 (B.Tech CSE)',
        academicYearId: ay26.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        startDate: '2026-07-01',
        endDate: semesterBreak.endDate,
        description: 'Official institutional calendar covering Semesters 1 to 8 timelines, internal assessments, practicals, and end-semester exam windows.',
        status: 'PUBLISHED',
        createdBy: 'Vikram Desai',
        publishedBy: 'Vikram Desai',
        publishedAt: new Date(),
        events: {
          create: [
            {
              title: 'Semester 5 Commences',
              eventType: 'SEMESTER_START',
              courseId: courseBtech.id,
              branchId: branchCse.id,
              semesterId: sem5.id,
              startDate: '2026-07-01',
              endDate: '2026-07-01',
              description: 'Classes commence for B.Tech CSE Semester 5.',
              status: 'PUBLISHED',
            },
            {
              title: 'Internal Assessment 1',
              eventType: 'INTERNAL_ASSESSMENT',
              courseId: courseBtech.id,
              branchId: branchCse.id,
              semesterId: sem5.id,
              yearNumber: 3,
              semesterInYear: 1,
              startDate: '2026-09-05',
              endDate: '2026-09-10',
              description: 'First Mid-Semester Internal Assessment window.',
              status: 'PUBLISHED',
            },
            {
              title: 'Practical Examination Period',
              eventType: 'PRACTICAL_EXAMINATION',
              courseId: courseBtech.id,
              branchId: branchCse.id,
              semesterId: sem5.id,
              yearNumber: 3,
              semesterInYear: 1,
              startDate: '2026-11-20',
              endDate: '2026-11-25',
              description: 'Laboratory and practical viva-voce examinations.',
              status: 'PUBLISHED',
            },
            {
              title: 'Semester 5 — Semester-End Examination Period',
              eventType: 'SEMESTER_END_EXAMINATION',
              courseId: courseBtech.id,
              branchId: branchCse.id,
              semesterId: sem5.id,
              yearNumber: 3,
              semesterInYear: 1,
              startDate: examWindow.examStart,
              endDate: examWindow.examEnd,
              description: 'Approved Semester-End Examination window for B.Tech CSE Semester 5.',
              instructions: 'Carry Hall Ticket and Institute ID card 30 minutes prior to shift start.',
              status: 'PUBLISHED',
            },
            {
              title: 'Semester Break',
              eventType: 'HOLIDAY',
              courseId: courseBtech.id,
              branchId: branchCse.id,
              startDate: semesterBreak.startDate,
              endDate: semesterBreak.endDate,
              description: 'Winter semester break.',
              status: 'PUBLISHED',
            },
          ],
        },
        history: {
          create: {
            action: 'PUBLISH_CALENDAR',
            actorName: 'Vikram Desai',
            previousStatus: 'DRAFT',
            newStatus: 'PUBLISHED',
            notes: 'Initial published Academic Calendar for AY 2026-2027',
          },
        },
      },
      include: { events: true },
    });
  }

  // Keep the calendar exam windows on the same dates as the demo exam, also for older seed rows.
  await prisma.academicCalendar.update({
    where: { id: existingCal.id },
    data: { endDate: semesterBreak.endDate },
  });
  await prisma.academicCalendarEvent.updateMany({
    where: { academicCalendarId: existingCal.id, eventType: 'SEMESTER_END_EXAMINATION' },
    data: { startDate: examWindow.examStart, endDate: examWindow.examEnd },
  });
  await prisma.academicCalendarEvent.updateMany({
    where: { academicCalendarId: existingCal.id, title: 'Semester Break' },
    data: { startDate: semesterBreak.startDate, endDate: semesterBreak.endDate },
  });

  for (const sem of allSemesters) {
    if (sem.number === 5) continue;
    const yr = Math.ceil(sem.number / 2);
    const semInYr = sem.number % 2 === 1 ? 1 : 2;
    const hasEndSem = existingCal.events.some(
      (ev) => ev.semesterId === sem.id && ev.eventType === 'SEMESTER_END_EXAMINATION',
    );
    if (!hasEndSem) {
      await prisma.academicCalendarEvent.create({
        data: {
          academicCalendarId: existingCal.id,
          title: `Semester ${sem.number} — Semester-End Examination Period`,
          eventType: 'SEMESTER_END_EXAMINATION',
          courseId: courseBtech.id,
          branchId: branchCse.id,
          semesterId: sem.id,
          yearNumber: yr,
          semesterInYear: semInYr,
          startDate: examWindow.examStart,
          endDate: examWindow.examEnd,
          description: `Approved Semester-End Examination window for B.Tech CSE Semester ${sem.number}.`,
          instructions: 'Carry Hall Ticket and Institute ID card 30 minutes prior to shift start.',
          status: 'PUBLISHED',
        },
      });
    }
    const hasInternal = existingCal.events.some(
      (ev) => ev.semesterId === sem.id && ev.eventType === 'INTERNAL_ASSESSMENT',
    );
    if (!hasInternal) {
      await prisma.academicCalendarEvent.create({
        data: {
          academicCalendarId: existingCal.id,
          title: `Semester ${sem.number} — Internal Assessment 1`,
          eventType: 'INTERNAL_ASSESSMENT',
          courseId: courseBtech.id,
          branchId: branchCse.id,
          semesterId: sem.id,
          yearNumber: yr,
          semesterInYear: semInYr,
          startDate: '2026-09-05',
          endDate: '2026-09-10',
          description: `First Mid-Semester Internal Assessment window for B.Tech CSE Semester ${sem.number}.`,
          status: 'PUBLISHED',
        },
      });
    }
  }

  console.log('Seed complete.');
  void ay25;
  void sem1;
  void sem2;
  void subSem5Cn;
  void subSem5Cloud;
  void MarksWorkflowStatus;
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
