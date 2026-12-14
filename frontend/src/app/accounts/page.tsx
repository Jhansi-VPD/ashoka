'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  RefreshCw,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { DashboardShell, NavItem } from '@/components/layout/DashboardShell';
import {
  ActionTile,
  Badge,
  Card,
  EmptyState,
  KeepAliveTab,
  Modal,
  NotificationTimeline,
  SectionHeader,
  StatCard,
  TabPanelFallback,
  TableWrap,
  Toast,
  WelcomeBanner,
  Select,
} from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  adjustStudentFeeApi,
  assignStudentFeesApi,
  BackendNotificationApi,
  createFeeStructureApi,
  dedupePortalLoad,
  fetchBackendNotificationsApi,
  fetchMasterRefsApi,
  getFeeCollectionReportApi,
  listAllReceiptsAdminApi,
  listAuditLogsApi,
  listFeeStructuresApi,
  listFeeTransactionsAdminApi,
  listRazorpayOrdersAdminApi,
  listStudentFeesAdminApi,
  listStudentsAdminApi,
  markBackendNotificationReadApi,
  MasterRefsPayload,
  PaymentOrderApi,
  PaymentTransactionApi,
  ReceiptApi,
  refundRazorpayPaymentAdminApi,
  resolveFeeReconciliationAdminApi,
  StudentFeeDueApi,
  StudentMeApi,
} from '@/lib/apiClient';
import { downloadCsv, formatPaiseInr } from '@/lib/cmsUtils';
import { NotificationItem } from '@/types/cms';

const PublishedScheduleAndCalendarPanel = dynamic(
  () => import('@/components/calendar/PublishedScheduleAndCalendarPanel').then((m) => m.PublishedScheduleAndCalendarPanel),
  { loading: () => <TabPanelFallback /> },
);

type BackendFeeStructure = Awaited<ReturnType<typeof listFeeStructuresApi>>[number];
type BackendStudentFee = StudentFeeDueApi & { studentId: string; student?: { rollNumber: string; name: string } };
type BackendReceipt = ReceiptApi & { student?: { id: string; rollNumber: string; name: string } };
type BackendAudit = Awaited<ReturnType<typeof listAuditLogsApi>>[number];

export default function AccountsDashboardPage() {
  const { currentUser, apiToken } = useCms();
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [refs, setRefs] = useState<MasterRefsPayload | null>(null);
  const [feeStructures, setFeeStructures] = useState<BackendFeeStructure[]>([]);
  const [studentFees, setStudentFees] = useState<BackendStudentFee[]>([]);
  const [students, setStudents] = useState<StudentMeApi[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransactionApi[]>([]);
  const [orders, setOrders] = useState<PaymentOrderApi[]>([]);
  const [receipts, setReceipts] = useState<BackendReceipt[]>([]);
  const [auditLogs, setAuditLogs] = useState<BackendAudit[]>([]);
  const [beNotifications, setBeNotifications] = useState<BackendNotificationApi[]>([]);
  const [reportSummary, setReportSummary] = useState<{ totalAssignedPaise: number; totalPaidPaise: number; totalOutstandingPaise: number; count: number } | null>(null);

  // Fee configuration form
  const [feeName, setFeeName] = useState('');
  const [feeCategory, setFeeCategory] = useState<'SEMESTER_FEE' | 'EXAMINATION_FEE' | 'CONDONATION_FEE' | 'REVALUATION_FEE'>('SEMESTER_FEE');
  const [feeAmountRupees, setFeeAmountRupees] = useState('5000');
  const [feeDueDate, setFeeDueDate] = useState('2026-12-15');
  const [feeAyId, setFeeAyId] = useState('');
  const [feeCourseId, setFeeCourseId] = useState('');
  const [feeBranchId, setFeeBranchId] = useState('');
  const [feeSemesterId, setFeeSemesterId] = useState('');
  const [autoAssign, setAutoAssign] = useState(true);

  // Specific student fee assignment & adjustment modals
  const [assignFsId, setAssignFsId] = useState('');
  const [assignStudentId, setAssignStudentId] = useState('');
  const [adjustModal, setAdjustModal] = useState<{ fee: BackendStudentFee; amountRupees: string; dueDate: string; reason: string } | null>(null);
  const [refundModal, setRefundModal] = useState<{ order: PaymentOrderApi; amountRupees: string; reason: string } | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<BackendReceipt | null>(null);

  // Filters & notes
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [reconNotes, setReconNotes] = useState<Record<string, string>>({});

  const lastAccountsTokenRef = useRef<string | null>(null);
  const lastAccountsSecondaryTokenRef = useRef<string | null>(null);

  const loadAccountsCore = useCallback(async () => {
    if (!apiToken) {
      setLoading(false);
      return;
    }
    return dedupePortalLoad(`accounts-core:${apiToken}`, async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [
        structuresRes,
        feesRes,
        txRes,
        receiptsRes,
        reportRes,
        notifsRes,
      ] = await Promise.allSettled([
        listFeeStructuresApi(),
        listStudentFeesAdminApi(),
        listFeeTransactionsAdminApi(),
        listAllReceiptsAdminApi(),
        getFeeCollectionReportApi(),
        fetchBackendNotificationsApi(),
      ]);

      if (structuresRes.status === 'fulfilled') {
        setFeeStructures(structuresRes.value);
        setAssignFsId((prev) => prev || (structuresRes.value[0]?.id ?? ''));
      }
      if (feesRes.status === 'fulfilled') setStudentFees(feesRes.value);
      if (txRes.status === 'fulfilled') setTransactions(txRes.value);
      if (receiptsRes.status === 'fulfilled') setReceipts(receiptsRes.value);
      if (reportRes.status === 'fulfilled') setReportSummary(reportRes.value);
      if (notifsRes.status === 'fulfilled') setBeNotifications(notifsRes.value);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load Accounts data from backend.');
    } finally {
      setLoading(false);
    }
    });
  }, [apiToken]);

  const loadAccountsSecondary = useCallback(async () => {
    if (!apiToken) return;
    return dedupePortalLoad(`accounts-secondary:${apiToken}`, async () => {
    try {
      const [
        masterRefs,
        studentsRes,
        ordersRes,
        auditRes,
      ] = await Promise.allSettled([
        fetchMasterRefsApi(),
        listStudentsAdminApi(100),
        listRazorpayOrdersAdminApi(),
        listAuditLogsApi('Accounts'),
      ]);

      if (masterRefs.status === 'fulfilled') {
        const mr = masterRefs.value;
        setRefs(mr);
        setFeeAyId((prev) => prev || (mr.academicYears.find((y) => y.isCurrent)?.id ?? mr.academicYears[0]?.id ?? ''));
        setFeeCourseId((prev) => prev || (mr.courses[0]?.id ?? ''));
        setFeeBranchId((prev) => prev || (mr.branches[0]?.id ?? ''));
        setFeeSemesterId((prev) => prev || (mr.semesters[0]?.id ?? ''));
      }
      if (studentsRes.status === 'fulfilled') {
        setStudents(studentsRes.value.data);
        setAssignStudentId((prev) => prev || (studentsRes.value.data[0]?.id ?? ''));
      }
      if (ordersRes.status === 'fulfilled') setOrders(ordersRes.value);
      if (auditRes.status === 'fulfilled') setAuditLogs(auditRes.value);
    } catch {
      // Non-fatal secondary hydration
    }
    });
  }, [apiToken]);

  const loadAllAccounts = useCallback(async () => {
    await Promise.all([loadAccountsCore(), loadAccountsSecondary()]);
  }, [loadAccountsCore, loadAccountsSecondary]);

  useEffect(() => {
    if (apiToken && lastAccountsTokenRef.current === apiToken) return;
    const id = window.setTimeout(() => {
      if (apiToken) {
        if (lastAccountsTokenRef.current === apiToken) return;
        lastAccountsTokenRef.current = apiToken;
      }
      void loadAccountsCore();
    }, 0);
    return () => window.clearTimeout(id);
  }, [apiToken, loadAccountsCore]);

  useEffect(() => {
    if (!apiToken || tab === 'overview') return;
    if (lastAccountsSecondaryTokenRef.current === apiToken) return;
    const id = window.setTimeout(() => {
      if (lastAccountsSecondaryTokenRef.current === apiToken) return;
      lastAccountsSecondaryTokenRef.current = apiToken;
      void loadAccountsSecondary();
    }, 0);
    return () => window.clearTimeout(id);
  }, [apiToken, tab, loadAccountsSecondary]);

  const totalAssignedPaise = reportSummary?.totalAssignedPaise ?? studentFees.reduce((a, f) => a + f.assignedPaise, 0);
  const totalCollectedPaise = reportSummary?.totalPaidPaise ?? studentFees.reduce((a, f) => a + f.paidPaise, 0);
  const totalOutstandingPaise = reportSummary?.totalOutstandingPaise ?? studentFees.reduce((a, f) => a + f.outstandingPaise, 0);
  const reconRequiredList = transactions.filter(
    (t) => t.status === 'RECONCILIATION_REQUIRED' || t.status === 'PENDING' || t.status === 'GATEWAY_PROCESSING',
  );

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'calendar', label: 'Academic Calendar', icon: <Calendar className="h-4 w-4" /> },
    { id: 'feeconfig', label: 'Fee Configuration', icon: <Settings className="h-4 w-4" /> },
    { id: 'studentfees', label: 'Student Fee Records', icon: <Users className="h-4 w-4" /> },
    { id: 'collection', label: 'Fee Collection', icon: <CreditCard className="h-4 w-4" /> },
    { id: 'transactions', label: 'Transactions', icon: <Activity className="h-4 w-4" /> },
    { id: 'reconciliation', label: 'Reconciliation', icon: <GitCompare className="h-4 w-4" />, badge: reconRequiredList.length },
    { id: 'receipts', label: 'Receipts', icon: <ReceiptIcon className="h-4 w-4" /> },
    { id: 'reports', label: 'Financial Reports', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'audit', label: 'Financial Audit', icon: <ShieldAlert className="h-4 w-4" /> },
  ];

  const handleCreateFeeStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const rupees = Number(feeAmountRupees);
    if (!feeName.trim() || Number.isNaN(rupees) || rupees <= 0 || !feeAyId || !feeCourseId || !feeBranchId || !feeSemesterId) {
      setToast('Provide fee name, positive amount, and valid academic year/course/branch/semester.');
      return;
    }
    setBusy('create-fs');
    try {
      await createFeeStructureApi({
        name: feeName.trim(),
        category: feeCategory,
        academicYearId: feeAyId,
        courseId: feeCourseId,
        branchId: feeBranchId,
        semesterId: feeSemesterId,
        amountPaise: Math.round(rupees * 100),
        dueDate: feeDueDate,
        description: `${feeCategory} configured via Accounts Dashboard`,
        autoAssign,
      });
      setFeeName('');
      await loadAllAccounts();
      setToast('Versioned fee structure persisted to Supabase PostgreSQL.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to create fee structure.');
    } finally {
      setBusy(null);
    }
  };

  const handleAssignToStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignFsId || !assignStudentId) return;
    setBusy('assign-fee');
    try {
      const res = await assignStudentFeesApi({ feeStructureId: assignFsId, studentIds: [assignStudentId] });
      await loadAllAccounts();
      setToast(res.assignedCount > 0 ? 'Fee record assigned to student.' : 'Student already has this fee structure assigned.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to assign fee.');
    } finally {
      setBusy(null);
    }
  };

  const handleAdjustFeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModal) return;
    const amt = Number(adjustModal.amountRupees);
    if (Number.isNaN(amt) || amt < 0 || !adjustModal.reason.trim()) {
      setToast('Enter a valid adjusted amount and reason.');
      return;
    }
    setBusy('adjust-fee');
    try {
      await adjustStudentFeeApi(adjustModal.fee.id, {
        assignedPaise: Math.round(amt * 100),
        dueDate: adjustModal.dueDate,
        reason: adjustModal.reason.trim(),
      });
      setAdjustModal(null);
      await loadAllAccounts();
      setToast('Student fee balance adjusted and audited in PostgreSQL.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Adjustment failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleReconcile = async (txId: string, resolution: 'RECONCILED' | 'FAILED') => {
    const note = reconNotes[txId]?.trim() || `Verified via Accounts Reconciliation (${resolution})`;
    setBusy(`recon-${txId}`);
    try {
      await resolveFeeReconciliationAdminApi(txId, resolution, note);
      await loadAllAccounts();
      setToast(`Transaction updated to ${resolution}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Reconciliation update failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundModal) return;
    const amtRupees = refundModal.amountRupees.trim() ? Number(refundModal.amountRupees) : undefined;
    setBusy('refund');
    try {
      await refundRazorpayPaymentAdminApi({
        orderId: refundModal.order.orderId,
        amountPaise: amtRupees !== undefined && !Number.isNaN(amtRupees) ? Math.round(amtRupees * 100) : undefined,
        reason: refundModal.reason.trim() || undefined,
      });
      setRefundModal(null);
      await loadAllAccounts();
      setToast('Refund issued and fee balance reversed in PostgreSQL.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Refund failed.');
    } finally {
      setBusy(null);
    }
  };

  const filteredStudentFees = studentFees.filter((f) => {
    const matchQ =
      !searchQuery.trim() ||
      (f.student?.name ?? '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (f.student?.rollNumber ?? '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      f.feeName.toLowerCase().includes(searchQuery.toLowerCase());
    const matchStatus = statusFilter === 'all' || f.status === statusFilter;
    return matchQ && matchStatus;
  });

  const normalizedNotifs: NotificationItem[] = beNotifications.map((n) => ({
    id: `be-${n.id}`,
    title: n.title,
    message: n.message,
    type: n.type === 'FEE' ? 'Fee' : n.type === 'EXAM' ? 'Exam' : 'General',
    targetRoles: ['accounts'],
    createdBy: n.createdBy,
    createdAt: n.createdAt.slice(0, 16).replace('T', ' '),
    readBy: n.read ? [currentUser?.id ?? 'me'] : [],
  }));

  return (
    <DashboardShell role="accounts" navItems={navItems} activeTab={tab} onSelectTab={setTab}>
      <Toast message={toast} onClear={() => setToast(null)} />
      {loadError && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          <span>{loadError}</span>
          <button type="button" onClick={() => void loadAllAccounts()} className="inline-flex items-center gap-1 font-semibold underline">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      <KeepAliveTab active={tab === 'calendar'}>
        <PublishedScheduleAndCalendarPanel persona="accounts" />
      </KeepAliveTab>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard tag="Assigned Fees" label="Total Assigned Dues" value={formatPaiseInr(totalAssignedPaise)} subtext={`${studentFees.length} student fee record(s)`} progress={100} icon={<FileCheck2 className="h-5 w-5" />} loading={loading} accent="blue" onClick={() => setTab('studentfees')} />
            <StatCard tag="Verified Collection" label="Total Collected" value={formatPaiseInr(totalCollectedPaise)} subtext={`${receipts.length} official receipt(s)`} progress={totalAssignedPaise > 0 ? Math.round((totalCollectedPaise / totalAssignedPaise) * 100) : 0} icon={<CheckCircle2 className="h-5 w-5" />} loading={loading} accent="green" onClick={() => setTab('receipts')} />
            <StatCard tag="Outstanding" label="Pending Student Dues" value={formatPaiseInr(totalOutstandingPaise)} subtext={`${studentFees.filter((f) => f.status !== 'PAID').length} unpaid record(s)`} progress={totalAssignedPaise > 0 ? Math.round((totalOutstandingPaise / totalAssignedPaise) * 100) : 0} icon={<CreditCard className="h-5 w-5" />} loading={loading} accent="amber" onClick={() => setTab('collection')} />
            <StatCard tag="Reconciliation" label="Gateway Exceptions" value={reconRequiredList.length} subtext="Pending or mismatched events" progress={transactions.length > 0 ? Math.round(((transactions.length - reconRequiredList.length) / transactions.length) * 100) : 100} icon={<GitCompare className="h-5 w-5" />} loading={loading} accent={reconRequiredList.length > 0 ? 'coral' : 'cyan'} onClick={() => setTab('reconciliation')} />
          </div>

          <WelcomeBanner
            name={currentUser?.name ?? 'Accounts Officer'}
            subtitle="Accounts & Finance Control Center · Direct PostgreSQL Fee Ledger, Gateway Verification & Receipts"
            meta={loading ? 'Refreshing ledger...' : `Collection Rate: ${totalAssignedPaise > 0 ? Math.round((totalCollectedPaise / totalAssignedPaise) * 100) : 0}% · Transactions: ${transactions.length}`}
            ctaLabel={reconRequiredList.length > 0 ? 'Resolve Reconciliation Queue' : 'Configure Fee Structures'}
            onCtaClick={() => setTab(reconRequiredList.length > 0 ? 'reconciliation' : 'feeconfig')}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card title="Category-wise Collection" topAccent="amber">
              <div className="space-y-4 text-xs">
                {(['SEMESTER_FEE', 'EXAMINATION_FEE', 'CONDONATION_FEE', 'REVALUATION_FEE'] as const).map((cat) => {
                  const rows = studentFees.filter((f) => f.category === cat);
                  const assigned = rows.reduce((a, b) => a + b.assignedPaise, 0);
                  const paid = rows.reduce((a, b) => a + b.paidPaise, 0);
                  const pct = assigned > 0 ? Math.round((paid / assigned) * 100) : 0;
                  return (
                    <div key={cat} className="space-y-1.5">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-800">{cat}</span>
                        <span className="text-slate-600 font-semibold">{formatPaiseInr(paid)} / {formatPaiseInr(assigned)} ({pct}%)</span>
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
              <ActionTile tone="blue" icon={<Settings className="h-5 w-5" />} title="Fee Configuration" subtitle={`${feeStructures.length} fee structure(s)`} onClick={() => setTab('feeconfig')} />
              <ActionTile tone="amber" icon={<Activity className="h-5 w-5" />} title="Payment Transactions" subtitle={`${transactions.length} gateway transaction(s)`} onClick={() => setTab('transactions')} />
              <ActionTile tone="coral" icon={<GitCompare className="h-5 w-5" />} title="Payment Reconciliation" subtitle={`${reconRequiredList.length} item(s) awaiting resolution`} onClick={() => setTab('reconciliation')} />
              <ActionTile tone="cyan" icon={<ReceiptIcon className="h-5 w-5" />} title="Official Receipts" subtitle={`${receipts.length} verified receipts`} onClick={() => setTab('receipts')} />
            </div>

            <NotificationTimeline
              items={normalizedNotifs}
              userId={currentUser?.id ?? ''}
              onMarkRead={(id) => void markBackendNotificationReadApi(id.replace(/^be-/, '')).then(() => loadAllAccounts()).catch(() => {})}
              onViewAll={() => setTab('audit')}
            />
          </div>
        </div>
      )}

      {/* FEE CONFIGURATION */}
      {tab === 'feeconfig' && (
        <div className="space-y-6">
          <SectionHeader title="Versioned Fee Configuration" description="Creates FeeStructure and optionally assigns dues across active students in the selected branch/semester." />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Create Fee Structure" topAccent="blue" className="lg:col-span-1">
              <form onSubmit={(e) => void handleCreateFeeStructure(e)} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Fee Name</label>
                  <input value={feeName} onChange={(e) => setFeeName(e.target.value)} placeholder="e.g. Semester 3 Tuition Fee" className="w-full rounded-lg border border-slate-300 px-3 py-2" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Category</label>
                  <Select value={feeCategory} onChange={(e) => setFeeCategory(e.target.value as typeof feeCategory)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                    <option value="SEMESTER_FEE">Semester Fee</option>
                    <option value="EXAMINATION_FEE">Examination Fee</option>
                    <option value="CONDONATION_FEE">Condonation Fee</option>
                    <option value="REVALUATION_FEE">Revaluation Fee</option>
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Academic Year</label>
                    <Select value={feeAyId} onChange={(e) => setFeeAyId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {(refs?.academicYears ?? []).map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Semester</label>
                    <Select value={feeSemesterId} onChange={(e) => setFeeSemesterId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {(refs?.semesters ?? []).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Course</label>
                    <Select value={feeCourseId} onChange={(e) => setFeeCourseId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {(refs?.courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Branch</label>
                    <Select value={feeBranchId} onChange={(e) => setFeeBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                      {(refs?.branches ?? []).filter((b) => !feeCourseId || b.courseId === feeCourseId).map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Amount (INR)</label>
                    <input type="number" min={1} value={feeAmountRupees} onChange={(e) => setFeeAmountRupees(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" required />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Due Date</label>
                    <input type="date" value={feeDueDate} onChange={(e) => setFeeDueDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" required />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-slate-700">
                  <input type="checkbox" checked={autoAssign} onChange={(e) => setAutoAssign(e.target.checked)} />
                  Auto-assign to active students in branch/semester
                </label>
                <button type="submit" disabled={busy === 'create-fs'} className="w-full rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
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
                  {feeStructures.map((fs) => (
                    <tr key={fs.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{fs.name}</td>
                      <td className="px-4 py-2.5">{fs.category}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatPaiseInr(fs.amountPaise)}</td>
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
            <StatCard tag="Total" label="Assigned Fee Records" value={studentFees.length} accent="blue" icon={<Users className="h-5 w-5" />} />
            <StatCard tag="Cleared" label="Paid Records" value={studentFees.filter((f) => f.status === 'PAID').length} accent="green" icon={<CheckCircle2 className="h-5 w-5" />} />
            <StatCard tag="Pending" label="Unpaid / Partial" value={studentFees.filter((f) => f.status !== 'PAID').length} accent="amber" icon={<CreditCard className="h-5 w-5" />} />
          </div>

          <Card title="Assign Fee Structure to Specific Student" topAccent="cyan">
            <form onSubmit={(e) => void handleAssignToStudent(e)} className="flex flex-wrap gap-3 text-xs items-end">
              <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0">
                <label className="block font-semibold text-slate-600 mb-1">Fee Structure</label>
                <Select value={assignFsId} onChange={(e) => setAssignFsId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {feeStructures.map((fs) => <option key={fs.id} value={fs.id}>{fs.name} ({formatPaiseInr(fs.amountPaise)})</option>)}
                </Select>
              </div>
              <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0">
                <label className="block font-semibold text-slate-600 mb-1">Student</label>
                <Select value={assignStudentId} onChange={(e) => setAssignStudentId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {students.map((st) => <option key={st.id} value={st.id}>{st.rollNumber} — {st.name}</option>)}
                </Select>
              </div>
              <button type="submit" disabled={busy === 'assign-fee'} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white">
                Assign Fee
              </button>
            </form>
          </Card>

          <SectionHeader
            title="Student Fee Ledger"
            description="Persisted in Supabase `StudentFeeRecord`. Accounts can adjust dues or waive penalties with full audit logs."
            actions={
              <div className="flex flex-wrap gap-2">
                <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search roll no, name, fee..." className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">
                  <option value="all">All Statuses</option>
                  <option value="PAID">Paid</option>
                  <option value="UNPAID">Unpaid</option>
                  <option value="PARTIAL">Partial</option>
                </Select>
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
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredStudentFees.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-2.5 font-medium">{f.student?.rollNumber} — {f.student?.name}</td>
                    <td className="px-4 py-2.5">{f.feeName}</td>
                    <td className="px-4 py-2.5">{f.category}</td>
                    <td className="px-4 py-2.5 text-right">{formatPaiseInr(f.assignedPaise)}</td>
                    <td className="px-4 py-2.5 text-right text-emerald-700 font-semibold">{formatPaiseInr(f.paidPaise)}</td>
                    <td className="px-4 py-2.5 text-right text-rose-700 font-semibold">{formatPaiseInr(f.outstandingPaise)}</td>
                    <td className="px-4 py-2.5"><Badge tone={f.status === 'PAID' ? 'green' : 'amber'}>{f.status}</Badge></td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setAdjustModal({ fee: f, amountRupees: String(Math.round(f.assignedPaise / 100)), dueDate: f.dueDate, reason: '' })}
                        className="rounded border border-slate-300 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Adjust
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* FEE COLLECTION */}
      {tab === 'collection' && (
        <div className="space-y-6">
          <SectionHeader title="Fee Collection Monitor" description="Track verified collections vs pending dues." />
          <Card title="Cleared & Pending Collection Records" topAccent="cyan">
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Due Date</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {studentFees.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-2.5 font-medium">{f.student?.rollNumber} — {f.student?.name}</td>
                    <td className="px-4 py-2.5">{f.category}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatPaiseInr(f.assignedPaise)}</td>
                    <td className="px-4 py-2.5">{f.dueDate}</td>
                    <td className="px-4 py-2.5"><Badge tone={f.status === 'PAID' ? 'green' : 'amber'}>{f.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      {/* TRANSACTIONS & RAZORPAY ORDERS */}
      {tab === 'transactions' && (
        <div className="space-y-6">
          <SectionHeader title="Payment Transactions & Gateway Orders" description="Server-side Razorpay orders, verified payments, and refunds." />
          <Card title={`All Transactions (${transactions.length})`} topAccent="blue">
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
                {transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">{t.gatewayTxId}</td>
                    <td className="px-4 py-2.5">{t.student?.rollNumber} — {t.student?.name}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatPaiseInr(t.amountPaise)}</td>
                    <td className="px-4 py-2.5">{t.initiatedAt.slice(0, 16).replace('T', ' ')}</td>
                    <td className="px-4 py-2.5"><Badge tone={t.status === 'SUCCESSFUL' || t.status === 'RECONCILED' ? 'green' : t.status === 'FAILED' ? 'red' : 'amber'}>{t.status}</Badge></td>
                    <td className="px-4 py-2.5 font-mono">{t.receipt?.receiptNumber ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>

          <Card title={`Razorpay Gateway Orders (${orders.length})`} topAccent="cyan">
            {orders.length === 0 ? (
              <EmptyState title="No gateway orders yet" description="Orders initiated from Student Dashboard checkout appear here." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Order ID</th>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Fee</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Refund</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{o.orderId}</td>
                      <td className="px-4 py-2.5">{o.student?.rollNumber} — {o.student?.name}</td>
                      <td className="px-4 py-2.5">{o.studentFeeRecord?.feeName ?? '-'}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatPaiseInr(o.amountPaise)}</td>
                      <td className="px-4 py-2.5"><Badge tone={o.status === 'Paid' ? 'green' : o.status === 'Refunded' ? 'cyan' : 'amber'}>{o.status}</Badge></td>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{o.refundId ? `${o.refundId} (${formatPaiseInr(o.refundAmountPaise ?? 0)})` : '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        {o.status === 'Paid' && (
                          <button type="button" onClick={() => setRefundModal({ order: o, amountRupees: '', reason: '' })} className="rounded border border-amber-300 bg-amber-50 px-2 py-1 font-semibold text-amber-700">
                            Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </div>
      )}

      {/* RECONCILIATION */}
      {tab === 'reconciliation' && (
        <div className="space-y-6">
          <SectionHeader title="Payment Reconciliation" description="Resolve pending or mismatched gateway transactions server-side with mandatory audit trail." />
          {reconRequiredList.length === 0 ? (
            <EmptyState title="All transactions reconciled" description="No pending or mismatched gateway records require investigation." />
          ) : (
            <div className="space-y-4">
              {reconRequiredList.map((t) => (
                <Card
                  key={t.id}
                  title={`${t.gatewayTxId} — ${t.student?.rollNumber} (${t.student?.name})`}
                  topAccent="coral"
                  subtitle={`Amount: ${formatPaiseInr(t.amountPaise)}`}
                  action={<Badge>{t.status}</Badge>}
                >
                  <p className="text-xs text-slate-600 mb-3">{t.reconciliationNote}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input value={reconNotes[t.id] ?? ''} onChange={(e) => setReconNotes((p) => ({ ...p, [t.id]: e.target.value }))} placeholder="Enter reconciliation audit reason..." className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                    <button type="button" disabled={busy === `recon-${t.id}`} onClick={() => void handleReconcile(t.id, 'RECONCILED')} className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                      Verify &amp; Reconcile Paid
                    </button>
                    <button type="button" disabled={busy === `recon-${t.id}`} onClick={() => void handleReconcile(t.id, 'FAILED')} className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700">
                      Mark Failed
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* RECEIPTS */}
      {tab === 'receipts' && (
        <div className="space-y-6">
          <SectionHeader title="Verified Payment Receipts" description="PDF receipts stored in Supabase Private Storage upon verified settlement." />
          <Card title={`Issued Receipts (${receipts.length})`} topAccent="green">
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
                {receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">{r.receiptNumber}</td>
                    <td className="px-4 py-2.5">{r.student?.rollNumber} — {r.student?.name}</td>
                    <td className="px-4 py-2.5">{r.feeName}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatPaiseInr(r.amountPaise)}</td>
                    <td className="px-4 py-2.5">{r.issuedAt.slice(0, 10)}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                      {r.signedUrl && (
                        <a href={r.signedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center rounded px-2 py-1 text-[#0061F2] font-semibold hover:bg-blue-50 hover:underline">
                          Download PDF
                        </a>
                      )}
                      <button type="button" onClick={() => setPreviewReceipt(r)} className="inline-flex items-center rounded px-2 py-1 text-slate-700 font-semibold hover:bg-slate-100 hover:underline">
                        View
                      </button>
                    </td>
                  </tr>
                ))}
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
            description="Collection, outstanding dues, and transaction summary directly from Supabase."
            actions={
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    'accounts_collection_report.csv',
                    ['Roll No', 'Student', 'Fee Name', 'Category', 'Assigned INR', 'Paid INR', 'Outstanding INR', 'Status'],
                    studentFees.map((f) => [
                      f.student?.rollNumber ?? '',
                      f.student?.name ?? '',
                      f.feeName,
                      f.category,
                      Math.round(f.assignedPaise / 100),
                      Math.round(f.paidPaise / 100),
                      Math.round(f.outstandingPaise / 100),
                      f.status,
                    ]),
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
            <StatCard loading={loading} tag="Collection" label="Collection Rate" value={`${totalAssignedPaise > 0 ? Math.round((totalCollectedPaise / totalAssignedPaise) * 100) : 0}%`} progress={totalAssignedPaise > 0 ? Math.round((totalCollectedPaise / totalAssignedPaise) * 100) : 0} icon={<BarChart3 className="h-5 w-5" />} accent="green" />
            <StatCard loading={loading} tag="Verified" label="Successful / Reconciled Tx" value={transactions.filter((t) => t.status === 'SUCCESSFUL' || t.status === 'RECONCILED').length} icon={<CheckCircle2 className="h-5 w-5" />} accent="blue" />
            <StatCard loading={loading} tag="Exceptions" label="Pending / Failed Tx" value={transactions.filter((t) => t.status === 'PENDING' || t.status === 'FAILED' || t.status === 'RECONCILIATION_REQUIRED').length} icon={<ShieldAlert className="h-5 w-5" />} accent="coral" />
          </div>
        </div>
      )}

      {/* FINANCIAL AUDIT */}
      {tab === 'audit' && (
        <div className="space-y-6">
          <SectionHeader title="Financial Audit Log" description="Immutable Accounts audit events stored in PostgreSQL." />
          <Card title={`Accounts Audit Events (${auditLogs.length})`} topAccent="blue">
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
                {auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{a.timestamp.slice(0, 16).replace('T', ' ')}</td>
                    <td className="px-4 py-2.5 font-medium">{a.actorName}</td>
                    <td className="px-4 py-2.5"><Badge tone="blue">{a.action}</Badge></td>
                    <td className="px-4 py-2.5 text-slate-600">{a.details}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        </div>
      )}

      <Modal open={!!adjustModal} onClose={() => setAdjustModal(null)} title="Adjust Student Fee Balance" maxWidth="max-w-md">
        {adjustModal && (
          <form onSubmit={(e) => void handleAdjustFeeSubmit(e)} className="space-y-3 text-xs">
            <p className="text-slate-600">Adjust <strong>{adjustModal.fee.feeName}</strong> for {adjustModal.fee.student?.rollNumber} — {adjustModal.fee.student?.name}</p>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Adjusted Assigned Amount (INR)</label>
              <input type="number" min={0} value={adjustModal.amountRupees} onChange={(e) => setAdjustModal({ ...adjustModal, amountRupees: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-2" required />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Due Date</label>
              <input type="date" value={adjustModal.dueDate} onChange={(e) => setAdjustModal({ ...adjustModal, dueDate: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Audit Reason *</label>
              <input value={adjustModal.reason} onChange={(e) => setAdjustModal({ ...adjustModal, reason: e.target.value })} placeholder="Scholarship waiver / penalty correction" className="w-full rounded border border-slate-300 px-3 py-2" required />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjustModal(null)} className="rounded border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
              <button type="submit" disabled={busy === 'adjust-fee'} className="rounded bg-[#0061F2] px-3 py-1.5 font-semibold text-white">Save Adjustment</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!previewReceipt} onClose={() => setPreviewReceipt(null)} title="Payment Receipt" maxWidth="max-w-lg">
        {previewReceipt && (
          <div className="space-y-3 text-xs">
            <p><strong>Receipt No:</strong> <span className="font-mono">{previewReceipt.receiptNumber}</span></p>
            <p><strong>Student:</strong> {previewReceipt.student?.rollNumber} — {previewReceipt.student?.name}</p>
            <p><strong>Fee:</strong> {previewReceipt.feeName} ({previewReceipt.category})</p>
            <p><strong>Amount:</strong> {formatPaiseInr(previewReceipt.amountPaise)}</p>
            {previewReceipt.signedUrl && (
              <a href={previewReceipt.signedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white">
                <Download className="h-3.5 w-3.5" /> Download PDF Receipt
              </a>
            )}
          </div>
        )}
      </Modal>

      <Modal open={!!refundModal} onClose={() => setRefundModal(null)} title="Issue Razorpay Refund" maxWidth="max-w-md">
        {refundModal && (
          <form className="space-y-4 text-xs" onSubmit={(e) => void handleRefundSubmit(e)}>
            <p className="text-slate-600">
              Refund order <strong className="font-mono">{refundModal.order.orderId}</strong> ({refundModal.order.studentFeeRecord?.feeName}, {formatPaiseInr(refundModal.order.amountPaise)}).
            </p>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Refund Amount (INR; blank = full)</label>
              <input type="number" min={1} value={refundModal.amountRupees} onChange={(e) => setRefundModal({ ...refundModal, amountRupees: e.target.value })} placeholder={`Full (${Math.round(refundModal.order.amountPaise / 100)})`} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Reason (audit trail)</label>
              <input value={refundModal.reason} onChange={(e) => setRefundModal({ ...refundModal, reason: e.target.value })} placeholder="Duplicate payment / withdrawal" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRefundModal(null)} className="rounded border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
              <button type="submit" disabled={busy === 'refund'} className="rounded bg-amber-600 px-3 py-1.5 font-semibold text-white">Confirm Refund</button>
            </div>
          </form>
        )}
      </Modal>
    </DashboardShell>
  );
}
