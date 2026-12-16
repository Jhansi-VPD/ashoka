'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Lock, Save, Send, Upload } from 'lucide-react';
import { Badge, Card, ConfirmDialog, EmptyState, Modal, SectionHeader, StatCard, SubTabs, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';
import { downloadCsv } from '@/lib/cmsUtils';

interface GradeBand {
  minPct: number;
  grade: string;
  passed: boolean;
}

interface MarksContextData {
  allocations: Array<{ subjectId: string; batchId: string; subject: { id: string; code: string; name: string }; batch: { id: string; name: string } }>;
  assessments: Array<{ id: string; title: string; subjectId: string; batchId: string; maxMarks: number; passMarks: number; weightagePct: number; status: string }>;
  examAuthorizations: Array<{ id: string; examId: string; subjectId: string; batchId?: string | null; exam: { id: string; name: string }; subject: { id: string; code: string; name: string; maxMarks: number } }>;
  gradeBands: GradeBand[];
}

interface MarkRow {
  studentId: string;
  rollNumber: string;
  name: string;
  marksObtained: number | null;
  isAbsent: boolean;
  isMalpractice: boolean;
  isWithheld: boolean;
  remarks: string;
  grade: string;
  passed: boolean;
  status: string;
}

interface GradebookData {
  assessments: Array<{ id: string; title: string; maxMarks: number; weightagePct: number }>;
  rows: Array<{
    studentId: string;
    rollNumber: string;
    name: string;
    breakdown: Array<{ assessmentId: string; marksObtained: number | null; flag: string | null; weightedContribution: number }>;
    weightedTotal: number;
    totalWeight: number;
    percentage: number;
    grade: string;
    passed: boolean;
  }>;
  stats: { studentCount: number; averagePct: number; highestPct: number; lowestPct: number; passRatePct: number };
}

function computeClientGrade(val: number | null, maxMarks: number, passMarks: number, bands: GradeBand[]) {
  if (val === null) return { grade: '—', passed: false, pct: 0 };
  const pct = maxMarks > 0 ? Math.round((val / maxMarks) * 1000) / 10 : 0;
  const sorted = [...bands].sort((a, b) => b.minPct - a.minPct);
  const hit = sorted.find((b) => pct >= b.minPct);
  return {
    grade: hit?.grade ?? 'F',
    passed: val >= passMarks && (hit?.passed ?? false),
    pct,
  };
}

export function MarksEntryGradebook({
  initialAssessmentId,
  onToast,
}: {
  initialAssessmentId?: string;
  onToast: (msg: string) => void;
}) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [view, setView] = useState<'entry' | 'gradebook'>('entry');
  const [ctx, setCtx] = useState<MarksContextData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [mode, setMode] = useState<'ASSESSMENT' | 'EXAM'>('ASSESSMENT');
  const [subjectId, setSubjectId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [selectedAssessmentId, setSelectedAssessmentId] = useState(initialAssessmentId || '');
  const [selectedExamId, setSelectedExamId] = useState('');

  const [rows, setRows] = useState<MarkRow[]>([]);
  const [maxMarks, setMaxMarks] = useState(100);
  const [passMarks, setPassMarks] = useState(40);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const dirtyRef = useRef(false);

  // Import CSV modal
  const [csvText, setCsvText] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    preview: Array<{ row: number; rollNumber: string; marksObtained?: number; valid: boolean; reason: string }>;
    validCount: number;
    errorCount: number;
  } | null>(null);

  // Correction modal
  const [corrRow, setCorrRow] = useState<MarkRow | null>(null);
  const [corrMarks, setCorrMarks] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  // Gradebook
  const [gradebook, setGradebook] = useState<GradebookData | null>(null);
  const [gradebookLoading, setGradebookLoading] = useState(false);
  const [gradebookError, setGradebookError] = useState<string | null>(null);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (!initialAssessmentId) return;
    const id = window.setTimeout(() => setSelectedAssessmentId(initialAssessmentId), 0);
    return () => window.clearTimeout(id);
  }, [initialAssessmentId]);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<MarksContextData>('/marks/context', { emailHint });
      setCtx(data);
      if (data.allocations[0]) {
        setSubjectId((p) => p || data.allocations[0].subjectId);
        setBatchId((p) => p || data.allocations[0].batchId);
      }
      if (data.assessments[0]) {
        setSelectedAssessmentId((p) => p || data.assessments[0].id);
      }
      if (data.examAuthorizations[0]) {
        setSelectedExamId((p) => p || data.examAuthorizations[0].examId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load marks context');
    } finally {
      setLoading(false);
    }
  }, [emailHint]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadContext();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadContext]);

  const scopedAssessments = useMemo(
    () => (ctx?.assessments ?? []).filter((a) => (!subjectId || a.subjectId === subjectId) && (!batchId || a.batchId === batchId)),
    [ctx, subjectId, batchId]
  );

  const scopedExams = useMemo(
    () => (ctx?.examAuthorizations ?? []).filter((ex) => !subjectId || ex.subjectId === subjectId),
    [ctx, subjectId]
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (mode === 'EXAM' && scopedExams.length === 0) {
        setMode('ASSESSMENT');
        return;
      }
      if (mode === 'ASSESSMENT' && scopedAssessments.length > 0 && !scopedAssessments.some((a) => a.id === selectedAssessmentId)) {
        setSelectedAssessmentId(scopedAssessments[0].id);
      }
      if (mode === 'EXAM' && scopedExams.length > 0 && !scopedExams.some((e) => e.examId === selectedExamId)) {
        setSelectedExamId(scopedExams[0].examId);
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [mode, scopedAssessments, scopedExams, selectedAssessmentId, selectedExamId]);

  const loadSheet = useCallback(async () => {
    if (!ctx) return;
    setSheetLoading(true);
    dirtyRef.current = false;
    try {
      if (mode === 'ASSESSMENT' && selectedAssessmentId) {
        const res = await apiRequest<{
          assessment: { maxMarks: number; passMarks: number; status: string };
          rows: MarkRow[];
        }>(`/assessments/${selectedAssessmentId}/marks`, { emailHint });
        setMaxMarks(res.assessment.maxMarks);
        setPassMarks(res.assessment.passMarks);
        setRows(res.rows);
      } else if (mode === 'EXAM' && selectedExamId && subjectId) {
        const res = await apiRequest<{
          exam?: { defaultMaxMarks?: number };
          subject: { maxMarks: number };
          subjectConfig?: { maximumMarks?: number; passingMarks?: number } | null;
          effectiveMaxMarks?: number;
          effectivePassMarks?: number;
          rows: MarkRow[];
          gradeBands?: GradeBand[];
        }>(`/examinations/${selectedExamId}/exam-marks-sheet?subjectId=${subjectId}&batchId=${batchId}`, { emailHint });
        const dynMax = res.effectiveMaxMarks ?? res.subjectConfig?.maximumMarks ?? res.subject?.maxMarks ?? res.exam?.defaultMaxMarks ?? 100;
        const dynPass = res.effectivePassMarks ?? res.subjectConfig?.passingMarks ?? Math.round(dynMax * 0.4);
        setMaxMarks(dynMax);
        setPassMarks(dynPass);
        if (res.gradeBands?.length) {
          setCtx((prev) => (prev ? { ...prev, gradeBands: res.gradeBands! } : prev));
        }
        setRows(res.rows);
      } else {
        setRows([]);
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to load marks sheet');
      setRows([]);
    } finally {
      setSheetLoading(false);
    }
  }, [ctx, mode, selectedAssessmentId, selectedExamId, subjectId, batchId, emailHint, onToast]);

  useEffect(() => {
    if (view !== 'entry') return;
    const id = window.setTimeout(() => {
      void loadSheet();
    }, 0);
    return () => window.clearTimeout(id);
  }, [view, loadSheet]);

  const loadGradebook = useCallback(async () => {
    if (!subjectId || !batchId) {
      setGradebook(null);
      return;
    }
    setGradebookLoading(true);
    setGradebookError(null);
    try {
      const gb = await apiRequest<GradebookData>(`/assessments/gradebook?subjectId=${subjectId}&batchId=${batchId}`, { emailHint });
      setGradebook(gb);
    } catch (err) {
      setGradebook(null);
      setGradebookError(err instanceof Error ? err.message : 'Failed to load consolidated gradebook');
    } finally {
      setGradebookLoading(false);
    }
  }, [subjectId, batchId, emailHint]);

  useEffect(() => {
    if (view !== 'gradebook') return;
    const id = window.setTimeout(() => {
      void loadGradebook();
    }, 0);
    return () => window.clearTimeout(id);
  }, [view, loadGradebook]);

  const isLocked = rows.length > 0 && rows.every((r) => r.status === 'SUBMITTED' || r.status === 'HOD_VERIFIED' || r.status === 'APPROVED' || r.status === 'PUBLISHED');

  const saveDraftNow = useCallback(
    async (currentRows: MarkRow[], silent = false): Promise<boolean> => {
      if (isLocked || currentRows.length === 0) return true;
      if (silent) setAutoSaveStatus('saving');
      try {
        if (mode === 'ASSESSMENT' && selectedAssessmentId) {
          await apiRequest(`/assessments/${selectedAssessmentId}/marks`, {
            method: 'PUT',
            emailHint,
            body: JSON.stringify({
              rows: currentRows.map((r) => ({
                studentId: r.studentId,
                marksObtained: r.isAbsent || r.isMalpractice || r.isWithheld ? 0 : r.marksObtained,
                isAbsent: r.isAbsent,
                isMalpractice: r.isMalpractice,
                isWithheld: r.isWithheld,
                remarks: r.remarks,
              })),
            }),
          });
        } else if (mode === 'EXAM' && selectedExamId && subjectId) {
          await apiRequest(`/examinations/${selectedExamId}/faculty-marks`, {
            method: 'PUT',
            emailHint,
            body: JSON.stringify({
              subjectId,
              batchId,
              rows: currentRows.map((r) => ({
                studentId: r.studentId,
                marksObtained: r.isAbsent || r.isMalpractice || r.isWithheld ? 0 : (r.marksObtained ?? 0),
                isAbsent: r.isAbsent,
                isMalpractice: r.isMalpractice,
                isWithheld: r.isWithheld,
                remarks: r.remarks,
              })),
            }),
          });
        }
        dirtyRef.current = false;
        setActionError(null);
        setAutoSaveStatus('saved');
        if (!silent) onToast('Draft marks saved.');
        return true;
      } catch (err) {
        setAutoSaveStatus('idle');
        const msg = err instanceof Error ? err.message : 'Save failed';
        setActionError(msg);
        if (!silent) onToast(msg);
        return false;
      }
    },
    [isLocked, mode, selectedAssessmentId, selectedExamId, subjectId, batchId, emailHint, onToast]
  );

  // Debounced auto-save draft
  useEffect(() => {
    if (!dirtyRef.current || isLocked) return;
    const timer = window.setTimeout(() => {
      void saveDraftNow(rows, true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [rows, isLocked, saveDraftNow]);

  const updateRow = (idx: number, patch: Partial<MarkRow>) => {
    dirtyRef.current = true;
    setAutoSaveStatus('idle');
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const next = { ...r, ...patch };
        if (next.marksObtained !== null && next.marksObtained < 0) next.marksObtained = 0;
        if (next.marksObtained !== null && next.marksObtained > maxMarks) {
          onToast(`Marks cannot exceed max marks (${maxMarks}).`);
          next.marksObtained = maxMarks;
        }
        const flag = next.isAbsent ? 'AB' : next.isMalpractice ? 'MP' : next.isWithheld ? 'WH' : null;
        if (flag) {
          next.grade = flag;
          next.passed = false;
        } else {
          const g = computeClientGrade(next.marksObtained, maxMarks, passMarks, ctx?.gradeBands ?? []);
          next.grade = g.grade;
          next.passed = g.passed;
        }
        return next;
      })
    );
  };

  const handleSubmitFinal = async () => {
    setConfirmSubmitOpen(false);
    const missing = rows.filter((r) => r.marksObtained === null && !r.isAbsent && !r.isMalpractice && !r.isWithheld);
    if (missing.length > 0) {
      onToast(`Enter marks or mark AB/MP/WH for all students (${missing[0].rollNumber} missing).`);
      return;
    }
    try {
      const savedOk = await saveDraftNow(rows, false);
      if (!savedOk) return;
      if (mode === 'ASSESSMENT' && selectedAssessmentId) {
        await apiRequest(`/assessments/${selectedAssessmentId}/marks/submit`, { method: 'POST', emailHint });
      } else if (mode === 'EXAM' && selectedExamId) {
        await apiRequest(`/examinations/${selectedExamId}/faculty-marks/submit`, {
          method: 'POST',
          emailHint,
          body: JSON.stringify({ subjectId }),
        });
      }
      setActionError(null);
      onToast('Marks submitted & locked! Sent to Examiner & Department Head review queue.');
      void loadSheet();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Submission failed';
      setActionError(msg);
      onToast(msg);
    }
  };

  const handlePreviewCsv = async (commit: boolean) => {
    if (!selectedAssessmentId) return;
    const parsedRows = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .filter((l) => !l.toLowerCase().startsWith('roll'))
      .map((line) => {
        const [rollNumber, valOrFlag, remarks] = line.split(',').map((x) => x.trim());
        const upper = (valOrFlag || '').toUpperCase();
        const isFlag = ['AB', 'ABSENT', 'MP', 'MALPRACTICE', 'WH', 'WITHHELD'].includes(upper);
        return {
          rollNumber: rollNumber || '',
          marksObtained: isFlag ? undefined : Number(valOrFlag),
          flag: isFlag ? upper : undefined,
          remarks: remarks || '',
        };
      });
    try {
      const res = await apiRequest<typeof importPreview>(`/assessments/${selectedAssessmentId}/marks/import`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({ rows: parsedRows, commit }),
      });
      setImportPreview(res);
      if (commit) {
        onToast(`Imported ${res?.validCount ?? 0} marks rows.`);
        setImportOpen(false);
        void loadSheet();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Import failed');
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrRow || !corrReason.trim()) return;
    const reqNum = Number(corrMarks);
    if (Number.isNaN(reqNum) || reqNum < 0 || reqNum > maxMarks) {
      const msg = `Requested marks must be between 0 and ${maxMarks}.`;
      setActionError(msg);
      onToast(msg);
      return;
    }
    const requestedFlag = corrRow.isAbsent
      ? 'ABSENT'
      : corrRow.isMalpractice
      ? 'MALPRACTICE'
      : corrRow.isWithheld
      ? 'WITHHELD'
      : 'PRESENT';
    try {
      setActionError(null);
      if (mode === 'ASSESSMENT' && selectedAssessmentId) {
        await apiRequest(`/assessments/${selectedAssessmentId}/marks/correction-request`, {
          method: 'POST',
          emailHint,
          body: JSON.stringify({
            studentId: corrRow.studentId,
            requestedMarks: reqNum,
            requestedFlag,
            reason: corrReason.trim(),
          }),
        });
      } else if (mode === 'EXAM' && selectedExamId && subjectId) {
        await apiRequest(`/examinations/${selectedExamId}/marks/correction-request`, {
          method: 'POST',
          emailHint,
          body: JSON.stringify({
            subjectId,
            studentId: corrRow.studentId,
            requestedMarks: reqNum,
            requestedFlag,
            reason: corrReason.trim(),
          }),
        });
      } else {
        return;
      }
      onToast('Correction request submitted to Admin/Examination Cell for approval.');
      setCorrRow(null);
      setCorrReason('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to request correction';
      setActionError(msg);
      onToast(msg);
    }
  };

  const uniqueSubjects = Array.from(new Map((ctx?.allocations ?? []).map((a) => [a.subjectId, a.subject])).values());
  const batchesForSubject = Array.from(
    new Map(
      (ctx?.allocations ?? [])
        .filter((a) => !subjectId || a.subjectId === subjectId)
        .map((a) => [a.batchId, a.batch]),
    ).values(),
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Marks Entry & Gradebook"
        description="Spreadsheet marks entry with keyboard navigation, auto-save draft, CSV bulk import, and consolidated gradebook analytics."
      />

      <SubTabs
        active={view}
        onChange={(id) => setView(id as typeof view)}
        tabs={[
          { id: 'entry', label: 'Marks Entry Sheet' },
          { id: 'gradebook', label: 'Consolidated Gradebook' },
        ]}
      />

      {loading ? (
        <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading marks context...</div>
      ) : error ? (
        <div className="rounded-xl bg-rose-50 p-4 text-xs text-rose-700 border border-rose-200">{error}</div>
      ) : (
        <>
          {actionError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {actionError}
            </div>
          )}
          {/* Scope Selector */}
          <Card title="Select Subject, Batch & Assessment / Exam Session" topAccent="blue">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Subject</label>
                <Select
                  value={subjectId}
                  onChange={(e) => {
                    const nextSubject = e.target.value;
                    const allocs = ctx?.allocations ?? [];
                    const nextBatch = allocs.some((a) => a.subjectId === nextSubject && a.batchId === batchId)
                      ? batchId
                      : (allocs.find((a) => a.subjectId === nextSubject)?.batchId ?? '');
                    setSubjectId(nextSubject);
                    setBatchId(nextBatch);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {uniqueSubjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Batch</label>
                <Select value={batchId} onChange={(e) => setBatchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {batchesForSubject.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </div>
              {view === 'entry' && (
                <>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Source Mode</label>
                    <Select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                      <option value="ASSESSMENT">Internal Assessment</option>
                      <option value="EXAM" disabled={scopedExams.length === 0}>
                        External Exam Session {scopedExams.length === 0 ? '(Not Authorized)' : '(Authorized)'}
                      </option>
                    </Select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">
                      {mode === 'ASSESSMENT' ? 'Assessment' : 'Authorized Exam Session'}
                    </label>
                    {mode === 'ASSESSMENT' ? (
                      <Select value={selectedAssessmentId} onChange={(e) => setSelectedAssessmentId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                        {scopedAssessments.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.status})</option>)}
                      </Select>
                    ) : (
                      <Select value={selectedExamId} onChange={(e) => setSelectedExamId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                        {scopedExams.map((e) => <option key={e.examId} value={e.examId}>{e.exam.name}</option>)}
                      </Select>
                    )}
                  </div>
                </>
              )}
            </div>
          </Card>

          {view === 'entry' && (
            <Card
              title={`Spreadsheet Marks Grid (${rows.length} Students · Max ${maxMarks})`}
              subtitle="Use Tab / Enter / Arrow keys to move between rows. Drafts auto-save automatically."
              topAccent="cyan"
              action={
                <div className="flex flex-wrap items-center gap-2">
                  {autoSaveStatus === 'saving' && <span className="text-[11px] font-mono text-amber-600">Saving draft...</span>}
                  {autoSaveStatus === 'saved' && <span className="text-[11px] font-mono text-emerald-600">Draft saved</span>}
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        `marks-template-${subjectId}.csv`,
                        ['RollNumber', 'MarksOrFlag(AB/MP/WH)', 'Remarks'],
                        rows.map((r) => [r.rollNumber, r.marksObtained ?? '', r.remarks])
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Export Template
                  </button>
                  {mode === 'ASSESSMENT' && !isLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        setCsvText(rows.map((r) => `${r.rollNumber},${r.marksObtained ?? 0},`).join('\n'));
                        setImportPreview(null);
                        setImportOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Upload className="h-3.5 w-3.5" /> Bulk CSV Import
                    </button>
                  )}
                  {!isLocked && (
                    <>
                      <button
                        type="button"
                        onClick={() => void saveDraftNow(rows, false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <Save className="h-3.5 w-3.5" /> Save Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmSubmitOpen(true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#14233C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0061F2]"
                      >
                        <Send className="h-3.5 w-3.5" /> Submit to Examiner
                      </button>
                    </>
                  )}
                  {isLocked && (
                    <Badge tone="green">
                      <Lock className="inline h-3 w-3 mr-1" /> Submitted & Locked ({rows[0]?.status})
                    </Badge>
                  )}
                </div>
              }
            >
              {sheetLoading ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading marks grid...</div>
              ) : rows.length === 0 ? (
                <EmptyState title="No students or assessment selected" description="Create an assessment first or choose a valid subject/batch." />
              ) : (
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Roll No.</th>
                      <th className="px-3 py-2.5">Student Name</th>
                      <th className="px-3 py-2.5 w-32">Marks (/{maxMarks})</th>
                      <th className="px-3 py-2.5 text-center">Flags (AB / MP / WH)</th>
                      <th className="px-3 py-2.5 text-center">% / Grade</th>
                      <th className="px-3 py-2.5">Remarks</th>
                      {isLocked && <th className="px-3 py-2.5 text-right">Correction</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {rows.map((r, idx) => {
                      const flagged = r.isAbsent || r.isMalpractice || r.isWithheld;
                      const pct = !flagged && r.marksObtained !== null ? Math.round((r.marksObtained / maxMarks) * 1000) / 10 : 0;
                      return (
                        <tr key={r.studentId}>
                          <td className="px-3 py-2 font-mono font-semibold text-slate-800">{r.rollNumber}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">{r.name}</td>
                          <td className="px-3 py-2">
                            <input
                              ref={(el) => {
                                inputRefs.current[idx] = el;
                              }}
                              type="number"
                              min={0}
                              max={maxMarks}
                              disabled={isLocked || flagged}
                              value={flagged ? '0' : (r.marksObtained ?? '')}
                              onChange={(e) => {
                                const val = e.target.value === '' ? null : Number(e.target.value);
                                updateRow(idx, { marksObtained: val });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  inputRefs.current[idx + 1]?.focus();
                                } else if (e.key === 'ArrowUp') {
                                  e.preventDefault();
                                  inputRefs.current[idx - 1]?.focus();
                                }
                              }}
                              className="w-24 rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs disabled:bg-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              {(['AB', 'MP', 'WH'] as const).map((code) => {
                                const active =
                                  (code === 'AB' && r.isAbsent) ||
                                  (code === 'MP' && r.isMalpractice) ||
                                  (code === 'WH' && r.isWithheld);
                                return (
                                  <button
                                    key={code}
                                    type="button"
                                    disabled={isLocked}
                                    onClick={() =>
                                      updateRow(idx, {
                                        isAbsent: code === 'AB' ? !r.isAbsent : false,
                                        isMalpractice: code === 'MP' ? !r.isMalpractice : false,
                                        isWithheld: code === 'WH' ? !r.isWithheld : false,
                                      })
                                    }
                                    className={`rounded px-2 py-1 text-[10px] font-bold border ${
                                      active
                                        ? 'bg-[#F64E60] text-white border-[#F64E60]'
                                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                                    } disabled:opacity-50`}
                                  >
                                    {code}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-center">
                            <span className="font-mono font-semibold mr-1.5">{flagged ? '0%' : `${pct}%`}</span>
                            <Badge tone={r.passed ? 'green' : 'red'}>{r.grade || '—'} · {r.passed ? 'Pass' : 'Fail'}</Badge>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              disabled={isLocked}
                              value={r.remarks}
                              onChange={(e) => updateRow(idx, { remarks: e.target.value })}
                              placeholder="Optional note"
                              className="w-full min-w-[120px] rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                            />
                          </td>
                          {isLocked && (
                            <td className="px-3 py-2 text-right">
                              {(mode === 'ASSESSMENT' || mode === 'EXAM') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCorrRow(r);
                                    setCorrMarks(String(r.marksObtained ?? 0));
                                    setCorrReason('');
                                  }}
                                  className="rounded bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                                >
                                  Request Correction
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>
              )}
            </Card>
          )}

          {view === 'gradebook' && (
            gradebookLoading ? (
              <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">
                Loading consolidated gradebook...
              </div>
            ) : gradebookError ? (
              <div className="rounded-xl bg-rose-50 p-4 text-xs text-rose-700 border border-rose-200">
                {gradebookError}
              </div>
            ) : !gradebook ? (
              <EmptyState title="No gradebook available" description="Select a valid subject and batch with assessments to view the consolidated gradebook." />
            ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <StatCard tag="Class Avg" label="Weighted Average" value={`${gradebook.stats.averagePct}%`} subtext={`${gradebook.stats.studentCount} enrolled students`} accent="blue" icon={<FileSpreadsheet className="h-5 w-5" />} />
                <StatCard tag="Peak" label="Highest Score" value={`${gradebook.stats.highestPct}%`} subtext="Top weighted percentage" accent="green" icon={<FileSpreadsheet className="h-5 w-5" />} />
                <StatCard tag="Floor" label="Lowest Score" value={`${gradebook.stats.lowestPct}%`} subtext="Needs attention" accent="coral" icon={<FileSpreadsheet className="h-5 w-5" />} />
                <StatCard tag="Outcome" label="Pass Percentage" value={`${gradebook.stats.passRatePct}%`} subtext="Calculated via Admin grading scheme" accent="cyan" icon={<FileSpreadsheet className="h-5 w-5" />} />
              </div>

              <Card title="Consolidated Subject Gradebook" topAccent="blue">
                {gradebook.rows.length === 0 ? (
                  <EmptyState title="No gradebook records" description="Configure assessments and enter marks first." />
                ) : (
                  <TableWrap>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">Roll No</th>
                        <th className="px-3 py-2.5">Student</th>
                        {gradebook.assessments.map((a) => (
                          <th key={a.id} className="px-3 py-2.5 text-right">{a.title} ({a.weightagePct}%)</th>
                        ))}
                        <th className="px-3 py-2.5 text-right">Weighted %</th>
                        <th className="px-3 py-2.5 text-center">Grade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {gradebook.rows.map((r) => (
                        <tr key={r.studentId}>
                          <td className="px-3 py-2 font-mono font-semibold">{r.rollNumber}</td>
                          <td className="px-3 py-2 font-medium">{r.name}</td>
                          {r.breakdown.map((b) => (
                            <td key={b.assessmentId} className="px-3 py-2 text-right font-mono">
                              {b.flag ? <Badge tone="red">{b.flag}</Badge> : (b.marksObtained ?? '—')}
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right font-mono font-bold">{r.percentage}%</td>
                          <td className="px-3 py-2 text-center"><Badge tone={r.passed ? 'green' : 'red'}>{r.grade}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
              </Card>
            </div>
            )
          )}
        </>
      )}

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Bulk CSV Marks Import & Validation Preview" maxWidth="max-w-xl">
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">Format: <code className="font-mono bg-slate-100 px-1">RollNumber,MarksOrFlag(AB/MP/WH),Remarks</code></p>
          <textarea rows={5} value={csvText} onChange={(e) => setCsvText(e.target.value)} className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs" />
          <div className="flex gap-2">
            <button type="button" onClick={() => void handlePreviewCsv(false)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold hover:bg-slate-50">
              Validate Preview
            </button>
            {importPreview && importPreview.validCount > 0 && (
              <button type="button" onClick={() => void handlePreviewCsv(true)} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700">
                Commit {importPreview.validCount} Valid Rows
              </button>
            )}
          </div>
          {importPreview && (
            <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
              {importPreview.preview.map((p) => (
                <div key={p.row} className="flex items-center justify-between px-3 py-1.5">
                  <span className="font-mono">Row {p.row}: {p.rollNumber} ({p.marksObtained ?? 'Flag'})</span>
                  <Badge tone={p.valid ? 'green' : 'red'}>{p.reason}</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <Modal open={!!corrRow} onClose={() => setCorrRow(null)} title="Request Marks Correction (Admin Approval Required)" maxWidth="max-w-md">
        {corrRow && (
          <form onSubmit={handleSubmitCorrection} className="space-y-3 text-xs">
            <p className="text-slate-600">
              Student: <strong>{corrRow.rollNumber} — {corrRow.name}</strong> (Current: <strong>{corrRow.marksObtained ?? 0}/{maxMarks}</strong>)
            </p>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Requested Marks</label>
              <input type="number" min={0} max={maxMarks} required value={corrMarks} onChange={(e) => setCorrMarks(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Mandatory Justification Reason</label>
              <textarea rows={3} required value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Explain totaling/re-check discrepancy" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCorrRow(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
              <button type="submit" className="rounded-lg bg-[#14233C] px-4 py-1.5 font-semibold text-white hover:bg-[#0061F2]">Submit Request</button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmSubmitOpen}
        title="Submit & Lock Marks"
        message="Once submitted, marks are locked and sent to the Examiner & Department Head review queue. Subsequent edits require an Admin-approved Correction Request. Continue?"
        confirmLabel="Submit & Lock"
        onConfirm={() => void handleSubmitFinal()}
        onCancel={() => setConfirmSubmitOpen(false)}
      />
    </div>
  );
}
