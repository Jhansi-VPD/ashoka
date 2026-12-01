'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  FileCheck2,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  Lock,
  Settings,
  Shield,
  UserCheck,
  Users,
} from 'lucide-react';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import {
  ActionTile,
  Badge,
  Card,
  EmptyState,
  Modal,
  NotificationTimeline,
  SectionHeader,
  StatCard,
  TableWrap,
  Toast,
  WelcomeBanner,
} from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  computeAttendancePct,
  downloadCsv,
  formatCurrency,
  formatRollNumberFromConfig,
  uid,
  validateStudentRegistrationFields,
} from '@/lib/cmsUtils';
import { InstitutionSettings, Student, StudentLifecycleStatus } from '@/types/cms';

export default function AdminDashboardPage() {
  const {
    state,
    currentUser,
    updateState,
    getStudentSubjectAttendance,
    markNotificationRead,
    registerStudentsBatch,
  } = useCms();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);

  const isSuperAdmin = currentUser?.adminLevel === 'super_admin';

  // Student management sub-navigation & forms
  const [stuView, setStuView] = useState<'directory' | 'register' | 'bulk' | 'rollconfig' | 'enrolments' | 'certificates'>('directory');
  const [stuQuery, setStuQuery] = useState('');
  const [stuStatusFilter, setStuStatusFilter] = useState<string>('all');
  const [newStuName, setNewStuName] = useState('');
  const [newStuEmail, setNewStuEmail] = useState('');
  const [newStuMobile, setNewStuMobile] = useState('');
  const [newStuDob, setNewStuDob] = useState('2006-05-14');
  const [newStuGender, setNewStuGender] = useState('Male');
  const [newStuAdmissionNo, setNewStuAdmissionNo] = useState('');
  const [newStuGuardian, setNewStuGuardian] = useState('');
  const [newStuGuardianMobile, setNewStuGuardianMobile] = useState('');
  const [newStuPrevQual, setNewStuPrevQual] = useState('Class XII (CBSE)');
  const [newStuBranchId, setNewStuBranchId] = useState('br-cse');
  const [newStuSemId, setNewStuSemId] = useState('sem-3');

  // Bulk CSV registration state
  const [stuCsvText, setStuCsvText] = useState(
    'Full Name,Email,Mobile,Admission No,Branch Code,Semester\nIshaan Kapur,ishaan.k@ashoka.edu,9876501122,ADM2026-101,CSE,3\nNeha Joshi,neha.j@ashoka.edu,bad-mobile,ADM2026-102,CSE,3\nRiya Sharma,aarav.sharma@ashoka.edu,9876501133,ADM2026-103,CSE,3'
  );
  const [stuBulkPreview, setStuBulkPreview] = useState<{
    fileName: string;
    totalRows: number;
    validRows: Parameters<typeof registerStudentsBatch>[0];
    errors: { rowNumber: number; field: string; message: string; name?: string; email?: string }[];
  } | null>(null);

  // Roll Number configuration state
  const defaultRollCfg = state.rollNumberConfigs?.[0];
  const [cfgPrefix, setCfgPrefix] = useState(defaultRollCfg?.prefix ?? 'ASH');
  const [cfgYear, setCfgYear] = useState(defaultRollCfg?.yearCode ?? '26');
  const [cfgBranch, setCfgBranch] = useState(defaultRollCfg?.branchCode ?? 'CSE');
  const [cfgSeqLen, setCfgSeqLen] = useState(defaultRollCfg?.sequenceLength ?? 3);
  const [cfgNextSeq, setCfgNextSeq] = useState(defaultRollCfg?.nextSequence ?? 5);
  const [cfgSuffix, setCfgSuffix] = useState(defaultRollCfg?.suffix ?? '');

  // Academic Enrolment & Progression form
  const [enrolStuId, setEnrolStuId] = useState('stu-1');
  const [enrolSemId, setEnrolSemId] = useState('sem-3');
  const [enrolBatchId, setEnrolBatchId] = useState('bat-cse-a');

  // Certificates form (System-Generated OR Uploaded)
  const [certStudentId, setCertStudentId] = useState('stu-1');
  const [certTitle, setCertTitle] = useState('Course Completion / Bonafide Certificate');
  const [certMethod, setCertMethod] = useState<'Template' | 'Uploaded'>('Template');
  const [certFileName, setCertFileName] = useState('');

  // Profile & Lifecycle modal
  const [inspectStudentId, setInspectStudentId] = useState<string | null>(null);
  const [lifecycleNextStatus, setLifecycleNextStatus] = useState<StudentLifecycleStatus>('Passed Out');
  const [lifecycleReason, setLifecycleReason] = useState('');

  // Faculty creation
  const [newFacName, setNewFacName] = useState('');
  const [newFacEmail, setNewFacEmail] = useState('');
  const [newFacDesig, setNewFacDesig] = useState('Assistant Professor');

  // Department creation
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptName, setNewDeptName] = useState('');

  // Academic subject creation
  const [newSubCode, setNewSubCode] = useState('');
  const [newSubName, setNewSubName] = useState('');
  const [newSubElective, setNewSubElective] = useState(false);

  // Examination Room Master (Admin owns institutional rooms across the 5 roles)
  const [newRoomNum, setNewRoomNum] = useState('');
  const [newRoomBldg, setNewRoomBldg] = useState('Academic Block A');
  const [newRoomFloor, setNewRoomFloor] = useState('Floor 1');
  const [newRoomRows, setNewRoomRows] = useState(5);
  const [newRoomCols, setNewRoomCols] = useState(6);

  // Faculty allocation form
  const [allocFacId, setAllocFacId] = useState('fac-2');
  const [allocSubId, setAllocSubId] = useState('sub-cloud');
  const [allocBatchId, setAllocBatchId] = useState('bat-cse-a');

  // Request review remarks
  const [reqRemarks, setReqRemarks] = useState<Record<string, string>>({});

  // Settings form
  const [minAtt, setMinAtt] = useState(state.settings.minAttendancePct);
  const [condPct, setCondPct] = useState(state.settings.condonationThresholdPct);
  const [rounding, setRounding] = useState<InstitutionSettings['roundingMethod']>(state.settings.roundingMethod);
  const [directCorr, setDirectCorr] = useState(state.settings.facultyDirectCorrection);

  // Attendance shortages computed across active students
  const shortageList = state.students
    .filter((s) => s.status === 'Active')
    .flatMap((st) =>
      st.enrolledSubjectIds.map((subId) => {
        const sub = state.subjects.find((x) => x.id === subId);
        const att = getStudentSubjectAttendance(st.id, subId);
        return { student: st, subject: sub, ...att };
      })
    )
    .filter((row) => row.conducted > 0 && row.pct < state.settings.minAttendancePct);

  const pendingCorrections = state.attendanceCorrections.filter((c) => c.status === 'Pending');
  const pendingRequests = state.studentRequests.filter((r) => r.status === 'Pending');

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'students', label: 'Student Management', icon: <GraduationCap className="h-4 w-4" /> },
    { id: 'faculty', label: 'Faculty Management', icon: <Users className="h-4 w-4" /> },
    { id: 'departments', label: 'Departments', icon: <Building className="h-4 w-4" /> },
    { id: 'academic', label: 'Academic Configuration', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'allocations', label: 'Faculty Allocation', icon: <UserCheck className="h-4 w-4" /> },
    { id: 'attendance', label: 'Attendance Monitoring', icon: <ClipboardCheck className="h-4 w-4" />, badge: pendingCorrections.length },
    { id: 'requests', label: 'Student Requests', icon: <Inbox className="h-4 w-4" />, badge: pendingRequests.length },
    { id: 'fees', label: 'Fee Oversight', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'reports', label: 'Reports', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'users', label: 'User & Role Mgmt', icon: <Shield className="h-4 w-4" /> },
    { id: 'settings', label: 'System Settings', icon: <Settings className="h-4 w-4" /> },
  ];

  const handleRegisterStudent = (e: React.FormEvent) => {
    e.preventDefault();
    const branch = state.branches.find((b) => b.id === newStuBranchId) ?? state.branches[0];
    const course = state.courses.find((c) => c.id === branch?.courseId) ?? state.courses[0];
    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
    const batch =
      state.batches.find((bt) => bt.branchId === branch?.id && bt.semesterId === newStuSemId) ?? state.batches[0];

    if (!branch || !course || !ay || !batch) {
      setToast('Configure Academic Year, Course, Branch, and Batch before registering students.');
      return;
    }

    const res = registerStudentsBatch([
      {
        name: newStuName,
        institutionalEmail: newStuEmail,
        mobile: newStuMobile,
        dateOfBirth: newStuDob,
        gender: newStuGender,
        admissionNumber: newStuAdmissionNo || undefined,
        guardianName: newStuGuardian || undefined,
        guardianMobile: newStuGuardianMobile || undefined,
        previousQualification: newStuPrevQual || undefined,
        departmentId: branch.departmentId,
        courseId: course.id,
        branchId: branch.id,
        batchId: batch.id,
        academicYearId: ay.id,
        semesterId: newStuSemId,
      },
    ]);
    if (!res.ok) {
      setToast(res.message);
      return;
    }
    setNewStuName('');
    setNewStuEmail('');
    setNewStuMobile('');
    setNewStuAdmissionNo('');
    setToast(res.message);
    setStuView('directory');
  };

  const handlePreviewBulkStudentCsv = () => {
    const lines = stuCsvText.split('\n').map((l) => l.trim()).filter(Boolean);
    const dataLines = lines[0]?.toLowerCase().includes('email') ? lines.slice(1) : lines;
    const validRows: Parameters<typeof registerStudentsBatch>[0] = [];
    const errors: { rowNumber: number; field: string; message: string; name?: string; email?: string }[] = [];
    const existingEmails = new Set(state.students.map((s) => s.institutionalEmail.toLowerCase()));
    const seenEmails = new Set<string>();
    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];

    dataLines.forEach((line, idx) => {
      const [name = '', email = '', mobile = '', admNo = '', brCode = 'CSE', semNum = '3'] = line
        .split(',')
        .map((c) => c.trim());
      const check = validateStudentRegistrationFields({ name, email, mobile });
      if (!check.valid) {
        errors.push({ rowNumber: idx + 1, field: check.field!, message: check.message!, name, email });
        return;
      }
      const cleanEmail = email.toLowerCase();
      if (seenEmails.has(cleanEmail) || existingEmails.has(cleanEmail)) {
        errors.push({ rowNumber: idx + 1, field: 'email', message: `Duplicate email: ${cleanEmail}`, name, email });
        return;
      }
      const br = state.branches.find((b) => b.code.toUpperCase() === brCode.toUpperCase());
      const sem = state.semesters.find((s) => String(s.number) === semNum);
      const crs = br ? state.courses.find((c) => c.id === br.courseId) : undefined;
      const bat = state.batches.find((bt) => bt.branchId === br?.id && bt.semesterId === sem?.id) ?? state.batches[0];
      if (!br || !sem || !crs || !ay || !bat) {
        errors.push({ rowNumber: idx + 1, field: 'academic', message: `Unknown Branch (${brCode}) or Semester (${semNum})`, name, email });
        return;
      }
      seenEmails.add(cleanEmail);
      validRows.push({
        name,
        institutionalEmail: cleanEmail,
        mobile,
        admissionNumber: admNo || undefined,
        departmentId: br.departmentId,
        courseId: crs.id,
        branchId: br.id,
        batchId: bat.id,
        academicYearId: ay.id,
        semesterId: sem.id,
      });
    });

    setStuBulkPreview({
      fileName: `bulk_students_${new Date().toISOString().slice(0, 10)}.csv`,
      totalRows: dataLines.length,
      validRows,
      errors,
    });
  };

  const handleConfirmBulkStudentImport = () => {
    if (!stuBulkPreview) return;
    const res = registerStudentsBatch(stuBulkPreview.validRows, {
      fileName: stuBulkPreview.fileName,
      totalRows: stuBulkPreview.totalRows,
      preErrors: stuBulkPreview.errors,
    });
    setStuBulkPreview(null);
    setToast(res.message);
  };

  const handleSaveRollNumberConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfgPrefix.trim() || !cfgBranch.trim() || cfgSeqLen < 1 || cfgNextSeq < 1) {
      setToast('Provide valid roll number prefix, branch code, and positive sequence numbers.');
      return;
    }
    const br = state.branches.find((b) => b.code.toUpperCase() === cfgBranch.toUpperCase()) ?? state.branches[0];
    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
    const crs = state.courses.find((c) => c.id === br?.courseId) ?? state.courses[0];
    if (!br || !ay || !crs) return;

    updateState((prev) => ({
      ...prev,
      rollNumberConfigs: [
        {
          id: defaultRollCfg?.id ?? uid('rnc'),
          academicYearId: ay.id,
          courseId: crs.id,
          branchId: br.id,
          prefix: cfgPrefix.trim().toUpperCase(),
          yearCode: cfgYear.trim(),
          branchCode: cfgBranch.trim().toUpperCase(),
          sequenceLength: Number(cfgSeqLen),
          nextSequence: Number(cfgNextSeq),
          suffix: cfgSuffix.trim() || undefined,
          active: true,
        },
        ...(prev.rollNumberConfigs ?? []).filter((c) => c.id !== defaultRollCfg?.id),
      ],
    }));
    setToast(
      `Roll number rule saved. Next generated ID: ${formatRollNumberFromConfig(
        { prefix: cfgPrefix.trim().toUpperCase(), yearCode: cfgYear.trim(), branchCode: cfgBranch.trim().toUpperCase(), sequenceLength: Number(cfgSeqLen), suffix: cfgSuffix.trim() || undefined },
        Number(cfgNextSeq)
      )}`
    );
  };

  const handleEnrolOrProgressStudent = (e: React.FormEvent) => {
    e.preventDefault();
    const stu = state.students.find((s) => s.id === enrolStuId);
    if (!stu) return;
    if (stu.status === 'Discontinued') {
      setToast(`Blocked: ${stu.name} is Discontinued and must be formally reactivated before enrolment.`);
      return;
    }
    const coreSubs = state.subjects
      .filter((s) => s.branchId === stu.branchId && s.semesterId === enrolSemId && !s.isElective)
      .map((s) => s.id);
    const semLabel = state.semesters.find((x) => x.id === enrolSemId)?.label ?? enrolSemId;
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');

    updateState((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === stu.id
          ? {
              ...s,
              semesterId: enrolSemId,
              batchId: enrolBatchId,
              enrolledSubjectIds: Array.from(new Set([...s.enrolledSubjectIds, ...coreSubs])),
              profileHistory: [
                {
                  id: uid('ph'),
                  field: 'Semester Enrolment',
                  previousValue: prev.semesters.find((x) => x.id === s.semesterId)?.label ?? s.semesterId,
                  newValue: semLabel,
                  modifiedBy: currentUser?.name ?? 'Admin',
                  modifiedAt: ts,
                },
                ...s.profileHistory,
              ],
            }
          : s
      ),
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Admin',
          role: 'admin',
          action: 'ACADEMIC_ENROLMENT_UPDATE',
          module: 'Student Management',
          details: `Progressed/enrolled ${stu.rollNumber} to ${semLabel}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setToast(`Updated academic enrolment for ${stu.name} (${semLabel}). Previous academic history preserved.`);
  };

  const handleTransitionStudentLifecycle = (e: React.FormEvent) => {
    e.preventDefault();
    const stu = state.students.find((s) => s.id === inspectStudentId);
    if (!stu || !lifecycleReason.trim()) {
      setToast('Mandatory audit reason is required for status transitions.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const effDate = ts.slice(0, 10);
    updateState((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === stu.id
          ? {
              ...s,
              status: lifecycleNextStatus,
              statusReason: lifecycleReason.trim(),
              statusEffectiveDate: effDate,
              statusHistory: [
                {
                  id: uid('sh'),
                  previousStatus: s.status,
                  newStatus: lifecycleNextStatus,
                  effectiveDate: effDate,
                  reason: lifecycleReason.trim(),
                  changedBy: currentUser?.name ?? 'Admin',
                  changedAt: ts,
                },
                ...(s.statusHistory ?? []),
              ],
            }
          : s
      ),
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Admin',
          role: 'admin',
          action: 'STUDENT_LIFECYCLE_CHANGE',
          module: 'Student Management',
          details: `${stu.rollNumber}: ${stu.status} -> ${lifecycleNextStatus} (${lifecycleReason.trim()})`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setLifecycleReason('');
    setToast(`Updated ${stu.name} lifecycle status to ${lifecycleNextStatus}. Historical records preserved.`);
  };

  const handleIssueCertificate = (e: React.FormEvent) => {
    e.preventDefault();
    const st = state.students.find((s) => s.id === certStudentId);
    if (!st || !certTitle.trim()) return;
    if (certMethod === 'Uploaded' && !certFileName.trim()) {
      setToast('Provide the certificate PDF/image filename when uploading an existing certificate.');
      return;
    }
    const certNo = `ASH-CERT-2026-${Math.floor(1000 + Math.random() * 8999)}`;
    const ts = new Date().toISOString().slice(0, 10);
    updateState((prev) => ({
      ...prev,
      certificates: [
        {
          id: uid('cert'),
          studentId: st.id,
          title: certTitle.trim(),
          type: 'Official',
          certificateNo: certNo,
          issuedAt: ts,
          source: certMethod,
          fileName: certMethod === 'Uploaded' ? certFileName.trim() : `${certNo.toLowerCase()}.pdf`,
        },
        ...prev.certificates,
      ],
      notifications: [
        {
          id: uid('notif'),
          title: `Certificate Issued: ${certTitle.trim()}`,
          message: `Certificate ${certNo} (${certMethod}) is now available in your Certificates section.`,
          type: 'Certificate',
          targetRoles: ['student'],
          targetStudentId: st.id,
          createdBy: currentUser?.name ?? 'Admin',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));
    setCertFileName('');
    setToast(`${certMethod === 'Uploaded' ? 'Uploaded' : 'Generated'} certificate ${certNo} for ${st.name}.`);
  };

  const handleAllocateFaculty = (e: React.FormEvent) => {
    e.preventDefault();
    const duplicate = state.facultyAllocations.some(
      (a) => a.facultyId === allocFacId && a.subjectId === allocSubId && a.batchId === allocBatchId && a.status === 'Active'
    );
    if (duplicate) {
      setToast('Allocation conflict: This faculty is already allocated to this subject and batch.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 10);
    updateState((prev) => ({
      ...prev,
      facultyAllocations: [
        {
          id: uid('alloc'),
          facultyId: allocFacId,
          subjectId: allocSubId,
          courseId: 'crs-btech',
          branchId: 'br-cse',
          academicYearId: 'ay-26',
          semesterId: 'sem-3',
          batchId: allocBatchId,
          className: 'CSE-3A',
          status: 'Active',
          effectiveFrom: ts,
        },
        ...prev.facultyAllocations,
      ],
    }));
    setToast('Faculty allocated successfully. Faculty Dashboard updated.');
  };

  const handleReviewCorrection = (corrId: string, decision: 'Approved' | 'Rejected') => {
    const corr = state.attendanceCorrections.find((c) => c.id === corrId);
    if (!corr) return;
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      attendanceCorrections: prev.attendanceCorrections.map((c) =>
        c.id === corrId ? { ...c, status: decision, reviewedBy: currentUser?.name, reviewedAt: ts } : c
      ),
      attendanceSessions:
        decision === 'Approved'
          ? prev.attendanceSessions.map((s) =>
              s.id === corr.sessionId
                ? { ...s, records: { ...s.records, [corr.studentId]: corr.correctedStatus } }
                : s
            )
          : prev.attendanceSessions,
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Admin',
          role: 'admin',
          action: `ATTENDANCE_CORRECTION_${decision.toUpperCase()}`,
          module: 'Attendance Monitoring',
          details: `Correction ${corrId}: ${corr.originalStatus} → ${corr.correctedStatus} (${decision})`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setToast(`Attendance correction ${decision.toLowerCase()}. Student & Eligibility views updated.`);
  };

  const handleReviewStudentRequest = (reqId: string, decision: 'Approved' | 'Rejected') => {
    const req = state.studentRequests.find((r) => r.id === reqId);
    if (!req) return;
    const remarks = reqRemarks[reqId] ?? (decision === 'Approved' ? 'Approved with effective date; historical attendance preserved.' : 'Rejected by Academic Committee.');
    const ts = new Date().toISOString().slice(0, 10);

    updateState((prev) => ({
      ...prev,
      studentRequests: prev.studentRequests.map((r) =>
        r.id === reqId ? { ...r, status: decision, reviewedBy: currentUser?.name, reviewedAt: ts, remarks } : r
      ),
      students:
        decision === 'Approved' && req.type === 'Elective Change' && req.currentSubjectId && req.requestedSubjectId
          ? prev.students.map((st) =>
              st.id === req.studentId
                ? {
                    ...st,
                    enrolledSubjectIds: [
                      ...st.enrolledSubjectIds.filter((id) => id !== req.currentSubjectId),
                      req.requestedSubjectId!,
                    ],
                  }
                : st
            )
          : prev.students,
      notifications: [
        {
          id: uid('notif'),
          title: `${req.type} Request ${decision}`,
          message: remarks,
          type: 'General',
          targetRoles: ['student'],
          targetStudentId: req.studentId,
          createdBy: currentUser?.name ?? 'Admin',
          createdAt: ts,
          readBy: [],
        },
        ...prev.notifications,
      ],
    }));
    setToast(`Student request ${decision.toLowerCase()}. Historical attendance preserved on original elective.`);
  };

  const totalAssignedFees = state.studentFeeRecords.reduce((a, f) => a + f.assignedAmount, 0);
  const totalCollectedFees = state.studentFeeRecords.reduce((a, f) => a + f.paidAmount, 0);
  const totalOutstandingFees = state.studentFeeRecords.reduce((a, f) => a + f.outstandingAmount, 0);

  return (
    <DashboardShell role="admin" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* FIRST IMPACT: Interactive KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              tag="Students"
              label="Total Enrolled Students"
              value={state.students.length}
              subtext={`${state.students.filter((s) => s.status === 'Active').length} Active · ${state.students.filter((s) => s.status === 'Passed Out').length} Passed Out`}
              progress={Math.round((state.students.filter((s) => s.status === 'Active').length / Math.max(1, state.students.length)) * 100)}
              icon={<GraduationCap className="h-5 w-5" />}
              accent="blue"
              onClick={() => setTab('students')}
            />
            <StatCard
              tag="Academics"
              label="Faculty & Subjects"
              value={state.faculty.length}
              subtext={`${state.departments.length} Depts · ${state.subjects.length} Subjects`}
              progress={100}
              icon={<Users className="h-5 w-5" />}
              accent="amber"
              onClick={() => setTab('allocations')}
            />
            <StatCard
              tag="Shortages"
              label="Attendance Shortages"
              value={shortageList.length}
              subtext={`Below ${state.settings.minAttendancePct}% threshold`}
              progress={Math.max(0, 100 - shortageList.length * 15)}
              icon={<AlertTriangle className="h-5 w-5" />}
              accent={shortageList.length > 0 ? 'coral' : 'green'}
              onClick={() => setTab('attendance')}
            />
            <StatCard
              tag="Approvals"
              label="Pending Requests"
              value={pendingCorrections.length + pendingRequests.length}
              subtext={`${pendingCorrections.length} corrections · ${pendingRequests.length} requests`}
              progress={pendingCorrections.length + pendingRequests.length === 0 ? 100 : 45}
              icon={<Inbox className="h-5 w-5" />}
              accent="cyan"
              onClick={() => setTab('requests')}
            />
          </div>

          <WelcomeBanner
            name={currentUser?.name ?? 'Administrator'}
            subtitle={`${isSuperAdmin ? 'Super Admin' : 'College Admin'} Control Center · ${state.settings.institutionName}`}
            meta={`AY ${state.settings.academicYear} · Fee Collection Oversight: ${formatCurrency(totalCollectedFees)} / ${formatCurrency(totalAssignedFees)}`}
            ctaLabel="Review Pending Requests"
            onCtaClick={() => setTab('requests')}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card
              title="Administrative Attention"
              topAccent="coral"
              action={
                <button type="button" onClick={() => setTab('attendance')} className="text-xs font-semibold text-[#0061F2] hover:underline">
                  View All
                </button>
              }
            >
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3">
                  <div>
                    <p className="font-bold text-rose-900">Attendance Shortages</p>
                    <p className="text-rose-700">{shortageList.length} subject-level flag(s)</p>
                  </div>
                  <button type="button" onClick={() => setTab('attendance')} className="rounded-lg bg-[#F64E60] px-3 py-1.5 font-semibold text-white">Review</button>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3">
                  <div>
                    <p className="font-bold text-amber-900">Pending Approvals</p>
                    <p className="text-amber-700">{pendingRequests.length} student req(s) · {pendingCorrections.length} correction(s)</p>
                  </div>
                  <button type="button" onClick={() => setTab('requests')} className="rounded-lg bg-[#FFA800] px-3 py-1.5 font-semibold text-white">Queue</button>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-center justify-between">
                  <span className="font-semibold text-slate-700">Outstanding Dues (Accounts)</span>
                  <span className="font-bold text-slate-900">{formatCurrency(totalOutstandingFees)}</span>
                </div>
              </div>
            </Card>

            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-bold text-slate-900">Institution Shortcuts</h3>
                <span className="text-[11px] text-slate-500">Admin workflows</span>
              </div>
              <ActionTile tone="blue" icon={<GraduationCap className="h-5 w-5" />} title="Student Directory & Certs" subtitle="Register students & issue certificates" onClick={() => setTab('students')} />
              <ActionTile tone="amber" icon={<UserCheck className="h-5 w-5" />} title="Faculty Allocation" subtitle={`${state.facultyAllocations.length} active assignments`} onClick={() => setTab('allocations')} />
              <ActionTile tone="coral" icon={<BookOpen className="h-5 w-5" />} title="Academic Configuration" subtitle="Courses, branches, semesters & subjects" onClick={() => setTab('academic')} />
              <ActionTile tone="cyan" icon={<Shield className="h-5 w-5" />} title="Users, Roles & Settings" subtitle={isSuperAdmin ? 'Full Super Admin access' : 'College Admin view'} onClick={() => setTab('users')} />
            </div>

            <NotificationTimeline
              items={state.notifications.filter((n) => n.targetRoles.includes('admin'))}
              userId={currentUser?.id ?? ''}
              onMarkRead={markNotificationRead}
              onViewAll={() => setTab('settings')}
            />
          </div>
        </div>
      )}

      {/* STUDENT MANAGEMENT */}
      {tab === 'students' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard tag="Total" label="Student Records" value={state.students.length} accent="blue" icon={<GraduationCap className="h-5 w-5" />} onClick={() => { setStuView('directory'); setStuStatusFilter('all'); }} />
            <StatCard tag="Active" label="Currently Enrolled" value={state.students.filter((s) => s.status === 'Active').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} onClick={() => { setStuView('directory'); setStuStatusFilter('Active'); }} />
            <StatCard tag="Alumni" label="Passed Out Students" value={state.students.filter((s) => s.status === 'Passed Out').length} accent="cyan" icon={<Users className="h-5 w-5" />} onClick={() => { setStuView('directory'); setStuStatusFilter('Passed Out'); }} />
            <StatCard tag="Imports" label="Bulk Import Batches" value={(state.studentImportBatches ?? []).length} accent="amber" icon={<Download className="h-5 w-5" />} onClick={() => setStuView('bulk')} />
          </div>

          <SectionHeader
            title="Student Management Module"
            description="Single source of student identity, atomic roll numbers, bulk import, academic enrolments, lifecycle transitions, and certificates."
            actions={
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['directory', 'All Students'],
                  ['register', 'Add Student'],
                  ['bulk', 'Bulk Import & History'],
                  ['rollconfig', 'Roll Number Settings'],
                  ['enrolments', 'Academic Enrolments'],
                  ['certificates', 'Certificates'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStuView(key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                      stuView === key
                        ? 'bg-[#14233C] text-white border-[#14233C]'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          />

          {stuView === 'directory' && (
            <Card
              title="Institutional Student Directory"
              topAccent="blue"
              action={
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={stuStatusFilter}
                    onChange={(e) => setStuStatusFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="all">All Statuses</option>
                    <option value="Active">Active</option>
                    <option value="Passed Out">Passed Out</option>
                    <option value="Discontinued">Discontinued</option>
                    <option value="Transferred">Transferred</option>
                    <option value="Suspended">Suspended</option>
                  </select>
                  <input
                    value={stuQuery}
                    onChange={(e) => setStuQuery(e.target.value)}
                    placeholder="Search roll no, reg no, name, email..."
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
              }
            >
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Roll No</th>
                    <th className="px-4 py-2.5">Reg No</th>
                    <th className="px-4 py-2.5">Name & Email</th>
                    <th className="px-4 py-2.5">Branch / Sem</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Profile & Lifecycle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {state.students
                    .filter((s) => {
                      const q = stuQuery.trim().toLowerCase();
                      const matchQ =
                        !q ||
                        s.name.toLowerCase().includes(q) ||
                        s.rollNumber.toLowerCase().includes(q) ||
                        s.registrationNumber.toLowerCase().includes(q) ||
                        s.institutionalEmail.toLowerCase().includes(q);
                      const matchS = stuStatusFilter === 'all' || s.status === stuStatusFilter;
                      return matchQ && matchS;
                    })
                    .map((s) => {
                      const br = state.branches.find((b) => b.id === s.branchId);
                      const sem = state.semesters.find((x) => x.id === s.semesterId);
                      return (
                        <tr key={s.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold">{s.rollNumber}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-500">{s.registrationNumber}</td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-slate-900">{s.name}</p>
                            <p className="text-[11px] text-slate-500">{s.institutionalEmail}</p>
                          </td>
                          <td className="px-4 py-2.5">{br?.code} · {sem?.label}</td>
                          <td className="px-4 py-2.5"><Badge tone={s.status === 'Active' ? 'green' : s.status === 'Passed Out' ? 'blue' : 'red'}>{s.status}</Badge></td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setInspectStudentId(s.id);
                                setLifecycleNextStatus(s.status === 'Active' ? 'Passed Out' : 'Active');
                              }}
                              className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#0052CC] hover:bg-blue-50"
                            >
                              Inspect / Lifecycle
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </TableWrap>
            </Card>
          )}

          {stuView === 'register' && (
            <Card title="Single Student Registration & Account Provisioning" topAccent="blue" subtitle="Validates fields + academic structure, generates atomic roll number, creates enrolment, and provisions Student login.">
              <form onSubmit={handleRegisterStudent} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Full Name *</label>
                  <input required value={newStuName} onChange={(e) => setNewStuName(e.target.value)} placeholder="e.g. Kavya Nair" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Institutional Email *</label>
                  <input required type="email" value={newStuEmail} onChange={(e) => setNewStuEmail(e.target.value)} placeholder="kavya.n@ashoka.edu" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Mobile Number *</label>
                  <input required value={newStuMobile} onChange={(e) => setNewStuMobile(e.target.value)} placeholder="9876543219" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Date of Birth</label>
                  <input type="date" value={newStuDob} onChange={(e) => setNewStuDob(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Gender</label>
                  <select value={newStuGender} onChange={(e) => setNewStuGender(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <option>Male</option>
                    <option>Female</option>
                    <option>Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Admission No</label>
                  <input value={newStuAdmissionNo} onChange={(e) => setNewStuAdmissionNo(e.target.value)} placeholder="ADM2026-099" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Guardian Name</label>
                  <input value={newStuGuardian} onChange={(e) => setNewStuGuardian(e.target.value)} placeholder="Parent / Guardian" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Guardian Mobile</label>
                  <input value={newStuGuardianMobile} onChange={(e) => setNewStuGuardianMobile(e.target.value)} placeholder="+91 98000 11223" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Previous Qualification</label>
                  <input value={newStuPrevQual} onChange={(e) => setNewStuPrevQual(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Branch</label>
                  <select value={newStuBranchId} onChange={(e) => setNewStuBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Semester</label>
                  <select value={newStuSemId} onChange={(e) => setNewStuSemId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </div>
                <div className="flex items-end">
                  <button type="submit" className="w-full rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                    Register, Enrol & Provision Login
                  </button>
                </div>
              </form>
            </Card>
          )}

          {stuView === 'bulk' && (
            <div className="space-y-6">
              <Card
                title="Bulk Student Registration (CSV Import)"
                topAccent="amber"
                subtitle="Validates row-by-row before creating students. Supports partial success without overwriting existing profiles."
                action={
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        'student_import_template.csv',
                        ['Full Name', 'Email', 'Mobile', 'Admission No', 'Branch Code', 'Semester'],
                        [['Student A', 'student.a@ashoka.edu', '9876543210', 'ADM2026-201', 'CSE', '3']]
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Download CSV Template
                  </button>
                }
              >
                <div className="space-y-3 text-xs">
                  <textarea rows={5} value={stuCsvText} onChange={(e) => setStuCsvText(e.target.value)} className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs" />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={handlePreviewBulkStudentCsv} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold hover:bg-slate-50">
                      Validate & Preview Rows
                    </button>
                    {stuBulkPreview && stuBulkPreview.validRows.length > 0 && (
                      <button type="button" onClick={handleConfirmBulkStudentImport} className="rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700">
                        Confirm Import ({stuBulkPreview.validRows.length} Valid / {stuBulkPreview.errors.length} Failed)
                      </button>
                    )}
                    {stuBulkPreview && stuBulkPreview.errors.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadCsv(
                            'failed_rows_report.csv',
                            ['Row', 'Field', 'Error', 'Name', 'Email'],
                            stuBulkPreview.errors.map((err) => [err.rowNumber, err.field, err.message, err.name ?? '', err.email ?? ''])
                          )
                        }
                        className="rounded-lg bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Download Failed-Row Report
                      </button>
                    )}
                  </div>
                  {stuBulkPreview && (
                    <div className="rounded-lg border border-slate-200 divide-y divide-slate-100">
                      {stuBulkPreview.validRows.map((r, i) => (
                        <div key={`v-${i}`} className="flex items-center justify-between px-3 py-1.5">
                          <span className="font-mono">{r.name} · {r.institutionalEmail} · {r.mobile}</span>
                          <Badge tone="green">Valid</Badge>
                        </div>
                      ))}
                      {stuBulkPreview.errors.map((err, i) => (
                        <div key={`e-${i}`} className="flex items-center justify-between px-3 py-1.5 bg-rose-50/40">
                          <span className="font-mono">Row {err.rowNumber}: {err.name || err.email || '-'}</span>
                          <Badge tone="red">{err.field}: {err.message}</Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>

              <Card title="Bulk Import History" topAccent="cyan">
                {(state.studentImportBatches ?? []).length === 0 ? (
                  <EmptyState title="No bulk imports yet" description="Validated and confirmed import batches are logged here." />
                ) : (
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Batch File</th>
                        <th className="px-4 py-2.5">Uploaded By</th>
                        <th className="px-4 py-2.5 text-right">Total</th>
                        <th className="px-4 py-2.5 text-right">Imported</th>
                        <th className="px-4 py-2.5 text-right">Failed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {(state.studentImportBatches ?? []).map((b) => (
                        <tr key={b.id}>
                          <td className="px-4 py-2.5 font-mono">{b.fileName}</td>
                          <td className="px-4 py-2.5">{b.uploadedBy} ({b.uploadedAt})</td>
                          <td className="px-4 py-2.5 text-right">{b.totalRows}</td>
                          <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">{b.importedCount}</td>
                          <td className="px-4 py-2.5 text-right font-semibold text-rose-700">{b.failedCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
              </Card>
            </div>
          )}

          {stuView === 'rollconfig' && (
            <Card title="Roll Number Pattern Configuration" topAccent="blue" subtitle="Single & Bulk registrations atomically reserve sequences from this rule.">
              <form onSubmit={handleSaveRollNumberConfig} className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Prefix</label>
                    <input value={cfgPrefix} onChange={(e) => setCfgPrefix(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Year Code</label>
                    <input value={cfgYear} onChange={(e) => setCfgYear(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Branch Code</label>
                    <input value={cfgBranch} onChange={(e) => setCfgBranch(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Seq Length</label>
                    <input type="number" min={1} max={6} value={cfgSeqLen} onChange={(e) => setCfgSeqLen(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Next Sequence</label>
                    <input type="number" min={1} value={cfgNextSeq} onChange={(e) => setCfgNextSeq(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Optional Suffix</label>
                    <input value={cfgSuffix} onChange={(e) => setCfgSuffix(e.target.value)} placeholder="Optional" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3">
                  <span>
                    Live Roll Number Preview:{' '}
                    <strong className="font-mono text-[#0052CC]">
                      {(() => {
                        try {
                          return formatRollNumberFromConfig({ prefix: cfgPrefix, yearCode: cfgYear, branchCode: cfgBranch, sequenceLength: cfgSeqLen, suffix: cfgSuffix }, cfgNextSeq);
                        } catch (err) {
                          return err instanceof Error ? err.message : 'Invalid format';
                        }
                      })()}
                    </strong>
                  </span>
                  <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                    Save Roll Number Rule
                  </button>
                </div>
              </form>
            </Card>
          )}

          {stuView === 'enrolments' && (
            <Card title="Academic Enrolment & Semester Progression" topAccent="green" subtitle="Maintains one academic-year enrolment per student while recording semester transitions and subject mappings.">
              <form onSubmit={handleEnrolOrProgressStudent} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <select value={enrolStuId} onChange={(e) => setEnrolStuId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {state.students.map((s) => (
                    <option key={s.id} value={s.id}>{s.rollNumber} — {s.name} ({s.status})</option>
                  ))}
                </select>
                <select value={enrolSemId} onChange={(e) => setEnrolSemId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
                <select value={enrolBatchId} onChange={(e) => setEnrolBatchId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {state.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700">
                  Enrol / Progress Semester
                </button>
              </form>
            </Card>
          )}

          {stuView === 'certificates' && (
            <Card title="Issue Official Certificate (Template Generation or Upload)" topAccent="cyan">
              <form onSubmit={handleIssueCertificate} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <select value={certStudentId} onChange={(e) => setCertStudentId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {state.students.map((s) => <option key={s.id} value={s.id}>{s.rollNumber} — {s.name} ({s.status})</option>)}
                </select>
                <select value={certMethod} onChange={(e) => setCertMethod(e.target.value as 'Template' | 'Uploaded')} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
                  <option value="Template">Method B: Generate from Template</option>
                  <option value="Uploaded">Method A: Upload Existing Certificate</option>
                </select>
                <input value={certTitle} onChange={(e) => setCertTitle(e.target.value)} placeholder="Certificate Title" className="rounded-lg border border-slate-300 px-3 py-2" />
                {certMethod === 'Uploaded' ? (
                  <input value={certFileName} onChange={(e) => setCertFileName(e.target.value)} placeholder="Uploaded File Name (e.g. bonafide_signed.pdf)" className="rounded-lg border border-slate-300 px-3 py-2" />
                ) : (
                  <div className="flex items-center px-3 text-slate-500">Auto-assigns unique certificate number</div>
                )}
                <button type="submit" className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700">
                  <FileCheck2 className="h-3.5 w-3.5" /> {certMethod === 'Uploaded' ? 'Upload & Link Certificate' : 'Generate & Publish Certificate'}
                </button>
              </form>
            </Card>
          )}
        </div>
      )}

      {/* FACULTY MANAGEMENT */}
      {tab === 'faculty' && (
        <div className="space-y-6">
          <SectionHeader title="Faculty Management" description="Manage faculty profiles, departments, and account status." />
          <Card title="Add Faculty Member" topAccent="blue">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newFacName.trim() || !newFacEmail.trim()) return;
                const code = `FAC-CSE-${String(state.faculty.length + 1).padStart(2, '0')}`;
                updateState((prev) => ({
                  ...prev,
                  faculty: [
                    ...prev.faculty,
                    {
                      id: uid('fac'),
                      facultyCode: code,
                      name: newFacName.trim(),
                      institutionalEmail: newFacEmail.trim(),
                      mobile: '+91 99100 00000',
                      departmentId: 'dept-cse',
                      designation: newFacDesig,
                      status: 'Active',
                    },
                  ],
                }));
                setNewFacName('');
                setNewFacEmail('');
                setToast(`Added faculty profile ${code}.`);
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3"
            >
              <input value={newFacName} onChange={(e) => setNewFacName(e.target.value)} placeholder="Faculty Name" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <input type="email" value={newFacEmail} onChange={(e) => setNewFacEmail(e.target.value)} placeholder="Institutional Email" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <input value={newFacDesig} onChange={(e) => setNewFacDesig(e.target.value)} placeholder="Designation" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">Create Faculty</button>
            </form>
          </Card>

          <Card title="Faculty Directory" topAccent="cyan">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Designation</th>
                  <th className="px-4 py-2.5">Department</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.faculty.map((f) => {
                  const dept = state.departments.find((d) => d.id === f.departmentId);
                  return (
                    <tr key={f.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{f.facultyCode}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{f.name}</td>
                      <td className="px-4 py-2.5">{f.designation}</td>
                      <td className="px-4 py-2.5">{dept?.name}</td>
                      <td className="px-4 py-2.5"><Badge>{f.status}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* DEPARTMENTS */}
      {tab === 'departments' && (
        <div className="space-y-6">
          <SectionHeader title="Departments" description="Organizational units linking courses, branches, faculty, and subjects." />
          <Card title="Add Department" topAccent="blue">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newDeptCode.trim() || !newDeptName.trim()) return;
                updateState((prev) => ({
                  ...prev,
                  departments: [...prev.departments, { id: uid('dept'), code: newDeptCode.trim().toUpperCase(), name: newDeptName.trim(), status: 'Active' }],
                }));
                setNewDeptCode('');
                setNewDeptName('');
                setToast('Department added.');
              }}
              className="flex flex-wrap gap-3"
            >
              <input value={newDeptCode} onChange={(e) => setNewDeptCode(e.target.value)} placeholder="Code (e.g. MECH)" className="rounded-lg border border-slate-300 px-3 py-2 text-xs w-36" />
              <input value={newDeptName} onChange={(e) => setNewDeptName(e.target.value)} placeholder="Department Name" className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">Create Department</button>
            </form>
          </Card>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {state.departments.map((d) => (
              <Card key={d.id} title={d.name} topAccent="amber" subtitle={`Code: ${d.code}`} action={<Badge>{d.status}</Badge>}>
                <p className="text-xs text-slate-600">
                  Faculty: <strong>{state.faculty.filter((f) => f.departmentId === d.id).length}</strong> · Branches: <strong>{state.branches.filter((b) => b.departmentId === d.id).length}</strong>
                </p>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* ACADEMIC CONFIGURATION */}
      {tab === 'academic' && (
        <div className="space-y-6">
          <SectionHeader title="Academic Configuration" description="Single master registry of academic years, courses, branches, semesters, batches, and subjects." />
          <Card title="Add Subject or Elective" topAccent="blue">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newSubCode.trim() || !newSubName.trim()) return;
                updateState((prev) => ({
                  ...prev,
                  subjects: [
                    ...prev.subjects,
                    {
                      id: uid('sub'),
                      code: newSubCode.trim().toUpperCase(),
                      name: newSubName.trim(),
                      credits: 3,
                      branchId: 'br-cse',
                      semesterId: 'sem-3',
                      isElective: newSubElective,
                      maxMarks: 100,
                    },
                  ],
                }));
                setNewSubCode('');
                setNewSubName('');
                setToast('Master subject added to Academic Configuration.');
              }}
              className="flex flex-wrap items-center gap-3"
            >
              <input value={newSubCode} onChange={(e) => setNewSubCode(e.target.value)} placeholder="Code (e.g. CS306)" className="rounded-lg border border-slate-300 px-3 py-2 text-xs w-36" />
              <input value={newSubName} onChange={(e) => setNewSubName(e.target.value)} placeholder="Subject Name" className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={newSubElective} onChange={(e) => setNewSubElective(e.target.checked)} /> Elective</label>
              <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">Add Subject</button>
            </form>
          </Card>

          <Card title="Master Subjects Registry" topAccent="cyan">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Subject Name</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Semester</th>
                  <th className="px-4 py-2.5 text-right">Credits</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.subjects.map((sub) => {
                  const sem = state.semesters.find((s) => s.id === sub.semesterId);
                  return (
                    <tr key={sub.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{sub.code}</td>
                      <td className="px-4 py-2.5 font-medium">{sub.name}</td>
                      <td className="px-4 py-2.5"><Badge tone={sub.isElective ? 'purple' : 'slate'}>{sub.isElective ? 'Elective' : 'Core'}</Badge></td>
                      <td className="px-4 py-2.5">{sem?.label}</td>
                      <td className="px-4 py-2.5 text-right">{sub.credits}</td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>

          <Card title="Institutional Examination Rooms (Used by Examination Seating)" topAccent="amber" subtitle="Admin manages room geometry (Rows x Columns), usable capacity, and maintenance availability.">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newRoomNum.trim()) return;
                const duplicate = state.examRooms.some((r) => r.roomNumber.toUpperCase() === newRoomNum.trim().toUpperCase());
                if (duplicate) {
                  setToast(`Room ${newRoomNum.trim()} already exists.`);
                  return;
                }
                const cap = Math.max(1, Number(newRoomRows)) * Math.max(1, Number(newRoomCols));
                updateState((prev) => ({
                  ...prev,
                  examRooms: [
                    ...prev.examRooms,
                    {
                      id: uid('room'),
                      roomNumber: newRoomNum.trim().toUpperCase(),
                      building: newRoomBldg.trim() || 'Academic Block A',
                      floor: newRoomFloor.trim() || 'Floor 1',
                      rowsCount: Math.max(1, Number(newRoomRows)),
                      columnsCount: Math.max(1, Number(newRoomCols)),
                      capacity: cap,
                      accessible: true,
                      status: 'Available',
                    },
                  ],
                }));
                setNewRoomNum('');
                setToast(`Added room ${newRoomNum.trim().toUpperCase()} (${newRoomRows}x${newRoomCols} = ${cap} seats).`);
              }}
              className="grid grid-cols-2 sm:grid-cols-6 gap-2 mb-4 text-xs"
            >
              <input value={newRoomNum} onChange={(e) => setNewRoomNum(e.target.value)} placeholder="Room No (e.g. C-301)" className="rounded-lg border border-slate-300 px-3 py-2" />
              <input value={newRoomBldg} onChange={(e) => setNewRoomBldg(e.target.value)} placeholder="Building" className="rounded-lg border border-slate-300 px-3 py-2" />
              <input value={newRoomFloor} onChange={(e) => setNewRoomFloor(e.target.value)} placeholder="Floor" className="rounded-lg border border-slate-300 px-3 py-2" />
              <input type="number" min={1} max={15} value={newRoomRows} onChange={(e) => setNewRoomRows(Number(e.target.value))} placeholder="Rows" className="rounded-lg border border-slate-300 px-3 py-2" />
              <input type="number" min={1} max={15} value={newRoomCols} onChange={(e) => setNewRoomCols(Number(e.target.value))} placeholder="Cols" className="rounded-lg border border-slate-300 px-3 py-2" />
              <button type="submit" className="rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC]">
                Add Room ({newRoomRows * newRoomCols} Seats)
              </button>
            </form>
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Room</th>
                  <th className="px-4 py-2">Building & Floor</th>
                  <th className="px-4 py-2">Grid Layout</th>
                  <th className="px-4 py-2 text-right">Usable Capacity</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2 text-right">Toggle Availability</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.examRooms.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-mono font-semibold">{r.roomNumber}</td>
                    <td className="px-4 py-2">{r.building} · {r.floor ?? 'Floor 1'}</td>
                    <td className="px-4 py-2">{r.rowsCount ?? 5} rows × {r.columnsCount ?? 6} cols</td>
                    <td className="px-4 py-2 text-right font-semibold">{r.capacity}</td>
                    <td className="px-4 py-2"><Badge tone={r.status === 'Available' ? 'green' : 'red'}>{r.status}</Badge></td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          updateState((prev) => ({
                            ...prev,
                            examRooms: prev.examRooms.map((rm) =>
                              rm.id === r.id ? { ...rm, status: rm.status === 'Available' ? 'Maintenance' : 'Available' } : rm
                            ),
                          }))
                        }
                        className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"
                      >
                        Set {r.status === 'Available' ? 'Maintenance' : 'Available'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* FACULTY ALLOCATION */}
      {tab === 'allocations' && (
        <div className="space-y-6">
          <SectionHeader title="Faculty Allocation" description="Assign faculty to subjects, classes, and batches with duplicate conflict checking." />
          <Card title="Assign Faculty to Subject & Batch" topAccent="blue">
            <form onSubmit={handleAllocateFaculty} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select value={allocFacId} onChange={(e) => setAllocFacId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                {state.faculty.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <select value={allocSubId} onChange={(e) => setAllocSubId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
              <select value={allocBatchId} onChange={(e) => setAllocBatchId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                {state.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">Save Allocation</button>
            </form>
          </Card>

          <Card title="Active Teaching Allocations" topAccent="amber">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Faculty</th>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Class / Batch</th>
                  <th className="px-4 py-2.5">Effective From</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.facultyAllocations.map((a) => {
                  const fac = state.faculty.find((f) => f.id === a.facultyId);
                  const sub = state.subjects.find((s) => s.id === a.subjectId);
                  const bat = state.batches.find((b) => b.id === a.batchId);
                  return (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 font-medium">{fac?.name}</td>
                      <td className="px-4 py-2.5">{sub?.code} — {sub?.name}</td>
                      <td className="px-4 py-2.5">{a.className} ({bat?.name})</td>
                      <td className="px-4 py-2.5">{a.effectiveFrom}</td>
                      <td className="px-4 py-2.5"><Badge>{a.status}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* ATTENDANCE MONITORING */}
      {tab === 'attendance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Threshold" label="Minimum Required" value={`${state.settings.minAttendancePct}%`} subtext={state.settings.roundingMethod} accent="blue" icon={<ClipboardCheck className="h-5 w-5" />} />
            <StatCard tag="Shortages" label="Flagged Subjects" value={shortageList.length} accent={shortageList.length > 0 ? 'coral' : 'green'} icon={<AlertTriangle className="h-5 w-5" />} />
            <StatCard tag="Corrections" label="Pending Faculty Requests" value={pendingCorrections.length} accent="amber" icon={<Inbox className="h-5 w-5" />} />
          </div>
          <SectionHeader title="Attendance Monitoring & Corrections" description="Monitor shortages institution-wide and review Faculty correction requests." />
          <Card title={`Attendance Shortage List (< ${state.settings.minAttendancePct}%)`} topAccent="coral">
            {shortageList.length === 0 ? (
              <EmptyState title="No shortages detected" description="All active students currently meet the configured attendance threshold." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5 text-right">Attended / Conducted</th>
                    <th className="px-4 py-2.5 text-right">Percentage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {shortageList.map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-2.5 font-medium">{row.student.rollNumber} — {row.student.name}</td>
                      <td className="px-4 py-2.5">{row.subject?.code} — {row.subject?.name}</td>
                      <td className="px-4 py-2.5 text-right">{row.attended} / {row.conducted}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-rose-700">{row.pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card
            title="Examination Eligibility Impact (Attendance + Accounts Dues)"
            topAccent="blue"
            subtitle="Cross-dashboard view combining Faculty attendance and Accounts fee clearance."
          >
            {state.eligibilityRecords.length === 0 ? (
              <EmptyState title="No eligibility evaluations yet" description="Examination Controller has not evaluated any active exam." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5 text-right">Attendance</th>
                    <th className="px-4 py-2.5">Accounts Fee Due</th>
                    <th className="px-4 py-2.5">Exam Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {state.eligibilityRecords.map((el) => {
                    const st = state.students.find((s) => s.id === el.studentId);
                    const sub = state.subjects.find((s) => s.id === el.subjectId);
                    return (
                      <tr key={el.id}>
                        <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-4 py-2.5">{sub?.code}</td>
                        <td className="px-4 py-2.5 text-right">{el.attendancePct}%</td>
                        <td className="px-4 py-2.5">{el.feeCleared ? 'Cleared (₹0)' : formatCurrency(el.outstandingFeeAmount ?? 0)}</td>
                        <td className="px-4 py-2.5">
                          <Badge tone={el.status === 'Eligible' || el.status === 'Approved Override' ? 'green' : 'red'}>{el.status}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card
            title="Attendance Session Lock Governance (DRAFT → SUBMITTED → LOCKED)"
            topAccent="blue"
            subtitle="Submitted sessions remain editable by assigned Faculty until Admin locks them here."
          >
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Date & Period</th>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Edits Tracked</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Lock Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.attendanceSessions.slice(0, 8).map((sess) => {
                  const sub = state.subjects.find((x) => x.id === sess.subjectId);
                  return (
                    <tr key={sess.id}>
                      <td className="px-4 py-2.5">{sess.date} · {sess.period}</td>
                      <td className="px-4 py-2.5">{sub?.code} — {sub?.name}</td>
                      <td className="px-4 py-2.5">{sess.recordHistory?.length ?? 0} edit(s)</td>
                      <td className="px-4 py-2.5"><Badge tone={sess.status === 'Locked' ? 'red' : sess.status === 'Submitted' ? 'green' : 'amber'}>{sess.status}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        {sess.status === 'Submitted' && (
                          <button
                            type="button"
                            onClick={() => {
                              const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
                              updateState((prev) => ({
                                ...prev,
                                attendanceSessions: prev.attendanceSessions.map((x) =>
                                  x.id === sess.id ? { ...x, status: 'Locked', lockedAt: ts, lockedBy: currentUser?.name ?? 'Admin', lockReason: 'Locked after Admin review' } : x
                                ),
                              }));
                              setToast(`Locked attendance session ${sess.date} (${sub?.code}). Direct Faculty edits disabled.`);
                            }}
                            className="inline-flex items-center gap-1 rounded bg-[#14233C] px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            <Lock className="h-3 w-3" /> Lock Session
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>

          <Card title="Faculty Attendance Correction Queue" topAccent="amber">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Change</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.attendanceCorrections.map((c) => {
                  const st = state.students.find((s) => s.id === c.studentId);
                  const sub = state.subjects.find((s) => s.id === c.subjectId);
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                      <td className="px-4 py-2.5">{sub?.code}</td>
                      <td className="px-4 py-2.5">{c.originalStatus} → <strong>{c.correctedStatus}</strong></td>
                      <td className="px-4 py-2.5 text-slate-600">{c.reason}</td>
                      <td className="px-4 py-2.5"><Badge>{c.status}</Badge></td>
                      <td className="px-4 py-2.5 text-right">
                        {c.status === 'Pending' && (
                          <div className="inline-flex gap-1.5">
                            <button type="button" onClick={() => handleReviewCorrection(c.id, 'Approved')} className="rounded bg-emerald-600 px-2.5 py-1 text-white font-semibold hover:bg-emerald-700">Approve</button>
                            <button type="button" onClick={() => handleReviewCorrection(c.id, 'Rejected')} className="rounded bg-rose-600 px-2.5 py-1 text-white font-semibold hover:bg-rose-700">Reject</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* STUDENT REQUESTS */}
      {tab === 'requests' && (
        <div className="space-y-6">
          <SectionHeader title="Student Requests & Approvals" description="Approving elective changes updates enrolment while preserving historical attendance on the original elective." />
          {state.studentRequests.length === 0 ? (
            <EmptyState title="No student requests" description="Elective change and exception requests appear here." />
          ) : (
            <div className="space-y-3">
              {state.studentRequests.map((r) => {
                const st = state.students.find((s) => s.id === r.studentId);
                const curSub = state.subjects.find((s) => s.id === r.currentSubjectId);
                const reqSub = state.subjects.find((s) => s.id === r.requestedSubjectId);
                return (
                  <Card
                    key={r.id}
                    title={`${r.type} — ${st?.rollNumber} (${st?.name})`}
                    topAccent="amber"
                    subtitle={curSub && reqSub ? `${curSub.code} → ${reqSub.code} · Submitted ${r.submittedAt}` : `Submitted ${r.submittedAt}`}
                    action={<Badge>{r.status}</Badge>}
                  >
                    <p className="text-xs text-slate-600 mb-3">{r.reason}</p>
                    {r.status === 'Pending' && (
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={reqRemarks[r.id] ?? ''}
                          onChange={(e) => setReqRemarks((p) => ({ ...p, [r.id]: e.target.value }))}
                          placeholder="Review remarks..."
                          className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <button type="button" onClick={() => handleReviewStudentRequest(r.id, 'Approved')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Approve</button>
                        <button type="button" onClick={() => handleReviewStudentRequest(r.id, 'Rejected')} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700">Reject</button>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* FEE OVERSIGHT */}
      {tab === 'fees' && (
        <div className="space-y-6">
          <SectionHeader title="Fee Oversight (Read-Only)" description="Financial visibility consumed from Accounts Dashboard. Fee configuration and reconciliation remain with Accounts." />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Assigned" label="Total Assigned" value={formatCurrency(totalAssignedFees)} accent="blue" icon={<CreditCard className="h-5 w-5" />} />
            <StatCard tag="Collected" label="Verified Collection" value={formatCurrency(totalCollectedFees)} icon={<CheckCircle2 className="h-5 w-5" />} accent="green" />
            <StatCard tag="Dues" label="Outstanding Dues" value={formatCurrency(totalOutstandingFees)} icon={<AlertTriangle className="h-5 w-5" />} accent="amber" />
          </div>
          <Card title="Student Fee Summary" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Fee Name</th>
                  <th className="px-4 py-2.5 text-right">Assigned</th>
                  <th className="px-4 py-2.5 text-right">Outstanding</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.studentFeeRecords.map((f) => {
                  const st = state.students.find((s) => s.id === f.studentId);
                  return (
                    <tr key={f.id}>
                      <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                      <td className="px-4 py-2.5">{f.feeName}</td>
                      <td className="px-4 py-2.5 text-right">{formatCurrency(f.assignedAmount)}</td>
                      <td className="px-4 py-2.5 text-right">{formatCurrency(f.outstandingAmount)}</td>
                      <td className="px-4 py-2.5"><Badge>{f.status}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <SectionHeader
            title="Institutional Reports"
            description="Cross-module operational summaries across Student, Faculty, Attendance, Examination, and Fee domains."
            actions={
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'institutional_attendance_summary.csv',
                    ['Roll No', 'Student', 'Subject', 'Attended', 'Conducted', 'Percentage'],
                    state.students
                      .filter((s) => s.status === 'Active')
                      .flatMap((st) =>
                        st.enrolledSubjectIds.map((sid) => {
                          const sub = state.subjects.find((x) => x.id === sid);
                          const att = getStudentSubjectAttendance(st.id, sid);
                          return [st.rollNumber, st.name, sub?.code ?? sid, att.attended, att.conducted, `${att.pct}%`];
                        })
                      )
                  );
                  setToast('Institutional attendance report downloaded.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
              >
                <Download className="h-3.5 w-3.5" /> Export Attendance CSV
              </button>
            }
          />
          <Card title="Institutional Metrics Snapshot" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Domain</th>
                  <th className="px-4 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                <tr><td className="px-4 py-2.5 font-semibold">Students</td><td className="px-4 py-2.5">{state.students.length} total ({state.students.filter((s) => s.status === 'Active').length} Active)</td></tr>
                <tr><td className="px-4 py-2.5 font-semibold">Faculty & Allocations</td><td className="px-4 py-2.5">{state.faculty.length} faculty · {state.facultyAllocations.length} active allocations</td></tr>
                <tr><td className="px-4 py-2.5 font-semibold">Attendance</td><td className="px-4 py-2.5">{state.attendanceSessions.length} sessions · {shortageList.length} shortage flags</td></tr>
                <tr><td className="px-4 py-2.5 font-semibold">Examinations</td><td className="px-4 py-2.5">{state.examinations.length} configured · {state.examRegistrations.length} registrations</td></tr>
                <tr><td className="px-4 py-2.5 font-semibold">Accounts</td><td className="px-4 py-2.5">{formatCurrency(totalCollectedFees)} collected / {formatCurrency(totalAssignedFees)} assigned</td></tr>
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* USER & ROLE MANAGEMENT */}
      {tab === 'users' && (
        <div className="space-y-6">
          <SectionHeader
            title="User & Role Management"
            description={
              isSuperAdmin
                ? 'Super Admin permission: Manage system accounts, roles, and active status.'
                : 'Restricted: Only Super Admin may modify global roles and permissions.'
            }
          />
          {!isSuperAdmin && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              <Lock className="h-4 w-4 shrink-0" />
              <span>You are signed in as College Admin. Global user/permission editing is restricted to Super Admin (`admin@ashoka.edu`).</span>
            </div>
          )}
          <Card title="System User Accounts & Granular Permissions" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Permissions</th>
                  <th className="px-4 py-2.5">Status</th>
                  {isSuperAdmin && <th className="px-4 py-2.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                    <td className="px-4 py-2.5 font-mono">{u.email}</td>
                    <td className="px-4 py-2.5 uppercase font-semibold text-[#0052CC]">
                      {u.role}{u.adminLevel ? ` (${u.adminLevel})` : ''}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">{u.permissions.slice(0, 3).join(', ')}{u.permissions.length > 3 ? ` +${u.permissions.length - 3}` : ''}</td>
                    <td className="px-4 py-2.5"><Badge tone={u.active ? 'green' : 'red'}>{u.active ? 'Active' : 'Inactive'}</Badge></td>
                    {isSuperAdmin && (
                      <td className="px-4 py-2.5 text-right">
                        {u.id !== currentUser?.id && (
                          <button
                            type="button"
                            onClick={() => {
                              updateState((prev) => ({
                                ...prev,
                                users: prev.users.map((x) => (x.id === u.id ? { ...x, active: !x.active } : x)),
                              }));
                              setToast(`Updated status for ${u.email}.`);
                            }}
                            className="text-[#0061F2] font-semibold hover:underline"
                          >
                            {u.active ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* SYSTEM SETTINGS */}
      {tab === 'settings' && (
        <div className="space-y-6">
          <SectionHeader
            title="System Settings & Audit Oversight"
            description="Configurable institutional policies (thresholds, rounding, correction rights) and audit logs."
          />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Configurable Policy Rules" topAccent="blue">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!isSuperAdmin) {
                    setToast('Only Super Admin can save global system settings.');
                    return;
                  }
                  const computed = computeAttendancePct(3, 4, rounding);
                  updateState((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      minAttendancePct: Number(minAtt),
                      condonationThresholdPct: Number(condPct),
                      roundingMethod: rounding,
                      facultyDirectCorrection: directCorr,
                    },
                  }));
                  setToast(`Global policy saved (e.g. 3/4 rounds to ${computed}%).`);
                }}
                className="space-y-3 text-xs"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Min Attendance %</label>
                    <input type="number" disabled={!isSuperAdmin} value={minAtt} onChange={(e) => setMinAtt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Condonation Min %</label>
                    <input type="number" disabled={!isSuperAdmin} value={condPct} onChange={(e) => setCondPct(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Rounding Method</label>
                  <select disabled={!isSuperAdmin} value={rounding} onChange={(e) => setRounding(e.target.value as InstitutionSettings['roundingMethod'])} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <option value="Round Nearest">Round Nearest</option>
                    <option value="Floor">Floor</option>
                    <option value="Ceil">Ceil</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-slate-700">
                  <input type="checkbox" disabled={!isSuperAdmin} checked={directCorr} onChange={(e) => setDirectCorr(e.target.checked)} />
                  Allow Faculty Direct Attendance Correction without Admin approval
                </label>
                {isSuperAdmin && (
                  <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                    Save Institution Settings
                  </button>
                )}
              </form>
            </Card>

            <Card title="Recent Global Audit Log" topAccent="cyan">
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
                {state.auditLogs.slice(0, 10).map((a) => (
                  <div key={a.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{a.action}</span>
                      <span className="text-[11px] text-slate-400 font-mono">{a.timestamp}</span>
                    </div>
                    <p className="text-slate-600">{a.details}</p>
                    <p className="text-[11px] text-slate-400">{a.actor} ({a.module})</p>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      <Modal open={!!inspectStudentId} onClose={() => setInspectStudentId(null)} title="Student Permanent Profile & Lifecycle" maxWidth="max-w-2xl">
        {(() => {
          const stu: Student | undefined = state.students.find((s) => s.id === inspectStudentId);
          if (!stu) return null;
          const certs = state.certificates.filter((c) => c.studentId === stu.id);
          const docs = state.documentSubmissions.filter((d) => d.studentId === stu.id);
          return (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 border border-slate-200">
                <div><span className="text-slate-500">Name:</span> <strong>{stu.name}</strong></div>
                <div><span className="text-slate-500">Roll No:</span> <strong className="font-mono">{stu.rollNumber}</strong></div>
                <div><span className="text-slate-500">Email:</span> <strong>{stu.institutionalEmail}</strong></div>
                <div><span className="text-slate-500">Current Status:</span> <Badge>{stu.status}</Badge></div>
                <div><span className="text-slate-500">Guardian:</span> <strong>{stu.guardianName ?? stu.emergencyContact}</strong></div>
                <div><span className="text-slate-500">Certificates / Docs:</span> <strong>{certs.length} certs · {docs.length} docs</strong></div>
              </div>

              <form onSubmit={handleTransitionStudentLifecycle} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <p className="font-semibold text-slate-800">Lifecycle Status Transition (Preserves Academic History)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={lifecycleNextStatus} onChange={(e) => setLifecycleNextStatus(e.target.value as StudentLifecycleStatus)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    <option value="Active">Active (Reactivate)</option>
                    <option value="Passed Out">Passed Out (Graduated)</option>
                    <option value="Discontinued">Discontinued</option>
                    <option value="Transferred">Transferred</option>
                    <option value="Suspended">Suspended</option>
                  </select>
                  <input
                    required
                    value={lifecycleReason}
                    onChange={(e) => setLifecycleReason(e.target.value)}
                    placeholder="Mandatory transition reason..."
                    className="sm:col-span-2 rounded border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0052CC]">
                  Apply Lifecycle Transition
                </button>
              </form>

              <div>
                <p className="font-semibold text-slate-700 mb-1">Profile & Status History ({stu.profileHistory.length + (stu.statusHistory?.length ?? 0)})</p>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded border border-slate-200 px-3">
                  {(stu.statusHistory ?? []).map((sh) => (
                    <div key={sh.id} className="py-1.5">
                      <span className="font-semibold">{sh.previousStatus} → {sh.newStatus}</span> · {sh.reason} ({sh.changedBy}, {sh.changedAt})
                    </div>
                  ))}
                  {stu.profileHistory.map((ph) => (
                    <div key={ph.id} className="py-1.5">
                      <span className="font-semibold">{ph.field}:</span> {ph.previousValue} → {ph.newValue} ({ph.modifiedBy})
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
    </DashboardShell>
  );
}
