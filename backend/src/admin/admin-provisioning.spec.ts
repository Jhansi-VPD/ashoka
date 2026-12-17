import { BadRequestException, ConflictException, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { AuditService } from '../common/audit.module';
import { DEFAULT_INITIAL_PASSWORD } from '../common/domain.util';
import { AuthService } from '../auth/auth.service';
import { FacultyController } from '../faculty/faculty.module';
import { StudentsController } from '../students/students.module';
import { AdminController } from './admin.module';

function createProvisioningPrismaMock() {
  let seq = 1;
  const nextId = () => `00000000-0000-4000-8500-${String(seq++).padStart(12, '0')}`;

  const db = {
    departments: [{ id: 'dept-cse', code: 'CSE', name: 'Computer Science', status: 'Active' }],
    academicYears: [{ id: 'ay-26', label: '2026-2027', isCurrent: true }],
    courses: [{ id: 'crs-btech', code: 'BTECH', name: 'B.Tech', departmentId: 'dept-cse' }],
    branches: [{ id: 'br-cse', code: 'CSE', name: 'Computer Science', courseId: 'crs-btech', departmentId: 'dept-cse' }],
    semesters: [{ id: 'sem-1', number: 1, label: 'Semester 1' }],
    batches: [{ id: 'bat-1', name: 'Batch A', branchId: 'br-cse', semesterId: 'sem-1', academicYearId: 'ay-26' }],
    subjects: [{ id: 'sub-1', code: 'CS101', name: 'Programming', branchId: 'br-cse', semesterId: 'sem-1', isElective: false }],
    rollNumberConfigs: [] as Array<Record<string, any>>,
    users: [] as Array<Record<string, any>>,
    students: [] as Array<Record<string, any>>,
    faculty: [] as Array<Record<string, any>>,
    academicEnrolments: [] as Array<Record<string, any>>,
    semesterEnrolments: [] as Array<Record<string, any>>,
    subjectEnrolments: [] as Array<Record<string, any>>,
    studentProfileHistory: [] as Array<Record<string, any>>,
    importBatches: [] as Array<Record<string, any>>,
    refreshTokens: [] as Array<Record<string, any>>,
  };

  const prisma: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(prisma),
    department: {
      findUnique: async ({ where }: any) => db.departments.find((d) => d.id === where.id) ?? null,
      findFirst: async ({ where }: any) =>
        db.departments.find((d) => !where?.status || d.status === where.status) ?? null,
    },
    academicYear: {
      findUnique: async ({ where }: any) => db.academicYears.find((y) => y.id === where.id) ?? null,
      findFirst: async ({ where }: any) =>
        db.academicYears.find((y) => where?.isCurrent === undefined || y.isCurrent === where.isCurrent) ?? null,
    },
    course: {
      findUnique: async ({ where }: any) => db.courses.find((c) => c.id === where.id) ?? null,
      findFirst: async () => db.courses[0] ?? null,
    },
    branch: {
      findUnique: async ({ where }: any) => db.branches.find((b) => b.id === where.id) ?? null,
      findFirst: async () => db.branches[0] ?? null,
    },
    semester: {
      findUnique: async ({ where }: any) => db.semesters.find((s) => s.id === where.id) ?? null,
      findFirst: async () => db.semesters[0] ?? null,
    },
    batch: {
      findMany: async ({ where }: any) =>
        db.batches.filter((b) => !where?.id?.in || where.id.in.includes(b.id)),
      findUnique: async ({ where }: any) => db.batches.find((b) => b.id === where.id) ?? null,
      findFirst: async ({ where }: any) =>
        (where
          ? db.batches.find(
              (b) =>
                (!where.branchId || b.branchId === where.branchId) &&
                (!where.semesterId || b.semesterId === where.semesterId) &&
                (!where.academicYearId || b.academicYearId === where.academicYearId)
            )
          : db.batches[0]) ?? null,
    },
    subject: {
      findMany: async ({ where }: any) =>
        db.subjects.filter(
          (s) => s.branchId === where.branchId && s.semesterId === where.semesterId && s.isElective === where.isElective
        ),
    },
    rollNumberConfig: {
      findUnique: async () => null,
    },
    user: {
      findUnique: async ({ where, include }: any) => {
        const u = db.users.find((x) => (where.id && x.id === where.id) || (where.email && x.email === where.email));
        if (!u) return null;
        return {
          ...u,
          ...(include?.student ? { student: db.students.find((s) => s.userId === u.id) ?? null } : {}),
          ...(include?.faculty ? { faculty: db.faculty.find((f) => f.userId === u.id) ?? null } : {}),
        };
      },
      create: async ({ data }: any) => {
        const u = { id: nextId(), createdAt: new Date(), updatedAt: new Date(), active: true, ...data };
        db.users.push(u);
        return u;
      },
      update: async ({ where, data }: any) => {
        const u = db.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      },
      findMany: async () => db.users,
    },
    student: {
      count: async () => db.students.length,
      findMany: async () => db.students,
      findUnique: async ({ where }: any) =>
        db.students.find(
          (s) =>
            (where.id && s.id === where.id) ||
            (where.userId && s.userId === where.userId) ||
            (where.institutionalEmail && s.institutionalEmail === where.institutionalEmail) ||
            (where.rollNumber && s.rollNumber === where.rollNumber) ||
            (where.admissionNumber && s.admissionNumber === where.admissionNumber)
        ) ?? null,
      findFirst: async ({ where }: any) =>
        db.students.find((s) =>
          (where.OR ?? [where]).some(
            (c: any) =>
              (c.userId && s.userId === c.userId) ||
              (c.institutionalEmail && s.institutionalEmail === c.institutionalEmail)
          )
        ) ?? null,
      create: async ({ data }: any) => {
        const s = { id: nextId(), status: 'ACTIVE', ...data };
        db.students.push(s);
        return s;
      },
      update: async ({ where, data }: any) => {
        const s = db.students.find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return s;
      },
    },
    faculty: {
      count: async () => db.faculty.length,
      findUnique: async ({ where }: any) =>
        db.faculty.find(
          (f) =>
            (where.id && f.id === where.id) ||
            (where.userId && f.userId === where.userId) ||
            (where.institutionalEmail && f.institutionalEmail === where.institutionalEmail) ||
            (where.facultyCode && f.facultyCode === where.facultyCode)
        ) ?? null,
      findFirst: async ({ where }: any) =>
        db.faculty.find((f) =>
          (where.OR ?? [where]).some(
            (c: any) =>
              (c.userId && f.userId === c.userId) ||
              (c.institutionalEmail && f.institutionalEmail === c.institutionalEmail)
          )
        ) ?? null,
      create: async ({ data }: any) => {
        const f = { id: nextId(), status: 'Active', ...data };
        db.faculty.push(f);
        return f;
      },
      update: async ({ where, data }: any) => {
        const f = db.faculty.find((x) => x.id === where.id)!;
        Object.assign(f, data);
        return f;
      },
    },
    academicEnrolment: {
      create: async ({ data }: any) => {
        const r = { id: nextId(), ...data };
        db.academicEnrolments.push(r);
        return r;
      },
    },
    studentSemesterEnrolment: {
      create: async ({ data }: any) => {
        const r = { id: nextId(), ...data };
        db.semesterEnrolments.push(r);
        return r;
      },
    },
    studentSubjectEnrolment: {
      createMany: async ({ data }: any) => {
        db.subjectEnrolments.push(...data);
        return { count: data.length };
      },
    },
    studentProfileHistory: {
      create: async ({ data }: any) => {
        db.studentProfileHistory.push(data);
        return data;
      },
    },
    studentImportBatch: {
      create: async ({ data }: any) => {
        const b = { id: nextId(), ...data, errors: data.errors?.create ?? [] };
        db.importBatches.push(b);
        return b;
      },
      findUnique: async ({ where }: any) => db.importBatches.find((b) => b.id === where.id) ?? null,
      update: async ({ where, data }: any) => {
        const b = db.importBatches.find((x) => x.id === where.id)!;
        Object.assign(b, data);
        return b;
      },
    },
    refreshToken: {
      create: async ({ data }: any) => {
        const r = { id: nextId(), ...data };
        db.refreshTokens.push(r);
        return r;
      },
      updateMany: async () => ({ count: 0 }),
    },
  };

  return { db, prisma };
}

describe('Admin Account Creation & Immediate Login Provisioning', () => {
  const adminUser = {
    id: 'adm-1',
    email: 'admin@ashoka.edu',
    name: 'Vikram Desai',
    role: UserRole.SUPER_ADMIN,
    permissions: ['user.manage', 'system.manage'],
  };

  it('provisions Student via StudentsController with custom or default credentials and allows login', async () => {
    const { prisma } = createProvisioningPrismaMock();
    const audit = { log: jest.fn() } as unknown as AuditService;
    const studentsCtrl = new StudentsController(prisma, audit);
    const authService = new AuthService(prisma, new JwtService({ secret: 'test-secret' }), audit);

    const createdStu = await studentsCtrl.create(adminUser, {
      rollNumber: '26CSE001',
      name: 'Kavya Nair',
      institutionalEmail: 'Kavya.N@ashoka.edu',
      mobile: '9876543219',
      departmentId: 'dept-cse',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      batchId: 'bat-1',
      academicYearId: 'ay-26',
      semesterId: 'sem-1',
      password: 'CustomStu@2026',
    });
    expect(createdStu.rollNumber).toBe('26CSE001');

    const loginRes = await authService.login('kavya.n@ashoka.edu', 'CustomStu@2026');
    expect(loginRes.user.role).toBe(UserRole.STUDENT);
    expect(loginRes.user.studentId).toBe(createdStu.id);
    expect(loginRes.user.mustResetPassword).toBe(false);

    const defaultStu = await studentsCtrl.create(adminUser, {
      rollNumber: '26CSE002',
      name: 'Rohan Das',
      institutionalEmail: 'rohan.das@ashoka.edu',
      mobile: '9876543210',
      departmentId: 'dept-cse',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      batchId: 'bat-1',
      academicYearId: 'ay-26',
      semesterId: 'sem-1',
    });
    expect(defaultStu.rollNumber).toBe('26CSE002');
    const defLogin = await authService.login('rohan.das@ashoka.edu', DEFAULT_INITIAL_PASSWORD);
    expect(defLogin.user.studentId).toBe(defaultStu.id);
    expect(defLogin.user.mustResetPassword).toBe(true);
  });

  it('provisions Faculty via FacultyController with custom password and allows login', async () => {
    const { prisma } = createProvisioningPrismaMock();
    const audit = { log: jest.fn() } as unknown as AuditService;
    const facultyCtrl = new FacultyController(prisma, audit);
    const authService = new AuthService(prisma, new JwtService({ secret: 'test-secret' }), audit);

    const createdFac = await facultyCtrl.createFaculty(adminUser, {
      name: 'Dr. Meera Sen',
      institutionalEmail: 'Meera.Sen@ashoka.edu',
      departmentId: 'dept-cse',
      designation: 'Associate Professor',
      password: 'FacPass@999',
    });

    await expect(authService.login('meera.sen@ashoka.edu', 'IncorrectPassword')).rejects.toThrow(UnauthorizedException);
    const loginRes = await authService.login('meera.sen@ashoka.edu', 'FacPass@999');
    expect(loginRes.user.role).toBe(UserRole.FACULTY);
    expect(loginRes.user.facultyId).toBe(createdFac.id);
    expect(loginRes.user.mustResetPassword).toBe(false);
  });

  it('creates non-profile role accounts that authenticate with the supplied password', async () => {
    const { prisma } = createProvisioningPrismaMock();
    const audit = { log: jest.fn() } as unknown as AuditService;
    const adminCtrl = new AdminController(prisma, audit);
    const authService = new AuthService(prisma, new JwtService({ secret: 'test-secret' }), audit);

    for (const role of [UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.SUPER_ADMIN]) {
      const email = `${role.toLowerCase()}-new@ashoka.edu`;
      await adminCtrl.createUser(adminUser, {
        name: `${role} User`,
        email,
        password: 'SecurePass@123',
        role,
      });

      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CREATE_USER', entityId: expect.any(String) }),
        prisma
      );
      const result = await authService.login(email, 'SecurePass@123');
      expect(result.user.role).toBe(role);
      expect(result.user.email).toBe(email);
    }
  });

  it('provisions linked Student & Faculty profiles via AdminController.createUser so login never fails with 404 unlinked profile', async () => {
    const { prisma } = createProvisioningPrismaMock();
    const audit = { log: jest.fn() } as unknown as AuditService;
    const adminCtrl = new AdminController(prisma, audit);
    const authService = new AuthService(prisma, new JwtService({ secret: 'test-secret' }), audit);

    await adminCtrl.createUser(adminUser, {
      name: 'Prof. Kabir Joshi',
      email: 'kabir.joshi@ashoka.edu',
      password: 'Kabir@123',
      role: UserRole.FACULTY,
    });
    const facLogin = await authService.login('kabir.joshi@ashoka.edu', 'Kabir@123');
    expect(facLogin.user.role).toBe(UserRole.FACULTY);
    expect(facLogin.user.facultyId).toBeTruthy();

    await adminCtrl.createUser(adminUser, {
      name: 'Neha Kulkarni',
      email: 'neha.k@ashoka.edu',
      password: 'Neha@123',
      role: UserRole.STUDENT,
      rollNumber: '26CSE003',
      mobile: '9876543213',
    });
    const stuLogin = await authService.login('neha.k@ashoka.edu', 'Neha@123');
    expect(stuLogin.user.role).toBe(UserRole.STUDENT);
    expect(stuLogin.user.studentId).toBeTruthy();

    await expect(
      new StudentsController(prisma, audit).create(adminUser, {
        rollNumber: '26CSE099',
        name: 'Conflict Fac',
        institutionalEmail: 'kabir.joshi@ashoka.edu',
        mobile: '9876543211',
        departmentId: 'dept-cse',
        courseId: 'crs-btech',
        branchId: 'br-cse',
        batchId: 'bat-1',
        academicYearId: 'ay-26',
        semesterId: 'sem-1',
      })
    ).rejects.toThrow(ConflictException);
  });

  it('requires explicit Roll Number without auto-generation on single creation and bulk import', async () => {
    const { prisma, db } = createProvisioningPrismaMock();
    const audit = { log: jest.fn() } as unknown as AuditService;
    const studentsCtrl = new StudentsController(prisma, audit);
    const adminCtrl = new AdminController(prisma, audit);
    const authService = new AuthService(prisma, new JwtService({ secret: 'test-secret' }), audit);

    await expect(
      studentsCtrl.create(adminUser, {
        rollNumber: '   ',
        name: 'Missing Roll',
        institutionalEmail: 'missing.roll@ashoka.edu',
        mobile: '9876543210',
        departmentId: 'dept-cse',
        courseId: 'crs-btech',
        branchId: 'br-cse',
        batchId: 'bat-1',
        academicYearId: 'ay-26',
        semesterId: 'sem-1',
      })
    ).rejects.toThrow(BadRequestException);

    await expect(
      adminCtrl.createUser(adminUser, {
        name: 'User No Roll',
        email: 'noroll@ashoka.edu',
        password: 'UserPass@1',
        role: UserRole.STUDENT,
        mobile: '9876543214',
      })
    ).rejects.toThrow(BadRequestException);

    const validated = await studentsCtrl.validateImportBatch(adminUser, {
      fileName: 'students.xlsx',
      rows: [
        {
          name: 'No Roll Student',
          institutionalEmail: 'no.roll@ashoka.edu',
          mobile: '9876543210',
          departmentId: 'dept-cse',
          courseId: 'crs-btech',
          branchId: 'br-cse',
          batchId: 'bat-1',
          academicYearId: 'ay-26',
          semesterId: 'sem-1',
        },
        {
          rollNumber: '26CSE201',
          name: 'Valid Excel Student',
          institutionalEmail: 'excel.one@ashoka.edu',
          mobile: '9876543211',
          departmentId: 'dept-cse',
          courseId: 'crs-btech',
          branchId: 'br-cse',
          batchId: 'bat-1',
          academicYearId: 'ay-26',
          semesterId: 'sem-1',
        },
        {
          rollNumber: '26CSE201',
          name: 'Duplicate Roll Student',
          institutionalEmail: 'excel.dup@ashoka.edu',
          mobile: '9876543212',
          departmentId: 'dept-cse',
          courseId: 'crs-btech',
          branchId: 'br-cse',
          batchId: 'bat-1',
          academicYearId: 'ay-26',
          semesterId: 'sem-1',
        },
      ],
    });

    expect(validated.validRows).toHaveLength(1);
    expect(validated.validRows[0].rollNumber).toBe('26CSE201');
    expect(validated.batch.failedCount).toBe(2);

    const confirmed = await studentsCtrl.confirmImportBatch(adminUser, validated.batch.id, {
      rows: validated.validRows as any,
    });
    expect(confirmed.batch.importedCount).toBe(1);
    expect(db.students).toHaveLength(1);
    expect(db.students[0].rollNumber).toBe('26CSE201');

    const bulkLogin = await authService.login('excel.one@ashoka.edu', DEFAULT_INITIAL_PASSWORD);
    expect(bulkLogin.user.role).toBe(UserRole.STUDENT);
    expect(bulkLogin.user.studentId).toBe(db.students[0].id);
  });

  it('validates through strict ValidationPipe and imports 10 valid student records with gender while rejecting unsupported bulk fields', async () => {
    const { prisma, db } = createProvisioningPrismaMock();
    const audit = { log: jest.fn(async () => undefined) } as unknown as AuditService;
    const notify = { dispatch: jest.fn(async () => undefined) } as any;
    const studentsCtrl = new StudentsController(prisma, audit, notify);
    const adminUser = { id: 'admin-1', role: UserRole.SUPER_ADMIN, email: 'admin@ashoka.edu', name: 'Admin' } as any;

    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const [validateBodyMeta] =
      Reflect.getMetadata('__routeArguments__', StudentsController, 'validateImportBatch')
        ? Object.values(Reflect.getMetadata('__routeArguments__', StudentsController, 'validateImportBatch') as Record<string, any>)
        : [];
    const validateParamTypes = Reflect.getMetadata('design:paramtypes', StudentsController.prototype, 'validateImportBatch');
    const confirmParamTypes = Reflect.getMetadata('design:paramtypes', StudentsController.prototype, 'confirmImportBatch');
    void validateBodyMeta;

    const genders = ['Male', 'Female', 'Other'];
    const tenRows = Array.from({ length: 10 }, (_, idx) => ({
      rollNumber: `26CSE${String(301 + idx).padStart(3, '0')}`,
      name: `Bulk Student ${String.fromCharCode(65 + idx)}`,
      institutionalEmail: `bulk.student${idx + 1}@ashoka.edu`,
      mobile: `98765001${String(idx).padStart(2, '0')}`,
      gender: genders[idx % genders.length],
      ...(idx % 2 === 0 ? { admissionNumber: `ADM2026-${301 + idx}` } : {}),
      departmentId: 'dept-cse',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      batchId: 'bat-1',
      academicYearId: 'ay-26',
      semesterId: 'sem-1',
    }));

    // Verify unsupported fields like admissionCategory / provisionAccount are still rejected by BulkValidateDto
    await expect(
      pipe.transform(
        {
          fileName: 'bad.xlsx',
          rows: [{ ...tenRows[0], admissionCategory: 'Regular', provisionAccount: true }],
        },
        { type: 'body', metatype: validateParamTypes[1] },
      ),
    ).rejects.toThrow(BadRequestException);

    // 1. Validate 10 valid rows through the exact strict ValidationPipe used by main.ts
    const validatedPayload = await pipe.transform(
      { fileName: '10_students.xlsx', rows: tenRows },
      { type: 'body', metatype: validateParamTypes[1] },
    );
    const validated = await studentsCtrl.validateImportBatch(adminUser, validatedPayload);
    expect(validated.batch.totalRows).toBe(10);
    expect(validated.batch.validCount).toBe(10);
    expect(validated.batch.failedCount).toBe(0);
    expect(validated.validRows).toHaveLength(10);

    // 2. Confirm 10 valid rows through BulkConfirmDto ValidationPipe
    const confirmedPayload = await pipe.transform(
      { rows: validated.validRows },
      { type: 'body', metatype: confirmParamTypes[2] },
    );
    const confirmed = await studentsCtrl.confirmImportBatch(adminUser, validated.batch.id, confirmedPayload);
    expect(confirmed.runtimeErrors).toEqual([]);
    expect(confirmed.batch.importedCount).toBe(10);
    expect(db.students).toHaveLength(10);
    expect(db.users.filter((u) => u.role === UserRole.STUDENT)).toHaveLength(10);
    expect(db.students.map((s) => s.gender)).toEqual(tenRows.map((r) => r.gender));
  });

  it('validates and imports 10 valid student records without the Gender column via strict ValidationPipe', async () => {
    const { prisma, db } = createProvisioningPrismaMock();
    const audit = { log: jest.fn(async () => undefined) } as unknown as AuditService;
    const notify = { dispatch: jest.fn(async () => undefined) } as any;
    const studentsCtrl = new StudentsController(prisma, audit, notify);
    const adminUser = { id: 'admin-1', role: UserRole.SUPER_ADMIN, email: 'admin@ashoka.edu', name: 'Admin' } as any;

    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const validateParamTypes = Reflect.getMetadata('design:paramtypes', StudentsController.prototype, 'validateImportBatch');
    const confirmParamTypes = Reflect.getMetadata('design:paramtypes', StudentsController.prototype, 'confirmImportBatch');

    const tenRowsNoGender = Array.from({ length: 10 }, (_, idx) => ({
      rollNumber: `26CSE${String(401 + idx).padStart(3, '0')}`,
      name: `NoGender Student ${String.fromCharCode(65 + idx)}`,
      institutionalEmail: `nogender.student${idx + 1}@ashoka.edu`,
      mobile: `98765002${String(idx).padStart(2, '0')}`,
      departmentId: 'dept-cse',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      batchId: 'bat-1',
      academicYearId: 'ay-26',
      semesterId: 'sem-1',
    }));

    const validatedPayload = await pipe.transform(
      { fileName: '10_students_no_gender.xlsx', rows: tenRowsNoGender },
      { type: 'body', metatype: validateParamTypes[1] },
    );
    const validated = await studentsCtrl.validateImportBatch(adminUser, validatedPayload);
    expect(validated.batch.validCount).toBe(10);
    expect(validated.batch.failedCount).toBe(0);
    expect(validated.validRows.every((r) => !('gender' in r))).toBe(true);

    const confirmedPayload = await pipe.transform(
      { rows: validated.validRows },
      { type: 'body', metatype: confirmParamTypes[2] },
    );
    const confirmed = await studentsCtrl.confirmImportBatch(adminUser, validated.batch.id, confirmedPayload);
    expect(confirmed.runtimeErrors).toEqual([]);
    expect(confirmed.batch.importedCount).toBe(10);
    expect(db.students).toHaveLength(10);
    expect(db.students.every((s) => s.gender === undefined)).toBe(true);
  });
});
