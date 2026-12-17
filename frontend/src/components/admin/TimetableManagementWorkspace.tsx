'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  History,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  Modal,
  SectionHeader,
  Select,
  StatCard,
  SubTabs,
  TableWrap,
  Toast,
} from '@/components/ui/SharedUI';
import {
  addClassTimetableEntryApi,
  approveClassTimetableApi,
  approveTimetableChangeRequestApi,
  autoGenerateClassTimetableApi,
  copyTimetableDayApi,
  createClassTimetableVersionApi,
  createTimetablePeriodApi,
  deleteClassTimetableVersionApi,
  deleteTimetablePeriodApi,
  duplicateClassTimetableVersionApi,
  getTimetableVersionHistoryApi,
  getTimetableWorkspaceApi,
  importClassTimetableEntriesApi,
  listTimetablePeriodsApi,
  publishClassTimetableVersionApi,
  rejectClassTimetableVersionApi,
  rejectTimetableChangeRequestApi,
  removeClassTimetableEntryApi,
  saveTimetableConfigApi,
  submitClassTimetableApi,
  updateClassTimetableEntryApi,
  validateClassTimetableVersionApi,
} from '@/lib/apiClient';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STATUS_TABS = [
  { id: 'All', label: 'All' },
  { id: 'NOT_CREATED', label: 'Not Created' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'UNDER_REVIEW', label: 'Pending Approval' },
  { id: 'APPROVED', label: 'Approved' },
  { id: 'PUBLISHED', label: 'Published' },
  { id: 'RETURNED_FOR_CORRECTION', label: 'Returned for Correction' },
];
const STATUS_LABEL: Record<string, string> = {
  NOT_CREATED: 'Not Created',
  DRAFT: 'Draft',
  UNDER_REVIEW: 'Pending Approval',
  APPROVED: 'Approved',
  PUBLISHED: 'Published',
  RETURNED_FOR_CORRECTION: 'Returned for Correction',
  SUPERSEDED: 'Superseded',
};
const STATUS_TONE: Record<string, any> = {
  NOT_CREATED: 'slate',
  DRAFT: 'amber',
  UNDER_REVIEW: 'blue',
  APPROVED: 'indigo',
  PUBLISHED: 'green',
  RETURNED_FOR_CORRECTION: 'red',
  SUPERSEDED: 'slate',
};

function fmtDate(v?: string | null) {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function morningTime(v: string) {
  if (!v) return '';
  const [hRaw, m = '00'] = String(v).split(':');
  const h = Number(hRaw);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m.slice(0, 2)} ${suffix}`;
}

export function TimetableManagementWorkspace() {
  const [ws, setWs] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [tab, setTab] = useState('All');
  const [filters, setFilters] = useState({ academicYearId: '', courseId: '', branchId: '', semesterId: '', batchId: '' });
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'faculty' | 'room' | 'coverage'>('grid');
  const [validation, setValidation] = useState<any>(null);
  const [history, setHistory] = useState<any>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // Wizard
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [method, setMethod] = useState<'MANUAL' | 'EXCEL_IMPORT' | 'AUTO_GENERATED'>('AUTO_GENERATED');
  const [wizard, setWizard] = useState({
    academicYearId: '',
    courseId: '',
    branchId: '',
    semesterId: '',
    batchId: '',
    effectiveFrom: '2026-07-01',
    effectiveTo: '2026-12-31',
  });

  // Entry editor
  const [entryModal, setEntryModal] = useState<any>(null);
  // Duplicate modal
  const [duplicateSource, setDuplicateSource] = useState<any>(null);
  const [duplicateTargetId, setDuplicateTargetId] = useState('');
  // Return for correction
  const [returnTarget, setReturnTarget] = useState<any>(null);
  const [returnRemark, setReturnRemark] = useState('');
  // Publish confirm
  const [publishTarget, setPublishTarget] = useState<any>(null);
  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<any[]>([]);
  const [importErrors, setImportErrors] = useState<any[]>([]);
  const [importPreview, setImportPreview] = useState<any>(null);
  // Config editor
  const [config, setConfig] = useState<any>(null);
  const [periodDraft, setPeriodDraft] = useState({ periodNumber: 1, name: '', startTime: '08:00', endTime: '09:00', periodType: 'CLASS' });

  const notify = (msg: string) => setToast(msg);

  const load = useCallback(async (keepVersionId?: string) => {
    setLoading(true);
    try {
      const data = await getTimetableWorkspaceApi();
      setWs(data);
      setConfig(data.config);
      const nextId =
        keepVersionId && data.versions.some((v: any) => v.id === keepVersionId)
          ? keepVersionId
          : data.versions.find((v: any) => v.status === 'PUBLISHED')?.id || data.versions[0]?.id || '';
      setSelectedVersionId(nextId);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to load timetable workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeVer = useMemo(() => ws?.versions?.find((v: any) => v.id === selectedVersionId) ?? null, [ws, selectedVersionId]);
  const periods = useMemo(() => [...(ws?.periods ?? [])].sort((a: any, b: any) => a.startTime.localeCompare(b.startTime)), [ws]);
  const classPeriods = useMemo(() => periods.filter((p: any) => p.periodType !== 'BREAK'), [periods]);
  const editable = activeVer && !['PUBLISHED', 'UNDER_REVIEW', 'APPROVED'].includes(activeVer.status);

  const latestVersionForBatch = useCallback(
    (batchId: string) => {
      const list = (ws?.versions ?? []).filter((v: any) => v.batchId === batchId);
      return [...list].sort((a: any, b: any) => b.versionNumber - a.versionNumber || String(b.createdAt).localeCompare(String(a.createdAt)))[0] ?? null;
    },
    [ws]
  );

  const records = useMemo(() => {
    if (!ws) return [];
    const rows: any[] = [];
    for (const batch of ws.batches) {
      if (filters.academicYearId && batch.academicYearId !== filters.academicYearId) continue;
      if (filters.branchId && batch.branchId !== filters.branchId) continue;
      if (filters.semesterId && batch.semesterId !== filters.semesterId) continue;
      if (filters.batchId && batch.id !== filters.batchId) continue;
      const branch = ws.branches.find((b: any) => b.id === batch.branchId);
      if (filters.courseId && branch?.courseId !== filters.courseId) continue;
      const ver = latestVersionForBatch(batch.id);
      const status = ver ? ver.status : 'NOT_CREATED';
      if (tab !== 'All' && status !== tab) continue;
      const entries = ver?.entries ?? [];
      const ay = ws.academicYears.find((a: any) => a.id === batch.academicYearId);
      rows.push({ batch, ver, status, entries, branch, ay });
    }
    return rows;
  }, [ws, filters, tab, latestVersionForBatch]);

  const filteredBranches = useMemo(
    () => (ws?.branches ?? []).filter((b: any) => !filters.courseId || b.courseId === filters.courseId),
    [ws, filters.courseId]
  );
  const wizardBranches = useMemo(
    () => (ws?.branches ?? []).filter((b: any) => !wizard.courseId || b.courseId === wizard.courseId),
    [ws, wizard.courseId]
  );
  const wizardBatches = useMemo(
    () =>
      (ws?.batches ?? []).filter(
        (b: any) =>
          (!wizard.branchId || b.branchId === wizard.branchId) &&
          (!wizard.academicYearId || b.academicYearId === wizard.academicYearId) &&
          (!wizard.semesterId || b.semesterId === wizard.semesterId)
      ),
    [ws, wizard.branchId, wizard.academicYearId, wizard.semesterId]
  );
  const wizardAllocations = useMemo(
    () => (ws?.allocations ?? []).filter((a: any) => a.batchId === wizard.batchId && a.semesterId === wizard.semesterId),
    [ws, wizard.batchId, wizard.semesterId]
  );
  const activeAllocations = useMemo(
    () => (ws?.allocations ?? []).filter((a: any) => activeVer && a.batchId === activeVer.batchId && a.semesterId === activeVer.semesterId),
    [ws, activeVer]
  );
  const activeBatch = useMemo(() => ws?.batches.find((b: any) => b.id === activeVer?.batchId), [ws, activeVer]);

  function openWizardForBatch(batch?: any) {
    if (!ws) return;
    const currentAy = ws.academicYears.find((a: any) => a.isCurrent) ?? ws.academicYears[0];
    const seedBatch = batch ?? ws.batches[0];
    const seedBranch = ws.branches.find((b: any) => b.id === seedBatch?.branchId) ?? ws.branches[0];
    const seedCourse = ws.courses.find((c: any) => c.id === seedBranch?.courseId) ?? ws.courses[0];
    setWizard({
      academicYearId: seedBatch?.academicYearId ?? currentAy?.id ?? '',
      courseId: seedCourse?.id ?? '',
      branchId: seedBranch?.id ?? '',
      semesterId: seedBatch?.semesterId ?? ws.semesters[0]?.id ?? '',
      batchId: seedBatch?.id ?? '',
      effectiveFrom: '2026-07-01',
      effectiveTo: '2026-12-31',
    });
    setMethod('AUTO_GENERATED');
    setWizardStep(1);
    setWizardOpen(true);
  }

  async function runAction<T>(fn: () => Promise<T>, successMessage?: string): Promise<T | undefined> {
    if (busy) return undefined;
    setBusy(true);
    try {
      const out = await fn();
      if (successMessage) notify(successMessage);
      return out;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Action failed.');
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function createFromWizard() {
    if (!wizard.academicYearId || !wizard.courseId || !wizard.branchId || !wizard.semesterId || !wizard.batchId) {
      notify('Select academic year, course, branch, semester and batch first.');
      return;
    }
    if (wizard.effectiveTo < wizard.effectiveFrom) {
      notify('Effective end date cannot be earlier than start date.');
      return;
    }
    if (wizardAllocations.length === 0) {
      notify('Configuration blocker: no active subject-faculty allocation exists for this batch and semester.');
      return;
    }
    const created: any = await runAction(
      () =>
        createClassTimetableVersionApi({
          ...wizard,
          creationMethod: method,
        } as any),
      'Draft timetable created.'
    );
    if (!created?.id) return;
    if (method === 'AUTO_GENERATED') {
      await runAction(async () => {
        await autoGenerateClassTimetableApi(created.id);
        await load(created.id);
      }, 'Auto-generated draft timetable with full weekly hours.');
    } else {
      await load(created.id);
    }
    setWizardOpen(false);
    setSelectedVersionId(created.id);
    if (method === 'EXCEL_IMPORT') setImportOpen(true);
  }

  async function validateActive() {
    if (!activeVer) return;
    const res = await runAction(() => validateClassTimetableVersionApi(activeVer.id));
    if (res) {
      setValidation({ ...res, versionId: activeVer.id, checkedAt: new Date().toLocaleTimeString() });
      if (!res.valid) notify(`Validation found ${res.conflictCount ?? res.conflicts.length} error(s).`);
      else notify(`Validation passed with ${res.warningCount ? `${res.warningCount} warning(s)` : 'no errors'}.`);
    }
  }

  async function selectAndValidate(versionId: string) {
    setSelectedVersionId(versionId);
    const res = await runAction(() => validateClassTimetableVersionApi(versionId));
    if (res) {
      setValidation({ ...res, versionId, checkedAt: new Date().toLocaleTimeString() });
      notify(res.valid ? 'Validation passed.' : `Validation found ${res.conflictCount ?? res.conflicts.length} error(s).`);
      setViewMode('grid');
    }
  }

  async function openHistory(versionId: string) {
    const res = await runAction(() => getTimetableVersionHistoryApi(versionId));
    if (res) {
      setHistory(res);
      setHistoryOpen(true);
    }
  }

  function openEntryEditor(entry?: any, day?: string, periodNumber?: number) {
    if (!editable) {
      notify('Published or submitted timetables are locked. Create a new draft version to edit.');
      return;
    }
    setEntryModal({
      id: entry?.id ?? null,
      dayOfWeek: entry?.dayOfWeek ?? day ?? 'Monday',
      subjectId: entry?.subjectId ?? activeAllocations[0]?.subjectId ?? '',
      facultyId: entry?.facultyId ?? activeAllocations[0]?.facultyId ?? '',
      classType: entry?.classType ?? 'THEORY',
      roomLabel: entry?.roomLabel ?? ws?.rooms?.[0]?.roomNumber ?? 'A-101',
      periodNumbers: entry?.periodNumbers?.length ? [...entry.periodNumbers] : periodNumber ? [periodNumber] : [],
    });
  }

  async function saveEntry() {
    if (!entryModal || !activeVer) return;
    const sorted = [...entryModal.periodNumbers].map(Number).sort((a: number, b: number) => a - b);
    if (sorted.length === 0) {
      notify('Select at least one period.');
      return;
    }
    const first = periods.find((p: any) => p.periodNumber === sorted[0]);
    const last = periods.find((p: any) => p.periodNumber === sorted[sorted.length - 1]);
    if (!first || !last) {
      notify('Selected period does not exist.');
      return;
    }
    const payload = {
      subjectId: entryModal.subjectId,
      facultyId: entryModal.facultyId,
      roomLabel: entryModal.roomLabel.trim(),
      dayOfWeek: entryModal.dayOfWeek,
      classType: entryModal.classType,
      periodNumbers: sorted,
      startTime: first.startTime,
      endTime: last.endTime,
    };
    const res = await runAction(async () => {
      if (entryModal.id) await updateClassTimetableEntryApi(entryModal.id, payload);
      else await addClassTimetableEntryApi(activeVer.id, payload);
      await load(activeVer.id);
    }, entryModal.id ? 'Slot updated and validated.' : 'Slot added and validated.');
    if (res !== undefined || true) setEntryModal(null);
  }

  async function removeEntryFromModal() {
    if (!entryModal?.id || !activeVer) return;
    await runAction(async () => {
      await removeClassTimetableEntryApi(entryModal.id);
      await load(activeVer.id);
    }, 'Slot removed.');
    setEntryModal(null);
  }

  function openDuplicate(version: any) {
    setDuplicateSource(version);
    const other = ws.batches.find((b: any) => b.id !== version.batchId);
    setDuplicateTargetId(other?.id ?? version.batchId);
  }

  async function confirmDuplicate() {
    if (!duplicateSource || !duplicateTargetId) return;
    await runAction(async () => {
      const created = await duplicateClassTimetableVersionApi(duplicateSource.id, duplicateTargetId);
      await load(created.id);
    }, 'Timetable duplicated to a new draft and validated.');
    setDuplicateSource(null);
  }

  function downloadTemplate() {
    const sampleAlloc = activeAllocations[0];
    const headers = ['Academic Year', 'Branch Code', 'Semester', 'Batch Code', 'Day', 'Period Number', 'Start Time', 'End Time', 'Subject Code', 'Faculty ID', 'Faculty Email', 'Room Code', 'Subject Type'];
    const rows = [
      headers,
      [
        activeVer ? `${ws?.academicYears.find((a: any) => a.id === activeVer.academicYearId)?.label ?? ''}` : '',
        activeVer ? ws?.branches.find((b: any) => b.id === activeVer.branchId)?.code ?? '' : '',
        activeVer ? `Semester ${ws?.semesters.find((s: any) => s.id === activeVer.semesterId)?.number ?? ''}` : '',
        activeVer ? activeVer.batch?.name ?? '' : '',
        'Monday',
        '1',
        '08:00',
        '09:00',
        sampleAlloc?.subject?.code ?? 'CS101',
        sampleAlloc?.facultyId ?? '',
        sampleAlloc?.faculty?.institutionalEmail ?? '',
        ws?.rooms?.[0]?.roomNumber ?? 'A-101',
        'THEORY',
      ],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Timetable');
    XLSX.writeFile(wb, 'ashoka-timetable-import-template.xlsx');
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx') && !file.name.toLowerCase().endsWith('.xls')) {
      notify('Upload a valid .xlsx timetable workbook.');
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error('Workbook has no worksheet.');
      const parsed = XLSX.utils.sheet_to_json(sheet, { defval: '' }) as Record<string, any>[];
      const required = ['Day', 'Period Number', 'Subject Code', 'Room Code'];
      const headers = parsed.length > 0 ? Object.keys(parsed[0]) : [];
      const missing = parsed.length === 0 ? required : required.filter((h) => !headers.includes(h));
      if (missing.length > 0) {
        notify(`Missing required template column(s): ${missing.join(', ')}`);
        return;
      }
      const mapped = parsed.map((row) => ({
        dayOfWeek: String(row['Day'] ?? row['dayOfWeek'] ?? '').trim(),
        periodNumber: row['Period Number'] ?? row['periodNumber'] ?? '',
        subjectCode: String(row['Subject Code'] ?? row['subjectCode'] ?? '').trim(),
        facultyEmail: String(row['Faculty Email'] ?? row['facultyEmail'] ?? '').trim(),
        facultyId: String(row['Faculty ID'] ?? row['facultyId'] ?? '').trim(),
        roomLabel: String(row['Room Code'] ?? row['roomLabel'] ?? '').trim(),
        classType: String(row['Subject Type'] ?? row['classType'] ?? 'THEORY').trim().toUpperCase(),
      }));
      setImportRows(mapped);
      if (!activeVer) {
        notify('Select or create a draft timetable version before importing.');
        return;
      }
      const res = await runAction(() => importClassTimetableEntriesApi(activeVer.id, mapped, false));
      setImportPreview(res ?? null);
      setImportErrors(res?.errors ?? []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to read the workbook.');
    }
  }

  async function confirmImport() {
    if (!activeVer || !importPreview || importErrors.length > 0) return;
    const res = await runAction(async () => {
      const out = await importClassTimetableEntriesApi(activeVer.id, importRows, true);
      await load(activeVer.id);
      return out;
    }, 'Rows imported as a draft. Review validation before submission.');
    if (res) {
      setImportPreview(res);
      setImportErrors(res.errors ?? []);
      if (res.validation) setValidation({ ...res.validation, versionId: activeVer.id, checkedAt: new Date().toLocaleTimeString() });
      setImportOpen(false);
    }
  }

  async function saveConfig() {
    if (!config) return;
    await runAction(async () => {
      const saved = await saveTimetableConfigApi(config);
      setConfig({ ...config, ...saved });
      await load(activeVer?.id);
      notify(saved.note ?? 'Period configuration saved.');
    });
  }

  async function savePeriod() {
    if (!periodDraft.name.trim()) {
      notify('Enter a period label.');
      return;
    }
    await runAction(async () => {
      await createTimetablePeriodApi({
        periodNumber: Number(periodDraft.periodNumber),
        name: periodDraft.name.trim(),
        startTime: periodDraft.startTime,
        endTime: periodDraft.endTime,
        periodType: periodDraft.periodType as 'CLASS' | 'BREAK',
      });
      const freshPeriods = await listTimetablePeriodsApi();
      setWs((prev: any) => (prev ? { ...prev, periods: freshPeriods } : prev));
      await load(activeVer?.id);
    }, 'Bell period saved.');
  }

  const validationIssues = validation?.issues ?? [];
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const shownIssues = validationIssues.filter((i: any) => severityFilter === 'ALL' || i.severity === severityFilter);

  const selectedHistoryVersion = historyOpen && history?.versions?.some((v: any) => v.id === selectedVersionId) ? selectedVersionId : null;
  const builderIssues = validation && activeVer && validation.versionId === activeVer.id ? validation : null;

  if (loading && !ws) {
    return (
      <div className="space-y-4">
        <Card><p className="text-sm text-slate-500">Loading timetable management workspace from the backend...</p></Card>
      </div>
    );
  }
  if (!ws) {
    return (
      <Card>
        <EmptyState title="Timetable workspace unavailable" description="Could not load timetable data. Check the backend connection and retry." />
        <div className="mt-4 flex justify-center"><button type="button" onClick={() => void load()} className="rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white">Retry</button></div>
      </Card>
    );
  }

  const ov = ws.overview;
  const sortedPeriods = periods;
  const editableStatus = activeVer && !['PUBLISHED', 'UNDER_REVIEW', 'APPROVED'].includes(activeVer.status);

  return (
    <div className="space-y-5">
      <Toast message={toast} onClear={() => setToast(null)} />

      <Card>
        <SectionHeader
          title="Timetable Management"
          description="Configure periods, create or import drafts, auto-generate with full weekly hours, validate, approve, publish and view history."
          actions={
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void load(activeVer?.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
              <button type="button" onClick={() => openWizardForBatch()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]"><Plus className="h-3.5 w-3.5" /> Create Timetable</button>
            </div>
          }
        />
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard label="B.Tech Branches" value={ov.totalBranches} accent="blue" subtext={`${ov.totalActiveBatches} active batches`} />
          <StatCard label="Configured Subjects" value={ov.totalSubjects} accent="cyan" subtext={`${ov.totalAssignedFaculty} assigned faculty`} />
          <StatCard label="Not Created" value={ov.notCreated} accent="amber" subtext="Batches without a version" />
          <StatCard label="Drafts / Pending" value={`${ov.draft} / ${ov.pendingApproval}`} accent="amber" subtext={`${ov.returnedForCorrection} returned for correction`} />
          <StatCard label="Published" value={ov.published} accent="green" subtext={`${ov.conflictCount} total conflict(s) across latest versions`} />
        </div>
      </Card>

      <Card>
        <SectionHeader title="Timetable Records" description="Filter by academic configuration, then use row actions based on current status." />
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <Select value={filters.academicYearId} onChange={(e) => setFilters((f) => ({ ...f, academicYearId: e.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
            <option value="">All Academic Years</option>
            {ws.academicYears.map((a: any) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </Select>
          <Select value={filters.courseId} onChange={(e) => setFilters((f) => ({ ...f, courseId: e.target.value, branchId: '', semesterId: '', batchId: '' }))} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
            <option value="">All Courses</option>
            {ws.courses.map((c: any) => <option key={c.id} value={c.id}>{c.code} - {c.name}</option>)}
          </Select>
          <Select value={filters.branchId} onChange={(e) => setFilters((f) => ({ ...f, branchId: e.target.value, batchId: '' }))} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
            <option value="">All Branches</option>
            {filteredBranches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
          <Select value={filters.semesterId} onChange={(e) => setFilters((f) => ({ ...f, semesterId: e.target.value, batchId: '' }))} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
            <option value="">All Semesters</option>
            {ws.semesters.map((s: any) => <option key={s.id} value={s.id}>Semester {s.number} - {s.label}</option>)}
          </Select>
          <Select value={filters.batchId} onChange={(e) => setFilters((f) => ({ ...f, batchId: e.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs">
            <option value="">All Batches</option>
            {ws.batches
              .filter((b: any) => (!filters.branchId || b.branchId === filters.branchId) && (!filters.semesterId || b.semesterId === filters.semesterId) && (!filters.academicYearId || b.academicYearId === filters.academicYearId))
              .map((b: any) => <option key={b.id} value={b.id}>{b.branch?.name} · {b.name}</option>)}
          </Select>
        </div>
        <div className="mt-3">
          <SubTabs tabs={STATUS_TABS.map((s) => ({ ...s, badge: s.id === 'All' ? records.length : undefined }))} active={tab} onChange={setTab} />
        </div>
        <div className="mt-3">
          <TableWrap>
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Timetable / Batch</th>
                <th className="px-3 py-2.5">Academic Year</th>
                <th className="px-3 py-2.5">Branch / Semester</th>
                <th className="px-3 py-2.5">Subjects / Faculty / Rooms</th>
                <th className="px-3 py-2.5">Version / Modified</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {records.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No timetable records match the selected filters.</td></tr>
              ) : records.map(({ batch, ver, status, entries, branch, ay }) => (
                <tr key={batch.id} className={ver?.id === selectedVersionId ? 'bg-blue-50/50' : ''}>
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-slate-800">{batch.name} <span className="font-normal text-slate-500">· {batch._count?.students ?? 0} students</span></p>
                    <p className="text-[11px] text-slate-500">Weekly Timetable · {batch.branch?.name}</p>
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{ay?.label ?? '—'}</td>
                  <td className="px-3 py-2.5 text-slate-600">{branch?.name ?? '—'}<br /><span className="text-[11px]">Semester {batch.semester?.number ?? '—'}</span></td>
                  <td className="px-3 py-2.5 text-slate-600">
                    {ver ? (
                      <>
                        <span className="font-semibold text-slate-800">{new Set(entries.map((e: any) => e.subjectId)).size}</span> subjects ·{' '}
                        <span className="font-semibold text-slate-800">{new Set(entries.map((e: any) => e.facultyId)).size}</span> faculty
                        <br /><span className="text-[11px]">{Array.from(new Set(entries.map((e: any) => e.roomLabel))).join(', ') || 'No rooms'}</span>
                      </>
                    ) : <span className="text-slate-400">No schedule</span>}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{ver ? `v${ver.versionNumber}` : '—'}<br /><span className="text-[11px]">{fmtDate(ver?.updatedAt ?? ver?.createdAt)}</span></td>
                  <td className="px-3 py-2.5"><Badge tone={STATUS_TONE[status] ?? 'slate'}>{STATUS_LABEL[status] ?? status}</Badge></td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {!ver ? (
                        <button type="button" onClick={() => openWizardForBatch(batch)} className="rounded border border-[#0061F2] bg-[#0061F2] px-2 py-1 text-[10px] font-semibold text-white">Create</button>
                      ) : (
                        <>
                          <button type="button" onClick={() => { setSelectedVersionId(ver.id); setValidation(null); }} className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">View</button>
                          {['DRAFT', 'RETURNED_FOR_CORRECTION'].includes(status) && (
                            <button type="button" onClick={() => { setSelectedVersionId(ver.id); setValidation(null); }} className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">Edit</button>
                          )}
                          <button type="button" onClick={() => void selectAndValidate(ver.id)} className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">Validate</button>
                          {['DRAFT', 'RETURNED_FOR_CORRECTION'].includes(status) && (
                            <button type="button" disabled={busy} onClick={() => void runAction(async () => { await submitClassTimetableApi(ver.id); await load(ver.id); }, 'Timetable submitted for approval.')} className="rounded bg-amber-600 px-2 py-1 text-[10px] font-semibold text-white">Submit</button>
                          )}
                          {status === 'UNDER_REVIEW' && (
                            <>
                              <button type="button" disabled={busy} onClick={() => void runAction(async () => { await approveClassTimetableApi(ver.id); await load(ver.id); }, 'Timetable approved.')} className="rounded bg-[#0061F2] px-2 py-1 text-[10px] font-semibold text-white">Approve</button>
                              <button type="button" disabled={busy} onClick={() => { setReturnTarget(ver); setReturnRemark(''); }} className="rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700">Return</button>
                            </>
                          )}
                          {status === 'APPROVED' && (
                            <>
                              <button type="button" disabled={busy} onClick={() => setPublishTarget(ver)} className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white">Publish</button>
                              <button type="button" disabled={busy} onClick={() => { setReturnTarget(ver); setReturnRemark(''); }} className="rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700">Return</button>
                            </>
                          )}
                          {status === 'PUBLISHED' && (
                            <button type="button" onClick={() => openWizardForBatch(batch)} className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">New Version</button>
                          )}
                          <button type="button" onClick={() => openDuplicate(ver)} className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">Duplicate</button>
                          <button type="button" onClick={() => void openHistory(ver.id)} className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">History</button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </div>
      </Card>

      {activeVer && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">{activeVer.batch?.name} · Weekly Timetable <span className="text-sm font-normal text-slate-500">v{activeVer.versionNumber}</span></h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {activeVer.branch?.name} · Semester {activeVer.semester?.number} · {activeVer.effectiveFrom} to {activeVer.effectiveTo} · {activeVer.creationMethod} · {activeVer.entries.length} slots
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[activeVer.status] ?? 'slate'}>{STATUS_LABEL[activeVer.status] ?? activeVer.status}</Badge>
              <button type="button" onClick={() => void validateActive()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><CheckCircle2 className="h-3.5 w-3.5" /> Validate</button>
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Printer className="h-3.5 w-3.5" /> Print Preview</button>
              {editable && activeVer.creationMethod !== 'EXCEL_IMPORT' && (
                <button type="button" onClick={() => openEntryEditor()} className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-2.5 py-1.5 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> Add Slot</button>
              )}
              {editable && (
                <button type="button" onClick={() => setImportOpen(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Upload className="h-3.5 w-3.5" /> Import Excel</button>
              )}
              {editable && (
                <Select value={duplicateTargetId || '__none'} onChange={(e) => setDuplicateTargetId(e.target.value)} className="w-auto min-w-[130px] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs">
                  <option value="__none">Copy day / Duplicate…</option>
                  {DAYS.filter((d) => d !== 'Monday').map((d) => <option key={`copy-${d}`} value={`__copyday:${d}`}>Copy Monday to {d}</option>)}
                </Select>
              )}
              {editable && (
                <button type="button" disabled={busy} onClick={() => void runAction(async () => { await copyTimetableDayApi(activeVer.id, 'Monday', (duplicateTargetId?.split(':')[1] || 'Tuesday')); await load(activeVer.id); }, `Copied Monday to ${duplicateTargetId?.split(':')[1] || 'Tuesday'}.`)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Copy Day</button>
              )}
              {activeVer.status === 'DRAFT' || activeVer.status === 'RETURNED_FOR_CORRECTION' ? (
                <button type="button" disabled={busy} onClick={() => void runAction(async () => { await submitClassTimetableApi(activeVer.id); await load(activeVer.id); }, 'Timetable submitted for approval.')} className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white"><Send className="h-3.5 w-3.5" /> Submit for Approval</button>
              ) : null}
              {activeVer.status === 'UNDER_REVIEW' ? (
                <button type="button" disabled={busy} onClick={() => void runAction(async () => { await approveClassTimetableApi(activeVer.id); await load(activeVer.id); }, 'Timetable approved.')} className="rounded-lg bg-[#0061F2] px-2.5 py-1.5 text-xs font-semibold text-white">Approve</button>
              ) : null}
              {activeVer.status === 'APPROVED' ? (
                <button type="button" disabled={busy} onClick={() => setPublishTarget(activeVer)} className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white">Publish Timetable</button>
              ) : null}
              {activeVer.status === 'PUBLISHED' && (
                <button type="button" onClick={() => openWizardForBatch(activeBatch)} className="rounded-lg bg-[#0061F2] px-2.5 py-1.5 text-xs font-semibold text-white">Create New Draft Version</button>
              )}
              <button type="button" onClick={() => void openHistory(activeVer.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"><History className="h-3.5 w-3.5" /> History</button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <SubTabs
              tabs={[
                { id: 'grid', label: 'Weekly Builder' },
                { id: 'coverage', label: 'Subject Coverage' },
                { id: 'faculty', label: 'Faculty Schedule' },
                { id: 'room', label: 'Room Schedule' },
              ]}
              active={viewMode}
              onChange={(id) => setViewMode(id as any)}
            />
            {editable && (
              <span className="text-[11px] text-slate-500">Click an empty cell to add a slot. Click an existing card to edit or remove it.</span>
            )}
            {!editable && <span className="text-[11px] text-slate-500">This version is read-only. Create a new draft version to edit.</span>}
          </div>

          {builderIssues && (
            <div className={`mt-3 rounded-lg border p-3 text-xs ${builderIssues.valid ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  {builderIssues.valid ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                  {builderIssues.valid ? 'Validation passed with 0 errors' : `${builderIssues.conflictCount ?? builderIssues.conflicts?.length ?? 0} error(s) found`}
                  {builderIssues.warningCount ? ` · ${builderIssues.warningCount} warning(s)` : ''}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]">
                    <option value="ALL">All severities</option>
                    <option value="ERROR">Errors</option>
                    <option value="WARNING">Warnings</option>
                  </Select>
                  <button type="button" onClick={() => setValidation(null)} className="text-[11px] font-semibold underline">Hide report</button>
                </div>
              </div>
              {shownIssues.length > 0 ? (
                <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto">
                  {shownIssues.map((issue: any, i: number) => (
                    <li key={i} className="flex items-start gap-2">
                      <Badge tone={issue.severity === 'ERROR' ? 'red' : 'amber'}>{issue.severity}</Badge>
                      <span><strong>{issue.type}</strong>: {issue.description}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2">{validationIssues.length === 0 ? 'No conflict, academic, period, room or coverage issue was found.' : 'No issues match this severity filter.'}</p>
              )}
            </div>
          )}

          {viewMode === 'grid' && (
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-[1050px] w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="sticky left-0 z-10 border border-slate-200 bg-slate-50 px-2 py-2 text-left font-bold text-slate-600">Day / Time</th>
                    {sortedPeriods.map((p: any) => (
                      <th key={p.id ?? p.periodNumber} className={`border border-slate-200 px-1.5 py-2 text-center text-[10px] font-bold ${p.periodType === 'BREAK' ? 'bg-amber-50 text-amber-700' : 'text-slate-700'}`}>
                        <div>{p.periodType === 'BREAK' ? p.name : `P${p.periodNumber}`}</div>
                        <div className="mt-0.5 font-mono text-[9px] font-medium text-slate-500">{morningTime(p.startTime)}–{morningTime(p.endTime)}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {DAYS.map((day) => {
                    const dayEntries = activeVer.entries.filter((e: any) => e.dayOfWeek === day);
                    const covered = new Set<number>();
                    return (
                      <tr key={day}>
                        <th className="sticky left-0 z-10 border border-slate-200 bg-slate-50 px-2 py-2 text-left text-xs font-bold text-slate-700">{day}</th>
                        {sortedPeriods.map((p: any) => {
                          if (p.periodType === 'BREAK') {
                            return <td key={`${day}-${p.periodNumber}`} className="border border-slate-200 bg-amber-50/60 px-2 py-2 text-center text-[10px] font-semibold text-amber-700">{p.name}</td>;
                          }
                          if (covered.has(p.periodNumber)) return null;
                          const entry = dayEntries.find((e: any) => e.periodNumbers.includes(p.periodNumber));
                          if (!entry) {
                            return (
                              <td key={`${day}-${p.periodNumber}`} className="border border-slate-100 bg-slate-50/40 p-1 align-top">
                                {editable ? (
                                  <button type="button" onClick={() => openEntryEditor(undefined, day, p.periodNumber)} className="h-full min-h-[52px] w-full rounded-md border border-dashed border-slate-300 text-[10px] text-slate-400 hover:border-[#0061F2] hover:text-[#0061F2]">+ Add</button>
                                ) : <div className="min-h-[52px]" />}
                              </td>
                            );
                          }
                          const pnums = [...entry.periodNumbers].sort((a: number, b: number) => a - b);
                          pnums.forEach((n) => covered.add(n));
                          const colspan = pnums.length;
                          const sub = ws.subjects.find((s: any) => s.id === entry.subjectId);
                          const fac = ws.faculty.find((f: any) => f.id === entry.facultyId);
                          return (
                            <td key={`${day}-${entry.id}`} colSpan={colspan} className="border border-slate-100 p-1 align-top">
                              <button type="button" disabled={!editable} onClick={() => openEntryEditor(entry)} className={`h-full min-h-[56px] w-full rounded-md border px-2 py-1 text-left ${entry.classType === 'LAB' || entry.classType === 'PRACTICAL' ? 'border-amber-300 bg-amber-50' : 'border-blue-200 bg-blue-50/70'} ${editable ? 'hover:ring-2 hover:ring-[#0061F2]/30' : 'cursor-default'}`}>
                                <p className="text-[11px] font-bold text-slate-800">{sub?.code ?? entry.subject?.code ?? 'Subject'}</p>
                                <p className="line-clamp-1 text-[9px] font-medium text-slate-600">{sub?.name ?? entry.subject?.name}</p>
                                <p className="mt-0.5 text-[9px] text-slate-600">{fac?.name ?? entry.faculty?.name ?? 'Faculty'}</p>
                                <p className="text-[9px] font-semibold text-slate-600">Room {entry.roomLabel} · {entry.classType}</p>
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {viewMode === 'coverage' && (
            <div className="mt-3 overflow-x-auto">
              <TableWrap>
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Credits</th><th className="px-3 py-2">Required Weekly Periods</th><th className="px-3 py-2">Scheduled</th><th className="px-3 py-2">Faculty</th><th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activeAllocations.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No active faculty allocations for this batch and semester.</td></tr>
                  ) : activeAllocations.map((a: any) => {
                    const entries = activeVer.entries.filter((e: any) => e.subjectId === a.subjectId);
                    const isLab = a.subject.isElective;
                    const scheduled = isLab ? entries.filter((e: any) => ['LAB', 'PRACTICAL'].includes(e.classType)).reduce((s: number, e: any) => s + e.periodNumbers.length, 0) : entries.filter((e: any) => !['LAB', 'PRACTICAL'].includes(e.classType)).length;
                    const required = isLab ? 3 : Math.max(1, a.subject.credits);
                    const ok = scheduled >= required;
                    return (
                      <tr key={a.id}>
                        <td className="px-3 py-2 font-semibold text-slate-800">{a.subject.code} - {a.subject.name}</td>
                        <td className="px-3 py-2">{isLab ? 'LAB / Elective' : 'THEORY'}</td>
                        <td className="px-3 py-2">{a.subject.credits}</td>
                        <td className="px-3 py-2">{isLab ? '1 continuous 3-hour lab block' : `${required} period(s)`}</td>
                        <td className="px-3 py-2">{scheduled} period(s) / {entries.length} slot(s)</td>
                        <td className="px-3 py-2">{a.faculty?.name}<br /><span className="text-[11px] text-slate-500">{a.faculty?.institutionalEmail}</span></td>
                        <td className="px-3 py-2"><Badge tone={ok ? 'green' : 'red'}>{ok ? 'Covered' : 'Missing periods'}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            </div>
          )}

          {viewMode === 'faculty' && (
            <div className="mt-3 space-y-2">
              {Array.from(new Set(activeVer.entries.map((e: any) => e.facultyId))).map((fid: any) => {
                const fac = ws.faculty.find((f: any) => f.id === fid);
                const list = activeVer.entries.filter((e: any) => e.facultyId === fid);
                return (
                  <div key={String(fid)} className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs font-bold text-slate-800">{fac?.name ?? 'Faculty'} <span className="font-normal text-slate-500">· {list.length} slot(s)</span></p>
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      {list.map((e: any) => {
                        const sub = ws.subjects.find((s: any) => s.id === e.subjectId);
                        return <div key={e.id} className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px]"><strong>{e.dayOfWeek} · P{e.periodNumbers.join(',')}</strong> {e.startTime}-{e.endTime}<br />{sub?.code} · {activeVer.batch?.name} · Room {e.roomLabel}</div>;
                      })}
                    </div>
                  </div>
                );
              })}
              {activeVer.entries.length === 0 && <EmptyState title="No schedule entries" description="Add slots or auto-generate this draft to view faculty schedules." />}
            </div>
          )}

          {viewMode === 'room' && (
            <div className="mt-3 space-y-2">
              {Array.from(new Set(activeVer.entries.map((e: any) => e.roomLabel))).map((room: any) => {
                const list = activeVer.entries.filter((e: any) => e.roomLabel === room);
                return (
                  <div key={String(room)} className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs font-bold text-slate-800">Room {room} <span className="font-normal text-slate-500">· {list.length} slot(s)</span></p>
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      {list.map((e: any) => {
                        const sub = ws.subjects.find((s: any) => s.id === e.subjectId);
                        return <div key={e.id} className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px]"><strong>{e.dayOfWeek} · P{e.periodNumbers.join(',')}</strong> {e.startTime}-{e.endTime}<br />{sub?.code} · {activeVer.batch?.name}</div>;
                      })}
                    </div>
                  </div>
                );
              })}
              {activeVer.entries.length === 0 && <EmptyState title="No schedule entries" description="No room allocations exist in this draft yet." />}
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card>
          <SectionHeader title="Working Days & Period Configuration" description="Saved as a reusable institutional configuration. Changing it never overwrites published timetables." />
          {config && (
            <div className="mt-3 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="block"><span className="mb-1 block font-semibold text-slate-600">Configuration Name</span><input value={config.configurationName ?? ''} onChange={(e) => setConfig({ ...config, configurationName: e.target.value })} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" /></label>
                <label className="block"><span className="mb-1 block font-semibold text-slate-600">Period Duration (minutes)</span><input type="number" min={1} value={config.periodDuration ?? 60} onChange={(e) => setConfig({ ...config, periodDuration: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" /></label>
                <label className="block"><span className="mb-1 block font-semibold text-slate-600">College Start Time</span><input type="time" value={config.collegeStartTime ?? '08:00'} onChange={(e) => setConfig({ ...config, collegeStartTime: e.target.value })} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" /></label>
                <label className="block"><span className="mb-1 block font-semibold text-slate-600">College End Time</span><input type="time" value={config.collegeEndTime ?? '16:30'} onChange={(e) => setConfig({ ...config, collegeEndTime: e.target.value })} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" /></label>
                <label className="block"><span className="mb-1 block font-semibold text-slate-600">Number of Periods</span><input type="number" min={1} value={config.numberOfPeriods ?? 7} onChange={(e) => setConfig({ ...config, numberOfPeriods: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5" /></label>
                <div><span className="mb-1 block font-semibold text-slate-600">Working Days</span><div className="flex flex-wrap gap-1.5">{DAYS.map((d) => { const on = (config.workingDays ?? []).includes(d); return <button key={d} type="button" onClick={() => setConfig({ ...config, workingDays: on ? config.workingDays.filter((x: string) => x !== d) : [...(config.workingDays ?? []), d] })} className={`rounded border px-2 py-1 text-[11px] font-semibold ${on ? 'border-[#0061F2] bg-[#0061F2] text-white' : 'border-slate-300 bg-white text-slate-600'}`}>{d.slice(0, 3)}</button>; })}</div></div>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between"><span className="font-semibold text-slate-600">Breaks</span><button type="button" onClick={() => setConfig({ ...config, breaks: [...(config.breaks ?? []), { name: 'Break', startTime: '12:00', endTime: '12:15' }] })} className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700">+ Add Break</button></div>
                <div className="space-y-1.5">
                  {(config.breaks ?? []).map((b: any, idx: number) => (
                    <div key={idx} className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_100px_100px_70px]">
                      <input value={b.name ?? ''} onChange={(e) => { const next = [...config.breaks]; next[idx] = { ...b, name: e.target.value }; setConfig({ ...config, breaks: next }); }} placeholder="Break name" className="rounded-lg border border-slate-300 px-2 py-1.5" />
                      <input type="time" value={b.startTime ?? ''} onChange={(e) => { const next = [...config.breaks]; next[idx] = { ...b, startTime: e.target.value }; setConfig({ ...config, breaks: next }); }} className="rounded-lg border border-slate-300 px-2 py-1.5" />
                      <input type="time" value={b.endTime ?? ''} onChange={(e) => { const next = [...config.breaks]; next[idx] = { ...b, endTime: e.target.value }; setConfig({ ...config, breaks: next }); }} className="rounded-lg border border-slate-300 px-2 py-1.5" />
                      <button type="button" onClick={() => setConfig({ ...config, breaks: config.breaks.filter((_: any, i: number) => i !== idx) })} className="rounded border border-rose-200 bg-rose-50 px-2 py-1.5 text-rose-700">Remove</button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex justify-end"><button type="button" disabled={busy} onClick={() => void saveConfig()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white disabled:opacity-50"><Save className="h-3.5 w-3.5" /> Save Configuration</button></div>
              {activeVer?.notes && <p className="text-[11px] text-slate-500">{activeVer.notes}</p>}
            </div>
          )}
        </Card>

        <Card>
          <SectionHeader title="Bell Schedule & Timetable Periods" description={`${periods.length} active period(s) stored in PostgreSQL. Validation blocks overlapping times and periods outside college hours.`} />
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
            <input type="number" min={1} max={30} value={periodDraft.periodNumber} onChange={(e) => setPeriodDraft((p) => ({ ...p, periodNumber: Number(e.target.value) }))} placeholder="P#" className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs" />
            <input value={periodDraft.name} onChange={(e) => setPeriodDraft((p) => ({ ...p, name: e.target.value }))} placeholder="Period label" className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs sm:col-span-2" />
            <input type="time" value={periodDraft.startTime} onChange={(e) => setPeriodDraft((p) => ({ ...p, startTime: e.target.value }))} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs" />
            <input type="time" value={periodDraft.endTime} onChange={(e) => setPeriodDraft((p) => ({ ...p, endTime: e.target.value }))} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs" />
            <Select value={periodDraft.periodType} onChange={(e) => setPeriodDraft((p) => ({ ...p, periodType: e.target.value }))} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"><option value="CLASS">CLASS</option><option value="BREAK">BREAK</option></Select>
          </div>
          <div className="mt-2 flex justify-end"><button type="button" disabled={busy} onClick={() => void savePeriod()} className="rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white">Save Period</button></div>
          <div className="mt-3 max-h-72 overflow-y-auto">
            <TableWrap>
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500"><tr><th className="px-2 py-2">#</th><th className="px-2 py-2">Label</th><th className="px-2 py-2">Time</th><th className="px-2 py-2">Type</th><th className="px-2 py-2 text-right">Action</th></tr></thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sortedPeriods.map((p: any) => (
                  <tr key={p.id}>
                    <td className="px-2 py-2 font-mono">{p.periodType === 'BREAK' ? '—' : `P${p.periodNumber}`}</td>
                    <td className="px-2 py-2 font-medium">{p.name}</td>
                    <td className="px-2 py-2 font-mono">{p.startTime}-{p.endTime}</td>
                    <td className="px-2 py-2"><Badge tone={p.periodType === 'BREAK' ? 'amber' : 'blue'}>{p.periodType}</Badge></td>
                    <td className="px-2 py-2 text-right">
                      <button type="button" onClick={() => setPeriodDraft({ periodNumber: p.periodNumber, name: p.name, startTime: p.startTime, endTime: p.endTime, periodType: p.periodType })} className="mr-2 text-[11px] font-semibold text-[#0061F2]">Edit</button>
                      <button type="button" disabled={busy} onClick={() => void runAction(async () => { await deleteTimetablePeriodApi(p.id); const fresh = await listTimetablePeriodsApi(); setWs((prev: any) => (prev ? { ...prev, periods: fresh } : prev)); await load(activeVer?.id); }, `Deleted ${p.name}.`)} className="text-[11px] font-semibold text-rose-600">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </div>
        </Card>
      </div>

      {ws.changeRequests?.length > 0 && (
        <Card>
          <SectionHeader title="Faculty Timetable Change Requests" description="Only Admin approval updates a timetable entry; approval runs through the backend and logs an audit event." />
          <div className="mt-3">
            <TableWrap>
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-2">Faculty</th><th className="px-3 py-2">Current Slot</th><th className="px-3 py-2">Proposed Slot</th><th className="px-3 py-2">Reason</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Action</th></tr></thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {ws.changeRequests.map((r: any) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-medium">{r.requestedBy}</td>
                    <td className="px-3 py-2">{r.entry?.dayOfWeek} P{r.entry?.periodNumbers?.join(',')} · {r.entry?.subject?.code} · Room {r.entry?.roomLabel}</td>
                    <td className="px-3 py-2">{r.proposedDay} P{r.proposedPeriods?.join(',')} · Room {r.proposedRoom}</td>
                    <td className="px-3 py-2">{r.reason}</td>
                    <td className="px-3 py-2"><Badge tone={r.status === 'APPROVED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'amber'}>{r.status}</Badge></td>
                    <td className="px-3 py-2 text-right space-x-1.5">
                      {r.status === 'PENDING' && (
                        <>
                          <button type="button" disabled={busy} onClick={() => void runAction(async () => { await approveTimetableChangeRequestApi(r.id); await load(activeVer?.id); }, 'Change request approved.')} className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white">Approve</button>
                          <button type="button" disabled={busy} onClick={() => void runAction(async () => { await rejectTimetableChangeRequestApi(r.id); await load(activeVer?.id); }, 'Change request rejected.')} className="rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700">Reject</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </div>
        </Card>
      )}

      {/* Creation Wizard */}
      <Modal open={wizardOpen} onClose={() => !busy && setWizardOpen(false)} title={`Create Timetable — Step ${wizardStep} of 3`} maxWidth="max-w-4xl">
        <div className="mb-4 flex items-center gap-2 text-xs">
          {[1, 2, 3].map((s) => <div key={s} className={`flex-1 rounded-full px-3 py-1 text-center font-semibold ${wizardStep === s ? 'bg-[#0061F2] text-white' : wizardStep > s ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{s === 1 ? 'Academic Information' : s === 2 ? 'Subjects, Faculty & Rooms' : 'Creation Method'}</div>)}
        </div>
        {wizardStep === 1 && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-blue-100 bg-blue-50 p-3">
              <p className="font-bold text-slate-800">Timetable Name</p>
              <p className="mt-0.5 text-slate-600">
                {ws.branches.find((b: any) => b.id === wizard.branchId)?.name ?? 'Branch'} · {ws.batches.find((b: any) => b.id === wizard.batchId)?.name ?? 'Batch'} · {ws.academicYears.find((a: any) => a.id === wizard.academicYearId)?.label ?? 'Academic Year'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Each batch receives its own version. Published versions are never overwritten; publishing a new version supersedes the old one.</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label><span className="mb-1 block font-semibold text-slate-600">Academic Year</span><Select value={wizard.academicYearId} onChange={(e) => setWizard({ ...wizard, academicYearId: e.target.value, batchId: '' })} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"><option value="">Select Academic Year</option>{ws.academicYears.map((a: any) => <option key={a.id} value={a.id}>{a.label}{a.isCurrent ? ' (Current)' : ''}</option>)}</Select></label>
              <label><span className="mb-1 block font-semibold text-slate-600">Course</span><Select value={wizard.courseId} onChange={(e) => { const courseId = e.target.value; setWizard({ ...wizard, courseId, branchId: '', batchId: '', semesterId: '' }); }} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"><option value="">Select Course</option>{ws.courses.map((c: any) => <option key={c.id} value={c.id}>{c.code} - {c.name}</option>)}</Select></label>
              <label><span className="mb-1 block font-semibold text-slate-600">Branch</span><Select value={wizard.branchId} onChange={(e) => setWizard({ ...wizard, branchId: e.target.value, batchId: '' })} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"><option value="">Select Branch</option>{wizardBranches.map((b: any) => <option key={b.id} value={b.id}>{b.code} - {b.name}</option>)}</Select></label>
              <label><span className="mb-1 block font-semibold text-slate-600">Semester</span><Select value={wizard.semesterId} onChange={(e) => setWizard({ ...wizard, semesterId: e.target.value, batchId: '' })} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"><option value="">Select Semester</option>{ws.semesters.map((s: any) => <option key={s.id} value={s.id}>Semester {s.number} - {s.label}</option>)}</Select></label>
              <label><span className="mb-1 block font-semibold text-slate-600">Applicable Batch</span><Select value={wizard.batchId} onChange={(e) => setWizard({ ...wizard, batchId: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"><option value="">Select Batch</option>{wizardBatches.map((b: any) => <option key={b.id} value={b.id}>{b.name} ({b._count?.students ?? 0} students)</option>)}</Select></label>
              <div className="grid grid-cols-2 gap-2">
                <label><span className="mb-1 block font-semibold text-slate-600">Effective From</span><input type="date" value={wizard.effectiveFrom} onChange={(e) => setWizard({ ...wizard, effectiveFrom: e.target.value })} className="w-full rounded-lg border border-slate-300 px-2 py-2" /></label>
                <label><span className="mb-1 block font-semibold text-slate-600">Effective To</span><input type="date" value={wizard.effectiveTo} onChange={(e) => setWizard({ ...wizard, effectiveTo: e.target.value })} className="w-full rounded-lg border border-slate-300 px-2 py-2" /></label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setWizardOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button><button type="button" onClick={() => setWizardStep(2)} disabled={!wizard.batchId} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white disabled:opacity-50">Next: Mappings</button></div>
          </div>
        )}
        {wizardStep === 2 && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">Actual subjects and faculty allocations for <strong>{ws.batches.find((b: any) => b.id === wizard.batchId)?.name}</strong>. Missing mappings are reported as blockers.</p>
            {wizardAllocations.length === 0 ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-700"><strong>Configuration blocker:</strong> No active subject-faculty allocation exists for this batch and semester. Configure Faculty Allocation first.</div>
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-2">Subject Code</th><th className="px-3 py-2">Subject Name</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Credits</th><th className="px-3 py-2">Weekly Required Periods</th><th className="px-3 py-2">Assigned Faculty</th><th className="px-3 py-2">Rooms</th><th className="px-3 py-2">Scheduling Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {wizardAllocations.map((a: any) => (
                    <tr key={a.id}>
                      <td className="px-3 py-2 font-bold">{a.subject.code}</td>
                      <td className="px-3 py-2">{a.subject.name}</td>
                      <td className="px-3 py-2">{a.subject.isElective ? 'Laboratory / Elective' : 'Theory'}</td>
                      <td className="px-3 py-2">{a.subject.credits}</td>
                      <td className="px-3 py-2">{a.subject.isElective ? '1 continuous 3-hour lab block' : `${Math.max(1, a.subject.credits)} period(s)`}</td>
                      <td className="px-3 py-2">{a.faculty?.name}<br /><span className="text-[11px] text-slate-500">{a.faculty?.institutionalEmail}</span></td>
                      <td className="px-3 py-2">{ws.rooms.map((r: any) => r.roomNumber).join(', ') || 'No rooms configured'}</td>
                      <td className="px-3 py-2"><Badge tone="green">Ready</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
            <div className="flex justify-between pt-2"><button type="button" onClick={() => setWizardStep(1)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Back</button><button type="button" onClick={() => setWizardStep(3)} disabled={wizardAllocations.length === 0} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white disabled:opacity-50">Next: Creation Method</button></div>
          </div>
        )}
        {wizardStep === 3 && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                { id: 'MANUAL', title: 'Manual Timetable Creation', desc: 'Create an empty draft and add every slot in the weekly builder.' },
                { id: 'EXCEL_IMPORT', title: 'Excel Timetable Import', desc: 'Download the template, upload rows, review row-level errors and import as draft.' },
                { id: 'AUTO_GENERATED', title: 'Automatic Timetable Generation', desc: 'Uses credits, active faculty allocations, configured periods and Saturday to generate full weekly hours.' },
              ].map((m) => (
                <button key={m.id} type="button" onClick={() => setMethod(m.id as any)} className={`rounded-xl border p-3 text-left ${method === m.id ? 'border-[#0061F2] bg-blue-50 ring-2 ring-[#0061F2]/20' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <p className="font-bold text-slate-800">{m.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{m.desc}</p>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">All three methods create a draft first. Submit → Approve → Publish are separate steps. Missing mappings block creation.</p>
            <div className="flex justify-between pt-2"><button type="button" onClick={() => setWizardStep(2)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Back</button><button type="button" disabled={busy || wizardAllocations.length === 0} onClick={() => void createFromWizard()} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Working...' : method === 'AUTO_GENERATED' ? 'Create & Auto-Generate Draft' : method === 'EXCEL_IMPORT' ? 'Create Draft & Open Import' : 'Create Empty Draft'}</button></div>
          </div>
        )}
      </Modal>

      {/* Entry modal */}
      <Modal open={!!entryModal} onClose={() => setEntryModal(null)} title={entryModal?.id ? 'Edit Timetable Slot' : 'Add Timetable Slot'} maxWidth="max-w-2xl">
        {entryModal && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label><span className="mb-1 block font-semibold text-slate-600">Day</span><Select value={entryModal.dayOfWeek} onChange={(e) => setEntryModal({ ...entryModal, dayOfWeek: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">{DAYS.map((d) => <option key={d} value={d}>{d}</option>)}</Select></label>
              <label><span className="mb-1 block font-semibold text-slate-600">Subject (from active allocations)</span><Select value={entryModal.subjectId} onChange={(e) => { const sid = e.target.value; const alloc = activeAllocations.find((a: any) => a.subjectId === sid); setEntryModal({ ...entryModal, subjectId: sid, facultyId: alloc?.facultyId ?? entryModal.facultyId }); }} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">{activeAllocations.map((a: any) => <option key={a.subjectId} value={a.subjectId}>{a.subject.code} - {a.subject.name}</option>)}</Select></label>
              <label><span className="mb-1 block font-semibold text-slate-600">Faculty (allocated faculty)</span><Select value={entryModal.facultyId} onChange={(e) => setEntryModal({ ...entryModal, facultyId: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">{activeAllocations.filter((a: any) => a.subjectId === entryModal.subjectId).map((a: any) => <option key={a.facultyId} value={a.facultyId}>{a.faculty?.name}</option>)}</Select></label>
              <label><span className="mb-1 block font-semibold text-slate-600">Class Type</span><Select value={entryModal.classType} onChange={(e) => setEntryModal({ ...entryModal, classType: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">{['THEORY', 'LAB', 'PRACTICAL', 'TUTORIAL', 'SEMINAR', 'PROJECT'].map((t) => <option key={t} value={t}>{t}</option>)}</Select></label>
              <label><span className="mb-1 block font-semibold text-slate-600">Room / Lab</span><input list="tt-room-options" value={entryModal.roomLabel} onChange={(e) => setEntryModal({ ...entryModal, roomLabel: e.target.value })} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" /><datalist id="tt-room-options">{ws.rooms.map((r: any) => <option key={r.id} value={r.roomNumber} />)}</datalist></label>
            </div>
            <div>
              <p className="mb-1 font-semibold text-slate-600">Period(s) — select continuous periods for labs</p>
              <div className="flex flex-wrap gap-1.5">
                {classPeriods.map((p: any) => { const on = entryModal.periodNumbers.includes(p.periodNumber); return <button key={p.id} type="button" onClick={() => setEntryModal({ ...entryModal, periodNumbers: on ? entryModal.periodNumbers.filter((x: number) => x !== p.periodNumber) : [...entryModal.periodNumbers, p.periodNumber] })} className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${on ? 'border-[#0061F2] bg-[#0061F2] text-white' : 'border-slate-300 bg-white text-slate-700'}`}>P{p.periodNumber} ({p.startTime}-{p.endTime})</button>; })}
              </div>
            </div>
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              {entryModal.id ? <button type="button" disabled={busy} onClick={() => void removeEntryFromModal()} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700"><Trash2 className="h-3.5 w-3.5" /> Remove Slot</button> : <span />}
              <div className="flex gap-2"><button type="button" onClick={() => setEntryModal(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button><button type="button" disabled={busy} onClick={() => void saveEntry()} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Saving...' : 'Save & Validate'}</button></div>
            </div>
          </div>
        )}
      </Modal>

      {/* Excel Import */}
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Excel Timetable Import" maxWidth="max-w-4xl">
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div><p className="font-bold text-slate-800">Download Template</p><p className="text-[11px] text-slate-600">Columns: Academic Year, Branch Code, Semester, Batch Code, Day, Period Number, Start Time, End Time, Subject Code, Faculty ID, Faculty Email, Room Code, Subject Type.</p></div>
            <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white"><Download className="h-3.5 w-3.5" /> Download .xlsx Template</button>
          </div>
          <div className="rounded-lg border border-dashed border-slate-300 p-3">
            <label className="block font-semibold text-slate-700">Upload .xlsx Workbook</label>
            <input type="file" accept=".xlsx,.xls" onChange={(e) => void handleImportFile(e)} className="mt-2 block w-full text-xs" />
            <p className="mt-1 text-[11px] text-slate-500">The workbook is parsed and validated before import. Rows are only saved after you confirm.</p>
          </div>
          {importPreview && (
            <>
              <div className={`rounded-lg border p-3 ${importErrors.length > 0 ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                <p className="font-semibold">{importErrors.length > 0 ? `${importErrors.length} row error(s) found` : `${importPreview.validCount} valid row(s) ready to import`}</p>
                {importErrors.length > 0 && (
                  <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto">
                    {importErrors.map((err: any, i: number) => <li key={i}><strong>Row {err.row}, {err.field}:</strong> {err.message}</li>)}
                  </ul>
                )}
              </div>
              {importRows.length > 0 && (
                <div className="max-h-52 overflow-auto">
                  <TableWrap>
                    <thead className="bg-slate-50"><tr><th className="px-2 py-2">Row</th><th>Day</th><th>Period(s)</th><th>Subject</th><th>Faculty</th><th>Room</th><th>Type</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {importRows.map((r, i) => <tr key={i}><td className="px-2 py-1.5">{i + 2}</td><td>{r.dayOfWeek}</td><td>{r.periodNumber}</td><td>{r.subjectCode}</td><td>{r.facultyEmail || r.facultyId}</td><td>{r.roomLabel}</td><td>{r.classType}</td></tr>)}
                    </tbody>
                  </TableWrap>
                </div>
              )}
            </>
          )}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setImportOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button><button type="button" disabled={busy || !importPreview || importErrors.length > 0 || importPreview.validCount === 0} onClick={() => void confirmImport()} className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white disabled:opacity-50">Confirm & Import as Draft</button></div>
        </div>
      </Modal>

      {/* Return for correction modal */}
      <Modal open={!!returnTarget} onClose={() => setReturnTarget(null)} title="Return Timetable for Correction" maxWidth="max-w-lg">
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">Returning <strong>v{returnTarget?.versionNumber}</strong> requires a mandatory comment for the correction history.</p>
          <textarea value={returnRemark} onChange={(e) => setReturnRemark(e.target.value)} rows={3} placeholder="Describe what must be corrected..." className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setReturnTarget(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button><button type="button" disabled={busy || !returnRemark.trim()} onClick={() => void runAction(async () => { await rejectClassTimetableVersionApi(returnTarget.id, returnRemark.trim()); await load(returnTarget.id); }, 'Returned for correction.').then(() => setReturnTarget(null))} className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white disabled:opacity-50">Return for Correction</button></div>
        </div>
      </Modal>

      {/* Duplicate modal */}
      <Modal open={!!duplicateSource} onClose={() => setDuplicateSource(null)} title="Duplicate Timetable Version" maxWidth="max-w-lg">
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">Create a new draft from <strong>{duplicateSource?.batch?.name} v{duplicateSource?.versionNumber}</strong> for another batch. Validation runs for the target batch before saving.</p>
          <label className="block"><span className="mb-1 block font-semibold text-slate-600">Target Batch</span><Select value={duplicateTargetId} onChange={(e) => setDuplicateTargetId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">{ws.batches.map((b: any) => <option key={b.id} value={b.id}>{b.branch?.name} · {b.name}</option>)}</Select></label>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setDuplicateSource(null)} className="rounded-lg border border-slate-300 px-3.5 py-2 font-semibold text-slate-700">Cancel</button><button type="button" disabled={busy} onClick={() => void confirmDuplicate()} className="rounded-lg bg-[#0061F2] px-4 py-2 font-semibold text-white disabled:opacity-50">Duplicate & Validate</button></div>
        </div>
      </Modal>

      {/* Publish confirm */}
      <ConfirmDialog
        open={!!publishTarget}
        title="Confirm Publication"
        message={`Publish ${publishTarget?.batch?.name ?? ''} timetable v${publishTarget?.versionNumber ?? ''}? This makes it visible to students and faculty. Earlier published versions stay in history and are marked Superseded.`}
        confirmLabel={busy ? 'Publishing...' : 'Publish Timetable'}
        onCancel={() => setPublishTarget(null)}
        onConfirm={() => {
          if (!publishTarget) return;
          const target = publishTarget;
          void runAction(async () => { await publishClassTimetableVersionApi(target.id); await load(target.id); }, 'Timetable published. Notifications sent to the affected batch.').then(() => setPublishTarget(null));
        }}
      />

      {/* History modal */}
      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title="Timetable Version History" maxWidth="max-w-4xl">
        {history && (
          <div className="space-y-4 text-xs">
            <div>
              <p className="mb-2 text-sm font-bold text-slate-800">Versions</p>
              <TableWrap>
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500"><tr><th className="px-3 py-2">Version</th><th>Status</th><th>Method</th><th>Entries</th><th>Created</th><th>Approved By</th><th>Published At</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {history.versions.map((v: any) => (
                    <tr key={v.id} className={v.id === selectedVersionId ? 'bg-blue-50/50' : ''}>
                      <td className="px-3 py-2 font-bold">v{v.versionNumber}</td>
                      <td className="px-3 py-2"><Badge tone={STATUS_TONE[v.status] ?? 'slate'}>{STATUS_LABEL[v.status] ?? v.status}</Badge></td>
                      <td className="px-3 py-2">{v.creationMethod}</td>
                      <td className="px-3 py-2">{v._count?.entries ?? 0}</td>
                      <td className="px-3 py-2">{fmtDate(v.createdAt)}</td>
                      <td className="px-3 py-2">{v.approvedBy ?? '—'}</td>
                      <td className="px-3 py-2">{fmtDate(v.publishedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </div>
            <div>
              <p className="mb-2 text-sm font-bold text-slate-800">Audit Trail</p>
              <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-2">
                {history.auditLogs.length === 0 ? <p className="text-slate-500">No audit entries recorded yet.</p> : history.auditLogs.map((log: any) => (
                  <div key={log.id} className="rounded border border-slate-100 bg-slate-50 px-2.5 py-1.5">
                    <p className="font-semibold text-slate-800">{log.action} <span className="font-normal text-slate-500">· {log.actorName} · {fmtDate(log.timestamp)}</span></p>
                    <p className="mt-0.5 text-[11px] text-slate-600">{log.details}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
