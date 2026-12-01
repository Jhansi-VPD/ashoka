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
  NotificationTimeline,
  SectionHeader,
  StatCard,
  TableWrap,
  Toast,
  WelcomeBanner,
} from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { computeAttendancePct, downloadCsv, formatCurrency, uid } from '@/lib/cmsUtils';
import { InstitutionSettings, Student } from '@/types/cms';

export default function AdminDashboardPage() {
  const { state, currentUser, updateState, getStudentSubjectAttendance, markNotificationRead } = useCms();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);

  const isSuperAdmin = currentUser?.adminLevel === 'super_admin';

  // Student search & registration
  const [stuQuery, setStuQuery] = useState('');
  const [newStuName, setNewStuName] = useState('');
  const [newStuEmail, setNewStuEmail] = useState('');
  const [newStuMobile, setNewStuMobile] = useState('');
  const [certStudentId, setCertStudentId] = useState('stu-1');
  const [certTitle, setCertTitle] = useState('Course Completion / Bonafide Certificate');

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
    if (!newStuName.trim() || !newStuEmail.trim()) {
      setToast('Student name and email are required.');
      return;
    }
    const nextNum = state.students.length + 1;
    const roll = `26CSE${String(nextNum).padStart(3, '0')}`;
    const reg = `REG2026${String(1000 + nextNum)}`;
    const newStu: Student = {
      id: uid('stu'),
      rollNumber: roll,
      registrationNumber: reg,
      name: newStuName.trim(),
      institutionalEmail: newStuEmail.trim(),
      personalEmail: newStuEmail.trim(),
      mobile: newStuMobile.trim() || '+91 98000 00000',
      emergencyContact: 'Pending Update',
      address: 'Campus Hostel / Gurugram',
      departmentId: 'dept-cse',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      batchId: 'bat-cse-a',
      academicYearId: 'ay-26',
      semesterId: 'sem-3',
      status: 'Active',
      aadhaarMasked: 'XXXX-XXXX-0000',
      enrolledSubjectIds: ['sub-dbms', 'sub-os', 'sub-cn', 'sub-ai'],
      profileHistory: [],
    };
    updateState((prev) => ({
      ...prev,
      students: [newStu, ...prev.students],
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Admin',
          role: 'admin',
          action: 'REGISTER_STUDENT',
          module: 'Student Management',
          details: `Registered ${newStu.name} (${roll})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setNewStuName('');
    setNewStuEmail('');
    setNewStuMobile('');
    setToast(`Registered student ${newStu.name} with auto-generated Roll No ${roll}.`);
  };

  const handleIssueCertificate = (e: React.FormEvent) => {
    e.preventDefault();
    const st = state.students.find((s) => s.id === certStudentId);
    if (!st || !certTitle.trim()) return;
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
          source: 'Template',
          fileName: `${certNo.toLowerCase()}.pdf`,
        },
        ...prev.certificates,
      ],
      notifications: [
        {
          id: uid('notif'),
          title: `Certificate Issued: ${certTitle.trim()}`,
          message: `Certificate ${certNo} is now available in your Certificates section.`,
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
    setToast(`Issued certificate ${certNo} to ${st.name}.`);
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
          <SectionHeader
            title="Student Management & Certificates"
            description="Register students with auto roll numbers, manage lifecycle status, and issue official certificates."
            actions={
              <input
                value={stuQuery}
                onChange={(e) => setStuQuery(e.target.value)}
                placeholder="Search name or roll no..."
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            }
          />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card title="Register New Student (Auto Roll Number)" topAccent="blue">
              <form onSubmit={handleRegisterStudent} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input value={newStuName} onChange={(e) => setNewStuName(e.target.value)} placeholder="Full Name" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <input type="email" value={newStuEmail} onChange={(e) => setNewStuEmail(e.target.value)} placeholder="Institutional Email" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <input value={newStuMobile} onChange={(e) => setNewStuMobile(e.target.value)} placeholder="Mobile Number" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <button type="submit" className="sm:col-span-3 rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Register & Create Semester 3 Enrolment
                </button>
              </form>
            </Card>

            <Card title="Issue Student Certificate" topAccent="cyan">
              <form onSubmit={handleIssueCertificate} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select value={certStudentId} onChange={(e) => setCertStudentId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                  {state.students.map((s) => <option key={s.id} value={s.id}>{s.rollNumber} — {s.name}</option>)}
                </select>
                <input value={certTitle} onChange={(e) => setCertTitle(e.target.value)} placeholder="Certificate Title" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <button type="submit" className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                  <FileCheck2 className="h-3.5 w-3.5" /> Generate & Publish Certificate
                </button>
              </form>
            </Card>
          </div>

          <Card title="Institutional Student Directory" topAccent="amber">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Roll No</th>
                  <th className="px-4 py-2.5">Reg No</th>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Branch / Sem</th>
                  <th className="px-4 py-2.5">Aadhaar (Masked)</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.students
                  .filter(
                    (s) =>
                      !stuQuery.trim() ||
                      s.name.toLowerCase().includes(stuQuery.toLowerCase()) ||
                      s.rollNumber.toLowerCase().includes(stuQuery.toLowerCase())
                  )
                  .map((s) => {
                    const br = state.branches.find((b) => b.id === s.branchId);
                    const sem = state.semesters.find((x) => x.id === s.semesterId);
                    return (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold">{s.rollNumber}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{s.registrationNumber}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{s.name}</td>
                        <td className="px-4 py-2.5">{br?.code} · {sem?.label}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{s.aadhaarMasked}</td>
                        <td className="px-4 py-2.5"><Badge>{s.status}</Badge></td>
                      </tr>
                    );
                  })}
              </tbody>
            </TableWrap>
          </Card>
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
    </DashboardShell>
  );
}
