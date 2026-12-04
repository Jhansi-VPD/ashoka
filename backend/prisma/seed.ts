import { PrismaClient, UserRole, StudentStatus, FeeCategory, ExamType, ExamStatus, MarksWorkflowStatus } from '@prisma/client';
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
  for (const n of [6, 7, 8]) {
    await prisma.semester.upsert({
      where: { number: n },
      update: {},
      create: { number: n, label: `Semester ${n}` },
    });
  }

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
      email: 'examadmin@ashoka.edu',
      pass: 'ExamAdmin@123',
      name: 'Anjali Sharma',
      role: UserRole.EXAM_ADMIN,
      permissions: ['electives.change.review', 'exam.admin.view', 'student.archive.view'],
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
    update: {},
    create: {
      userId: userByEmail['faculty@ashoka.edu'],
      facultyCode: 'FAC-CSE-01',
      name: 'Dr. Priya Nair',
      institutionalEmail: 'priya.nair@ashoka.edu',
      mobile: '+91 99100 11223',
      departmentId: deptCse.id,
      designation: 'Associate Professor',
    },
  });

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

  // 6. Exam Rooms & Initial Examination
  for (const r of [
    { roomNumber: 'A-101', building: 'Academic Block A', capacity: 30, accessible: true },
    { roomNumber: 'A-102', building: 'Academic Block A', capacity: 30, accessible: false },
    { roomNumber: 'B-201', building: 'Academic Block B', capacity: 45, accessible: true },
  ]) {
    await prisma.examRoom.upsert({
      where: { roomNumber: r.roomNumber },
      update: {},
      create: r,
    });
  }

  const existingExam = await prisma.examination.findFirst({
    where: { name: 'B.Tech CSE Semester 3 End-Sem Exam (Dec 2026)' },
  });
  if (!existingExam) {
    await prisma.examination.create({
      data: {
        name: 'B.Tech CSE Semester 3 End-Sem Exam (Dec 2026)',
        type: ExamType.REGULAR,
        academicYearId: ay26.id,
        semesterId: sem3.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        regStart: '2026-11-15',
        regEnd: '2026-12-05',
        examStart: '2026-12-14',
        examEnd: '2026-12-22',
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

  const existingCal = await prisma.academicCalendar.findFirst({
    where: { name: 'Academic Calendar 2026-2027 (B.Tech CSE)' },
  });
  if (!existingCal) {
    await prisma.academicCalendar.create({
      data: {
        name: 'Academic Calendar 2026-2027 (B.Tech CSE)',
        academicYearId: ay26.id,
        courseId: courseBtech.id,
        branchId: branchCse.id,
        startDate: '2026-07-01',
        endDate: '2027-01-05',
        description: 'Official institutional calendar covering Semesters 3 and 5 timelines, internal assessments, practicals, and end-semester exam windows.',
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
              startDate: '2026-12-10',
              endDate: '2026-12-20',
              description: 'Approved Semester-End Examination window for B.Tech CSE Semester 5.',
              instructions: 'Carry Hall Ticket and Institute ID card 30 minutes prior to shift start.',
              status: 'PUBLISHED',
            },
            {
              title: 'Semester Break',
              eventType: 'HOLIDAY',
              courseId: courseBtech.id,
              branchId: branchCse.id,
              startDate: '2026-12-21',
              endDate: '2027-01-05',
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
    });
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
