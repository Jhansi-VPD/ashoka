'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  BarChart3,
  Calendar,
  CheckCircle2,
  CreditCard,
  Download,
  Edit3,
  FileCheck2,
  GitCompare,
  LayoutDashboard,
  Receipt as ReceiptIcon,
  RefreshCw,
  Settings,
  ShieldAlert,
  Trash2,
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
  deleteFeeStructureApi,
  fetchBackendNotificationsApi,
  fetchMasterRefsApi,
  getFeeCollectionReportApi,
  listAllReceiptsAdminApi,
  listAuditLogsApi,
  listFeeStructuresApi,
  listFeeStructuresPageApi,
  listFeeTransactionsAdminApi,
  listFeeTransactionsPageApi,
  listRazorpayOrdersAdminApi,
  listRazorpayOrdersPageApi,
  listStudentFeesAdminApi,
  listStudentFeesPageApi,
  listAllReceiptsPageApi,
  listAuditLogsPageApi,
  type PaginatedResult,
  listStudentsAdminApi,
  markBackendNotificationReadApi,
  MasterRefsPayload,
  PaymentOrderApi,
  PaymentTransactionApi,
  ReceiptApi,
  recordOfflinePaymentApi,
  refundRazorpayPaymentAdminApi,
  resolveFeeReconciliationAdminApi,
  StudentFeeDueApi,
  StudentMeApi,
  updateFeeStructureApi,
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

// MR-P2-03: each dashboard dataset is loaded, tracked, and retried independently
// so one failed request never masquerades as a zero balance.
type AccountsDatasetKey =
  | 'structures'
  | 'fees'
  | 'transactions'
  | 'receipts'
  | 'report'
  | 'notifications'
  | 'masterRefs'
  | 'students'
  | 'orders'
  | 'audit';

type AccountsDatasetStatus = 'idle' | 'loading' | 'success' | 'error';

const DATASET_LABELS: Record<AccountsDatasetKey, string> = {
  structures: 'Fee structures',
  fees: 'Student fee records',
  transactions: 'Transactions',
  receipts: 'Receipts',
  report: 'Collection report',
  notifications: 'Notifications',
  masterRefs: 'Academic master data',
  students: 'Students',
  orders: 'Gateway orders',
  audit: 'Audit log',
};

function DatasetUnavailable({ datasetKey, onRetry }: { datasetKey: AccountsDatasetKey; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
      <span>
        <strong>Data unavailable:</strong> {DATASET_LABELS[datasetKey]} could not be loaded. Figures depending on this data are not shown as zero.
      </span>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-semibold underline">
        <RefreshCw className="h-3.5 w-3.5" /> Retry {DATASET_LABELS[datasetKey]}
      </button>
    </div>
  );
}

// MR-P2-01: shared pager for server-paginated tables (page info + Prev/Next).
function TablePager({
  page,
  totalPages,
  total,
  disabled,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  disabled?: boolean;
  onPage: (page: number) => void;
}) {
  const btn = 'rounded border border-slate-300 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-xs text-slate-600">
      <span>
        Page {page} of {totalPages} · {total} record(s)
      </span>
      <span className="space-x-2">
        <button type="button" className={btn} disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button type="button" className={btn} disabled={disabled || page >= totalPages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </span>
    </div>
  );
}

export default function AccountsDashboardPage() {
  const { currentUser, apiToken } = useCms();
  const canLoadAccounts = Boolean(
    apiToken && currentUser && (currentUser.role === 'accounts' || currentUser.role === 'admin'),
  );
  const [tab, setTab] = useState('overview');
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [datasetStatus, setDatasetStatus] = useState<Partial<Record<AccountsDatasetKey, AccountsDatasetStatus>>>({});
  const [datasetErrors, setDatasetErrors] = useState<Partial<Record<AccountsDatasetKey, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const [refs, setRefs] = useState<MasterRefsPayload | null>(null);
  const [feeStructures, setFeeStructures] = useState<BackendFeeStructure[]>([]);
  const [studentFees, setStudentFees] = useState<BackendStudentFee[]>([]);
  const [students, setStudents] = useState<StudentMeApi[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransactionApi[]>([]);
  const [, setOrders] = useState<PaymentOrderApi[]>([]);
  const [receipts, setReceipts] = useState<BackendReceipt[]>([]);
  const [, setAuditLogs] = useState<BackendAudit[]>([]);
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
  const [offlinePayModal, setOfflinePayModal] = useState<{
    fee: BackendStudentFee;
    paymentMode: 'CASH' | 'DD' | 'CHALLAN' | 'NEFT' | 'UPI_COUNTER';
    referenceNumber: string;
    paymentDate: string;
    amountRupees: string;
    remarks: string;
  } | null>(null);
  const [editStructureModal, setEditStructureModal] = useState<{
    fs: BackendFeeStructure;
    name: string;
    amountRupees: string;
    dueDate: string;
    description: string;
    status: 'Active' | 'Archived';
  } | null>(null);
  const [deleteStructureModal, setDeleteStructureModal] = useState<BackendFeeStructure | null>(null);
  const [refundModal, setRefundModal] = useState<{ order: PaymentOrderApi; amountRupees: string; reason: string } | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<BackendReceipt | null>(null);

  // Filters & notes
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [reconNotes, setReconNotes] = useState<Record<string, string>>({});
  const [reconGatewayRefs, setReconGatewayRefs] = useState<Record<string, string>>({});

  // MR-P2-01: server-paginated table state (separate from the global datasets
  // above, which still feed Overview aggregates and remain unchanged).
  const PAGE_SIZE = 25;
  const [structureRows, setStructureRows] = useState<BackendFeeStructure[]>([]);
  const [structureTotal, setStructureTotal] = useState(0);
  const [structurePage, setStructurePage] = useState(1);
  const [ledgerRows, setLedgerRows] = useState<BackendStudentFee[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerCategory, setLedgerCategory] = useState('');
  const [txRows, setTxRows] = useState<PaymentTransactionApi[]>([]);
  const [txTotal, setTxTotal] = useState(0);
  const [txPage, setTxPage] = useState(1);
  const [txSearch, setTxSearch] = useState('');
  const [txStatus, setTxStatus] = useState('all');
  const [orderRows, setOrderRows] = useState<PaymentOrderApi[]>([]);
  const [orderTotal, setOrderTotal] = useState(0);
  const [orderPage, setOrderPage] = useState(1);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('all');
  const [receiptRows, setReceiptRows] = useState<BackendReceipt[]>([]);
  const [receiptTotal, setReceiptTotal] = useState(0);
  const [receiptPage, setReceiptPage] = useState(1);
  const [receiptSearch, setReceiptSearch] = useState('');
  const [receiptCategory, setReceiptCategory] = useState('');
  const [auditRows, setAuditRows] = useState<BackendAudit[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditSearch, setAuditSearch] = useState('');
  const [tableBusy, setTableBusy] = useState<Record<string, boolean>>({});
  const [tableErrors, setTableErrors] = useState<Record<string, boolean>>({});

  const lastAccountsTokenRef = useRef<string | null>(null);
  const lastAccountsSecondaryTokenRef = useRef<string | null>(null);

  const recordDatasetSuccess = useCallback((key: AccountsDatasetKey) => {
    setDatasetStatus((prev) => ({ ...prev, [key]: 'success' }));
    setDatasetErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const recordDatasetError = useCallback((key: AccountsDatasetKey, err: unknown) => {
    // Full detail stays in the console for diagnosis; the dashboard only ever
    // shows the generic per-dataset unavailable state (no raw error payloads).
    console.error(`Accounts: ${DATASET_LABELS[key]} failed to load`, err);
    setDatasetStatus((prev) => ({ ...prev, [key]: 'error' }));
    setDatasetErrors((prev) => ({ ...prev, [key]: `${DATASET_LABELS[key]} data is unavailable.` }));
  }, []);

  // Explicit per-request handling: each dataset loads, succeeds, or fails on its
  // own — a failure never overwrites other datasets and never looks like zero.
  const runDatasetFetch = useCallback(
    async <T,>(key: AccountsDatasetKey, fetcher: () => Promise<T>, apply: (value: T) => void): Promise<boolean> => {
      setDatasetStatus((prev) => ({ ...prev, [key]: 'loading' }));
      try {
        const value = await fetcher();
        apply(value);
        recordDatasetSuccess(key);
        return true;
      } catch (err) {
        recordDatasetError(key, err);
        return false;
      }
    },
    [recordDatasetSuccess, recordDatasetError],
  );

  const applyMasterRefs = useCallback((mr: MasterRefsPayload) => {
    setRefs(mr);
    setFeeAyId((prev) => prev || (mr.academicYears.find((y) => y.isCurrent)?.id ?? mr.academicYears[0]?.id ?? ''));
    setFeeCourseId((prev) => prev || (mr.courses[0]?.id ?? ''));
    setFeeBranchId((prev) => prev || (mr.branches[0]?.id ?? ''));
    setFeeSemesterId((prev) => prev || (mr.semesters[0]?.id ?? ''));
  }, []);

  const applyStudents = useCallback((res: Awaited<ReturnType<typeof listStudentsAdminApi>>) => {
    setStudents(res.data);
    setAssignStudentId((prev) => prev || (res.data[0]?.id ?? ''));
  }, []);

  const loadAccountsCore = useCallback(async () => {
    if (!canLoadAccounts || !apiToken) {
      setLoading(false);
      return;
    }
    return dedupePortalLoad(`accounts-core:${apiToken}`, async () => {
      setLoading(true);
      try {
        await Promise.all([
          runDatasetFetch('structures', () => listFeeStructuresApi(), (value) => {
            setFeeStructures(value);
            const active = value.filter((f) => f.status !== 'Archived');
            setAssignFsId((prev) =>
              prev && active.some((f) => f.id === prev) ? prev : (active[0]?.id ?? ''),
            );
          }),
          runDatasetFetch('fees', () => listStudentFeesAdminApi(), setStudentFees),
          runDatasetFetch('transactions', () => listFeeTransactionsAdminApi(), setTransactions),
          runDatasetFetch('receipts', () => listAllReceiptsAdminApi(), setReceipts),
          runDatasetFetch('report', () => getFeeCollectionReportApi(), setReportSummary),
          runDatasetFetch('notifications', () => fetchBackendNotificationsApi(), setBeNotifications),
        ]);
      } finally {
        setLoading(false);
      }
    });
  }, [apiToken, canLoadAccounts, runDatasetFetch]);

  const loadAccountsSecondary = useCallback(async () => {
    if (!canLoadAccounts || !apiToken) return;
    return dedupePortalLoad(`accounts-secondary:${apiToken}`, async () => {
      await Promise.all([
        runDatasetFetch('masterRefs', () => fetchMasterRefsApi(), applyMasterRefs),
        runDatasetFetch('students', () => listStudentsAdminApi(100), applyStudents),
        runDatasetFetch('orders', () => listRazorpayOrdersAdminApi(), setOrders),
        runDatasetFetch('audit', () => listAuditLogsApi('Accounts'), setAuditLogs),
      ]);
    });
  }, [apiToken, canLoadAccounts, runDatasetFetch, applyMasterRefs, applyStudents]);

  const loadAllAccounts = useCallback(async () => {
    await Promise.all([loadAccountsCore(), loadAccountsSecondary()]);
  }, [loadAccountsCore, loadAccountsSecondary]);

  // Independent per-dataset retry: refetches only the failed dataset.
  const retryDataset = useCallback(
    async (key: AccountsDatasetKey) => {
      switch (key) {
        case 'structures':
          await runDatasetFetch('structures', () => listFeeStructuresApi(), (value) => {
            setFeeStructures(value);
            setAssignFsId((prev) => prev || (value[0]?.id ?? ''));
          });
          break;
        case 'fees':
          await runDatasetFetch('fees', () => listStudentFeesAdminApi(), setStudentFees);
          break;
        case 'transactions':
          await runDatasetFetch('transactions', () => listFeeTransactionsAdminApi(), setTransactions);
          break;
        case 'receipts':
          await runDatasetFetch('receipts', () => listAllReceiptsAdminApi(), setReceipts);
          break;
        case 'report':
          await runDatasetFetch('report', () => getFeeCollectionReportApi(), setReportSummary);
          break;
        case 'notifications':
          await runDatasetFetch('notifications', () => fetchBackendNotificationsApi(), setBeNotifications);
          break;
        case 'masterRefs':
          await runDatasetFetch('masterRefs', () => fetchMasterRefsApi(), applyMasterRefs);
          break;
        case 'students':
          await runDatasetFetch('students', () => listStudentsAdminApi(100), applyStudents);
          break;
        case 'orders':
          await runDatasetFetch('orders', () => listRazorpayOrdersAdminApi(), setOrders);
          break;
        case 'audit':
          await runDatasetFetch('audit', () => listAuditLogsApi('Accounts'), setAuditLogs);
          break;
      }
    },
    [runDatasetFetch, applyMasterRefs, applyStudents],
  );

  // MR-P2-01: paginated table fetches. Failures are tracked per table and shown
  // with DatasetUnavailable in that table's section; global dataset state and
  // calculations are untouched (these rows are table-local views).
  const fetchTablePage = useCallback(
    async <T,>(tableKey: string, fetcher: () => Promise<PaginatedResult<T>>, apply: (res: PaginatedResult<T>) => void): Promise<boolean> => {
      if (!canLoadAccounts) return false;
      setTableBusy((prev) => ({ ...prev, [tableKey]: true }));
      try {
        const res = await fetcher();
        // Defensive: a stale/legacy backend returning a bare array must surface
        // as this table's unavailable state, never as a render crash.
        if (!res || !Array.isArray(res.data)) throw new Error('Unexpected paginated response shape');
        apply(res);
        setTableErrors((prev) => {
          if (!prev[tableKey]) return prev;
          const next = { ...prev };
          delete next[tableKey];
          return next;
        });
        return true;
      } catch (err) {
        console.error(`Accounts: ${tableKey} page failed to load`, err);
        setTableErrors((prev) => ({ ...prev, [tableKey]: true }));
        return false;
      } finally {
        setTableBusy((prev) => ({ ...prev, [tableKey]: false }));
      }
    },
    [canLoadAccounts],
  );

  const fetchStructuresPage = useCallback(
    () =>
      fetchTablePage('structures', () => listFeeStructuresPageApi({ page: structurePage, size: PAGE_SIZE }), (res) => {
        setStructureRows(res.data);
        setStructureTotal(res.total);
      }),
    [fetchTablePage, structurePage],
  );

  const fetchLedgerPage = useCallback(
    () =>
      fetchTablePage(
        'ledger',
        () =>
          listStudentFeesPageApi({
            page: ledgerPage,
            size: PAGE_SIZE,
            search: searchQuery || undefined,
            status: statusFilter !== 'all' ? statusFilter : undefined,
            category: ledgerCategory || undefined,
          }),
        (res) => {
          setLedgerRows(res.data as unknown as BackendStudentFee[]);
          setLedgerTotal(res.total);
        },
      ),
    [fetchTablePage, ledgerPage, searchQuery, statusFilter, ledgerCategory],
  );

  const fetchTxPage = useCallback(
    () =>
      fetchTablePage(
        'transactions',
        () =>
          listFeeTransactionsPageApi({
            page: txPage,
            size: PAGE_SIZE,
            search: txSearch || undefined,
            status: txStatus !== 'all' ? txStatus : undefined,
          }),
        (res) => {
          setTxRows(res.data);
          setTxTotal(res.total);
        },
      ),
    [fetchTablePage, txPage, txSearch, txStatus],
  );

  const fetchOrderPage = useCallback(
    () =>
      fetchTablePage(
        'orders',
        () =>
          listRazorpayOrdersPageApi({
            page: orderPage,
            size: PAGE_SIZE,
            search: orderSearch || undefined,
            status: orderStatus !== 'all' ? orderStatus : undefined,
          }),
        (res) => {
          setOrderRows(res.data);
          setOrderTotal(res.total);
        },
      ),
    [fetchTablePage, orderPage, orderSearch, orderStatus],
  );

  const fetchReceiptsPage = useCallback(
    () =>
      fetchTablePage(
        'receipts',
        () =>
          listAllReceiptsPageApi({
            page: receiptPage,
            size: PAGE_SIZE,
            search: receiptSearch || undefined,
            category: receiptCategory || undefined,
          }),
        (res) => {
          setReceiptRows(res.data as unknown as BackendReceipt[]);
          setReceiptTotal(res.total);
        },
      ),
    [fetchTablePage, receiptPage, receiptSearch, receiptCategory],
  );

  const fetchAuditPage = useCallback(
    () =>
      fetchTablePage('audit', () => listAuditLogsPageApi('Accounts', { page: auditPage, size: PAGE_SIZE, search: auditSearch || undefined }), (res) => {
        setAuditRows(res.data);
        setAuditTotal(res.total);
      }),
    [fetchTablePage, auditPage, auditSearch],
  );

  useEffect(() => {
    if (!canLoadAccounts || tab !== 'feeconfig') return;
    const t = window.setTimeout(() => void fetchStructuresPage(), 250);
    return () => window.clearTimeout(t);
  }, [canLoadAccounts, tab, fetchStructuresPage]);

  useEffect(() => {
    if (!canLoadAccounts || tab !== 'studentfees') return;
    const t = window.setTimeout(() => void fetchLedgerPage(), 250);
    return () => window.clearTimeout(t);
  }, [canLoadAccounts, tab, fetchLedgerPage]);

  useEffect(() => {
    if (!canLoadAccounts || tab !== 'transactions') return;
    const t = window.setTimeout(() => {
      void fetchTxPage();
      void fetchOrderPage();
    }, 250);
    return () => window.clearTimeout(t);
  }, [canLoadAccounts, tab, fetchTxPage, fetchOrderPage]);

  useEffect(() => {
    if (!canLoadAccounts || tab !== 'receipts') return;
    const t = window.setTimeout(() => void fetchReceiptsPage(), 250);
    return () => window.clearTimeout(t);
  }, [canLoadAccounts, tab, fetchReceiptsPage]);

  useEffect(() => {
    if (!canLoadAccounts || tab !== 'audit') return;
    const t = window.setTimeout(() => void fetchAuditPage(), 250);
    return () => window.clearTimeout(t);
  }, [canLoadAccounts, tab, fetchAuditPage]);

  useEffect(() => {
    if (!canLoadAccounts) return;
    if (apiToken && lastAccountsTokenRef.current === apiToken) return;
    const id = window.setTimeout(() => {
      if (apiToken) {
        if (lastAccountsTokenRef.current === apiToken) return;
        lastAccountsTokenRef.current = apiToken;
      }
      void loadAccountsCore();
    }, 0);
    return () => window.clearTimeout(id);
  }, [apiToken, canLoadAccounts, loadAccountsCore]);

  useEffect(() => {
    if (!canLoadAccounts || !apiToken || tab === 'overview') return;
    if (lastAccountsSecondaryTokenRef.current === apiToken) return;
    const id = window.setTimeout(() => {
      if (lastAccountsSecondaryTokenRef.current === apiToken) return;
      lastAccountsSecondaryTokenRef.current = apiToken;
      void loadAccountsSecondary();
    }, 0);
    return () => window.clearTimeout(id);
  }, [apiToken, canLoadAccounts, tab, loadAccountsSecondary]);

  const failedDatasets = (Object.keys(DATASET_LABELS) as AccountsDatasetKey[]).filter((key) => Boolean(datasetErrors[key]));
  // Financial totals have two server sources (collection report, fee ledger).
  // They are genuinely unavailable only when both failed — never shown as zero.
  const financialsUnavailable = Boolean(datasetErrors.fees && datasetErrors.report);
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
    { id: 'reconciliation', label: 'Reconciliation', icon: <GitCompare className="h-4 w-4" />, ...(datasetErrors.transactions ? {} : { badge: reconRequiredList.length }) },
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
      await fetchStructuresPage();
      setToast('Versioned fee structure persisted to Supabase PostgreSQL.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to create fee structure.');
    } finally {
      setBusy(null);
    }
  };

  const handleAssignToStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignFsId || !assignStudentId) {
      setToast('Select both a fee structure and a student before assigning.');
      return;
    }
    setBusy('assign-fee');
    try {
      const res = await assignStudentFeesApi({ feeStructureId: assignFsId, studentIds: [assignStudentId] });
      await Promise.all([loadAllAccounts(), fetchLedgerPage()]);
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
      await fetchLedgerPage();
      setToast('Student fee balance adjusted and audited in PostgreSQL.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Adjustment failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleOfflinePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offlinePayModal) return;
    const rupees = Number(offlinePayModal.amountRupees);
    const amountPaise = Math.round(rupees * 100);
    if (Number.isNaN(rupees) || amountPaise <= 0 || amountPaise > offlinePayModal.fee.outstandingPaise) {
      setToast('Payment amount must be positive and cannot exceed the outstanding fee balance.');
      return;
    }
    if (offlinePayModal.paymentMode !== 'CASH' && !offlinePayModal.referenceNumber.trim()) {
      setToast(`Reference / DD / Challan number is required for ${offlinePayModal.paymentMode} payment.`);
      return;
    }
    setBusy('offline-pay');
    try {
      const res = await recordOfflinePaymentApi(offlinePayModal.fee.id, {
        paymentMode: offlinePayModal.paymentMode,
        referenceNumber: offlinePayModal.referenceNumber.trim() || undefined,
        paymentDate: offlinePayModal.paymentDate || undefined,
        amountPaise,
        remarks: offlinePayModal.remarks.trim() || undefined,
      });
      setOfflinePayModal(null);
      await Promise.all([loadAllAccounts(), fetchLedgerPage()]);
      setToast(`Offline payment recorded. Receipt ${res.receipt.receiptNumber} issued.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to record offline payment.');
    } finally {
      setBusy(null);
    }
  };

  const handleEditStructureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStructureModal) return;
    const rupees = Number(editStructureModal.amountRupees);
    if (!editStructureModal.name.trim() || Number.isNaN(rupees) || rupees <= 0) {
      setToast('Provide a valid fee structure name and positive amount.');
      return;
    }
    setBusy('edit-fs');
    try {
      await updateFeeStructureApi(editStructureModal.fs.id, {
        name: editStructureModal.name.trim(),
        amountPaise: Math.round(rupees * 100),
        dueDate: editStructureModal.dueDate,
        description: editStructureModal.description.trim() || undefined,
        status: editStructureModal.status,
      });
      setEditStructureModal(null);
      await Promise.all([loadAllAccounts(), fetchStructuresPage()]);
      setToast('Fee structure updated.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Failed to update fee structure.');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleStructureStatus = async (fs: BackendFeeStructure) => {
    const nextStatus = fs.status === 'Archived' ? 'Active' : 'Archived';
    setBusy(`toggle-fs-${fs.id}`);
    try {
      await updateFeeStructureApi(fs.id, { status: nextStatus });
      await Promise.all([loadAllAccounts(), fetchStructuresPage()]);
      setToast(`Fee structure "${fs.name}" marked ${nextStatus}.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to update fee structure status.');
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteStructureConfirm = async () => {
    if (!deleteStructureModal) return;
    setBusy('delete-fs');
    try {
      await deleteFeeStructureApi(deleteStructureModal.id);
      setDeleteStructureModal(null);
      await Promise.all([loadAllAccounts(), fetchStructuresPage()]);
      setToast('Unused fee structure deleted.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Cannot delete fee structure.');
    } finally {
      setBusy(null);
    }
  };

  const handleReconcile = async (txId: string, resolution: 'RECONCILED' | 'FAILED') => {
    const note = reconNotes[txId]?.trim() ?? '';
    const gatewayReference = reconGatewayRefs[txId]?.trim() ?? '';
    if (note.length < 6) {
      setToast('Enter a detailed reconciliation reason (at least 6 characters).');
      return;
    }
    if (resolution === 'RECONCILED' && !gatewayReference) {
      setToast('Enter the structured gateway/bank reference before reconciling as paid.');
      return;
    }
    setBusy(`recon-${txId}`);
    try {
      await resolveFeeReconciliationAdminApi(txId, resolution, note, gatewayReference || undefined);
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
      {failedDatasets.length > 0 && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          <span>
            <strong>Data unavailable:</strong> {failedDatasets.map((key) => DATASET_LABELS[key]).join(', ')} could not be loaded. Successful sections remain shown; failed sections are identified where they appear.
          </span>
          <button type="button" onClick={() => void loadAllAccounts()} className="inline-flex items-center gap-1 font-semibold underline">
            <RefreshCw className="h-3.5 w-3.5" /> Retry all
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
            <StatCard tag="Assigned Fees" label="Total Assigned Dues" value={financialsUnavailable && !loading ? 'Unavailable' : formatPaiseInr(totalAssignedPaise)} subtext={datasetErrors.fees ? 'Fee record count unavailable' : `${studentFees.length} student fee record(s)`} progress={100} icon={<FileCheck2 className="h-5 w-5" />} loading={loading} accent="blue" onClick={() => setTab('studentfees')} />
            <StatCard tag="Verified Collection" label="Total Collected" value={financialsUnavailable && !loading ? 'Unavailable' : formatPaiseInr(totalCollectedPaise)} subtext={datasetErrors.receipts ? 'Receipt count unavailable' : `${receipts.length} official receipt(s)`} progress={totalAssignedPaise > 0 ? Math.round((totalCollectedPaise / totalAssignedPaise) * 100) : 0} icon={<CheckCircle2 className="h-5 w-5" />} loading={loading} accent="green" onClick={() => setTab('receipts')} />
            <StatCard tag="Outstanding" label="Pending Student Dues" value={financialsUnavailable && !loading ? 'Unavailable' : formatPaiseInr(totalOutstandingPaise)} subtext={datasetErrors.fees ? 'Fee record count unavailable' : `${studentFees.filter((f) => f.status !== 'PAID').length} unpaid record(s)`} progress={totalAssignedPaise > 0 ? Math.round((totalOutstandingPaise / totalAssignedPaise) * 100) : 0} icon={<CreditCard className="h-5 w-5" />} loading={loading} accent="amber" onClick={() => setTab('collection')} />
            <StatCard tag="Reconciliation" label="Gateway Exceptions" value={datasetErrors.transactions && !loading ? 'Unavailable' : reconRequiredList.length} subtext={datasetErrors.transactions ? 'Transaction data unavailable' : 'Pending or mismatched events'} progress={transactions.length > 0 ? Math.round(((transactions.length - reconRequiredList.length) / transactions.length) * 100) : 100} icon={<GitCompare className="h-5 w-5" />} loading={loading} accent={reconRequiredList.length > 0 ? 'coral' : 'cyan'} onClick={() => setTab('reconciliation')} />
          </div>

          <WelcomeBanner
            name={currentUser?.name ?? 'Accounts Officer'}
            subtitle="Accounts & Finance Control Center · Direct PostgreSQL Fee Ledger, Gateway Verification & Receipts"
            meta={loading ? 'Refreshing ledger...' : financialsUnavailable || datasetErrors.transactions ? 'Some Accounts data is unavailable — see the alert above. Successful sections remain shown.' : `Collection Rate: ${totalAssignedPaise > 0 ? Math.round((totalCollectedPaise / totalAssignedPaise) * 100) : 0}% · Transactions: ${transactions.length}`}
            ctaLabel={reconRequiredList.length > 0 ? 'Resolve Reconciliation Queue' : 'Configure Fee Structures'}
            onCtaClick={() => setTab(reconRequiredList.length > 0 ? 'reconciliation' : 'feeconfig')}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card title="Category-wise Collection" topAccent="amber">
              {datasetErrors.fees ? (
                <DatasetUnavailable datasetKey="fees" onRetry={() => void retryDataset('fees')} />
              ) : (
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
              )}
            </Card>

            <div className="space-y-3">
              <ActionTile tone="blue" icon={<Settings className="h-5 w-5" />} title="Fee Configuration" subtitle={datasetErrors.structures ? 'Data unavailable' : `${feeStructures.length} fee structure(s)`} onClick={() => setTab('feeconfig')} />
              <ActionTile tone="amber" icon={<Activity className="h-5 w-5" />} title="Payment Transactions" subtitle={datasetErrors.transactions ? 'Data unavailable' : `${transactions.length} gateway transaction(s)`} onClick={() => setTab('transactions')} />
              <ActionTile tone="coral" icon={<GitCompare className="h-5 w-5" />} title="Payment Reconciliation" subtitle={datasetErrors.transactions ? 'Data unavailable' : `${reconRequiredList.length} item(s) awaiting resolution`} onClick={() => setTab('reconciliation')} />
              <ActionTile tone="cyan" icon={<ReceiptIcon className="h-5 w-5" />} title="Official Receipts" subtitle={datasetErrors.receipts ? 'Data unavailable' : `${receipts.length} verified receipts`} onClick={() => setTab('receipts')} />
            </div>

            <div className="space-y-3">
              {datasetErrors.notifications && <DatasetUnavailable datasetKey="notifications" onRetry={() => void retryDataset('notifications')} />}
              <NotificationTimeline
                items={normalizedNotifs}
                userId={currentUser?.id ?? ''}
                onMarkRead={(id) => void markBackendNotificationReadApi(id.replace(/^be-/, '')).then(() => loadAllAccounts()).catch(() => {})}
                onViewAll={() => setTab('audit')}
              />
            </div>
          </div>
        </div>
      )}

      {/* FEE CONFIGURATION */}
      {tab === 'feeconfig' && (
        <div className="space-y-6">
          <SectionHeader title="Versioned Fee Configuration" description="Creates FeeStructure and optionally assigns dues across active students in the selected branch/semester." />
          {datasetErrors.masterRefs && <DatasetUnavailable datasetKey="masterRefs" onRetry={() => void retryDataset('masterRefs')} />}
          {datasetErrors.structures && <DatasetUnavailable datasetKey="structures" onRetry={() => void retryDataset('structures')} />}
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
              {tableErrors.structures && <DatasetUnavailable datasetKey="structures" onRetry={() => void fetchStructuresPage()} />}
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Fee Structure</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5">Due Date</th>
                    <th className="px-4 py-2.5">Version</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {structureRows.map((fs) => {
                    const isArchived = fs.status === 'Archived';
                    return (
                      <tr key={fs.id} className={isArchived ? 'opacity-70 bg-slate-50/60' : undefined}>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{fs.name}</td>
                        <td className="px-4 py-2.5">{fs.category}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{formatPaiseInr(fs.amountPaise)}</td>
                        <td className="px-4 py-2.5">{fs.dueDate}</td>
                        <td className="px-4 py-2.5"><Badge tone="blue">{fs.version}</Badge></td>
                        <td className="px-4 py-2.5">
                          <Badge tone={isArchived ? 'amber' : 'green'}>{fs.status ?? 'Active'}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEditStructureModal({
                                  fs,
                                  name: fs.name,
                                  amountRupees: String(Math.round(fs.amountPaise / 100)),
                                  dueDate: fs.dueDate,
                                  description: fs.description ?? '',
                                  status: isArchived ? 'Archived' : 'Active',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3 w-3" /> Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy === `toggle-fs-${fs.id}`}
                              onClick={() => void handleToggleStructureStatus(fs)}
                              className="inline-flex items-center gap-1 rounded border border-amber-300 px-2 py-1 font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                            >
                              <Archive className="h-3 w-3" /> {isArchived ? 'Activate' : 'Archive'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteStructureModal(fs)}
                              className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
              <TablePager page={structurePage} totalPages={Math.max(1, Math.ceil(structureTotal / PAGE_SIZE))} total={structureTotal} disabled={tableBusy.structures} onPage={(p) => setStructurePage(p)} />
            </Card>
          </div>
        </div>
      )}

      {/* STUDENT FEE RECORDS */}
      {tab === 'studentfees' && (
        <div className="space-y-6">
          {datasetErrors.fees && <DatasetUnavailable datasetKey="fees" onRetry={() => void retryDataset('fees')} />}
          {datasetErrors.structures && <DatasetUnavailable datasetKey="structures" onRetry={() => void retryDataset('structures')} />}
          {datasetErrors.students && <DatasetUnavailable datasetKey="students" onRetry={() => void retryDataset('students')} />}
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
                  {feeStructures
                    .filter((fs) => fs.status !== 'Archived')
                    .map((fs) => <option key={fs.id} value={fs.id}>{fs.name} · {fs.version} ({formatPaiseInr(fs.amountPaise)})</option>)}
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
                <input value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); setLedgerPage(1); }} placeholder="Search roll no, name, fee..." className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs" />
                <Select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setLedgerPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">
                  <option value="all">All Statuses</option>
                  <option value="PAID">Paid</option>
                  <option value="UNPAID">Unpaid</option>
                  <option value="PARTIAL">Partial</option>
                </Select>
                <Select value={ledgerCategory} onChange={(e) => { setLedgerCategory(e.target.value); setLedgerPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">
                  <option value="">All Categories</option>
                  <option value="SEMESTER_FEE">Semester Fee</option>
                  <option value="EXAMINATION_FEE">Examination Fee</option>
                  <option value="CONDONATION_FEE">Condonation Fee</option>
                  <option value="REVALUATION_FEE">Revaluation Fee</option>
                </Select>
              </div>
            }
          />
          <Card title={`Fee Ledger (${ledgerTotal})`} topAccent="blue">
            {tableErrors.ledger && <DatasetUnavailable datasetKey="fees" onRetry={() => void fetchLedgerPage()} />}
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
                {ledgerRows.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-2.5 font-medium">{f.student?.rollNumber} — {f.student?.name}</td>
                    <td className="px-4 py-2.5">{f.feeName}</td>
                    <td className="px-4 py-2.5">{f.category}</td>
                    <td className="px-4 py-2.5 text-right">{formatPaiseInr(f.assignedPaise)}</td>
                    <td className="px-4 py-2.5 text-right text-emerald-700 font-semibold">{formatPaiseInr(f.paidPaise)}</td>
                    <td className="px-4 py-2.5 text-right text-rose-700 font-semibold">{formatPaiseInr(f.outstandingPaise)}</td>
                    <td className="px-4 py-2.5"><Badge tone={f.status === 'PAID' ? 'green' : 'amber'}>{f.status}</Badge></td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {f.outstandingPaise > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setOfflinePayModal({
                                fee: f,
                                paymentMode: 'CASH',
                                referenceNumber: '',
                                paymentDate: new Date().toISOString().slice(0, 10),
                                amountRupees: String((f.outstandingPaise / 100).toFixed(f.outstandingPaise % 100 === 0 ? 0 : 2)),
                                remarks: '',
                              })
                            }
                            className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            Record Payment
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setAdjustModal({ fee: f, amountRupees: String(Math.round(f.assignedPaise / 100)), dueDate: f.dueDate, reason: '' })}
                          className="rounded border border-slate-300 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Adjust
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <TablePager page={ledgerPage} totalPages={Math.max(1, Math.ceil(ledgerTotal / PAGE_SIZE))} total={ledgerTotal} disabled={tableBusy.ledger} onPage={(p) => setLedgerPage(p)} />
          </Card>
        </div>
      )}

      {/* FEE COLLECTION */}
      {tab === 'collection' && (
        <div className="space-y-6">
          <SectionHeader title="Fee Collection Monitor" description="Track verified collections vs pending dues." />
          {datasetErrors.fees && <DatasetUnavailable datasetKey="fees" onRetry={() => void retryDataset('fees')} />}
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
          {datasetErrors.transactions && <DatasetUnavailable datasetKey="transactions" onRetry={() => void retryDataset('transactions')} />}
          {datasetErrors.orders && <DatasetUnavailable datasetKey="orders" onRetry={() => void retryDataset('orders')} />}
          {tableErrors.transactions && <DatasetUnavailable datasetKey="transactions" onRetry={() => void fetchTxPage()} />}
          <div className="flex flex-wrap gap-2 text-xs">
            <input value={txSearch} onChange={(e) => { setTxSearch(e.target.value); setTxPage(1); }} placeholder="Search gateway Tx ID, roll no, name..." className="rounded-lg border border-slate-300 bg-white px-3 py-1.5" />
            <Select value={txStatus} onChange={(e) => { setTxStatus(e.target.value); setTxPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5">
              <option value="all">All Statuses</option>
              <option value="INITIATED">Initiated</option>
              <option value="GATEWAY_PROCESSING">Gateway Processing</option>
              <option value="SUCCESSFUL">Successful</option>
              <option value="PENDING">Pending</option>
              <option value="FAILED">Failed</option>
              <option value="RECONCILIATION_REQUIRED">Reconciliation Required</option>
              <option value="RECONCILED">Reconciled</option>
            </Select>
          </div>
          <Card title={`All Transactions (${txTotal})`} topAccent="blue">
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
                {txRows.map((t) => (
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
            <TablePager page={txPage} totalPages={Math.max(1, Math.ceil(txTotal / PAGE_SIZE))} total={txTotal} disabled={tableBusy.transactions} onPage={(p) => setTxPage(p)} />
          </Card>

          {tableErrors.orders && <DatasetUnavailable datasetKey="orders" onRetry={() => void fetchOrderPage()} />}
          <div className="flex flex-wrap gap-2 text-xs">
            <input value={orderSearch} onChange={(e) => { setOrderSearch(e.target.value); setOrderPage(1); }} placeholder="Search order ID, payment ID, roll no, name, fee..." className="rounded-lg border border-slate-300 bg-white px-3 py-1.5" />
            <Select value={orderStatus} onChange={(e) => { setOrderStatus(e.target.value); setOrderPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5">
              <option value="all">All Statuses</option>
              <option value="Created">Created</option>
              <option value="Scanned">Scanned</option>
              <option value="Paid">Paid</option>
              <option value="Failed">Failed</option>
              <option value="Refunded">Refunded</option>
              <option value="Expired">Expired</option>
            </Select>
          </div>
          <Card title={`Razorpay Gateway Orders (${orderTotal})`} topAccent="cyan">
            {orderRows.length === 0 ? (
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
                  {orderRows.map((o) => (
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
            <TablePager page={orderPage} totalPages={Math.max(1, Math.ceil(orderTotal / PAGE_SIZE))} total={orderTotal} disabled={tableBusy.orders} onPage={(p) => setOrderPage(p)} />
          </Card>
        </div>
      )}

      {/* RECONCILIATION */}
      {tab === 'reconciliation' && (
        <div className="space-y-6">
          <SectionHeader title="Payment Reconciliation" description="Resolve pending or mismatched gateway transactions server-side with mandatory audit trail." />
          {datasetErrors.transactions ? (
            <DatasetUnavailable datasetKey="transactions" onRetry={() => void retryDataset('transactions')} />
          ) : reconRequiredList.length === 0 ? (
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
                    <input value={reconGatewayRefs[t.id] ?? ''} onChange={(e) => setReconGatewayRefs((p) => ({ ...p, [t.id]: e.target.value }))} placeholder="Gateway/bank reference (required to reconcile)" className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-xs" />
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
          {datasetErrors.receipts && <DatasetUnavailable datasetKey="receipts" onRetry={() => void retryDataset('receipts')} />}
          {tableErrors.receipts && <DatasetUnavailable datasetKey="receipts" onRetry={() => void fetchReceiptsPage()} />}
          <div className="flex flex-wrap gap-2 text-xs">
            <input value={receiptSearch} onChange={(e) => { setReceiptSearch(e.target.value); setReceiptPage(1); }} placeholder="Search receipt no, fee, roll no, name..." className="rounded-lg border border-slate-300 bg-white px-3 py-1.5" />
            <Select value={receiptCategory} onChange={(e) => { setReceiptCategory(e.target.value); setReceiptPage(1); }} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5">
              <option value="">All Categories</option>
              <option value="SEMESTER_FEE">Semester Fee</option>
              <option value="EXAMINATION_FEE">Examination Fee</option>
              <option value="CONDONATION_FEE">Condonation Fee</option>
              <option value="REVALUATION_FEE">Revaluation Fee</option>
            </Select>
          </div>
          <Card title={`Issued Receipts (${receiptTotal})`} topAccent="green">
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
                {receiptRows.map((r) => (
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
            <TablePager page={receiptPage} totalPages={Math.max(1, Math.ceil(receiptTotal / PAGE_SIZE))} total={receiptTotal} disabled={tableBusy.receipts} onPage={(p) => setReceiptPage(p)} />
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
                  if (datasetStatus.fees !== 'success') {
                    setToast('Export failed: student fee records are unavailable. Retry loading before exporting.');
                    return;
                  }
                  try {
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
                  } catch (err) {
                    console.error('Accounts: collection CSV export failed', err);
                    setToast('Export failed: the CSV could not be generated. Please retry.');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"
              >
                <Download className="h-3.5 w-3.5" /> Export Collection CSV
              </button>
            }
          />
          {datasetErrors.fees && <DatasetUnavailable datasetKey="fees" onRetry={() => void retryDataset('fees')} />}
          {datasetErrors.report && <DatasetUnavailable datasetKey="report" onRetry={() => void retryDataset('report')} />}
          {datasetErrors.transactions && <DatasetUnavailable datasetKey="transactions" onRetry={() => void retryDataset('transactions')} />}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard loading={loading} tag="Collection" label="Collection Rate" value={financialsUnavailable && !loading ? 'Unavailable' : `${totalAssignedPaise > 0 ? Math.round((totalCollectedPaise / totalAssignedPaise) * 100) : 0}%`} progress={totalAssignedPaise > 0 ? Math.round((totalCollectedPaise / totalAssignedPaise) * 100) : 0} icon={<BarChart3 className="h-5 w-5" />} accent="green" />
            <StatCard loading={loading} tag="Verified" label="Successful / Reconciled Tx" value={datasetErrors.transactions && !loading ? 'Unavailable' : transactions.filter((t) => t.status === 'SUCCESSFUL' || t.status === 'RECONCILED').length} icon={<CheckCircle2 className="h-5 w-5" />} accent="blue" />
            <StatCard loading={loading} tag="Exceptions" label="Pending / Failed Tx" value={datasetErrors.transactions && !loading ? 'Unavailable' : transactions.filter((t) => t.status === 'PENDING' || t.status === 'FAILED' || t.status === 'RECONCILIATION_REQUIRED').length} icon={<ShieldAlert className="h-5 w-5" />} accent="coral" />
          </div>
        </div>
      )}

      {/* FINANCIAL AUDIT */}
      {tab === 'audit' && (
        <div className="space-y-6">
          <SectionHeader title="Financial Audit Log" description="Immutable Accounts audit events stored in PostgreSQL." />
          {datasetErrors.audit && <DatasetUnavailable datasetKey="audit" onRetry={() => void retryDataset('audit')} />}
          {tableErrors.audit && <DatasetUnavailable datasetKey="audit" onRetry={() => void fetchAuditPage()} />}
          <div className="flex flex-wrap gap-2 text-xs">
            <input value={auditSearch} onChange={(e) => { setAuditSearch(e.target.value); setAuditPage(1); }} placeholder="Search actor, action, details..." className="rounded-lg border border-slate-300 bg-white px-3 py-1.5" />
          </div>
          <Card title={`Accounts Audit Events (${auditTotal})`} topAccent="blue">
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
                {auditRows.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{a.timestamp.slice(0, 16).replace('T', ' ')}</td>
                    <td className="px-4 py-2.5 font-medium">{a.actorName}</td>
                    <td className="px-4 py-2.5"><Badge tone="blue">{a.action}</Badge></td>
                    <td className="px-4 py-2.5 text-slate-600">{a.details}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <TablePager page={auditPage} totalPages={Math.max(1, Math.ceil(auditTotal / PAGE_SIZE))} total={auditTotal} disabled={tableBusy.audit} onPage={(p) => setAuditPage(p)} />
          </Card>
        </div>
      )}

      <Modal open={!!offlinePayModal} onClose={() => setOfflinePayModal(null)} title="Record Counter / Offline Payment" maxWidth="max-w-md">
        {offlinePayModal && (
          <form onSubmit={(e) => void handleOfflinePaySubmit(e)} className="space-y-3 text-xs">
            <p className="text-slate-600">
              Collect payment for <strong>{offlinePayModal.fee.feeName}</strong> ({offlinePayModal.fee.student?.rollNumber} — {offlinePayModal.fee.student?.name}).
              Outstanding: <strong className="text-rose-700">{formatPaiseInr(offlinePayModal.fee.outstandingPaise)}</strong>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Payment Mode *</label>
                <Select
                  value={offlinePayModal.paymentMode}
                  onChange={(e) =>
                    setOfflinePayModal({
                      ...offlinePayModal,
                      paymentMode: e.target.value as 'CASH' | 'DD' | 'CHALLAN' | 'NEFT' | 'UPI_COUNTER',
                    })
                  }
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="CASH">Cash Counter</option>
                  <option value="DD">Demand Draft (DD)</option>
                  <option value="CHALLAN">Bank Challan</option>
                  <option value="NEFT">NEFT / RTGS</option>
                  <option value="UPI_COUNTER">Counter UPI / QR</option>
                </Select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Amount Collected (INR) *</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  max={offlinePayModal.fee.outstandingPaise / 100}
                  value={offlinePayModal.amountRupees}
                  onChange={(e) => setOfflinePayModal({ ...offlinePayModal, amountRupees: e.target.value })}
                  className="w-full rounded border border-slate-300 px-2.5 py-2"
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Reference / DD / Challan No {offlinePayModal.paymentMode !== 'CASH' ? '*' : '(Optional)'}
                </label>
                <input
                  value={offlinePayModal.referenceNumber}
                  onChange={(e) => setOfflinePayModal({ ...offlinePayModal, referenceNumber: e.target.value })}
                  placeholder={offlinePayModal.paymentMode === 'CASH' ? 'Cash slip no.' : 'DD / UTR / Challan no.'}
                  className="w-full rounded border border-slate-300 px-2.5 py-2"
                  required={offlinePayModal.paymentMode !== 'CASH'}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Collection Date *</label>
                <input
                  type="date"
                  value={offlinePayModal.paymentDate}
                  onChange={(e) => setOfflinePayModal({ ...offlinePayModal, paymentDate: e.target.value })}
                  className="w-full rounded border border-slate-300 px-2.5 py-2"
                  required
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Counter Remarks</label>
              <input
                value={offlinePayModal.remarks}
                onChange={(e) => setOfflinePayModal({ ...offlinePayModal, remarks: e.target.value })}
                placeholder="Received at Accounts counter #1"
                className="w-full rounded border border-slate-300 px-2.5 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setOfflinePayModal(null)} className="rounded border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
              <button type="submit" disabled={busy === 'offline-pay'} className="rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                {busy === 'offline-pay' ? 'Recording...' : 'Confirm Payment & Issue Receipt'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!editStructureModal} onClose={() => setEditStructureModal(null)} title="Edit Fee Structure" maxWidth="max-w-md">
        {editStructureModal && (
          <form onSubmit={(e) => void handleEditStructureSubmit(e)} className="space-y-3 text-xs">
            <p className="text-slate-600">
              Updating <strong className="font-mono">{editStructureModal.fs.version}</strong> ({editStructureModal.fs.category}). Note: amount edits are blocked once students are assigned.
            </p>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Fee Name *</label>
              <input
                value={editStructureModal.name}
                onChange={(e) => setEditStructureModal({ ...editStructureModal, name: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-2"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Amount (INR) *</label>
                <input
                  type="number"
                  min={1}
                  value={editStructureModal.amountRupees}
                  onChange={(e) => setEditStructureModal({ ...editStructureModal, amountRupees: e.target.value })}
                  className="w-full rounded border border-slate-300 px-3 py-2"
                  required
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Due Date *</label>
                <input
                  type="date"
                  value={editStructureModal.dueDate}
                  onChange={(e) => setEditStructureModal({ ...editStructureModal, dueDate: e.target.value })}
                  className="w-full rounded border border-slate-300 px-3 py-2"
                  required
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Status</label>
              <Select
                value={editStructureModal.status}
                onChange={(e) => setEditStructureModal({ ...editStructureModal, status: e.target.value as 'Active' | 'Archived' })}
                className="w-full rounded border border-slate-300 bg-white px-3 py-2"
              >
                <option value="Active">Active (Assignable)</option>
                <option value="Archived">Archived (Hidden from Assignment)</option>
              </Select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Description</label>
              <input
                value={editStructureModal.description}
                onChange={(e) => setEditStructureModal({ ...editStructureModal, description: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditStructureModal(null)} className="rounded border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
              <button type="submit" disabled={busy === 'edit-fs'} className="rounded bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                {busy === 'edit-fs' ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!deleteStructureModal} onClose={() => setDeleteStructureModal(null)} title="Delete Fee Structure" maxWidth="max-w-sm">
        {deleteStructureModal && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Delete <strong>{deleteStructureModal.name}</strong> ({deleteStructureModal.version})? This is only permitted when no student fee records reference this structure.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteStructureModal(null)} className="rounded border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
              <button
                type="button"
                disabled={busy === 'delete-fs'}
                onClick={() => void handleDeleteStructureConfirm()}
                className="rounded bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busy === 'delete-fs' ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}
      </Modal>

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
