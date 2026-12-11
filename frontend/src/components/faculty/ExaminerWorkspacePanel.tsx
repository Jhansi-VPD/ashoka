'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileText,
  FlaskConical,
  RefreshCw,
  Save,
  Send,
  Upload,
  Wallet,
} from 'lucide-react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, Select, StatCard, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  ExaminerWorkspaceApi,
  PracticalEvaluationsApi,
  getExaminerWorkspaceApi,
  listPracticalEvaluationsApi,
  submitPracticalEvaluationApi,
  transitionQuestionPaperApi,
  upsertMyAvailabilityApi,
  upsertPracticalEvaluationApi,
  uploadQuestionPaperVersionApi,
} from '@/lib/apiClient';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamRef { id: string; name: string; examinationCode?: string | null; status?: string; roles?: string[] }
interface SubjectRef { id: string; code: string; name: string; roles?: string[] }
interface BatchRow {
  id: string; role?: string; scriptCount?: number; totalScripts?: number;
  evaluatedCount?: number; pendingCount?: number; deadline?: string; status?: string;
  exam?: ExamRef | null; subject?: SubjectRef | null;
}
interface PracticalRow {
  id: string; examId: string; date?: string; shift?: string; status?: string;
  submissionDeadline?: string | null; asExternalExaminer?: boolean;
  subject?: SubjectRef | null; room?: { roomNumber?: string } | null;
}
interface PaperVersionRow { id: string; versionNumber?: number; status?: string; blueprint?: Array<{ questionNo: string; marks: number }> | null }
interface PaperRow {
  id: string; examId: string; status?: string; subject?: SubjectRef | null;
  versions?: PaperVersionRow[];
}
interface ClaimRow { id: string; claimReference?: string; dutyType?: string; status?: string; amountPaise?: number }

type MarkDraft = { attendanceStatus: string; practicalMaxMarks: string; practicalMarks: string; vivaMaxMarks: string; vivaMarks: string };
const emptyDraft: MarkDraft = { attendanceStatus: 'PRESENT', practicalMaxMarks: '', practicalMarks: '', vivaMaxMarks: '', vivaMarks: '' };

function inr(paise?: number): string {
  if (paise === undefined || paise === null) return '—';
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function statusTone(status?: string): BadgeTone {
  switch ((status ?? '').toUpperCase()) {
    case 'COMPLETED': case 'APPROVED': case 'VERIFIED': case 'RECEIVED': return 'green';
    case 'OVERDUE': case 'REJECTED': case 'FLAGGED': case 'RETURNED': return 'red';
    case 'ASSIGNED': case 'SCHEDULED': case 'SUBMITTED': case 'DRAFT': return 'blue';
    case 'IN_PROGRESS': case 'UNDER_REVIEW': case 'REVISION_REQUIRED': return 'amber';
    default: return 'slate';
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      resolve(typeof result === 'string' ? result.split(',').slice(1).join(',') : '');
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file'));
    reader.readAsDataURL(file);
  });
}

export function ExaminerWorkspacePanel({
  onToast,
  onNavigate,
}: {
  onToast: (msg: string) => void;
  onNavigate?: (tab: string) => void;
}) {
  const { currentUser } = useCms();
  const rawRole = (currentUser as { role?: string } | null)?.role ?? '';
  const isStaff = rawRole === 'exam' || rawRole === 'admin';

  const [workspace, setWorkspace] = useState<ExaminerWorkspaceApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFacultyId, setSelectedFacultyId] = useState('');

  const load = useCallback(async (facultyId?: string) => {
    setLoading(true);
    try {
      const data = await getExaminerWorkspaceApi(facultyId || undefined);
      setWorkspace(data);
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load examiner workspace';
      setError(msg);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void load(selectedFacultyId || undefined); }, 0);
    return () => window.clearTimeout(id);
  }, [load, selectedFacultyId]);

  // ---- Practical / viva marks entry ----
  const [selectedSessionKey, setSelectedSessionKey] = useState('');
  const [evaluations, setEvaluations] = useState<PracticalEvaluationsApi | null>(null);
  const [drafts, setDrafts] = useState<Record<string, MarkDraft>>({});
  const [marksBusy, setMarksBusy] = useState('');
  const marksLoadedFor = useRef('');

  const loadEvaluations = useCallback(async (examId: string, sessionId: string) => {
    try {
      const data = await listPracticalEvaluationsApi(examId, sessionId);
      setEvaluations(data);
      const next: Record<string, MarkDraft> = {};
      for (const student of data.roster) {
        const rec = data.records.find((r) => r.studentId === student.id);
        next[student.id] = rec ? {
          attendanceStatus: rec.attendanceStatus ?? 'PRESENT',
          practicalMaxMarks: rec.practicalMaxMarks != null ? String(rec.practicalMaxMarks) : '',
          practicalMarks: rec.practicalMarks != null ? String(rec.practicalMarks) : '',
          vivaMaxMarks: rec.vivaMaxMarks != null ? String(rec.vivaMaxMarks) : '',
          vivaMarks: rec.vivaMarks != null ? String(rec.vivaMarks) : '',
        } : { ...emptyDraft };
      }
      setDrafts(next);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load practical evaluations');
    }
  }, [onToast]);

  useEffect(() => {
    if (!selectedSessionKey) return;
    const [examId, sessionId] = selectedSessionKey.split('|');
    if (!examId || !sessionId) return;
    const key = `${examId}|${sessionId}`;
    if (marksLoadedFor.current === key) return;
    marksLoadedFor.current = key;
    const id = window.setTimeout(() => { void loadEvaluations(examId, sessionId); }, 0);
    return () => window.clearTimeout(id);
  }, [selectedSessionKey, loadEvaluations]);

  const practicalSessions = (workspace?.practicalSessions ?? []) as unknown as PracticalRow[];

  const saveMark = async (examId: string, sessionId: string, studentId: string) => {
    const draft = drafts[studentId];
    if (!draft) return;
    setMarksBusy(studentId);
    try {
      const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
      await upsertPracticalEvaluationApi(examId, sessionId, studentId, {
        attendanceStatus: draft.attendanceStatus,
        practicalMaxMarks: num(draft.practicalMaxMarks),
        practicalMarks: num(draft.practicalMarks),
        vivaMaxMarks: num(draft.vivaMaxMarks),
        vivaMarks: num(draft.vivaMarks),
      });
      onToast('Practical/viva record saved as draft.');
      await loadEvaluations(examId, sessionId);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save marks');
    } finally {
      setMarksBusy('');
    }
  };

  const submitMark = async (examId: string, sessionId: string, studentId: string) => {
    setMarksBusy(studentId);
    try {
      await submitPracticalEvaluationApi(examId, sessionId, studentId);
      onToast('Practical/viva record submitted for verification.');
      await loadEvaluations(examId, sessionId);
      void load(selectedFacultyId || undefined);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit marks');
    } finally {
      setMarksBusy('');
    }
  };

  // ---- Question paper setter actions (own papers) ----
  const [paperBusy, setPaperBusy] = useState('');
  const [blueprintText, setBlueprintText] = useState<Record<string, string>>({});

  const uploadPaper = async (paper: PaperRow, file: File) => {
    setPaperBusy(paper.id);
    try {
      let blueprint: Array<{ questionNo: string; marks: number; coCode?: string; bloomLevel?: string }> | undefined;
      const raw = (blueprintText[paper.id] ?? '').trim();
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) throw new Error('Blueprint must be a JSON array of {questionNo, marks, coCode?, bloomLevel?} items');
        blueprint = parsed as typeof blueprint;
      }
      const contentBase64 = await fileToBase64(file);
      await uploadQuestionPaperVersionApi(paper.examId, paper.id, {
        fileName: file.name,
        contentBase64,
        mimeType: file.type || undefined,
        blueprint,
      });
      onToast('Question paper version uploaded.');
      void load(selectedFacultyId || undefined);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to upload question paper');
    } finally {
      setPaperBusy('');
    }
  };

  const submitPaper = async (paper: PaperRow) => {
    setPaperBusy(paper.id);
    try {
      await transitionQuestionPaperApi(paper.examId, paper.id, { toStatus: 'SUBMITTED' });
      onToast('Question paper submitted for moderation.');
      void load(selectedFacultyId || undefined);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit question paper');
    } finally {
      setPaperBusy('');
    }
  };

  // ---- Availability declaration ----
  const [availForm, setAvailForm] = useState({ examId: '', date: '', shift: 'Morning', available: true, notes: '' });
  const [availBusy, setAvailBusy] = useState(false);

  const saveAvailability = async () => {
    if (!availForm.examId || !availForm.date) {
      onToast('Select an examination and date for your availability declaration.');
      return;
    }
    setAvailBusy(true);
    try {
      await upsertMyAvailabilityApi({
        examId: availForm.examId, date: availForm.date, shift: availForm.shift,
        available: availForm.available, notes: availForm.notes.trim() || undefined,
      });
      onToast('Availability saved.');
      void load(selectedFacultyId || undefined);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save availability');
    } finally {
      setAvailBusy(false);
    }
  };

  if (loading && !workspace) {
    return <Card><p className="py-8 text-center text-sm text-slate-500">Loading examiner workspace…</p></Card>;
  }
  if (error && !workspace) {
    return <EmptyState title="Examiner workspace unavailable" description={error} />;
  }
  if (!workspace) return null;

  // Staff all-examiners workload overview
  if (workspace.mode === 'ALL_EXAMINERS') {
    return (
      <div className="space-y-4">
        <Card>
          <SectionHeader
            title="Examiner Workload Overview"
            description="Aggregated from evaluation batches, invigilation duties, practical sessions, question papers and remuneration claims."
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Examiners with assignments" value={workspace.totals?.examinersWithAssignments ?? 0} icon={<ClipboardList className="h-4 w-4" />} />
            <StatCard label="Pending scripts" value={workspace.totals?.pendingScripts ?? 0} icon={<FileText className="h-4 w-4" />} />
            <StatCard label="Overdue batches" value={workspace.totals?.overdueBatches ?? 0} icon={<AlertTriangle className="h-4 w-4" />} accent="rose" />
            <StatCard label="Upcoming duties" value={workspace.totals?.upcomingDuties ?? 0} icon={<CalendarClock className="h-4 w-4" />} />
          </div>
          <TableWrap>
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="px-3 py-2">Examiner</th><th className="px-3 py-2">Pending scripts</th>
                <th className="px-3 py-2">Overdue</th><th className="px-3 py-2">Upcoming duties</th>
                <th className="px-3 py-2">Practical sessions</th><th className="px-3 py-2">Question papers</th><th className="px-3 py-2" />
              </tr></thead>
              <tbody>
                {(workspace.examiners ?? []).map((row) => (
                  <tr key={row.faculty.id} className="border-b border-slate-100">
                    <td className="px-3 py-2">
                      <span className="font-medium text-slate-800">{row.faculty.name}</span>{' '}
                      <span className="text-slate-500">({row.faculty.facultyCode})</span>{' '}
                      {row.faculty.isExternalExaminer ? <Badge tone="purple">External</Badge> : null}
                    </td>
                    <td className="px-3 py-2">{row.pendingScripts}</td>
                    <td className="px-3 py-2">{row.overdueBatches > 0 ? <Badge tone="red">{row.overdueBatches}</Badge> : 0}</td>
                    <td className="px-3 py-2">{row.upcomingDuties}</td>
                    <td className="px-3 py-2">{row.practicalSessions}</td>
                    <td className="px-3 py-2">{row.questionPapers}</td>
                    <td className="px-3 py-2">
                      <button type="button" className="rounded-lg bg-slate-800 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-700"
                        onClick={() => setSelectedFacultyId(row.faculty.id)}>
                        View workspace
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {(workspace.examiners ?? []).length === 0 ? (
            <EmptyState title="No examiners found" description="No active faculty records exist yet." />
          ) : null}
        </Card>
      </div>
    );
  }

  const kpis = workspace.kpis ?? {};
  const batches = (workspace.evaluationBatches ?? []) as unknown as BatchRow[];
  const papers = (workspace.questionPapers ?? []) as unknown as PaperRow[];
  const claims = (workspace.remunerationClaims ?? []) as unknown as ClaimRow[];
  const workload = (workspace.workload ?? {}) as Record<string, unknown>;
  const scriptsAssigned = Number(workload.scriptsAssigned ?? 0);
  const scriptsEvaluated = Number(workload.scriptsEvaluated ?? 0);
  const scriptsProgress = scriptsAssigned > 0 ? Math.round((scriptsEvaluated / scriptsAssigned) * 100) : 0;

  const quickNav = (kind: string) => {
    if (!onNavigate) return null;
    const map: Record<string, string> = {
      EVALUATION: 'marks',
      REVALUATION: 'marks',
      INVIGILATION_RESPONSE: 'duties',
      PRACTICAL_MARKS: 'marks',
    };
    const tab = map[kind];
    if (!tab) return null;
    return (
      <button type="button" className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold hover:bg-slate-50"
        onClick={() => onNavigate(tab)}>
        Open
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionHeader
            title={`Examiner Workspace — ${workspace.faculty?.name ?? ''}`}
            description={[
              workspace.faculty?.facultyCode ? `Code ${workspace.faculty.facultyCode}` : '',
              workspace.faculty?.isExternalExaminer ? `External examiner${workspace.faculty.externalInstitution ? ` (${workspace.faculty.externalInstitution})` : ''}` : 'Internal examiner',
            ].filter(Boolean).join(' · ')}
          />
          <div className="flex gap-2">
            {isStaff && selectedFacultyId ? (
              <button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                onClick={() => setSelectedFacultyId('')}>
                All examiners
              </button>
            ) : null}
            <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
              onClick={() => void load(selectedFacultyId || undefined)}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <StatCard label="Pending scripts" tag="Scripts" value={kpis.pendingScripts ?? 0} subtext={kpis.overdueBatches ? `${kpis.overdueBatches} overdue batch(es)` : 'No overdue batches'} icon={<FileText className="h-4 w-4" />} accent={kpis.overdueBatches ? 'rose' : 'blue'} />
          <StatCard label="Duty responses" tag="Invigilation" value={kpis.awaitingDutyResponse ?? 0} subtext={`${kpis.upcomingDuties ?? 0} upcoming`} icon={<CalendarClock className="h-4 w-4" />} />
          <StatCard label="Question papers" tag="Setter" value={kpis.pendingQuestionPapers ?? 0} subtext="Awaiting setting/submission" icon={<ClipboardList className="h-4 w-4" />} />
          <StatCard label="Practical sessions" tag="Practical" value={kpis.upcomingPracticalSessions ?? 0} subtext={`${kpis.pendingPracticalMarkDrafts ?? 0} mark draft(s)`} icon={<FlaskConical className="h-4 w-4" />} />
          <StatCard label="Lab reviews" tag="Lab records" value={kpis.labRecordsAwaitingReview ?? 0} subtext="In allocated subjects" icon={<CheckCircle2 className="h-4 w-4" />} />
          <StatCard label="Remuneration" tag="Claims" value={kpis.remunerationClaimsPending ?? 0} subtext="Pending verification/approval" icon={<Wallet className="h-4 w-4" />} />
        </div>

        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-600">
            <span className="font-semibold">Evaluation progress — {scriptsEvaluated}/{scriptsAssigned} scripts evaluated</span>
            <span>{scriptsProgress}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${scriptsProgress}%` }} />
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionHeader title="Assigned Examinations" description="Examinations where you hold an examiner assignment." />
          {(workspace.assignedExaminations ?? []).length === 0 ? (
            <EmptyState title="No assignments yet" description="No examination assignments are recorded for this examiner." />
          ) : (
            <TableWrap>
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="px-3 py-2">Examination</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Your roles</th>
                </tr></thead>
                <tbody>
                  {(workspace.assignedExaminations ?? []).map((exam) => (
                    <tr key={exam.id} className="border-b border-slate-100">
                      <td className="px-3 py-2"><span className="font-medium">{exam.name}</span>{exam.examinationCode ? <span className="text-slate-500"> ({exam.examinationCode})</span> : null}</td>
                      <td className="px-3 py-2">{exam.status ? <Badge tone="slate">{exam.status.replace(/_/g, ' ')}</Badge> : '—'}</td>
                      <td className="px-3 py-2">{(exam.roles ?? []).map((r) => <Badge key={r} tone="indigo">{r.replace(/_/g, ' ')}</Badge>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <div className="mt-4 flex flex-wrap gap-1.5">
            {(workspace.assignedSubjects ?? []).map((s) => (
              <Badge key={s.id} tone="cyan">{s.code} — {s.name}</Badge>
            ))}
          </div>
        </Card>

        <Card>
          <SectionHeader title="Pending Tasks & Deadlines" description="Derived live from your assignments; overdue items are highlighted." />
          {(workspace.pendingTasks ?? []).length === 0 ? (
            <EmptyState title="Nothing pending" description="No pending examiner tasks were found." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {(workspace.pendingTasks ?? []).map((task, idx) => (
                <li key={`${task.kind}-${task.refId ?? idx}`} className="flex items-start justify-between gap-3 py-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge tone={task.overdue ? 'red' : 'blue'}>{task.kind.replace(/_/g, ' ')}</Badge>
                      <span className="text-sm font-medium text-slate-800">{task.title}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {task.detail}{task.deadline ? ` · Due ${task.deadline}` : ''}
                      {task.overdue ? ' · OVERDUE' : ''}
                    </p>
                  </div>
                  {quickNav(task.kind)}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 border-t border-slate-100 pt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Upcoming schedule</p>
            {(workspace.upcomingSchedule ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">No upcoming duties or practical sessions.</p>
            ) : (
              <ul className="space-y-1 text-sm text-slate-700">
                {(workspace.upcomingSchedule ?? []).slice(0, 8).map((item, idx) => (
                  <li key={`${item.refId ?? idx}`} className="flex items-center gap-2">
                    <Badge tone={item.kind === 'PRACTICAL' ? 'purple' : 'blue'}>{item.date} {item.shift}</Badge>
                    <span>{item.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionHeader title="Evaluation Batches" description="Blinded script batches assigned to you." />
          {batches.length === 0 ? (
            <EmptyState title="No evaluation batches" description="No answer-script batches are assigned to this examiner." />
          ) : (
            <TableWrap>
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Progress</th><th className="px-3 py-2">Deadline</th><th className="px-3 py-2">Status</th>
                </tr></thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.id} className="border-b border-slate-100">
                      <td className="px-3 py-2">{b.subject?.code ?? '—'} <span className="text-slate-500">({b.role ?? 'EVALUATOR'})</span></td>
                      <td className="px-3 py-2">{b.evaluatedCount ?? 0}/{b.totalScripts ?? b.scriptCount ?? 0}</td>
                      <td className="px-3 py-2">{b.deadline ?? '—'}</td>
                      <td className="px-3 py-2"><Badge tone={statusTone(b.status)}>{(b.status ?? '').replace(/_/g, ' ')}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>

        <Card>
          <SectionHeader title="Remuneration Claims" description="Claim states only. APPROVED means cleared for payment outside this system — it is not proof of payment." />
          {claims.length === 0 ? (
            <EmptyState title="No claims" description="No remuneration claims are recorded for this examiner." />
          ) : (
            <TableWrap>
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="px-3 py-2">Reference</th><th className="px-3 py-2">Duty</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Status</th>
                </tr></thead>
                <tbody>
                  {claims.map((c) => (
                    <tr key={c.id} className="border-b border-slate-100">
                      <td className="px-3 py-2">{c.claimReference ?? c.id}</td>
                      <td className="px-3 py-2">{(c.dutyType ?? '').replace(/_/g, ' ')}</td>
                      <td className="px-3 py-2">{inr(c.amountPaise)}</td>
                      <td className="px-3 py-2"><Badge tone={statusTone(c.status)}>{(c.status ?? '').replace(/_/g, ' ')}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Card>
      </div>

      <Card>
        <SectionHeader title="Practical & Viva Marks" description="Enter component marks for your assigned practical sessions. Maxima are entered per record; records lock on submission and are verified by the Examination Cell." />
        <label className={labelCls} htmlFor="ws-session">Practical session</label>
        <Select
          id="ws-session"
          value={selectedSessionKey}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
            marksLoadedFor.current = '';
            setEvaluations(null);
            setSelectedSessionKey(e.target.value);
          }}
        >
          <option value="">Select a session…</option>
          {practicalSessions.map((s) => (
            <option key={s.id} value={`${s.examId}|${s.id}`}>
              {s.subject?.code ?? 'Practical'} — {s.date} {s.shift} ({s.status}){s.asExternalExaminer ? ' · External examiner' : ''}
            </option>
          ))}
        </Select>

        {evaluations ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="px-2 py-2">Student</th><th className="px-2 py-2">Attendance</th>
                <th className="px-2 py-2">Practical max</th><th className="px-2 py-2">Practical</th>
                <th className="px-2 py-2">Viva max</th><th className="px-2 py-2">Viva</th>
                <th className="px-2 py-2">Status</th><th className="px-2 py-2">Actions</th>
              </tr></thead>
              <tbody>
                {evaluations.roster.map((student) => {
                  const rec = evaluations.records.find((r) => r.studentId === student.id);
                  const draft = drafts[student.id] ?? emptyDraft;
                  const locked = rec?.status === 'SUBMITTED' || rec?.status === 'VERIFIED';
                  const setField = (field: keyof MarkDraft, value: string) =>
                    setDrafts((prev) => ({ ...prev, [student.id]: { ...(prev[student.id] ?? emptyDraft), [field]: value } }));
                  const [examId, sessionId] = selectedSessionKey.split('|');
                  return (
                    <tr key={student.id} className="border-b border-slate-100 align-top">
                      <td className="px-2 py-2 whitespace-nowrap">{student.rollNumber}<br /><span className="text-slate-500">{student.name}</span></td>
                      <td className="px-2 py-2">
                        <Select value={draft.attendanceStatus} disabled={locked} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setField('attendanceStatus', e.target.value)}>
                          <option value="PRESENT">PRESENT</option>
                          <option value="ABSENT">ABSENT</option>
                        </Select>
                      </td>
                      <td className="px-2 py-2"><input className={inputCls} type="number" min="0" disabled={locked} value={draft.practicalMaxMarks} onChange={(e) => setField('practicalMaxMarks', e.target.value)} /></td>
                      <td className="px-2 py-2"><input className={inputCls} type="number" min="0" disabled={locked || draft.attendanceStatus === 'ABSENT'} value={draft.practicalMarks} onChange={(e) => setField('practicalMarks', e.target.value)} /></td>
                      <td className="px-2 py-2"><input className={inputCls} type="number" min="0" disabled={locked} value={draft.vivaMaxMarks} onChange={(e) => setField('vivaMaxMarks', e.target.value)} /></td>
                      <td className="px-2 py-2"><input className={inputCls} type="number" min="0" disabled={locked || draft.attendanceStatus === 'ABSENT'} value={draft.vivaMarks} onChange={(e) => setField('vivaMarks', e.target.value)} /></td>
                      <td className="px-2 py-2">
                        {rec ? <Badge tone={statusTone(rec.status)}>{rec.status}</Badge> : <Badge tone="slate">NOT ENTERED</Badge>}
                        {rec?.returnRemarks ? <p className="mt-1 max-w-[180px] text-xs text-amber-700">Returned: {rec.returnRemarks}</p> : null}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <button type="button" disabled={locked || marksBusy === student.id} className="mr-1 inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold disabled:opacity-40"
                          onClick={() => void saveMark(examId ?? '', sessionId ?? '', student.id)}>
                          <Save className="h-3 w-3" /> Save
                        </button>
                        <button type="button" disabled={locked || !rec || rec.status !== 'DRAFT' || marksBusy === student.id} className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-xs font-semibold text-white disabled:opacity-40"
                          onClick={() => void submitMark(examId ?? '', sessionId ?? '', student.id)}>
                          <Send className="h-3 w-3" /> Submit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {evaluations.roster.length === 0 ? <EmptyState title="No students in batch" description="This practical session batch has no active students." /> : null}
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-500">Select a session to enter practical/viva marks for its batch students.</p>
        )}
      </Card>

      <Card>
        <SectionHeader title="Question Papers — Your Setting Assignments" description="Upload new versions (initial, revision-required or rejected papers) and submit for moderation. Uploaded files stay in private storage and are never exposed directly." />
        {papers.length === 0 ? (
          <EmptyState title="No setting assignments" description="No question papers are assigned to this examiner as setter." />
        ) : (
          <div className="space-y-3">
            {papers.map((paper) => {
              const latest = paper.versions?.[0];
              const canUpload = !latest || latest.status === 'DRAFT' || latest.status === 'REVISION_REQUIRED' || latest.status === 'REJECTED';
              const blueprintTotal = latest?.blueprint?.reduce((sum, item) => sum + (item.marks ?? 0), 0);
              return (
                <div key={paper.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{paper.subject?.code ?? 'Subject'}</span>
                    <Badge tone={statusTone(paper.status)}>{(paper.status ?? '').replace(/_/g, ' ')}</Badge>
                    {latest ? <span className="text-xs text-slate-500">Latest v{latest.versionNumber} · {latest.status}{blueprintTotal !== undefined ? ` · Blueprint total ${blueprintTotal}` : ''}</span> : <span className="text-xs text-slate-500">No version uploaded yet</span>}
                  </div>
                  {latest?.blueprint && latest.blueprint.length > 0 ? (
                    <p className="mt-1 text-xs text-slate-500">
                      Blueprint: {latest.blueprint.map((i) => `${i.questionNo} (${i.marks})`).join(', ')}
                    </p>
                  ) : null}
                  {canUpload ? (
                    <div className="mt-2 grid gap-2 md:grid-cols-[1fr_1fr_auto]">
                      <div>
                        <label className={labelCls}>Paper file</label>
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.txt,.rtf"
                          className="text-sm"
                          disabled={paperBusy === paper.id}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void uploadPaper(paper, file);
                            e.target.value = '';
                          }}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Blueprint JSON (optional)</label>
                        <input
                          className={inputCls}
                          placeholder='[{"questionNo":"Q1","marks":20,"coCode":"CO1"}]'
                          value={blueprintText[paper.id] ?? ''}
                          onChange={(e) => setBlueprintText((prev) => ({ ...prev, [paper.id]: e.target.value }))}
                        />
                      </div>
                      <div className="flex items-end pb-0.5 text-xs text-slate-400"><Upload className="mr-1 h-3.5 w-3.5" />PDF/DOC/TXT</div>
                    </div>
                  ) : null}
                  {latest?.status === 'DRAFT' ? (
                    <button type="button" disabled={paperBusy === paper.id}
                      className="mt-2 inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                      onClick={() => void submitPaper(paper)}>
                      <Send className="h-3.5 w-3.5" /> Submit for moderation
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionHeader title="Availability & Expertise" description="Declare date-wise availability for examinations and view recorded subject expertise." />
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Examination</label>
              <Select value={availForm.examId} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setAvailForm((f) => ({ ...f, examId: e.target.value }))}>
                <option value="">Select examination…</option>
                {(workspace.assignedExaminations ?? []).map((exam: ExamRef) => (
                  <option key={exam.id} value={exam.id}>{exam.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className={labelCls}>Date</label>
              <input className={inputCls} type="date" value={availForm.date} onChange={(e) => setAvailForm((f) => ({ ...f, date: e.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>Shift</label>
              <Select value={availForm.shift} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setAvailForm((f) => ({ ...f, shift: e.target.value }))}>
                <option>Morning</option>
                <option>Afternoon</option>
                <option>Evening</option>
              </Select>
            </div>
            <div>
              <label className={labelCls}>Available</label>
              <Select value={availForm.available ? 'yes' : 'no'} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setAvailForm((f) => ({ ...f, available: e.target.value === 'yes' }))}>
                <option value="yes">Available</option>
                <option value="no">Not available</option>
              </Select>
            </div>
          </div>
          <button type="button" disabled={availBusy} className="mt-3 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40" onClick={() => void saveAvailability()}>
            Save availability
          </button>
          <div className="mt-3 space-y-1">
            {(workspace.availability ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">No availability declarations yet.</p>
            ) : (workspace.availability ?? []).slice(0, 6).map((row, idx) => {
              const a = row as { date?: string; shift?: string; available?: boolean };
              return (
                <p key={idx} className="text-sm text-slate-700">
                  {a.date} ({a.shift}) — {a.available ? <Badge tone="green">Available</Badge> : <Badge tone="red">Not available</Badge>}
                </p>
              );
            })}
          </div>
          <div className="mt-3 border-t border-slate-100 pt-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Subject expertise</p>
            {(workspace.expertise ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">No expertise mapping recorded. The Examination Cell can record it from your teaching allocations.</p>
            ) : (workspace.expertise ?? []).map((row, idx) => {
              const e = row as { subject?: { code?: string; name?: string }; level?: string | null; areas?: string[]; isPreferred?: boolean };
              return (
                <p key={idx} className="text-sm text-slate-700">
                  <span className="font-medium">{e.subject?.code}</span> {e.subject?.name}
                  {e.level ? ` · ${e.level}` : ''}{e.isPreferred ? ' · Preferred' : ''}
                  {e.areas && e.areas.length > 0 ? ` · ${e.areas.join(', ')}` : ''}
                </p>
              );
            })}
          </div>
        </Card>

        <Card>
          <SectionHeader title="Notifications" description="Assignment and deadline notices addressed to you." />
          {(workspace.notifications ?? []).length === 0 ? (
            <EmptyState title="No notifications" description="No examiner notifications have been addressed to you." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {(workspace.notifications ?? []).map((n) => (
                <li key={n.id} className="py-2">
                  <p className="text-sm font-medium text-slate-800">{n.title}</p>
                  <p className="text-xs text-slate-500">{n.message}</p>
                  <p className="text-[11px] text-slate-400">{new Date(n.createdAt).toLocaleString()}</p>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 border-t border-slate-100 pt-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Revaluation assignments</p>
            {(workspace.revaluations ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">None assigned.</p>
            ) : (workspace.revaluations ?? []).slice(0, 5).map((row, idx) => {
              const r = row as { status?: string; revaluationDeadline?: string | null };
              return <p key={idx} className="text-sm text-slate-700">Status {r.status}{r.revaluationDeadline ? ` · Deadline ${r.revaluationDeadline}` : ''}</p>;
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
