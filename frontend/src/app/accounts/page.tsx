'use client';

import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  CheckCircle2,
  CreditCard,
  Download,
  FileCheck2,
  GitCompare,
  LayoutDashboard,
  Receipt as ReceiptIcon,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { PublishedScheduleAndCalendarPanel } from '@/components/calendar/PublishedScheduleAndCalendarPanel';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import { ReceiptView } from '@/components/ui/PrintableDocs';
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
import { downloadCsv, formatCurrency, uid } from '@/lib/cmsUtils';
import { FeeStructure, PaymentOrder, Receipt } from '@/types/cms';

export default function AccountsDashboardPage() {
  const { state, currentUser, updateState, markNotificationRead, reconcileTransaction, refundPayment } = useCms();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);

  // Gateway order refund modal
  const [refundModal, setRefundModal] = useState<{ order: PaymentOrder; amount: string; reason: string } | null>(null);

  // Fee configuration form
  const [feeName, setFeeName] = useState('');
  const [feeCategory, setFeeCategory] = useState<FeeStructure['category']>('Semester Fee');
  const [feeAmount, setFeeAmount] = useState('5000');
  const [feeDueDate, setFeeDueDate] = useState('2026-12-15');
  const [feeSemester, setFeeSemester] = useState('sem-3');
  const [autoAssign, setAutoAssign] = useState(true);

  // Student fees search/filter
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Reconciliation resolution note
  const [reconNotes, setReconNotes] = useState<Record<string, string>>({});

  // Receipt preview modal
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);

  const totalAssigned = state.studentFeeRecords.reduce((a, f) => a + f.assignedAmount, 0);
  const totalCollected = state.studentFeeRecords.reduce((a, f) => a + f.paidAmount, 0);
  const totalOutstanding = state.studentFeeRecords.reduce((a, f) => a + f.outstandingAmount, 0);
  const reconRequiredCount = state.transactions.filter(
    (t) => t.status === 'Reconciliation Required' || t.status === 'Pending'
  ).length;

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'calendar', label: 'Academic Calendar', icon: <Calendar className="h-4 w-4" /> },
    { id: 'feeconfig', label: 'Fee Configuration', icon: <Settings className="h-4 w-4" /> },
    { id: 'studentfees', label: 'Student Fee Records', icon: <Users className="h-4 w-4" /> },
    { id: 'collection', label: 'Fee Collection', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'transactions', label: 'Transactions', icon: <Activity className="h-4 w-4" /> },
    { id: 'reconciliation', label: 'Reconciliation', icon: <GitCompare className="h-4 w-4" />, badge: reconRequiredCount },
    { id: 'receipts', label: 'Receipts', icon: <ReceiptIcon className="h-4 w-4" /> },
    { id: 'reports', label: 'Financial Reports', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'audit', label: 'Financial Audit', icon: <ShieldAlert className="h-4 w-4" /> },
  ];

  const handleCreateFeeStructure = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(feeAmount);
    if (!feeName.trim() || Number.isNaN(amt) || amt <= 0) {
      setToast('Provide a valid fee name and positive amount.');
      return;
    }
    const ts = new Date().toISOString().slice(0, 10);
    const fsId = uid('fs');
    const newFs: FeeStructure = {
      id: fsId,
      name: feeName.trim(),
      category: feeCategory,
      academicYearId: 'ay-26',
      courseId: 'crs-btech',
      branchId: 'br-cse',
      semesterId: feeSemester,
      amount: amt,
      dueDate: feeDueDate,
      description: `${feeCategory} configured via Accounts Dashboard`,
      version: `v${state.feeStructures.length + 1}.0`,
      status: 'Active',
    };

    const applicableStudents = autoAssign
      ? state.students.filter((s) => s.status === 'Active' && s.semesterId === feeSemester)
      : [];

    updateState((prev) => ({
      ...prev,
      feeStructures: [newFs, ...prev.feeStructures],
      studentFeeRecords: [
        ...applicableStudents.map((st) => ({
          id: uid('sfr'),
          studentId: st.id,
          feeStructureId: fsId,
          feeName: newFs.name,
          category: newFs.category,
          academicYearId: newFs.academicYearId,
          semesterId: newFs.semesterId,
          assignedAmount: amt,
          paidAmount: 0,
          outstandingAmount: amt,
          dueDate: feeDueDate,
          status: 'Unpaid' as const,
          createdAt: ts,
        })),
        ...prev.studentFeeRecords,
      ],
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Accounts Admin',
          role: 'accounts',
          action: 'CREATE_FEE_STRUCTURE',
          module: 'Accounts',
          details: `Created ${newFs.name} (${formatCurrency(amt)}) and assigned to ${applicableStudents.length} student(s).`,
          timestamp: `${ts} 12:00`,
        },
        ...prev.auditLogs,
      ],
    }));

    setFeeName('');
    setToast(`Created versioned fee structure and assigned to ${applicableStudents.length} student(s).`);
  };

  const handleReconcile = (txId: string, action: 'Reconcile Success' | 'Mark Failed') => {
    const tx = state.transactions.find((t) => t.id === txId);
    if (!tx) return;
    const note = reconNotes[txId]?.trim() || `Verified against gateway settlement (${tx.gatewayTxId})`;
    if (action === 'Reconcile Success') {
      const msg = reconcileTransaction(txId, note);
      setToast(msg);
      return;
    }
    const ts = new Date().toISOString().slice(0, 16).replace('T', ' ');
    updateState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) =>
        t.id === tx.id
          ? {
              ...t,
              status: 'Failed',
              completedAt: ts,
              reconciliationNote: note,
            }
          : t
      ),
      auditLogs: [
        {
          id: uid('aud'),
          actor: currentUser?.name ?? 'Accounts Staff',
          role: 'accounts',
          action: 'RECONCILE_MARK_FAILED',
          module: 'Accounts',
          details: `${tx.gatewayTxId} (${formatCurrency(tx.amount)}): ${note}`,
          timestamp: ts,
        },
        ...prev.auditLogs,
      ],
    }));

    setToast(`Transaction ${tx.gatewayTxId} marked Failed. Fee due remains unpaid and Hall Ticket remains blocked.`);
  };

  const filteredStudentFees = state.studentFeeRecords.filter((f) => {
    const st = state.students.find((s) => s.id === f.studentId);
    const matchQ =
      !searchQuery.trim() ||
      st?.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      st?.rollNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      f.feeName.toLowerCase().includes(searchQuery.toLowerCase());
    const matchStatus = statusFilter === 'all' || f.status === statusFilter;
    return matchQ && matchStatus;
  });

  return (
    <DashboardShell role="accounts" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />

      {/* ACADEMIC CALENDAR */}
      {tab === 'calendar' && (
        <PublishedScheduleAndCalendarPanel persona="accounts" />
      )}

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* FIRST IMPACT: Interactive KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              tag="Assigned Fees"
              label="Total Assigned Dues"
              value={formatCurrency(totalAssigned)}
              subtext={`${state.studentFeeRecords.length} active fee records`}
              progress={100}
              icon={<FileCheck2 className="h-5 w-5" />}
              accent="blue"
              onClick={() => setTab('studentfees')}
            />
            <StatCard
              tag="Verified Collection"
              label="Total Collected"
              value={formatCurrency(totalCollected)}
              subtext={`${state.receipts.length} official receipts`}
              progress={totalAssigned > 0 ? Math.round((totalCollected / totalAssigned) * 100) : 0}
              icon={<CheckCircle2 className="h-5 w-5" />}
              accent="green"
              onClick={() => setTab('receipts')}
            />
            <StatCard
              tag="Outstanding"
              label="Pending Student Dues"
              value={formatCurrency(totalOutstanding)}
              subtext={`${state.studentFeeRecords.filter((f) => f.status !== 'Paid').length} unpaid accounts`}
              progress={totalAssigned > 0 ? Math.round((totalOutstanding / totalAssigned) * 100) : 0}
              icon={<CreditCard className="h-5 w-5" />}
              accent="amber"
              onClick={() => setTab('collection')}
            />
            <StatCard
              tag="Reconciliation"
              label="Gateway Exceptions"
              value={reconRequiredCount}
              subtext="Pending or mismatched events"
              progress={
                state.transactions.length > 0
                  ? Math.round(((state.transactions.length - reconRequiredCount) / state.transactions.length) * 100)
                  : 100
              }
              icon={<GitCompare className="h-5 w-5" />}
              accent={reconRequiredCount > 0 ? 'coral' : 'cyan'}
              onClick={() => setTab('reconciliation')}
            />
          </div>

          <WelcomeBanner
            name={currentUser?.name ?? 'Accounts Officer'}
            subtitle="Accounts & Finance Control Center · Versioned Fee Structures, Gateway Verification & Receipts"
            meta={`Verified Collection Rate: ${totalAssigned > 0 ? Math.round((totalCollected / totalAssigned) * 100) : 0}% · Transactions: ${state.transactions.length}`}
            ctaLabel={reconRequiredCount > 0 ? 'Resolve Reconciliation Queue' : 'Configure Fee Structures'}
            onCtaClick={() => setTab(reconRequiredCount > 0 ? 'reconciliation' : 'feeconfig')}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card
              title="Category-wise Collection"
              topAccent="amber"
              action={
                <button type="button" onClick={() => setTab('reports')} className="text-xs font-semibold text-[#0061F2] hover:underline">
                  View All
                </button>
              }
            >
              <div className="space-y-4 text-xs">
                {(['Semester Fee', 'Examination Fee', 'Condonation Fee'] as const).map((cat) => {
                  const rows = state.studentFeeRecords.filter((f) => f.category === cat);
                  const assigned = rows.reduce((a, b) => a + b.assignedAmount, 0);
                  const paid = rows.reduce((a, b) => a + b.paidAmount, 0);
                  const pct = assigned > 0 ? Math.round((paid / assigned) * 100) : 0;
                  return (
                    <div key={cat} className="space-y-1.5">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-800">{cat}</span>
                        <span className="text-slate-600 font-semibold">{formatCurrency(paid)} / {formatCurrency(assigned)} ({pct}%)</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full bg-[#0061F2] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-bold text-slate-900">Finance Actions</h3>
                <span className="text-[11px] text-slate-500">Quick navigation</span>
              </div>
              <ActionTile tone="blue" icon={<Settings className="h-5 w-5" />} title="Fee Configuration" subtitle={`${state.feeStructures.length} active versioned structures`} onClick={() => setTab('feeconfig')} />
              <ActionTile tone="amber" icon={<Activity className="h-5 w-5" />} title="Payment Transactions" subtitle={`${state.transactions.length} gateway transactions`} onClick={() => setTab('transactions')} />
              <ActionTile tone="coral" icon={<GitCompare className="h-5 w-5" />} title="Payment Reconciliation" subtitle={`${reconRequiredCount} item(s) awaiting resolution`} onClick={() => setTab('reconciliation')} />
              <ActionTile tone="cyan" icon={<ReceiptIcon className="h-5 w-5" />} title="Official Receipts" subtitle={`${state.receipts.length} verified receipts issued`} onClick={() => setTab('receipts')} />
            </div>

            <NotificationTimeline
              items={state.notifications.filter((n) => n.targetRoles.includes('accounts'))}
              userId={currentUser?.id ?? ''}
              onMarkRead={markNotificationRead}
              onViewAll={() => setTab('audit')}
            />
          </div>
        </div>
      )}

      {/* FEE CONFIGURATION */}
      {tab === 'feeconfig' && (
        <div className="space-y-6">
          <SectionHeader title="Versioned Fee Configuration" description="Create Semester, Examination, or Condonation fee structures without mutating historical snapshots." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Create Fee Structure" topAccent="blue" className="lg:col-span-1">
              <form onSubmit={handleCreateFeeStructure} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Fee Name</label>
                  <input value={feeName} onChange={(e) => setFeeName(e.target.value)} placeholder="e.g. Lab Caution Deposit" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                  <select value={feeCategory} onChange={(e) => setFeeCategory(e.target.value as FeeStructure['category'])} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                    <option value="Semester Fee">Semester Fee</option>
                    <option value="Examination Fee">Examination Fee</option>
                    <option value="Condonation Fee">Condonation Fee</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹)</label>
                    <input type="number" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Semester</label>
                    <select value={feeSemester} onChange={(e) => setFeeSemester(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
                      {state.semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Due Date</label>
                  <input type="date" value={feeDueDate} onChange={(e) => setFeeDueDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={autoAssign} onChange={(e) => setAutoAssign(e.target.checked)} />
                  Auto-create Student Fee Records for applicable semester
                </label>
                <button type="submit" className="w-full rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
                  Save Fee Structure
                </button>
              </form>
            </Card>

            <Card title="Active Fee Structures" topAccent="amber" className="lg:col-span-2">
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Fee Structure</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5">Due Date</th>
                    <th className="px-4 py-2.5">Version</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {state.feeStructures.map((fs) => (
                    <tr key={fs.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{fs.name}</td>
                      <td className="px-4 py-2.5">{fs.category}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(fs.amount)}</td>
                      <td className="px-4 py-2.5">{fs.dueDate}</td>
                      <td className="px-4 py-2.5"><Badge tone="blue">{fs.version}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          </div>
        </div>
      )}

      {/* STUDENT FEE RECORDS */}
      {tab === 'studentfees' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Total" label="Assigned Fee Records" value={state.studentFeeRecords.length} accent="blue" icon={<Users className="h-5 w-5" />} />
            <StatCard tag="Cleared" label="Paid Records" value={state.studentFeeRecords.filter((f) => f.status === 'Paid').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard tag="Pending" label="Unpaid Records" value={state.studentFeeRecords.filter((f) => f.status !== 'Paid').length} accent="amber" icon={<CreditCard className="h-5 w-5" />} />
          </div>
          <SectionHeader
            title="Student Fee Records"
            description="Student-specific fee snapshots linked to permanent student_id."
            actions={
              <div className="flex flex-wrap gap-2">
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search roll no, name, fee..."
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">
                  <option value="all">All Statuses</option>
                  <option value="Paid">Paid</option>
                  <option value="Unpaid">Unpaid</option>
                </select>
              </div>
            }
          />
          <Card title={`Fee Ledger (${filteredStudentFees.length})`} topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Fee Name</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Assigned</th>
                  <th className="px-4 py-2.5 text-right">Paid</th>
                  <th className="px-4 py-2.5 text-right">Outstanding</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredStudentFees.map((f) => {
                  const st = state.students.find((s) => s.id === f.studentId);
                  return (
                    <tr key={f.id}>
                      <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                      <td className="px-4 py-2.5">{f.feeName}</td>
                      <td className="px-4 py-2.5">{f.category}</td>
                      <td className="px-4 py-2.5 text-right">{formatCurrency(f.assignedAmount)}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-700 font-semibold">{formatCurrency(f.paidAmount)}</td>
                      <td className="px-4 py-2.5 text-right text-rose-700 font-semibold">{formatCurrency(f.outstandingAmount)}</td>
                      <td className="px-4 py-2.5"><Badge>{f.status}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* FEE COLLECTION */}
      {tab === 'collection' && (
        <div className="space-y-6">
          <SectionHeader title="Fee Collection Monitor" description="Track verified collections vs pending dues across Examination, Semester, and Condonation categories." />
          <Card title="Cleared & Pending Collection Records" topAccent="cyan">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Due Date</th>
                  <th className="px-4 py-2.5">Collection Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.studentFeeRecords.map((f) => {
                  const st = state.students.find((s) => s.id === f.studentId);
                  return (
                    <tr key={f.id}>
                      <td className="px-4 py-2.5 font-medium">{st?.rollNumber} — {st?.name}</td>
                      <td className="px-4 py-2.5">{f.category}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(f.assignedAmount)}</td>
                      <td className="px-4 py-2.5">{f.dueDate}</td>
                      <td className="px-4 py-2.5"><Badge>{f.status}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* TRANSACTIONS */}
      {tab === 'transactions' && (
        <div className="space-y-6">
          <SectionHeader title="Payment Transactions" description="Idempotent gateway event log and transaction lifecycle states." />
          <Card title={`All Transactions (${state.transactions.length})`} topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Gateway Tx ID</th>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Initiated</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.transactions.map((t) => {
                  const st = state.students.find((s) => s.id === t.studentId);
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{t.gatewayTxId}</td>
                      <td className="px-4 py-2.5">{st?.rollNumber} — {st?.name}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(t.amount)}</td>
                      <td className="px-4 py-2.5">{t.initiatedAt}</td>
                      <td className="px-4 py-2.5"><Badge>{t.status}</Badge></td>
                      <td className="px-4 py-2.5 font-mono">{t.receiptNumber ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
          <Card
            title={`Razorpay Gateway Orders (${(state.paymentOrders ?? []).length})`}
            topAccent="cyan"
            subtitle="Dummy-scanner checkout orders. Refunding reverses the fee record and notifies the student."
          >
            {(state.paymentOrders ?? []).length === 0 ? (
              <EmptyState title="No gateway orders yet" description="Orders created during student Razorpay checkout appear here." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Order ID</th>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Fee</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-center">Mode</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Refund</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(state.paymentOrders ?? []).map((o) => {
                    const st = state.students.find((s) => s.id === o.studentId);
                    const tone = o.status === 'Paid' ? 'green' : o.status === 'Refunded' ? 'cyan' : o.status === 'Failed' ? 'red' : 'amber';
                    return (
                      <tr key={o.id}>
                        <td className="px-4 py-2.5 font-mono text-[11px]">{o.orderId}</td>
                        <td className="px-4 py-2.5">{st?.rollNumber} — {st?.name}</td>
                        <td className="px-4 py-2.5">{o.feeName}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(o.amount)}</td>
                        <td className="px-4 py-2.5 text-center"><Badge tone="slate">{o.mode}</Badge></td>
                        <td className="px-4 py-2.5"><Badge tone={tone}>{o.status}</Badge></td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          {o.refundId ? `${o.refundId} (₹${o.refundAmount})` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {o.status === 'Paid' && (
                            <button
                              type="button"
                              onClick={() => setRefundModal({ order: o, amount: '', reason: '' })}
                              className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-100"
                            >
                              Refund
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </div>
      )}

      {/* RECONCILIATION */}
      {tab === 'reconciliation' && (
        <div className="space-y-6">
          <SectionHeader title="Payment Reconciliation" description="Resolve gateway settlements vs pending internal transactions with mandatory audit reason." />
          {state.transactions.filter((t) => t.status === 'Reconciliation Required' || t.status === 'Pending').length === 0 ? (
            <EmptyState title="All transactions reconciled" description="No pending or mismatched gateway records require investigation." />
          ) : (
            <div className="space-y-4">
              {state.transactions
                .filter((t) => t.status === 'Reconciliation Required' || t.status === 'Pending')
                .map((t) => {
                  const st = state.students.find((s) => s.id === t.studentId);
                  return (
                    <Card
                      key={t.id}
                      title={`${t.gatewayTxId} — ${st?.rollNumber} (${st?.name})`}
                      topAccent="coral"
                      subtitle={`Event: ${t.gatewayEventId ?? 'N/A'} · Amount: ${formatCurrency(t.amount)}`}
                      action={<Badge>{t.status}</Badge>}
                    >
                      <p className="text-xs text-slate-600 mb-3">{t.reconciliationNote}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={reconNotes[t.id] ?? ''}
                          onChange={(e) => setReconNotes((p) => ({ ...p, [t.id]: e.target.value }))}
                          placeholder="Enter reconciliation audit reason..."
                          className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleReconcile(t.id, 'Reconcile Success')}
                          className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Verify & Reconcile Paid
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReconcile(t.id, 'Mark Failed')}
                          className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          Mark Failed
                        </button>
                      </div>
                    </Card>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* RECEIPTS */}
      {tab === 'receipts' && (
        <div className="space-y-6">
          <SectionHeader title="Verified Payment Receipts" description="Generated strictly for verified successful or reconciled payments." />
          <Card title={`Issued Receipts (${state.receipts.length})`} topAccent="green">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Receipt No</th>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Fee Description</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Issued</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.receipts.map((r) => {
                  const st = state.students.find((s) => s.id === r.studentId);
                  return (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">{r.receiptNumber}</td>
                      <td className="px-4 py-2.5">{st?.rollNumber} — {st?.name}</td>
                      <td className="px-4 py-2.5">{r.feeName}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(r.amount)}</td>
                      <td className="px-4 py-2.5">{r.issuedAt}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={() => setPreviewReceipt(r)} className="text-[#0061F2] font-semibold hover:underline">
                          View / Print
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* FINANCIAL REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <SectionHeader
            title="Financial Reports"
            description="Collection, outstanding dues, and transaction status reports."
            actions={
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'accounts_collection_report.csv',
                    ['Roll No', 'Student', 'Fee Name', 'Category', 'Assigned', 'Paid', 'Outstanding', 'Status'],
                    state.studentFeeRecords.map((f) => {
                      const st = state.students.find((s) => s.id === f.studentId);
                      return [st?.rollNumber ?? '', st?.name ?? '', f.feeName, f.category, f.assignedAmount, f.paidAmount, f.outstandingAmount, f.status];
                    })
                  );
                  setToast('Financial collection CSV downloaded.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
              >
                <Download className="h-3.5 w-3.5" /> Export Collection CSV
              </button>
            }
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard tag="Collection" label="Collection Rate" value={`${totalAssigned > 0 ? Math.round((totalCollected / totalAssigned) * 100) : 0}%`} progress={totalAssigned > 0 ? Math.round((totalCollected / totalAssigned) * 100) : 0} icon={<BarChart3 className="h-5 w-5" />} accent="green" />
            <StatCard tag="Verified" label="Successful / Reconciled Tx" value={state.transactions.filter((t) => t.status === 'Successful' || t.status === 'Reconciled').length} icon={<CheckCircle2 className="h-5 w-5" />} accent="blue" />
            <StatCard tag="Exceptions" label="Pending / Failed Tx" value={state.transactions.filter((t) => t.status === 'Pending' || t.status === 'Failed' || t.status === 'Reconciliation Required').length} icon={<ShieldAlert className="h-5 w-5" />} accent="coral" />
          </div>
        </div>
      )}

      {/* FINANCIAL AUDIT */}
      {tab === 'audit' && (
        <div className="space-y-6">
          <SectionHeader title="Financial Audit Log" description="Immutable trace of fee structures, payment verifications, and reconciliations." />
          <Card title="Accounts Audit Events" topAccent="blue">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.auditLogs
                  .filter((a) => a.module === 'Accounts')
                  .map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{a.timestamp}</td>
                      <td className="px-4 py-2.5 font-medium">{a.actor}</td>
                      <td className="px-4 py-2.5"><Badge tone="blue">{a.action}</Badge></td>
                      <td className="px-4 py-2.5 text-slate-600">{a.details}</td>
                    </tr>
                  ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      <Modal open={!!previewReceipt} onClose={() => setPreviewReceipt(null)} title="Payment Receipt" maxWidth="max-w-xl">
        {previewReceipt && (() => {
          const st = state.students.find((s) => s.id === previewReceipt.studentId);
          return st ? <ReceiptView state={state} student={st} receipt={previewReceipt} /> : null;
        })()}
      </Modal>

      <Modal open={!!refundModal} onClose={() => setRefundModal(null)} title="Issue Razorpay Refund" maxWidth="max-w-md">
        {refundModal && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const amountNum = refundModal.amount.trim() ? Number(refundModal.amount) : undefined;
              const res = refundPayment(refundModal.order.orderId, amountNum, refundModal.reason.trim() || undefined);
              setToast(res.message);
              if (res.ok) setRefundModal(null);
            }}
          >
            <p className="text-xs text-slate-600">
              Refund order <strong className="font-mono">{refundModal.order.orderId}</strong> ({refundModal.order.feeName}, {formatCurrency(refundModal.order.amount)}). The fee record is reversed and the student is notified. Fully refunding moves the fee back to Unpaid.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Refund Amount (₹, max {refundModal.order.amount - (refundModal.order.refundAmount ?? 0)}; blank = full)
              </label>
              <input
                type="number"
                min={1}
                max={refundModal.order.amount - (refundModal.order.refundAmount ?? 0)}
                value={refundModal.amount}
                onChange={(e) => setRefundModal({ ...refundModal, amount: e.target.value })}
                placeholder={`Full (${refundModal.order.amount})`}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Reason (audit trail)</label>
              <input
                type="text"
                value={refundModal.reason}
                onChange={(e) => setRefundModal({ ...refundModal, reason: e.target.value })}
                placeholder="e.g. Duplicate payment on 02 Dec"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRefundModal(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-600">
                Issue Refund
              </button>
            </div>
          </form>
        )}
      </Modal>
    </DashboardShell>
  );
}
