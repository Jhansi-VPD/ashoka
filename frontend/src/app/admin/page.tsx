'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building,
  Calendar,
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
import { AdminCalendarOversightPanel } from '@/components/calendar/AdminCalendarOversightPanel';
import { AdminFeeExtensionsPanel, AdminResultApprovalPanel } from '@/components/exam/AdminExamStagesPanel';
import { ExamAdminElectiveQueuePanel, PassedOutArchiveSearchPanel, PendingPolicyConfigPanel } from '@/components/exam/TechSpecV2Panels';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import { AdminResultVerification } from '@/components/admin/AdminResultVerification';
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
  DEFAULT_ATTENDANCE_STATUS_CONFIGS,
  DEFAULT_GRADE_BANDS,
  DEFAULT_INITIAL_PASSWORD,
  detectClassTimetableConflicts,
  downloadCsv,
  formatCurrency,
  formatRollNumberFromConfig,
  parseStudentSpreadsheetFile,
  uid,
  validateStudentRegistrationFields,
} from '@/lib/cmsUtils';
import { apiRequest } from '@/lib/apiClient';
import {
  AttendanceStatusConfig,
  ClassTimetableEntry,
  GradeBand,
  InstitutionSettings,
  NotificationChannelsConfig,
  NotificationItem,
  Role,
  Student,
  StudentLifecycleStatus,
} from '@/types/cms';

export default function AdminDashboardPage() {
  const {
    state,
    currentUser,
    updateState,
    getStudentSubjectAttendance,
    markNotificationRead,
    registerStudentsBatch,
    dispatchNotification,
    updateCurriculumSemester,
    createElectiveGroup,
    addElectiveOption,
    confirmElectiveSelections,
    reviewElectiveChangeRequest,
    assignProjectSupervisor,
    verifyInternshipRecord,
  } = useCms();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);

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
  const [newStuEntryType, setNewStuEntryType] = useState<'REGULAR' | 'LATERAL'>('REGULAR');

  // Bulk CSV / XLSX registration state (staged table awaiting Admin edits & approval)
  const [stuCsvText, setStuCsvText] = useState(
    'Full Name,Email,Mobile,Admission No,Branch Code,Semester,Gender\nIshaan Kapur,ishaan.k@ashoka.edu,9876501122,ADM2026-101,CSE,1,Male\nNeha Joshi,neha.j@ashoka.edu,bad-mobile,ADM2026-102,CSE,1,Female\nRiya Sharma,aarav.sharma@ashoka.edu,9876501133,ADM2026-103,CSE,3,Female'
  );
  type StagedBulkRow = {
    rowNumber: number;
    name: string;
    email: string;
    mobile: string;
    admissionNumber: string;
    branchCode: string;
    semesterNumber: string;
    gender: string;
  };
  const [stuBulkPreview, setStuBulkPreview] = useState<{
    fileName: string;
    rows: StagedBulkRow[];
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

  // Profile & Lifecycle modal (Admin edit authority)
  const [inspectStudentId, setInspectStudentId] = useState<string | null>(null);
  const [lifecycleNextStatus, setLifecycleNextStatus] = useState<StudentLifecycleStatus>('Passed Out');
  const [lifecycleReason, setLifecycleReason] = useState('');
  const [editStuName, setEditStuName] = useState('');
  const [editStuEmail, setEditStuEmail] = useState('');
  const [editStuMobile, setEditStuMobile] = useState('');
  const [editStuGuardian, setEditStuGuardian] = useState('');
  const [editStuBranchId, setEditStuBranchId] = useState('br-cse');
  const [editStuSemId, setEditStuSemId] = useState('sem-1');
  const [editStuBatchId, setEditStuBatchId] = useState('bat-cse-sem1-a');

  // Faculty creation
  const [newFacName, setNewFacName] = useState('');
  const [newFacEmail, setNewFacEmail] = useState('');
  const [newFacDesig, setNewFacDesig] = useState('Assistant Professor');
  const [newFacDeptId, setNewFacDeptId] = useState(state.departments[0]?.id ?? 'dept-cse');

  // Department creation
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptName, setNewDeptName] = useState('');

  // Academic subject & curriculum / elective / Sem 8 management
  const [newSubCode, setNewSubCode] = useState('');
  const [newSubName, setNewSubName] = useState('');
  const [newSubSemId, setNewSubSemId] = useState('sem-5');
  const [newSubElective, setNewSubElective] = useState(false);
  const [newGrpCurSemId, setNewGrpCurSemId] = useState('csem-5');
  const [newGrpName, setNewGrpName] = useState('');
  const [newGrpMin, setNewGrpMin] = useState(1);
  const [newGrpMax, setNewGrpMax] = useState(1);
  const [newOptGroupId, setNewOptGroupId] = useState(state.electiveGroups?.[0]?.id ?? 'egrp-sem5-1');
  const [newOptSubId, setNewOptSubId] = useState('sub-sem5-cloud');
  const [newOptFacId, setNewOptFacId] = useState(state.faculty[0]?.id ?? 'fac-1');
  const [newOptCap, setNewOptCap] = useState(40);
  const [projSupMap, setProjSupMap] = useState<Record<string, string>>({});
  const [internSupMap, setInternSupMap] = useState<Record<string, string>>({});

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

  // Class Timetable Studio state
  const [ttVersionId, setTtVersionId] = useState<string>(state.classTimetableVersions?.[0]?.id ?? '');
  const [ttBatchId, setTtBatchId] = useState<string>(state.batches[0]?.id ?? 'bat-cse-a');
  const [ttDay, setTtDay] = useState<ClassTimetableEntry['dayOfWeek']>('Monday');
  const [ttSubId, setTtSubId] = useState<string>(state.subjects[0]?.id ?? 'sub-dbms');
  const [ttFacId, setTtFacId] = useState<string>(state.faculty[0]?.id ?? 'fac-1');
  const [ttRoom, setTtRoom] = useState<string>('A-204');
  const [ttClassType, setTtClassType] = useState<ClassTimetableEntry['classType']>('THEORY');
  const [ttPeriods, setTtPeriods] = useState<number[]>([1]);

  // Attendance monitoring filters & rules form
  const [attBatchFilter, setAttBatchFilter] = useState('all');
  const [attSubFilter, setAttSubFilter] = useState('all');

  // Settings form
  const [minAtt, setMinAtt] = useState(state.settings.minAttendancePct);
  const [condPct, setCondPct] = useState(state.settings.condonationThresholdPct);
  const [rounding, setRounding] = useState<InstitutionSettings['roundingMethod']>(state.settings.roundingMethod);
  const [directCorr, setDirectCorr] = useState(state.settings.facultyDirectCorrection);
  const [editWinHours, setEditWinHours] = useState(state.settings.editWindowHours ?? 48);
  const [overallCalc, setOverallCalc] = useState<'WEIGHTED' | 'SIMPLE_AVERAGE'>(state.settings.overallCalculationMethod ?? 'WEIGHTED');
  const [practicalMode, setPracticalMode] = useState<'PERIOD_WISE' | 'SESSION_WISE'>(state.settings.practicalCountingMode ?? 'PERIOD_WISE');
  const [autoLockOn, setAutoLockOn] = useState(state.settings.autoLockEnabled ?? false);
  const [autoLockHrs, setAutoLockHrs] = useState(state.settings.autoLockAfterHours ?? 72);
  const [statusConfigs, setStatusConfigs] = useState<AttendanceStatusConfig[]>(
    state.settings.attendanceStatusConfigs ?? DEFAULT_ATTENDANCE_STATUS_CONFIGS
  );
  const [examFeeAmt, setExamFeeAmt] = useState(state.settings.examFeeAmount ?? 2500);
  const [condFeeAmt, setCondFeeAmt] = useState(state.settings.condonationFeeAmount ?? 1500);
  const [revalFeeAmt, setRevalFeeAmt] = useState(state.settings.revaluationFeeAmount ?? 1500);
  const [revalWindowDays, setRevalWindowDays] = useState(state.settings.revaluationWindowDays ?? 7);
  const [revalDiffThreshold, setRevalDiffThreshold] = useState(state.settings.revaluationDiffThreshold ?? 5);
  const [backendAuditLogs, setBackendAuditLogs] = useState<Array<{ id: string; actorName: string; action: string; module: string; details: string; oldValue?: string; newValue?: string; ipAddress?: string; timestamp: string }>>([]);
  const [channelCfg, setChannelCfg] = useState<NotificationChannelsConfig>(
    state.settings.notificationChannels ?? { IN_APP: true, EMAIL: false, SMS: false, PUSH: false }
  );
  const [bandsText, setBandsText] = useState(
    JSON.stringify(state.settings.gradeBands ?? DEFAULT_GRADE_BANDS, null, 2)
  );

  // Circular / notice composer (PRD §4 role + scope targeting)
  const [circTitle, setCircTitle] = useState('');
  const [circMessage, setCircMessage] = useState('');
  const [circType, setCircType] = useState<NotificationItem['type']>('General');
  const [circRoles, setCircRoles] = useState<Role[]>(['student']);
  const [circCourseId, setCircCourseId] = useState('all');
  const [circBranchId, setCircBranchId] = useState('all');
  const [circSemesterId, setCircSemesterId] = useState('all');
  const [circBatchId, setCircBatchId] = useState('all');

  const handlePublishCircular = (e: React.FormEvent) => {
    e.preventDefault();
    if (!circTitle.trim() || !circMessage.trim()) {
      setToast('Circular title and message are required.');
      return;
    }
    if (circRoles.length === 0) {
      setToast('Select at least one target role.');
      return;
    }
    const circular: NotificationItem = {
      id: uid('notif'),
      type: circType,
      title: circTitle.trim(),
      message: circMessage.trim(),
      createdBy: currentUser?.name ?? 'Admin',
      createdAt: new Date().toISOString(),
      readBy: [],
      targetRoles: circRoles,
      ...(circCourseId !== 'all' ? { targetCourseId: circCourseId } : {}),
      ...(circBranchId !== 'all' ? { targetBranchId: circBranchId } : {}),
      ...(circSemesterId !== 'all' ? { targetSemesterId: circSemesterId } : {}),
      ...(circBatchId !== 'all' ? { targetBatchId: circBatchId } : {}),
    };
    updateState((prev) => ({
      ...prev,
      notifications: [circular, ...prev.notifications],
      auditLogs: [
        {
          id: uid('aud'),
          timestamp: new Date().toISOString(),
          actor: currentUser?.name ?? 'Admin',
          role: 'admin',
          action: 'PUBLISH_CIRCULAR',
          module: 'Notifications',
          details: `"${circular.title}" → roles [${circRoles.join(', ')}]` +
            (circCourseId !== 'all' || circBranchId !== 'all' || circSemesterId !== 'all' || circBatchId !== 'all'
              ? ' with academic scope'
              : ' (institution-wide)'),
        },
        ...prev.auditLogs,
      ],
    }));
    setCircTitle('');
    setCircMessage('');
    setCircType('General');
    setCircRoles(['student']);
    setCircCourseId('all');
    setCircBranchId('all');
    setCircSemesterId('all');
    setCircBatchId('all');
    const delivery = dispatchNotification(circular.id);
    setToast(`Circular published to ${circRoles.join(', ')}${circCourseId !== 'all' || circBranchId !== 'all' || circSemesterId !== 'all' || circBatchId !== 'all' ? ' (scoped audience)' : ''} — ${delivery.delivered} in-app delivery(ies) recorded, ${delivery.skipped} skipped (no external providers).`);
  };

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
  const pendingTtRequests = (state.timetableChangeRequests ?? []).filter((r) => r.status === 'Pending');

  // PRD §5 report lookups
  const deptName = (id: string) => state.departments.find((d) => d.id === id)?.name ?? id;
  const courseName = (id: string) => state.courses.find((c) => c.id === id)?.name ?? id;
  const branchLabel = (id: string) => {
    const b = state.branches.find((x) => x.id === id);
    return b ? `${b.code} — ${b.name}` : id;
  };
  const semesterLabel = (id: string) => state.semesters.find((s) => s.id === id)?.label ?? id;
  const batchLabel = (id: string) => state.batches.find((b) => b.id === id)?.name ?? id;
  const subjectLabel = (id: string) => {
    const s = state.subjects.find((x) => x.id === id);
    return s ? `${s.code} — ${s.name}` : id;
  };
  const facultyName = (id: string) => state.faculty.find((f) => f.id === id)?.name ?? id;
  const studentRoll = (id: string) => state.students.find((s) => s.id === id)?.rollNumber ?? id;
  const studentName = (id: string) => state.students.find((s) => s.id === id)?.name ?? id;
  const examLabel = (id: string) => state.examinations.find((e) => e.id === id)?.name ?? id;
  const roomLabel = (id: string) => {
    const r = state.examRooms.find((x) => x.id === id);
    return r ? `${r.building} ${r.roomNumber}` : id;
  };
  const slotLabel = (id: string) => {
    const s = state.timetableSlots.find((x) => x.id === id);
    return s ? `${s.date} · ${s.shift}` : id;
  };

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'students', label: 'Student Management', icon: <GraduationCap className="h-4 w-4" /> },
    { id: 'faculty', label: 'Faculty Management', icon: <Users className="h-4 w-4" /> },
    { id: 'departments', label: 'Departments', icon: <Building className="h-4 w-4" /> },
    { id: 'academic', label: 'Academic Configuration', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'calendar', label: 'Academic Calendar & Exams', icon: <Calendar className="h-4 w-4" /> },
    { id: 'timetables', label: 'Class Timetables', icon: <Calendar className="h-4 w-4" />, badge: pendingTtRequests.length },
    { id: 'assignments', label: 'Assignment Oversight', icon: <FileCheck2 className="h-4 w-4" />, badge: (state.assignments ?? []).length },
    { id: 'allocations', label: 'Faculty Allocation', icon: <UserCheck className="h-4 w-4" /> },
    { id: 'attendance', label: 'Attendance Monitoring', icon: <ClipboardCheck className="h-4 w-4" />, badge: pendingCorrections.length },
    { id: 'requests', label: 'Student Requests', icon: <Inbox className="h-4 w-4" />, badge: pendingRequests.length },
    { id: 'fees', label: 'Fee Oversight', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'results', label: 'Result Verification', icon: <CheckCircle2 className="h-4 w-4" /> },
    { id: 'reports', label: 'Reports', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'users', label: 'User & Role Mgmt', icon: <Shield className="h-4 w-4" /> },
    { id: 'settings', label: 'System Settings', icon: <Settings className="h-4 w-4" /> },
  ];

  const handleRegisterStudent = (e: React.FormEvent) => {
    e.preventDefault();
    const branch = state.branches.find((b) => b.id === newStuBranchId) ?? state.branches[0];
    const course = state.courses.find((c) => c.id === branch?.courseId) ?? state.courses[0];
    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
    const targetSemNum = newStuEntryType === 'LATERAL' ? 3 : 1;
    const joiningSem = state.semesters.find((s) => s.number === targetSemNum) ?? state.semesters[0];
    const semId = joiningSem?.id ?? (newStuEntryType === 'LATERAL' ? 'sem-3' : 'sem-1');
    const batch =
      state.batches.find((bt) => bt.branchId === branch?.id && bt.semesterId === semId) ?? state.batches[0];

    if (!branch || !course || !ay || !batch || !joiningSem) {
      setToast('Configure Academic Year, Course, Branch, Semester, and Batch before registering students.');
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
        admissionCategory: newStuEntryType === 'LATERAL' ? 'Lateral Entry' : 'Regular',
        guardianName: newStuGuardian || undefined,
        guardianMobile: newStuGuardianMobile || undefined,
        previousQualification: newStuPrevQual || undefined,
        departmentId: branch.departmentId,
        courseId: course.id,
        branchId: branch.id,
        batchId: batch.id,
        academicYearId: ay.id,
        semesterId: semId,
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

  const evaluateStagedStudentRows = (rows: StagedBulkRow[]) => {
    const existingEmails = new Set(state.students.map((s) => s.institutionalEmail.toLowerCase()));
    const seenEmails = new Set<string>();
    const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
    const validRows: Parameters<typeof registerStudentsBatch>[0] = [];
    const errors: { rowNumber: number; field: string; message: string; name?: string; email?: string }[] = [];
    const rowStatus = new Map<number, { valid: boolean; error?: string }>();

    rows.forEach((row) => {
      const check = validateStudentRegistrationFields({ name: row.name, email: row.email, mobile: row.mobile });
      if (!check.valid) {
        errors.push({ rowNumber: row.rowNumber, field: check.field!, message: check.message!, name: row.name, email: row.email });
        rowStatus.set(row.rowNumber, { valid: false, error: `${check.field}: ${check.message}` });
        return;
      }
      const cleanEmail = row.email.trim().toLowerCase();
      if (seenEmails.has(cleanEmail) || existingEmails.has(cleanEmail)) {
        errors.push({ rowNumber: row.rowNumber, field: 'email', message: `Duplicate email: ${cleanEmail}`, name: row.name, email: row.email });
        rowStatus.set(row.rowNumber, { valid: false, error: `Duplicate email: ${cleanEmail}` });
        return;
      }
      const br = state.branches.find((b) => b.code.toUpperCase() === row.branchCode.trim().toUpperCase());
      const sem = state.semesters.find((s) => String(s.number) === row.semesterNumber.trim());
      const crs = br ? state.courses.find((c) => c.id === br.courseId) : undefined;
      const bat = state.batches.find((bt) => bt.branchId === br?.id && bt.semesterId === sem?.id) ?? state.batches[0];
      if (!br || !sem || !crs || !ay || !bat) {
        errors.push({ rowNumber: row.rowNumber, field: 'academic', message: `Unknown Branch (${row.branchCode}) or Sem (${row.semesterNumber})`, name: row.name, email: row.email });
        rowStatus.set(row.rowNumber, { valid: false, error: `Unknown Branch/Sem (${row.branchCode}/${row.semesterNumber})` });
        return;
      }
      seenEmails.add(cleanEmail);
      rowStatus.set(row.rowNumber, { valid: true });
      validRows.push({
        name: row.name.trim(),
        institutionalEmail: cleanEmail,
        mobile: row.mobile.trim(),
        gender: row.gender || 'Male',
        admissionNumber: row.admissionNumber.trim() || undefined,
        admissionCategory: sem.number === 3 ? 'Lateral Entry' : 'Regular',
        departmentId: br.departmentId,
        courseId: crs.id,
        branchId: br.id,
        batchId: bat.id,
        academicYearId: ay.id,
        semesterId: sem.id,
      });
    });

    return { validRows, errors, rowStatus };
  };

  const handlePreviewBulkStudentCsv = () => {
    const lines = stuCsvText.split('\n').map((l) => l.trim()).filter(Boolean);
    const dataLines = lines[0]?.toLowerCase().includes('email') ? lines.slice(1) : lines;
    const rows: StagedBulkRow[] = dataLines.map((line, idx) => {
      const [name = '', email = '', mobile = '', admissionNumber = '', branchCode = 'CSE', semesterNumber = '1', gender = 'Male'] =
        line.split(',').map((c) => c.trim());
      return { rowNumber: idx + 1, name, email, mobile, admissionNumber, branchCode, semesterNumber, gender };
    });
    setStuBulkPreview({
      fileName: `bulk_students_${new Date().toISOString().slice(0, 10)}.csv`,
      rows,
    });
  };

  const handleUploadBulkStudentFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
      setToast('Only .csv and .xlsx files are supported.');
      return;
    }
    try {
      const parsed = await parseStudentSpreadsheetFile(file);
      const rows: StagedBulkRow[] = parsed.map((r, idx) => ({ rowNumber: idx + 1, ...r }));
      setStuCsvText(
        [
          'Full Name,Email,Mobile,Admission No,Branch Code,Semester,Gender',
          ...rows.map((r) => `${r.name},${r.email},${r.mobile},${r.admissionNumber},${r.branchCode},${r.semesterNumber},${r.gender}`),
        ].join('\n')
      );
      setStuBulkPreview({ fileName: file.name, rows });
      setToast(`Loaded ${rows.length} student row(s) from ${file.name}. Review, edit if needed, and approve to create accounts.`);
    } catch {
      setToast(`Unable to read ${file.name}. Ensure valid CSV or XLSX worksheet format.`);
    }
  };

  const handleConfirmBulkStudentImport = () => {
    if (!stuBulkPreview) return;
    const evaluated = evaluateStagedStudentRows(stuBulkPreview.rows);
    if (evaluated.validRows.length === 0) {
      setToast('No valid student rows to approve. Fix errors in the staging table or remove invalid rows.');
      return;
    }
    const res = registerStudentsBatch(evaluated.validRows, {
      fileName: stuBulkPreview.fileName,
      totalRows: stuBulkPreview.rows.length,
      preErrors: evaluated.errors,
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

  const handleAdminEditStudentDetails = (e: React.FormEvent) => {
    e.preventDefault();
    const stu = state.students.find((s) => s.id === inspectStudentId);
    if (!stu) return;
    if (!editStuName.trim() || !editStuEmail.trim() || !editStuMobile.trim()) {
      setToast('Name, institutional email, and mobile cannot be empty.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const actor = currentUser?.name ?? 'Admin';
    const nextBranch = state.branches.find((b) => b.id === editStuBranchId);
    const changes: Student['profileHistory'] = [];
    const recordChange = (field: string, previousValue: string, newValue: string) => {
      if (previousValue !== newValue) {
        changes.push({ id: uid('ph'), field, previousValue, newValue, modifiedBy: actor, modifiedAt: ts });
      }
    };
    recordChange('name', stu.name, editStuName.trim());
    recordChange('institutionalEmail', stu.institutionalEmail, editStuEmail.trim());
    recordChange('mobile', stu.mobile, editStuMobile.trim());
    recordChange('guardianName', stu.guardianName ?? '', editStuGuardian.trim());
    recordChange('branchId', stu.branchId, editStuBranchId);
    recordChange('semesterId', stu.semesterId, editStuSemId);
    recordChange('batchId', stu.batchId, editStuBatchId);

    if (changes.length === 0) {
      setToast('No changes detected on student profile.');
      return;
    }

    updateState((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === stu.id
          ? {
              ...s,
              name: editStuName.trim(),
              institutionalEmail: editStuEmail.trim(),
              mobile: editStuMobile.trim(),
              guardianName: editStuGuardian.trim() || s.guardianName,
              branchId: editStuBranchId,
              courseId: nextBranch?.courseId ?? s.courseId,
              departmentId: nextBranch?.departmentId ?? s.departmentId,
              semesterId: editStuSemId,
              batchId: editStuBatchId,
              profileHistory: [...changes, ...s.profileHistory],
            }
          : s
      ),
      users: prev.users.map((u) =>
        u.refId === stu.id ? { ...u, name: editStuName.trim(), email: editStuEmail.trim() } : u
      ),
      auditLogs: [
        {
          id: uid('aud'),
          actor,
          role: 'admin',
          action: 'ADMIN_MODIFY_STUDENT_PROFILE',
          module: 'Students',
          details: `Updated ${changes.map((c) => c.field).join(', ')} for ${stu.rollNumber}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));
    setToast(`Updated student details for ${stu.rollNumber} (${changes.length} change(s) audited).`);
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

      {/* ACADEMIC CALENDAR & EXAM OVERSIGHT */}
      {tab === 'calendar' && (
        <div className="space-y-6">
          <AdminCalendarOversightPanel onToast={setToast} />
          <AdminResultApprovalPanel onToast={setToast} />
        </div>
      )}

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
            subtitle={`Admin Control Center · ${state.settings.institutionName}`}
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
              <ActionTile tone="cyan" icon={<Shield className="h-5 w-5" />} title="Users, Roles & Settings" subtitle="Manage accounts, roles & policies" onClick={() => setTab('users')} />
            </div>

            <NotificationTimeline
              items={state.notifications.filter((n) => n.targetRoles.includes('admin'))}
              userId={currentUser?.id ?? ''}
              onMarkRead={markNotificationRead}
              onViewAll={() => setTab('settings')}
            />
          </div>

          <Card title="Publish Circular / Notice (PRD §4)" subtitle="Target by role and narrow the student audience by course, branch, semester, or batch" topAccent="coral">
          <form onSubmit={handlePublishCircular} className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            <div className="lg:col-span-2 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-600 mb-1">Title</label>
                  <input value={circTitle} onChange={(e) => setCircTitle(e.target.value)} placeholder="Mid-Semester Examination Timetable Released" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Type</label>
                  <select value={circType} onChange={(e) => setCircType(e.target.value as NotificationItem['type'])} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    <option>General</option>
                    <option>Exam</option>
                    <option>Fee</option>
                    <option>Attendance</option>
                    <option>Document</option>
                    <option>Certificate</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Message</label>
                <textarea rows={3} value={circMessage} onChange={(e) => setCircMessage(e.target.value)} placeholder="Circular body displayed in every recipient's notification bell…" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Target Roles</label>
                <div className="flex flex-wrap gap-3">
                  {(['student', 'faculty', 'exam', 'accounts', 'admin'] as Role[]).map((r) => (
                    <label key={r} className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={circRoles.includes(r)}
                        onChange={(e) =>
                          setCircRoles((prev) => (e.target.checked ? [...prev, r] : prev.filter((x) => x !== r)))
                        }
                      />
                      {r}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="font-semibold text-slate-700">Student Audience Scope</p>
              <p className="text-[11px] text-slate-500">Staff roles always see every circular; scope filters only narrow student recipients.</p>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Course</label>
                <select value={circCourseId} onChange={(e) => setCircCourseId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="all">All Courses</option>
                  {state.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Branch</label>
                <select value={circBranchId} onChange={(e) => setCircBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="all">All Branches</option>
                  {state.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Semester</label>
                <select value={circSemesterId} onChange={(e) => setCircSemesterId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="all">All Semesters</option>
                  {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Batch</label>
                <select value={circBatchId} onChange={(e) => setCircBatchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="all">All Batches</option>
                  {state.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <button type="submit" className="w-full rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                Publish Circular
              </button>
            </div>
          </form>

          <div className="mt-5 border-t border-slate-200 pt-4">
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Channel Delivery Ledger (§4 / §8)</p>
            <p className="mb-2 text-[11px] text-slate-500">IN_APP rows record Delivered on dispatch; EMAIL/SMS/PUSH rows record Skipped with reasons until external providers are enabled in settings.</p>
            {(() => {
              const deliveries = state.notificationDeliveries ?? [];
              const recent = state.notifications.slice(0, 8);
              if (recent.length === 0) {
                return <p className="text-xs text-slate-400">No notifications published yet — dispatch rows appear here after publishing a circular.</p>;
              }
              return (
                <div className="space-y-2">
                  {recent.map((n) => {
                    const mine = deliveries.filter((d) => d.notificationId === n.id);
                    const delivered = mine.filter((d) => d.status === 'Delivered').length;
                    const skipped = mine.filter((d) => d.status === 'Skipped').length;
                    const channelParts: string[] = [];
                    for (const ch of ['IN_APP', 'EMAIL', 'SMS', 'PUSH'] as const) {
                      const cd = mine.filter((d) => d.channel === ch);
                      if (cd.length > 0) {
                        channelParts.push(`${ch}: ${cd.filter((d) => d.status === 'Delivered').length} delivered / ${cd.filter((d) => d.status === 'Skipped').length} skipped`);
                      }
                    }
                    return (
                      <div key={n.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-700">{n.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {mine.length === 0
                              ? 'No dispatch recorded yet.'
                              : `${mine.length} delivery row(s) — ${delivered} delivered, ${skipped} skipped${channelParts.length > 0 ? ` — ${channelParts.join(' · ')}` : ''}`}
                          </p>
                        </div>
                        {mine.length === 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              const res = dispatchNotification(n.id);
                              setToast(res.message);
                            }}
                            className="rounded-lg bg-[#14233C] px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-90"
                          >
                            Record Dispatch
                          </button>
                        ) : (
                          <Badge tone={delivered > 0 ? 'green' : 'amber'}>
                            {delivered > 0 ? 'Dispatched' : 'All channels skipped'}
                          </Badge>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </Card>
        </div>
      )}

      {/* STUDENT MANAGEMENT */}
      {tab === 'students' && (
        <div className="space-y-6">
          <PassedOutArchiveSearchPanel onToast={setToast} />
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
                                setEditStuName(s.name);
                                setEditStuEmail(s.institutionalEmail);
                                setEditStuMobile(s.mobile);
                                setEditStuGuardian(s.guardianName ?? '');
                                setEditStuBranchId(s.branchId);
                                setEditStuSemId(s.semesterId);
                                setEditStuBatchId(s.batchId);
                              }}
                              className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#0052CC] hover:bg-blue-50"
                            >
                              Inspect / Modify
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
                  <label className="block font-semibold text-slate-600 mb-1">Admission Type / Joining Semester</label>
                  <select
                    value={newStuEntryType}
                    onChange={(e) => setNewStuEntryType(e.target.value as 'REGULAR' | 'LATERAL')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="REGULAR">Semester 1 — Regular Entry</option>
                    <option value="LATERAL">Semester 3 — B.Tech Lateral Entry</option>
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

          {stuView === 'bulk' && (() => {
            const evaluated = stuBulkPreview ? evaluateStagedStudentRows(stuBulkPreview.rows) : null;
            const updateStagedCell = (rowNum: number, field: keyof StagedBulkRow, val: string) => {
              setStuBulkPreview((prev) =>
                prev
                  ? {
                      ...prev,
                      rows: prev.rows.map((r) => (r.rowNumber === rowNum ? { ...r, [field]: val } : r)),
                    }
                  : null
              );
            };
            return (
            <div className="space-y-6">
              <Card
                title="Bulk Student Upload (.csv / .xlsx) & Approval Staging"
                topAccent="amber"
                subtitle="Upload a CSV or Excel (.xlsx) file to automatically stage rows into an editable review table, modify any fields if needed, and approve to create students & login credentials."
                action={
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        'student_import_template.csv',
                        ['Full Name', 'Email', 'Mobile', 'Admission No', 'Branch Code', 'Semester', 'Gender'],
                        [
                          ['Student A', 'student.a@ashoka.edu', '9876543210', 'ADM2026-201', 'CSE', '1', 'Male'],
                          ['Student B (Lateral)', 'student.b@ashoka.edu', '9876543211', 'LAT2026-301', 'CSE', '3', 'Female'],
                        ]
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Template
                  </button>
                }
              >
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[#0061F2] bg-blue-50/50 p-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0061F2] px-3.5 py-2 font-semibold text-white hover:bg-[#0052CC]">
                      Upload Student CSV / XLSX File
                      <input type="file" accept=".csv,.xlsx" onChange={handleUploadBulkStudentFile} className="hidden" />
                    </label>
                    <span className="text-slate-600">
                      Automatically populates the approval table below. All approved students receive initial password <span className="font-mono font-semibold">{DEFAULT_INITIAL_PASSWORD}</span>.
                    </span>
                  </div>
                  <textarea rows={4} value={stuCsvText} onChange={(e) => setStuCsvText(e.target.value)} className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs" />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={handlePreviewBulkStudentCsv} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold hover:bg-slate-50">
                      Load Text into Approval Table
                    </button>
                    {stuBulkPreview && evaluated && evaluated.validRows.length > 0 && (
                      <button type="button" onClick={handleConfirmBulkStudentImport} className="rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700">
                        Approve & Create Credentials ({evaluated.validRows.length} Valid / {evaluated.errors.length} Issues)
                      </button>
                    )}
                    {stuBulkPreview && (
                      <button type="button" onClick={() => setStuBulkPreview(null)} className="rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-600 hover:bg-slate-50">
                        Discard Batch
                      </button>
                    )}
                    {stuBulkPreview && evaluated && evaluated.errors.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadCsv(
                            'failed_rows_report.csv',
                            ['Row', 'Field', 'Error', 'Name', 'Email'],
                            evaluated.errors.map((err) => [err.rowNumber, err.field, err.message, err.name ?? '', err.email ?? ''])
                          )
                        }
                        className="rounded-lg bg-rose-50 px-3 py-2 font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Download Error Report
                      </button>
                    )}
                  </div>

                  {stuBulkPreview && evaluated && (
                    <div className="mt-2">
                      <p className="mb-2 font-semibold text-slate-800">
                        Staged Batch Review Table — {stuBulkPreview.fileName} (Edit any cell directly before Admin approval)
                      </p>
                      <TableWrap>
                        <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                          <tr>
                            <th className="px-2.5 py-2">#</th>
                            <th className="px-2.5 py-2">Full Name</th>
                            <th className="px-2.5 py-2">Email</th>
                            <th className="px-2.5 py-2">Mobile</th>
                            <th className="px-2.5 py-2">Adm No</th>
                            <th className="px-2.5 py-2">Branch</th>
                            <th className="px-2.5 py-2">Sem</th>
                            <th className="px-2.5 py-2">Gender</th>
                            <th className="px-2.5 py-2">Status</th>
                            <th className="px-2.5 py-2 text-right">Remove</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {stuBulkPreview.rows.map((r) => {
                            const status = evaluated.rowStatus.get(r.rowNumber);
                            return (
                              <tr key={r.rowNumber} className={status?.valid ? '' : 'bg-rose-50/40'}>
                                <td className="px-2.5 py-1.5 font-mono text-slate-500">{r.rowNumber}</td>
                                <td className="px-1.5 py-1.5"><input value={r.name} onChange={(e) => updateStagedCell(r.rowNumber, 'name', e.target.value)} className="w-32 rounded border border-slate-200 px-2 py-1" /></td>
                                <td className="px-1.5 py-1.5"><input value={r.email} onChange={(e) => updateStagedCell(r.rowNumber, 'email', e.target.value)} className="w-40 rounded border border-slate-200 px-2 py-1" /></td>
                                <td className="px-1.5 py-1.5"><input value={r.mobile} onChange={(e) => updateStagedCell(r.rowNumber, 'mobile', e.target.value)} className="w-28 rounded border border-slate-200 px-2 py-1" /></td>
                                <td className="px-1.5 py-1.5"><input value={r.admissionNumber} onChange={(e) => updateStagedCell(r.rowNumber, 'admissionNumber', e.target.value)} className="w-24 rounded border border-slate-200 px-2 py-1" /></td>
                                <td className="px-1.5 py-1.5">
                                  <select value={r.branchCode} onChange={(e) => updateStagedCell(r.rowNumber, 'branchCode', e.target.value)} className="rounded border border-slate-200 bg-white px-1.5 py-1">
                                    {state.branches.map((b) => <option key={b.id} value={b.code}>{b.code}</option>)}
                                  </select>
                                </td>
                                <td className="px-1.5 py-1.5">
                                  <select value={r.semesterNumber} onChange={(e) => updateStagedCell(r.rowNumber, 'semesterNumber', e.target.value)} className="rounded border border-slate-200 bg-white px-1.5 py-1">
                                    <option value="1">Sem 1 (Regular)</option>
                                    <option value="3">Sem 3 (Lateral)</option>
                                    {state.semesters.filter((s) => s.number !== 1 && s.number !== 3).map((s) => (
                                      <option key={s.id} value={String(s.number)}>Sem {s.number}</option>
                                    ))}
                                  </select>
                                </td>
                                <td className="px-1.5 py-1.5">
                                  <select value={r.gender} onChange={(e) => updateStagedCell(r.rowNumber, 'gender', e.target.value)} className="rounded border border-slate-200 bg-white px-1.5 py-1">
                                    <option value="Male">Male</option>
                                    <option value="Female">Female</option>
                                    <option value="Other">Other</option>
                                  </select>
                                </td>
                                <td className="px-2.5 py-1.5">
                                  {status?.valid ? <Badge tone="green">Ready</Badge> : <Badge tone="red">{status?.error}</Badge>}
                                </td>
                                <td className="px-2.5 py-1.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setStuBulkPreview((prev) =>
                                        prev ? { ...prev, rows: prev.rows.filter((x) => x.rowNumber !== r.rowNumber) } : null
                                      )
                                    }
                                    className="text-rose-600 hover:underline font-semibold"
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </TableWrap>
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
            );
          })()}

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
                const email = newFacEmail.trim().toLowerCase();
                if (state.users.some((u) => u.email.toLowerCase() === email)) {
                  setToast(`An account with email ${email} already exists.`);
                  return;
                }
                const selectedDept = state.departments.find((d) => d.id === newFacDeptId) ?? state.departments[0];
                const deptCode = selectedDept?.code ?? 'GEN';
                const facId = uid('fac');
                const code = `FAC-${deptCode}-${String(state.faculty.length + 1).padStart(2, '0')}`;
                const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
                updateState((prev) => ({
                  ...prev,
                  faculty: [
                    ...prev.faculty,
                    {
                      id: facId,
                      facultyCode: code,
                      name: newFacName.trim(),
                      institutionalEmail: email,
                      mobile: '+91 99100 00000',
                      departmentId: selectedDept?.id ?? 'dept-cse',
                      designation: newFacDesig,
                      status: 'Active',
                    },
                  ],
                  users: [
                    ...prev.users,
                    {
                      id: uid('usr'),
                      email,
                      password: DEFAULT_INITIAL_PASSWORD,
                      mustResetPassword: true,
                      name: newFacName.trim(),
                      role: 'faculty',
                      refId: facId,
                      active: true,
                      permissions: ['faculty.self.view', 'attendance.mark', 'attendance.correction.request', 'documents.review'],
                    },
                  ],
                  auditLogs: [
                    {
                      id: uid('aud'),
                      actor: currentUser?.name ?? 'Admin',
                      role: 'admin',
                      action: 'CREATE_FACULTY_WITH_LOGIN',
                      module: 'Faculty Management',
                      details: `Added ${newFacName.trim()} (${code}, ${selectedDept?.name ?? deptCode}) with initial password`,
                      timestamp: ts,
                    },
                    ...prev.auditLogs,
                  ],
                }));
                setNewFacName('');
                setNewFacEmail('');
                setToast(`Added faculty ${code} (${selectedDept?.name ?? deptCode}) & created login (${email} / Initial password: ${DEFAULT_INITIAL_PASSWORD}).`);
              }}
              className="grid grid-cols-1 sm:grid-cols-5 gap-3"
            >
              <input value={newFacName} onChange={(e) => setNewFacName(e.target.value)} placeholder="Faculty Name" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <input type="email" value={newFacEmail} onChange={(e) => setNewFacEmail(e.target.value)} placeholder="Institutional Email" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <input value={newFacDesig} onChange={(e) => setNewFacDesig(e.target.value)} placeholder="Designation" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <select
                value={newFacDeptId}
                onChange={(e) => setNewFacDeptId(e.target.value)}
                aria-label="Department"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {state.departments
                  .filter((d) => d.status === 'Active')
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
              </select>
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
          <SectionHeader
            title="Academic Configuration, Curriculum & Semesters 5–8"
            description="Configurable semester rules: Semesters 1–4 Regular Core, Semesters 5–7 Core + Elective Groups, Semester 8 Major Project + Internship."
          />

          <Card
            title="Semester Curriculum Structure (Sem 1–4 Regular · Sem 5–7 Electives · Sem 8 Project + Internship)"
            subtitle={(state.curriculumStructures ?? [])[0]?.name ?? 'B.Tech CSE Curriculum'}
            topAccent="blue"
          >
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Semester</th>
                  <th className="px-4 py-2.5">Structure Type</th>
                  <th className="px-4 py-2.5">Components Enabled</th>
                  <th className="px-4 py-2.5">Elective Limits</th>
                  <th className="px-4 py-2.5">Selection Window / Change Deadline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {(state.curriculumSemesters ?? [])
                  .slice()
                  .sort((a, b) => a.semesterNumber - b.semesterNumber)
                  .map((cs) => (
                    <tr key={cs.id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">Semester {cs.semesterNumber}</td>
                      <td className="px-4 py-2.5">
                        <select
                          value={cs.structureType}
                          onChange={(e) => {
                            const nextType = e.target.value as 'REGULAR' | 'ELECTIVE' | 'FINAL_YEAR';
                            updateCurriculumSemester(cs.id, {
                              structureType: nextType,
                              hasCoreSubjects: nextType !== 'FINAL_YEAR',
                              hasElectives: nextType === 'ELECTIVE',
                              hasMajorProject: nextType === 'FINAL_YEAR',
                              hasInternship: nextType === 'FINAL_YEAR',
                              minElectives: nextType === 'ELECTIVE' ? Math.max(1, cs.minElectives || 1) : 0,
                              maxElectives: nextType === 'ELECTIVE' ? Math.max(1, cs.maxElectives || 2) : 0,
                            });
                            setToast(`Semester ${cs.semesterNumber} structure updated to ${nextType}.`);
                          }}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          <option value="REGULAR">Regular (Core Only)</option>
                          <option value="ELECTIVE">Elective Semester (5–7)</option>
                          <option value="FINAL_YEAR">Final Year (Project + Internship)</option>
                        </select>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {cs.hasCoreSubjects && <Badge tone="slate">Core Subjects</Badge>}
                          {cs.hasElectives && <Badge tone="purple">Elective Groups</Badge>}
                          {cs.hasMajorProject && <Badge tone="blue">Major Project</Badge>}
                          {cs.hasInternship && <Badge tone="green">Internship</Badge>}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        {cs.hasElectives ? `${cs.minElectives} – ${cs.maxElectives} electives` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {cs.hasElectives
                          ? `${cs.selectionStartDate ?? 'Open'} → ${cs.selectionEndDate ?? 'Open'} (Change: ${cs.changeDeadlineDate ?? 'TBA'})`
                          : cs.notes ?? '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </TableWrap>
          </Card>

          <Card title="Add Subject or Elective" subtitle="Electives are restricted to semesters configured for Elective structure (Semesters 5–7)." topAccent="blue">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newSubCode.trim() || !newSubName.trim()) return;
                const curSem = (state.curriculumSemesters ?? []).find((cs) => cs.semesterId === newSubSemId);
                if (newSubElective && curSem && !curSem.hasElectives) {
                  setToast(`Semester ${curSem.semesterNumber} is configured as ${curSem.structureType}. Electives are only permitted in Semesters 5–7.`);
                  return;
                }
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
                      semesterId: newSubSemId,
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
              <input value={newSubCode} onChange={(e) => setNewSubCode(e.target.value)} placeholder="Code (e.g. CS507E)" className="rounded-lg border border-slate-300 px-3 py-2 text-xs w-36" />
              <input value={newSubName} onChange={(e) => setNewSubName(e.target.value)} placeholder="Subject Name" className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <select value={newSubSemId} onChange={(e) => setNewSubSemId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                {state.semesters.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={newSubElective} onChange={(e) => setNewSubElective(e.target.checked)} /> Elective</label>
              <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">Add Subject</button>
            </form>
          </Card>

          <Card
            title="Elective Groups, Options & Selection Confirmation (Semesters 5–7)"
            subtitle="Configure groups, capacities, and faculty allocations; confirm student selections to generate enrolments."
            topAccent="amber"
            action={
              <button
                type="button"
                onClick={() => setToast(confirmElectiveSelections().message)}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Confirm All Pending Selections
              </button>
            }
          >
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newGrpName.trim()) return;
                  const res = createElectiveGroup({
                    curriculumSemesterId: newGrpCurSemId,
                    name: newGrpName,
                    minSelections: Number(newGrpMin) || 1,
                    maxSelections: Number(newGrpMax) || 1,
                  });
                  setToast(res.message);
                  if (res.ok) setNewGrpName('');
                }}
                className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs"
              >
                <select value={newGrpCurSemId} onChange={(e) => setNewGrpCurSemId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {(state.curriculumSemesters ?? [])
                    .filter((cs) => cs.hasElectives)
                    .map((cs) => (
                      <option key={cs.id} value={cs.id}>Semester {cs.semesterNumber}</option>
                    ))}
                </select>
                <input value={newGrpName} onChange={(e) => setNewGrpName(e.target.value)} placeholder="Group Name (e.g. Elective Group 3)" className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2" />
                <div className="flex items-center gap-1.5">
                  <input type="number" min={1} max={4} value={newGrpMin} onChange={(e) => setNewGrpMin(Number(e.target.value))} className="w-14 rounded-lg border border-slate-300 px-2 py-2" title="Min selections" />
                  <span>–</span>
                  <input type="number" min={1} max={4} value={newGrpMax} onChange={(e) => setNewGrpMax(Number(e.target.value))} className="w-14 rounded-lg border border-slate-300 px-2 py-2" title="Max selections" />
                </div>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC]">Add Group</button>
              </form>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = addElectiveOption({
                    electiveGroupId: newOptGroupId,
                    subjectId: newOptSubId,
                    facultyId: newOptFacId,
                    maxCapacity: Number(newOptCap) || 40,
                  });
                  setToast(res.message);
                }}
                className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs"
              >
                <select value={newOptGroupId} onChange={(e) => setNewOptGroupId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {(state.electiveGroups ?? []).map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
                <select value={newOptSubId} onChange={(e) => setNewOptSubId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {state.subjects.filter((s) => s.isElective).map((s) => (
                    <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
                  ))}
                </select>
                <select value={newOptFacId} onChange={(e) => setNewOptFacId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {state.faculty.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
                <input type="number" min={1} value={newOptCap} onChange={(e) => setNewOptCap(Number(e.target.value))} placeholder="Capacity" className="rounded-lg border border-slate-300 px-3 py-2" />
                <button type="submit" className="rounded-lg border border-[#0061F2] bg-blue-50 px-3 py-2 font-semibold text-[#0052CC] hover:bg-blue-100">Map Option</button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {(state.electiveGroups ?? []).map((grp) => {
                  const opts = (state.electiveOptions ?? []).filter((o) => o.electiveGroupId === grp.id);
                  const sels = (state.studentElectiveSelections ?? []).filter((s) => s.electiveGroupId === grp.id && s.status !== 'Changed');
                  const sem = state.semesters.find((s) => s.id === grp.semesterId);
                  return (
                    <div key={grp.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-bold text-slate-900">{grp.name}</p>
                          <p className="text-[11px] text-slate-500">{sem?.label} · Limit: {grp.minSelections}–{grp.maxSelections} · {sels.length} selection(s)</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setToast(confirmElectiveSelections(grp.id).message)}
                          className="rounded bg-[#0061F2] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Confirm Group
                        </button>
                      </div>
                      <div className="space-y-1">
                        {opts.map((opt) => {
                          const sub = state.subjects.find((s) => s.id === opt.subjectId);
                          const fac = state.faculty.find((f) => f.id === opt.facultyId);
                          const count = sels.filter((s) => s.electiveOptionId === opt.id).length;
                          return (
                            <div key={opt.id} className="flex items-center justify-between rounded bg-white border border-slate-200 px-2.5 py-1.5">
                              <span className="truncate">
                                <strong className="font-mono">{sub?.code}</strong> {sub?.name} {fac ? `(${fac.name})` : ''}
                              </span>
                              <Badge tone={opt.maxCapacity && count >= opt.maxCapacity ? 'red' : 'blue'}>
                                {count}{opt.maxCapacity ? `/${opt.maxCapacity}` : ''}
                              </Badge>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {(state.electiveChangeRequests ?? []).filter((r) => r.status === 'Pending').length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-bold text-slate-800">Pending Elective Change Requests</p>
                  {(state.electiveChangeRequests ?? [])
                    .filter((r) => r.status === 'Pending')
                    .map((r) => {
                      const stu = state.students.find((s) => s.id === r.studentId);
                      const cur = state.subjects.find((s) => s.id === r.currentSubjectId);
                      const req = state.subjects.find((s) => s.id === r.requestedSubjectId);
                      return (
                        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs">
                          <span>
                            <strong>{stu?.rollNumber} ({stu?.name})</strong>: {cur?.code} → <strong>{req?.code}</strong> ({r.reason})
                          </span>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => setToast(reviewElectiveChangeRequest(r.id, true).message)} className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white">Approve</button>
                            <button type="button" onClick={() => setToast(reviewElectiveChangeRequest(r.id, false).message)} className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white">Reject</button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </Card>

          <Card title="Semester 8 — Major Project & Internship Administration" subtitle="Assign project supervisors and verify internship placements & coordinators." topAccent="cyan">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2">
                <p className="font-bold text-slate-900">Major Projects ({(state.majorProjects ?? []).length})</p>
                {(state.majorProjects ?? []).length === 0 ? (
                  <EmptyState title="No Semester 8 projects yet" description="Student proposals submitted in Semester 8 appear here." />
                ) : (
                  (state.majorProjects ?? []).map((proj) => {
                    const stu = state.students.find((s) => s.id === proj.studentId);
                    const activeSup = (state.projectSupervisors ?? []).find((ps) => ps.majorProjectId === proj.id && ps.isActive);
                    const supFac = state.faculty.find((f) => f.id === activeSup?.facultyId);
                    const chosenFac = projSupMap[proj.id] ?? activeSup?.facultyId ?? state.faculty[0]?.id ?? '';
                    return (
                      <div key={proj.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{proj.title}</span>
                          <Badge>{proj.status}</Badge>
                        </div>
                        <p className="text-slate-600">Student: {stu?.rollNumber} — {stu?.name} · Supervisor: <strong>{supFac?.name ?? 'Unassigned'}</strong></p>
                        <div className="flex gap-2">
                          <select value={chosenFac} onChange={(e) => setProjSupMap((p) => ({ ...p, [proj.id]: e.target.value }))} className="flex-1 rounded border border-slate-300 bg-white px-2 py-1">
                            {state.faculty.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                          </select>
                          <button type="button" onClick={() => setToast(assignProjectSupervisor(proj.id, chosenFac).message)} className="rounded bg-[#0061F2] px-3 py-1 font-semibold text-white">Assign Supervisor</button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="space-y-2">
                <p className="font-bold text-slate-900">Internships ({(state.internshipRecords ?? []).length})</p>
                {(state.internshipRecords ?? []).length === 0 ? (
                  <EmptyState title="No Semester 8 internships yet" description="Submitted student internships appear here for verification." />
                ) : (
                  (state.internshipRecords ?? []).map((rec) => {
                    const stu = state.students.find((s) => s.id === rec.studentId);
                    const activeSup = (state.internshipSupervisors ?? []).find((isup) => isup.internshipRecordId === rec.id && isup.isActive);
                    const supFac = state.faculty.find((f) => f.id === activeSup?.facultyId);
                    const chosenFac = internSupMap[rec.id] ?? activeSup?.facultyId ?? state.faculty[0]?.id ?? '';
                    return (
                      <div key={rec.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{rec.organizationName} — {rec.roleTitle}</span>
                          <Badge tone={rec.status === 'Approved' || rec.status === 'Evaluated' ? 'green' : 'amber'}>{rec.status}</Badge>
                        </div>
                        <p className="text-slate-600">{stu?.rollNumber} ({stu?.name}) · {rec.durationWeeks} wks · Coordinator: <strong>{supFac?.name ?? 'Unassigned'}</strong></p>
                        <div className="flex gap-2">
                          <select value={chosenFac} onChange={(e) => setInternSupMap((p) => ({ ...p, [rec.id]: e.target.value }))} className="flex-1 rounded border border-slate-300 bg-white px-2 py-1">
                            {state.faculty.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                          </select>
                          <button type="button" onClick={() => setToast(verifyInternshipRecord(rec.id, true, chosenFac).message)} className="rounded bg-emerald-600 px-3 py-1 font-semibold text-white">Verify &amp; Assign</button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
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

      {/* CLASS TIMETABLES */}
      {tab === 'timetables' && (() => {
        const versions = state.classTimetableVersions ?? [];
        const allEntries = state.classTimetableEntries ?? [];
        const periods = state.timetablePeriods ?? [];
        const classPeriods = periods.filter((p) => p.periodType === 'CLASS');
        const activeVer = versions.find((v) => v.id === ttVersionId) ?? versions[0];
        const verEntries = activeVer ? allEntries.filter((e) => e.versionId === activeVer.id) : [];
        const otherPublishedIds = new Set(versions.filter((v) => v.id !== activeVer?.id && v.status === 'Published').map((v) => v.id));
        const otherPublishedEntries = allEntries.filter((e) => otherPublishedIds.has(e.versionId));
        const verEntryIdSet = new Set(verEntries.map((e) => e.id));
        const activeConflicts = detectClassTimetableConflicts([...verEntries, ...otherPublishedEntries]).filter(
          (c) => verEntryIdSet.has(c.entryAId) || (c.entryBId ? verEntryIdSet.has(c.entryBId) : false)
        );
        const days: ClassTimetableEntry['dayOfWeek'][] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

        const handleCreateVersion = (method: 'MANUAL' | 'AUTO_GENERATED') => {
          const batch = state.batches.find((b) => b.id === ttBatchId) ?? state.batches[0];
          const branch = state.branches.find((b) => b.id === batch?.branchId) ?? state.branches[0];
          const ay = state.academicYears.find((a) => a.isCurrent) ?? state.academicYears[0];
          if (!batch || !branch || !ay) {
            setToast('Configure Academic Year, Branch, and Batch first.');
            return;
          }
          const nextNum =
            versions.filter((v) => v.batchId === batch.id).reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;
          const newVerId = uid('ctv');
          const generatedEntries: ClassTimetableEntry[] = [];

          if (method === 'AUTO_GENERATED') {
            const allocs = state.facultyAllocations.filter((a) => a.batchId === batch.id && a.status === 'Active');
            const publishedOtherBatchIds = new Set(versions.filter((v) => v.status === 'Published' && v.batchId !== batch.id).map((v) => v.id));
            const pool = allEntries.filter((e) => publishedOtherBatchIds.has(e.versionId));
            const roomChoices = ['A-204', 'A-205', ...state.examRooms.filter((r) => r.status === 'Available').map((r) => r.roomNumber)];
            let slotIdx = 0;

            allocs.forEach((alloc) => {
              const sub = state.subjects.find((s) => s.id === alloc.subjectId);
              const isLab = sub?.name.toLowerCase().includes('lab') || sub?.code.toLowerCase().includes('l');
              let placed = false;
              for (let attempt = 0; attempt < days.length * classPeriods.length && !placed; attempt++) {
                const day = days[(slotIdx + attempt) % days.length];
                const pStartIdx = Math.floor((slotIdx + attempt) / days.length) % classPeriods.length;
                const pStart = classPeriods[pStartIdx];
                if (!pStart) continue;
                const candidatePeriods = isLab
                  ? classPeriods[pStartIdx + 1]?.periodNumber === pStart.periodNumber + 1
                    ? [pStart.periodNumber, classPeriods[pStartIdx + 1].periodNumber]
                    : []
                  : [pStart.periodNumber];
                if (candidatePeriods.length === 0) continue;
                const firstP = periods.find((p) => p.periodNumber === candidatePeriods[0]);
                const lastP = periods.find((p) => p.periodNumber === candidatePeriods[candidatePeriods.length - 1]);
                const room = isLab ? 'CSE-Lab-1' : roomChoices[attempt % roomChoices.length] ?? 'A-204';
                const candidate: ClassTimetableEntry = {
                  id: uid('cte'),
                  versionId: newVerId,
                  subjectId: alloc.subjectId,
                  facultyId: alloc.facultyId,
                  batchId: batch.id,
                  roomLabel: room,
                  dayOfWeek: day,
                  classType: isLab ? 'LAB' : 'THEORY',
                  periodNumbers: candidatePeriods,
                  startTime: firstP?.startTime ?? '09:00',
                  endTime: lastP?.endTime ?? '10:00',
                };
                if (detectClassTimetableConflicts([...pool, ...generatedEntries, candidate]).length === 0) {
                  generatedEntries.push(candidate);
                  slotIdx++;
                  placed = true;
                }
              }
            });
          }

          updateState((prev) => ({
            ...prev,
            classTimetableVersions: [
              {
                id: newVerId,
                academicYearId: ay.id,
                courseId: branch.courseId,
                branchId: branch.id,
                semesterId: batch.semesterId,
                batchId: batch.id,
                versionNumber: nextNum,
                creationMethod: method,
                status: 'Draft',
                effectiveFrom: '2026-07-01',
                effectiveTo: '2026-12-20',
                createdBy: currentUser?.name ?? 'Admin',
              },
              ...(prev.classTimetableVersions ?? []),
            ],
            classTimetableEntries: [...(prev.classTimetableEntries ?? []), ...generatedEntries],
            auditLogs: [
              {
                id: uid('aud'),
                actor: currentUser?.name ?? 'Admin',
                role: 'Admin',
                action: method === 'AUTO_GENERATED' ? 'AUTO_GENERATE_TIMETABLE_DRAFT' : 'CREATE_TIMETABLE_DRAFT',
                module: 'Timetables',
                details: `Created ${method} v${nextNum} draft for ${batch.name} with ${generatedEntries.length} slots`,
                timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
              },
              ...prev.auditLogs,
            ],
          }));
          setTtVersionId(newVerId);
          setToast(
            method === 'AUTO_GENERATED'
              ? `Auto-generated Draft v${nextNum} (${generatedEntries.length} conflict-free classes). Review before publishing.`
              : `Created Manual Draft v${nextNum} for ${batch.name}.`
          );
        };

        const handleVersionTransition = (nextStatus: 'Under Review' | 'Approved' | 'Published') => {
          if (!activeVer) return;
          if (nextStatus === 'Published' && activeConflicts.length > 0) {
            setToast(`Cannot publish: ${activeConflicts.length} timetable conflict(s) must be resolved first.`);
            return;
          }
          const batchName = state.batches.find((b) => b.id === activeVer.batchId)?.name ?? activeVer.batchId;
          updateState((prev) => ({
            ...prev,
            classTimetableVersions: (prev.classTimetableVersions ?? []).map((v) =>
              v.id === activeVer.id
                ? {
                    ...v,
                    status: nextStatus,
                    approvedBy: nextStatus === 'Approved' || nextStatus === 'Published' ? currentUser?.name ?? 'Admin' : v.approvedBy,
                    publishedAt: nextStatus === 'Published' ? new Date().toISOString() : v.publishedAt,
                  }
                : nextStatus === 'Published' && v.batchId === activeVer.batchId && v.status === 'Published'
                  ? { ...v, status: 'Approved' }
                  : v
            ),
            notifications:
              nextStatus === 'Published'
                ? [
                    {
                      id: uid('not'),
                      title: `Class Timetable Published — ${batchName}`,
                      message: `Version v${activeVer.versionNumber} for ${batchName} is now live on Student and Faculty dashboards.`,
                      type: 'General',
                      targetRoles: ['student', 'faculty'],
                      createdBy: currentUser?.name ?? 'Admin',
                      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                      readBy: [],
                    },
                    ...prev.notifications,
                  ]
                : prev.notifications,
            auditLogs: [
              {
                id: uid('aud'),
                actor: currentUser?.name ?? 'Admin',
                role: 'Admin',
                action: `TIMETABLE_${nextStatus.toUpperCase().replace(/\s+/g, '_')}`,
                module: 'Timetables',
                details: `${batchName} v${activeVer.versionNumber} -> ${nextStatus}`,
                timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
              },
              ...prev.auditLogs,
            ],
          }));
          setToast(`Timetable v${activeVer.versionNumber} marked as ${nextStatus}.`);
        };

        const handleAddManualSlot = (e: React.FormEvent) => {
          e.preventDefault();
          if (!activeVer) return;
          if (activeVer.status === 'Published') {
            setToast('Published timetables are locked. Create a new Draft version to make structural edits.');
            return;
          }
          const sortedPeriods = [...ttPeriods].sort((a, b) => a - b);
          if (sortedPeriods.length === 0) {
            setToast('Select at least one class period.');
            return;
          }
          const firstP = periods.find((p) => p.periodNumber === sortedPeriods[0]);
          const lastP = periods.find((p) => p.periodNumber === sortedPeriods[sortedPeriods.length - 1]);
          const candidate: ClassTimetableEntry = {
            id: uid('cte'),
            versionId: activeVer.id,
            subjectId: ttSubId,
            facultyId: ttFacId,
            batchId: activeVer.batchId,
            roomLabel: ttRoom.trim() || 'A-204',
            dayOfWeek: ttDay,
            classType: ttClassType,
            periodNumbers: sortedPeriods,
            startTime: firstP?.startTime ?? '09:00',
            endTime: lastP?.endTime ?? '10:00',
          };
          const conflicts = detectClassTimetableConflicts([...verEntries, ...otherPublishedEntries, candidate]);
          if (conflicts.length > 0) {
            setToast(conflicts[0].description);
            return;
          }
          updateState((prev) => ({
            ...prev,
            classTimetableEntries: [...(prev.classTimetableEntries ?? []), candidate],
          }));
          setToast(`Added ${ttClassType} class on ${ttDay} (P${sortedPeriods.join(', P')}).`);
        };

        const handleReviewChangeRequest = (reqId: string, decision: 'Approved' | 'Rejected') => {
          const req = (state.timetableChangeRequests ?? []).find((r) => r.id === reqId);
          if (!req) return;
          const entry = allEntries.find((e) => e.id === req.entryId);
          if (decision === 'Approved' && entry) {
            const firstP = periods.find((p) => p.periodNumber === req.proposedPeriods[0]);
            const lastP = periods.find((p) => p.periodNumber === req.proposedPeriods[req.proposedPeriods.length - 1]);
            const updatedEntry: ClassTimetableEntry = {
              ...entry,
              dayOfWeek: req.proposedDay,
              periodNumbers: req.proposedPeriods,
              roomLabel: req.proposedRoom,
              startTime: firstP?.startTime ?? entry.startTime,
              endTime: lastP?.endTime ?? entry.endTime,
            };
            const otherEntries = allEntries.filter((e) => e.id !== entry.id);
            const conflicts = detectClassTimetableConflicts([...otherEntries, updatedEntry]);
            if (conflicts.length > 0) {
              setToast(`Cannot approve request: ${conflicts[0].description}`);
              return;
            }
            updateState((prev) => ({
              ...prev,
              classTimetableEntries: (prev.classTimetableEntries ?? []).map((e) => (e.id === entry.id ? updatedEntry : e)),
              timetableChangeRequests: (prev.timetableChangeRequests ?? []).map((r) =>
                r.id === reqId ? { ...r, status: 'Approved', reviewedBy: currentUser?.name ?? 'Admin' } : r
              ),
              notifications: [
                {
                  id: uid('not'),
                  title: 'Timetable Slot Updated',
                  message: `Class moved to ${req.proposedDay} P${req.proposedPeriods.join(',')} (${req.proposedRoom}) after Admin approval.`,
                  type: 'General',
                  targetRoles: ['student', 'faculty'],
                  createdBy: currentUser?.name ?? 'Admin',
                  createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                  readBy: [],
                },
                ...prev.notifications,
              ],
            }));
            setToast('Change request approved and timetable updated.');
            return;
          }
          updateState((prev) => ({
            ...prev,
            timetableChangeRequests: (prev.timetableChangeRequests ?? []).map((r) =>
              r.id === reqId ? { ...r, status: 'Rejected', reviewedBy: currentUser?.name ?? 'Admin' } : r
            ),
          }));
          setToast('Timetable change request rejected.');
        };

        return (
          <div className="space-y-6">
            <Card className="p-5">
              <SectionHeader
                title="Class Timetable Creation & Approval Studio"
                description="Create manual weekly grids or auto-generated drafts, verify zero clashes, and publish to Faculty & Student dashboards."
              />
              <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">Active Version</label>
                    <select
                      value={activeVer?.id ?? ''}
                      onChange={(e) => setTtVersionId(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
                    >
                      {versions.map((v) => {
                        const bName = state.batches.find((b) => b.id === v.batchId)?.name ?? v.batchId;
                        return (
                          <option key={v.id} value={v.id}>
                            {bName} — v{v.versionNumber} ({v.creationMethod}) [{v.status}]
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  {activeVer && (
                    <div className="flex items-center gap-2 pt-4">
                      <Badge tone={activeVer.status === 'Published' ? 'green' : activeVer.status === 'Approved' ? 'blue' : activeVer.status === 'Under Review' ? 'amber' : 'slate'}>
                        {activeVer.status}
                      </Badge>
                      {activeVer.status === 'Draft' && (
                        <button type="button" onClick={() => handleVersionTransition('Under Review')} className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">
                          Submit for Review
                        </button>
                      )}
                      {activeVer.status === 'Under Review' && (
                        <button type="button" onClick={() => handleVersionTransition('Approved')} className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]">
                          Approve Schedule
                        </button>
                      )}
                      {(activeVer.status === 'Approved' || activeVer.status === 'Draft') && (
                        <button type="button" onClick={() => handleVersionTransition('Published')} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                          Publish Timetable
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select value={ttBatchId} onChange={(e) => setTtBatchId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
                    {state.batches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => handleCreateVersion('MANUAL')} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    + Manual Draft
                  </button>
                  <button type="button" onClick={() => handleCreateVersion('AUTO_GENERATED')} className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]">
                    Auto-Generate Draft
                  </button>
                </div>
              </div>

              <div className={`mt-4 rounded-xl border p-3 text-xs ${activeConflicts.length > 0 ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                {activeConflicts.length === 0 ? (
                  <p className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-4 w-4" /> Zero faculty, room, batch, or consecutive-lab conflicts in this timetable version.
                  </p>
                ) : (
                  <div className="space-y-1">
                    <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" /> {activeConflicts.length} Hard Conflict(s) Detected:</p>
                    {activeConflicts.map((c, i) => (
                      <p key={i}>• [{c.type}] {c.description}</p>
                    ))}
                  </div>
                )}
              </div>

              {activeVer && (
                <form onSubmit={handleAddManualSlot} className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-6 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Day</label>
                    <select value={ttDay} onChange={(e) => setTtDay(e.target.value as ClassTimetableEntry['dayOfWeek'])} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {days.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Subject</label>
                    <select value={ttSubId} onChange={(e) => setTtSubId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Faculty</label>
                    <select value={ttFacId} onChange={(e) => setTtFacId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {state.faculty.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Room / Lab</label>
                    <input value={ttRoom} onChange={(e) => setTtRoom(e.target.value)} placeholder="A-204 / CSE-Lab-1" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Class Type</label>
                    <select value={ttClassType} onChange={(e) => setTtClassType(e.target.value as ClassTimetableEntry['classType'])} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="THEORY">Theory</option>
                      <option value="LAB">Lab (Consecutive)</option>
                      <option value="PRACTICAL">Practical (Consecutive)</option>
                      <option value="TUTORIAL">Tutorial</option>
                    </select>
                  </div>
                  <div className="flex flex-col justify-end">
                    <button type="submit" disabled={activeVer.status === 'Published'} className="w-full rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                      + Add Slot
                    </button>
                  </div>
                  <div className="sm:col-span-6 flex flex-wrap items-center gap-2 pt-1">
                    <span className="font-semibold text-slate-600">Select Period(s):</span>
                    {classPeriods.map((p) => {
                      const active = ttPeriods.includes(p.periodNumber);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            setTtPeriods((prev) =>
                              prev.includes(p.periodNumber) ? prev.filter((x) => x !== p.periodNumber) : [...prev, p.periodNumber]
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                            active ? 'border-[#0061F2] bg-[#0061F2] text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {p.name} ({p.startTime}–{p.endTime})
                        </button>
                      );
                    })}
                  </div>
                </form>
              )}

              <div className="mt-5">
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Day</th>
                      <th className="px-4 py-2.5">Periods & Time</th>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5">Faculty</th>
                      <th className="px-4 py-2.5">Room / Lab</th>
                      <th className="px-4 py-2.5">Type</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {verEntries.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No timetable slots configured for this version yet.</td></tr>
                    ) : (
                      days.flatMap((day) =>
                        verEntries
                          .filter((e) => e.dayOfWeek === day)
                          .sort((a, b) => (a.periodNumbers[0] ?? 0) - (b.periodNumbers[0] ?? 0))
                          .map((entry) => {
                            const sub = state.subjects.find((s) => s.id === entry.subjectId);
                            const fac = state.faculty.find((f) => f.id === entry.facultyId);
                            return (
                              <tr key={entry.id}>
                                <td className="px-4 py-2.5 font-semibold text-slate-800">{entry.dayOfWeek}</td>
                                <td className="px-4 py-2.5 font-mono">P{entry.periodNumbers.join('+P')} · {entry.startTime}–{entry.endTime}</td>
                                <td className="px-4 py-2.5 font-medium">{sub?.code} — {sub?.name}</td>
                                <td className="px-4 py-2.5">{fac?.name}</td>
                                <td className="px-4 py-2.5 font-mono">{entry.roomLabel}</td>
                                <td className="px-4 py-2.5"><Badge tone={entry.classType === 'LAB' || entry.classType === 'PRACTICAL' ? 'amber' : 'blue'}>{entry.classType}</Badge></td>
                                <td className="px-4 py-2.5 text-right">
                                  {activeVer?.status !== 'Published' ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateState((prev) => ({
                                          ...prev,
                                          classTimetableEntries: (prev.classTimetableEntries ?? []).filter((x) => x.id !== entry.id),
                                        }))
                                      }
                                      className="rounded border border-rose-200 px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                                    >
                                      Remove
                                    </button>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">Locked</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                      )
                    )}
                  </tbody>
                </TableWrap>
              </div>
            </Card>

            <Card className="p-5">
              <SectionHeader
                title="Faculty Timetable Change Requests"
                description="Faculty may propose slot or room swaps; only Admin approval updates the live published timetable."
              />
              {(state.timetableChangeRequests ?? []).length === 0 ? (
                <div className="mt-4">
                  <EmptyState title="No timetable change requests" description="Requests submitted by faculty from their Teaching Schedule will appear here for Admin review." />
                </div>
              ) : (
                <div className="mt-4">
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2">Faculty</th>
                        <th className="px-4 py-2">Proposed Slot & Room</th>
                        <th className="px-4 py-2">Reason</th>
                        <th className="px-4 py-2">Status</th>
                        <th className="px-4 py-2 text-right">Decision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {(state.timetableChangeRequests ?? []).map((r) => {
                        const fac = state.faculty.find((f) => f.id === r.requestedBy);
                        return (
                          <tr key={r.id}>
                            <td className="px-4 py-2 font-medium">{fac?.name ?? r.requestedBy}</td>
                            <td className="px-4 py-2 font-mono">{r.proposedDay} · P{r.proposedPeriods.join(',')} · {r.proposedRoom}</td>
                            <td className="px-4 py-2 text-slate-600">{r.reason}</td>
                            <td className="px-4 py-2"><Badge tone={r.status === 'Approved' ? 'green' : r.status === 'Rejected' ? 'red' : 'amber'}>{r.status}</Badge></td>
                            <td className="px-4 py-2 text-right space-x-2">
                              {r.status === 'Pending' && (
                                <>
                                  <button type="button" onClick={() => handleReviewChangeRequest(r.id, 'Approved')} className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700">Approve</button>
                                  <button type="button" onClick={() => handleReviewChangeRequest(r.id, 'Rejected')} className="rounded border border-rose-300 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50">Reject</button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableWrap>
                </div>
              )}
            </Card>
          </div>
        );
      })()}

      {/* ASSIGNMENT OVERSIGHT */}
      {tab === 'assignments' && (() => {
        const asgns = state.assignments ?? [];
        const recs = state.assignmentRecipients ?? [];
        const evals = state.assignmentEvaluations ?? [];
        const exts = state.assignmentExtensions ?? [];
        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <StatCard tag="Total" label="Assignments Created" value={asgns.length} accent="blue" icon={<FileCheck2 className="h-5 w-5" />} />
              <StatCard tag="Published" label="Active Assignments" value={asgns.filter((a) => a.status === 'Published').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
              <StatCard tag="Submissions" label="Student Submissions" value={recs.filter((r) => r.submissionStatus !== 'Assigned' && r.submissionStatus !== 'Missing').length} accent="cyan" icon={<ClipboardCheck className="h-5 w-5" />} />
              <StatCard tag="Extensions" label="Individual Extensions" value={exts.length} accent="amber" icon={<Calendar className="h-5 w-5" />} />
            </div>
            <SectionHeader
              title="Assignment Activity & Internal Marks Oversight"
              description="Monitor subject-wise assignment publishing, submission rates, individual deadline extensions, and finalized evaluations."
              actions={
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'assignments_oversight_report.csv',
                      ['Title', 'Subject', 'Faculty', 'Due Date', 'Max Marks', 'Assigned', 'Submitted', 'Published Evaluations'],
                      asgns.map((a) => {
                        const sb = state.subjects.find((s) => s.id === a.subjectId);
                        const fc = state.faculty.find((f) => f.id === a.facultyId);
                        const aRecs = recs.filter((r) => r.assignmentId === a.id);
                        const aPub = evals.filter((e) => e.assignmentId === a.id && e.evaluationStatus === 'Published').length;
                        const subCount = aRecs.filter((r) => r.submissionStatus !== 'Assigned' && r.submissionStatus !== 'Missing').length;
                        return [a.title, sb?.code ?? '', fc?.name ?? '', a.dueDate, a.maxMarks, aRecs.length, subCount, aPub];
                      })
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Export Report CSV
                </button>
              }
            />
            <Card title="All Assignments Overview" topAccent="blue">
              {asgns.length === 0 ? (
                <EmptyState title="No assignments created yet" description="Faculty assignments and grading completion appear here." />
              ) : (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Assignment</th>
                      <th className="px-4 py-2.5">Subject & Faculty</th>
                      <th className="px-4 py-2.5">Due Date</th>
                      <th className="px-4 py-2.5 text-right">Submitted / Assigned</th>
                      <th className="px-4 py-2.5 text-right">Published Marks</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {asgns.map((a) => {
                      const sb = state.subjects.find((s) => s.id === a.subjectId);
                      const fc = state.faculty.find((f) => f.id === a.facultyId);
                      const aRecs = recs.filter((r) => r.assignmentId === a.id);
                      const subCount = aRecs.filter((r) => r.submissionStatus !== 'Assigned' && r.submissionStatus !== 'Missing').length;
                      const pubCount = evals.filter((e) => e.assignmentId === a.id && e.evaluationStatus === 'Published').length;
                      return (
                        <tr key={a.id}>
                          <td className="px-4 py-2.5 font-medium">{a.title} ({a.maxMarks} marks)</td>
                          <td className="px-4 py-2.5">{sb?.code} · {fc?.name}</td>
                          <td className="px-4 py-2.5 font-mono">{a.dueDate}</td>
                          <td className="px-4 py-2.5 text-right">{subCount} / {aRecs.length}</td>
                          <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">{pubCount}</td>
                          <td className="px-4 py-2.5"><Badge tone={a.status === 'Published' ? 'green' : 'amber'}>{a.status}</Badge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>
              )}
            </Card>
          </div>
        );
      })()}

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
          <SectionHeader
            title="Attendance Monitoring & Corrections"
            description="Filter by batch or subject, download institutional reports, lock sessions, and review escalated corrections."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <select value={attBatchFilter} onChange={(e) => setAttBatchFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                  <option value="all">All Batches</option>
                  {state.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <select value={attSubFilter} onChange={(e) => setAttSubFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs">
                  <option value="all">All Subjects</option>
                  {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'attendance_shortage_report.csv',
                      ['Roll Number', 'Student', 'Subject', 'Attended', 'Conducted', 'Percentage'],
                      shortageList
                        .filter((r) => (attBatchFilter === 'all' || r.student.batchId === attBatchFilter) && (attSubFilter === 'all' || r.subject?.id === attSubFilter))
                        .map((r) => [r.student.rollNumber, r.student.name, `${r.subject?.code ?? ''} ${r.subject?.name ?? ''}`, r.attended, r.conducted, `${r.pct}%`])
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> Shortage CSV
                </button>
              </div>
            }
          />
          <Card title={`Attendance Shortage List (< ${state.settings.minAttendancePct}%)`} topAccent="coral">
            {shortageList.filter((r) => (attBatchFilter === 'all' || r.student.batchId === attBatchFilter) && (attSubFilter === 'all' || r.subject?.id === attSubFilter)).length === 0 ? (
              <EmptyState title="No shortages detected" description="All active students matching filters meet the configured attendance threshold." />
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
                  {shortageList
                    .filter((r) => (attBatchFilter === 'all' || r.student.batchId === attBatchFilter) && (attSubFilter === 'all' || r.subject?.id === attSubFilter))
                    .map((row, idx) => (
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
            subtitle={`Submitted sessions remain editable by Faculty until manually locked or auto-locked (${autoLockOn ? `Auto-lock ON after ${autoLockHrs}h` : 'Auto-lock OFF'}).`}
            action={
              <button
                type="button"
                onClick={() => {
                  if (!autoLockOn) {
                    setToast('Auto-lock deadline is disabled. Enable it under System Settings → Attendance Policy.');
                    return;
                  }
                  const cutoffMs = (autoLockHrs || 72) * 3600 * 1000;
                  const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
                  let count = 0;
                  updateState((prev) => ({
                    ...prev,
                    attendanceSessions: prev.attendanceSessions.map((x) => {
                      if (x.status !== 'Submitted' || !x.submittedAt) return x;
                      const subMs = Date.parse(x.submittedAt.replace(' ', 'T'));
                      if (!Number.isFinite(subMs) || Date.now() - subMs < cutoffMs) return x;
                      count++;
                      return { ...x, status: 'Locked', lockedAt: ts, lockedBy: currentUser?.name ?? 'Admin (Auto-Lock)', lockReason: `Auto-locked after ${autoLockHrs}h deadline` };
                    }),
                  }));
                  setToast(count > 0 ? `Auto-locked ${count} expired submitted session(s).` : 'No submitted sessions exceeded the auto-lock deadline yet.');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
              >
                Run Auto-Lock Check
              </button>
            }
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
                {state.attendanceSessions
                  .filter((s) => (attBatchFilter === 'all' || s.batchId === attBatchFilter) && (attSubFilter === 'all' || s.subjectId === attSubFilter))
                  .slice(0, 10)
                  .map((sess) => {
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
          <ExamAdminElectiveQueuePanel onToast={setToast} />
          <AdminFeeExtensionsPanel onToast={setToast} />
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

      {/* ADMIN RESULT VERIFICATION & APPROVAL */}
      {tab === 'results' && <AdminResultVerification onToast={setToast} />}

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

          <Card title="PRD §5 Report Downloads" subtitle="Faculty · Course · Branch · Batch · Semester · Class Timetable · Exam Rooms · Seating Allocations" topAccent="amber">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 text-xs">
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'report_faculty_workload.csv',
                    ['Faculty Code', 'Name', 'Department', 'Designation', 'Status', 'Active Allocations', 'Subjects'],
                    state.faculty.map((f) => {
                      const allocs = state.facultyAllocations.filter((a) => a.facultyId === f.id && a.status === 'Active');
                      return [
                        f.facultyCode,
                        f.name,
                        deptName(f.departmentId),
                        f.designation,
                        f.status,
                        allocs.length,
                        Array.from(new Set(allocs.map((a) => subjectLabel(a.subjectId)))).join('; '),
                      ];
                    })
                  );
                  setToast('Faculty workload report downloaded.');
                }}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
              >
                <p className="font-semibold text-slate-800">Faculty Workload</p>
                <p className="mt-1 text-[11px] text-slate-500">{state.faculty.length} faculty · allocations & subjects</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'report_courses.csv',
                    ['Code', 'Name', 'Department', 'Branches', 'Enrolled Students'],
                    state.courses.map((c) => [
                      c.code,
                      c.name,
                      deptName(c.departmentId),
                      state.branches.filter((b) => b.courseId === c.id).length,
                      state.students.filter((s) => s.courseId === c.id).length,
                    ])
                  );
                  setToast('Course report downloaded.');
                }}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
              >
                <p className="font-semibold text-slate-800">Courses</p>
                <p className="mt-1 text-[11px] text-slate-500">{state.courses.length} courses · branch & enrolment counts</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'report_branches.csv',
                    ['Code', 'Name', 'Course', 'Department', 'Enrolled Students'],
                    state.branches.map((b) => [
                      b.code,
                      b.name,
                      courseName(b.courseId),
                      deptName(b.departmentId),
                      state.students.filter((s) => s.branchId === b.id).length,
                    ])
                  );
                  setToast('Branch report downloaded.');
                }}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
              >
                <p className="font-semibold text-slate-800">Branches</p>
                <p className="mt-1 text-[11px] text-slate-500">{state.branches.length} branches · enrolment counts</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'report_batches.csv',
                    ['Batch', 'Branch', 'Semester', 'Academic Year', 'Enrolled Students'],
                    [...state.batches]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((b) => [
                        b.name,
                        branchLabel(b.branchId),
                        semesterLabel(b.semesterId),
                        state.academicYears.find((a) => a.id === b.academicYearId)?.label ?? b.academicYearId,
                        state.students.filter((s) => s.batchId === b.id).length,
                      ])
                  );
                  setToast('Batch report downloaded.');
                }}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
              >
                <p className="font-semibold text-slate-800">Batches</p>
                <p className="mt-1 text-[11px] text-slate-500">{state.batches.length} batches · branch & semester mapping</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'report_semesters.csv',
                    ['Number', 'Label', 'Batches'],
                    [...state.semesters]
                      .sort((a, b) => a.number - b.number)
                      .map((s) => [s.number, s.label, state.batches.filter((b) => b.semesterId === s.id).length])
                  );
                  setToast('Semester report downloaded.');
                }}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
              >
                <p className="font-semibold text-slate-800">Semesters</p>
                <p className="mt-1 text-[11px] text-slate-500">{state.semesters.length} semesters · batch counts</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'report_class_timetable.csv',
                    ['Version Status', 'Batch', 'Semester', 'Day', 'Periods', 'Time', 'Subject', 'Faculty', 'Room', 'Class Type'],
                    state.classTimetableEntries.map((e) => {
                      const version = state.classTimetableVersions.find((v) => v.id === e.versionId);
                      return [
                        version?.status ?? '',
                        batchLabel(e.batchId),
                        version ? semesterLabel(version.semesterId) : '',
                        e.dayOfWeek,
                        e.periodNumbers.join('-'),
                        `${e.startTime} - ${e.endTime}`,
                        subjectLabel(e.subjectId),
                        facultyName(e.facultyId),
                        e.roomLabel,
                        e.classType,
                      ];
                    })
                  );
                  setToast('Class timetable report downloaded.');
                }}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
              >
                <p className="font-semibold text-slate-800">Class Timetable</p>
                <p className="mt-1 text-[11px] text-slate-500">{state.classTimetableEntries.length} scheduled entries</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'report_exam_rooms.csv',
                    ['Room', 'Building', 'Floor', 'Rows', 'Columns', 'Capacity', 'Accessible', 'Status'],
                    state.examRooms.map((r) => [
                      r.roomNumber,
                      r.building,
                      r.floor ?? '',
                      r.rowsCount ?? '',
                      r.columnsCount ?? '',
                      r.capacity,
                      r.accessible ? 'Yes' : 'No',
                      r.status,
                    ])
                  );
                  setToast('Exam room report downloaded.');
                }}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
              >
                <p className="font-semibold text-slate-800">Exam Rooms</p>
                <p className="mt-1 text-[11px] text-slate-500">{state.examRooms.length} rooms · capacity & status</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'report_seating_allocations.csv',
                    ['Exam', 'Date & Shift', 'Room', 'Seat', 'Roll No', 'Student', 'Approved'],
                    state.seatingAllocations.map((a) => [
                      examLabel(a.examId),
                      slotLabel(a.slotId),
                      roomLabel(a.roomId),
                      a.seatNumber,
                      studentRoll(a.studentId),
                      studentName(a.studentId),
                      a.approved ? 'Yes' : 'No',
                    ])
                  );
                  setToast('Seating allocation report downloaded.');
                }}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-[#0061F2] hover:shadow-sm"
              >
                <p className="font-semibold text-slate-800">Seating Allocations</p>
                <p className="mt-1 text-[11px] text-slate-500">{state.seatingAllocations.length} seat assignments</p>
              </button>
            </div>
          </Card>
        </div>
      )}

      {/* USER & ROLE MANAGEMENT */}
      {tab === 'users' && (
        <div className="space-y-6">
          <SectionHeader
            title="User & Role Management"
            description="Manage system accounts, roles, permissions, and active status."
          />
          <Card title="System User Accounts & Granular Permissions" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Permissions</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                    <td className="px-4 py-2.5 font-mono">{u.email}</td>
                    <td className="px-4 py-2.5 uppercase font-semibold text-[#0052CC]">
                      {u.role}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">{u.permissions.slice(0, 3).join(', ')}{u.permissions.length > 3 ? ` +${u.permissions.length - 3}` : ''}</td>
                    <td className="px-4 py-2.5"><Badge tone={u.active ? 'green' : 'red'}>{u.active ? 'Active' : 'Inactive'}</Badge></td>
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
          <PendingPolicyConfigPanel onToast={setToast} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Configurable Policy Rules" topAccent="blue">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const computed = computeAttendancePct(3, 4, rounding);
                  let gradeBands: GradeBand[];
                  try {
                    const parsed = JSON.parse(bandsText) as GradeBand[];
                    if (!Array.isArray(parsed) || parsed.length === 0 || parsed.some((b) => typeof b.minPct !== 'number' || !b.grade)) {
                      throw new Error('shape');
                    }
                    gradeBands = parsed;
                  } catch {
                    setToast('Grade bands must be a JSON array of { minPct, grade, passed } objects.');
                    return;
                  }
                  updateState((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      minAttendancePct: Number(minAtt),
                      condonationThresholdPct: Number(condPct),
                      roundingMethod: rounding,
                      facultyDirectCorrection: directCorr,
                      editWindowHours: Number(editWinHours) || 48,
                      overallCalculationMethod: overallCalc,
                      practicalCountingMode: practicalMode,
                      autoLockEnabled: autoLockOn,
                      autoLockAfterHours: Number(autoLockHrs) || 72,
                      attendanceStatusConfigs: statusConfigs,
                      examFeeAmount: Number(examFeeAmt) || 0,
                      condonationFeeAmount: Number(condFeeAmt) || 0,
                      revaluationFeeAmount: Number(revalFeeAmt) || 0,
                      revaluationWindowDays: Number(revalWindowDays) || 7,
                      revaluationDiffThreshold: Number(revalDiffThreshold) || 5,
                      notificationChannels: channelCfg,
                      gradeBands,
                    },
                  }));
                  void apiRequest('/admin/settings/exams.revaluationDiffThreshold', {
                    method: 'PUT',
                    emailHint: currentUser?.email,
                    body: JSON.stringify({ value: Number(revalDiffThreshold) || 5 }),
                  }).catch(() => {});
                  setToast(`Global policy saved (e.g. 3/4 rounds to ${computed}%, Exam fee ₹${Number(examFeeAmt) || 0}, revaluation fee ₹${Number(revalFeeAmt) || 0}, top band ${gradeBands[0]?.grade ?? '—'}).`);
                }}
                className="space-y-3 text-xs"
              >
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Min Attendance %</label>
                    <input type="number" value={minAtt} onChange={(e) => setMinAtt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Condonation Min %</label>
                    <input type="number" value={condPct} onChange={(e) => setCondPct(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Faculty Correction Window (hrs)</label>
                    <input type="number" min={1} max={720} value={editWinHours} onChange={(e) => setEditWinHours(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Rounding Method</label>
                    <select value={rounding} onChange={(e) => setRounding(e.target.value as InstitutionSettings['roundingMethod'])} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="Round Nearest">Round Nearest</option>
                      <option value="Floor">Floor</option>
                      <option value="Ceil">Ceil</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Overall Calculation</label>
                    <select value={overallCalc} onChange={(e) => setOverallCalc(e.target.value as 'WEIGHTED' | 'SIMPLE_AVERAGE')} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="WEIGHTED">Weighted (Recommended)</option>
                      <option value="SIMPLE_AVERAGE">Simple Subject Average</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Lab / Practical Counting</label>
                    <select value={practicalMode} onChange={(e) => setPracticalMode(e.target.value as 'PERIOD_WISE' | 'SESSION_WISE')} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      <option value="PERIOD_WISE">Period-Wise Weight</option>
                      <option value="SESSION_WISE">1 Count Per Session</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <label className="flex items-center gap-2 text-slate-700 font-medium">
                    <input type="checkbox" checked={autoLockOn} onChange={(e) => setAutoLockOn(e.target.checked)} />
                    Enable Auto-Lock After Deadline
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-600">Deadline (hrs):</span>
                    <input type="number" min={1} max={720} value={autoLockHrs} onChange={(e) => setAutoLockHrs(Number(e.target.value))} className="w-20 rounded border border-slate-300 px-2 py-1" />
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <p className="font-semibold text-slate-700">Attendance Status Counting Policy</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {statusConfigs.map((cfg) => (
                      <label key={cfg.code} className="flex items-center justify-between rounded border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                        <span className="font-medium text-slate-700">{cfg.label}</span>
                        <span className="inline-flex items-center gap-2">
                          <input
                            type="checkbox"
                            disabled={cfg.code === 'Present' || cfg.code === 'Absent'}
                            checked={cfg.countsAsAttended}
                            onChange={(e) =>
                              setStatusConfigs((prev) =>
                                prev.map((x) =>
                                  x.code === cfg.code ? { ...x, countsAsAttended: e.target.checked, weight: e.target.checked ? 1.0 : 0.0 } : x
                                )
                              )
                            }
                          />
                          <span className="text-[11px] text-slate-500">{cfg.countsAsAttended ? `Counts (${cfg.weight})` : '0 credit'}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <p className="font-semibold text-slate-700">Examination Fees &amp; Grade Bands (PRD §8)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Exam Fee (₹)</label>
                      <input type="number" min={0} value={examFeeAmt} onChange={(e) => setExamFeeAmt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Condonation Fee (₹)</label>
                      <input type="number" min={0} value={condFeeAmt} onChange={(e) => setCondFeeAmt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Revaluation Fee (₹)</label>
                      <input type="number" min={0} value={revalFeeAmt} onChange={(e) => setRevalFeeAmt(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Revaluation Window (days)</label>
                      <input type="number" min={1} value={revalWindowDays} onChange={(e) => setRevalWindowDays(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Revaluation Diff Alert Threshold (marks)</label>
                      <input type="number" min={1} value={revalDiffThreshold} onChange={(e) => setRevalDiffThreshold(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Notification Channels (§4/§8 — in-portal delivery)</label>
                    <div className="flex flex-wrap gap-3 pt-1">
                      {(['IN_APP', 'EMAIL', 'SMS', 'PUSH'] as const).map((ch) => (
                        <label key={ch} className="inline-flex items-center gap-1.5 text-slate-600">
                          <input
                            type="checkbox"
                            checked={channelCfg[ch]}
                            onChange={(e) => setChannelCfg({ ...channelCfg, [ch]: e.target.checked })}
                            className="h-3.5 w-3.5"
                          />
                          <span className="font-semibold">{ch}</span>
                          {ch !== 'IN_APP' && <span className="text-[10px] text-slate-400">(no external provider)</span>}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Grade Bands (JSON — minPct / grade / passed)</label>
                    <textarea
                      rows={6}
                      value={bandsText}
                      onChange={(e) => setBandsText(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-[11px]"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-slate-700">
                  <input type="checkbox" checked={directCorr} onChange={(e) => setDirectCorr(e.target.checked)} />
                  Allow Faculty Direct Attendance Correction without Admin approval
                </label>
                <button type="submit" className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC]">
                  Save Institution Settings
                </button>
              </form>
            </Card>

            <Card
              title="Recent Global Audit Log"
              topAccent="cyan"
              action={
                <button
                  type="button"
                  onClick={() => {
                    void apiRequest<typeof backendAuditLogs>('/admin/audit-logs', { emailHint: currentUser?.email })
                      .then((rows) => setBackendAuditLogs(rows.slice(0, 20)))
                      .catch(() => {});
                  }}
                  className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Sync DB Audit Logs
                </button>
              }
            >
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs">
                {backendAuditLogs.map((a) => (
                  <div key={a.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0061F2]">{a.action}</span>
                      <span className="text-[11px] text-slate-400 font-mono">{String(a.timestamp).slice(0, 19).replace('T', ' ')}</span>
                    </div>
                    <p className="text-slate-700">{a.details}</p>
                    {(a.oldValue || a.newValue) && (
                      <p className="text-[11px] font-mono text-amber-700">
                        {a.oldValue ?? '—'} → {a.newValue ?? '—'}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-400">{a.actorName} ({a.module}){a.ipAddress ? ` · IP ${a.ipAddress}` : ''}</p>
                  </div>
                ))}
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
                <div><span className="text-slate-500">Guardian:</span> <strong>{stu.guardianName ?? stu.emergencyContactName}</strong></div>
                <div><span className="text-slate-500">Emergency:</span> <strong>{stu.emergencyContactName} ({stu.emergencyContactRelation}) · {stu.emergencyContactNumber}</strong></div>
                <div><span className="text-slate-500">Certificates / Docs:</span> <strong>{certs.length} certs · {docs.length} docs</strong></div>
              </div>

              <form onSubmit={handleAdminEditStudentDetails} className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
                <p className="font-semibold text-slate-800">Admin Authority: Modify Student Details (Semester, Branch & Profile)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input value={editStuName} onChange={(e) => setEditStuName(e.target.value)} placeholder="Full Name" className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                  <input type="email" value={editStuEmail} onChange={(e) => setEditStuEmail(e.target.value)} placeholder="Institutional Email" className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                  <input value={editStuMobile} onChange={(e) => setEditStuMobile(e.target.value)} placeholder="Mobile" className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                  <input value={editStuGuardian} onChange={(e) => setEditStuGuardian(e.target.value)} placeholder="Guardian Name" className="rounded border border-slate-300 bg-white px-2.5 py-1.5" />
                  <select value={editStuBranchId} onChange={(e) => setEditStuBranchId(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    {state.branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                  </select>
                  <select value={editStuSemId} onChange={(e) => setEditStuSemId(e.target.value)} className="rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    {state.semesters.map((sm) => <option key={sm.id} value={sm.id}>{sm.label}</option>)}
                  </select>
                  <select value={editStuBatchId} onChange={(e) => setEditStuBatchId(e.target.value)} className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5">
                    {state.batches.map((bt) => <option key={bt.id} value={bt.id}>{bt.name}</option>)}
                  </select>
                  <button type="submit" className="rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]">
                    Save Modifications
                  </button>
                </div>
              </form>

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
