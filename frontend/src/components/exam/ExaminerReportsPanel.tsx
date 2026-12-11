'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileText, RefreshCw } from 'lucide-react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, Select, StatCard, TableWrap } from '@/components/ui/SharedUI';
import {
  ExaminerReportsApi,
  apiRequest,
  getExaminerReportsApi,
  listFacultyAdminApi,
} from '@/lib/apiClient';

const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption { id: string; name: string; status?: string }
interface FacultyOption { id: string; name: string }

function statusTone(status?: string): BadgeTone {
  switch ((status ?? '').toUpperCase()) {
    case 'COMPLETED': case 'APPROVED': case 'VERIFIED': case 'RECEIVED': return 'green';
    case 'OVERDUE': case 'REJECTED': case 'FLAGGED': return 'red';
    case 'ASSIGNED': case 'SCHEDULED': case 'SUBMITTED': case 'DRAFT': return 'blue';
    case 'IN_PROGRESS': case 'UNDER_REVIEW': case 'REVISION_REQUIRED': case 'RETURNED': return 'amber';
    default: return 'slate';
  }
}

function inr(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(fileName: string, headers: string[], rows: unknown[][]) {
  const lines = [headers.join(','), ...rows.map((row) => row.map(csvCell).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

type Workload = {
  evaluationProgress?: Array<{
    batchId: string; faculty?: { id: string; name: string } | null; subject?: { code: string; name: string } | null;
    role?: string; evaluatedCount?: number; totalScripts?: number; pendingCount?: number; deadline?: string; status?: string;
  }>;
  invigilationDuties?: Array<{
    id: string; faculty?: { id: string; name: string } | null; subject?: { code: string } | null;
    room?: { roomNumber?: string } | null; date?: string; shift?: string; role?: string; status?: string;
  }>;
  questionPapers?: Array<{
    id: string; subject?: { code: string; name: string } | null; setterFaculty?: { id: string; name: string } | null;
    status?: string; latestVersion?: { versionNumber?: number; status?: string } | null;
  }>;
  questionPaperStatusCounts?: Record<string, number>;
  practicalSessions?: Array<{
    id: string; subject?: { code: string } | null;
    examinerFaculty?: { id: string; name: string } | null; externalExaminerFaculty?: { id: string; name: string } | null;
    date?: string; shift?: string; status?: string;
  }>;
  practicalEvaluationRecordsByStatus?: Record<string, number>;
  labRecordsAwaitingReview?: number;
};

export function ExaminerReportsPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [facultyNames, setFacultyNames] = useState<Record<string, string>>({});
  const [report, setReport] = useState<ExaminerReportsApi | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiRequest<ExamOption[] | { exams?: ExamOption[]; data?: ExamOption[] }>('/examinations?page=1&limit=100');
        if (cancelled) return;
        const list: ExamOption[] = Array.isArray(res) ? res : res?.exams ?? res?.data ?? [];
        setExams(list);
        if (list.length > 0) setExamId((prev) => prev || list[0].id);
      } catch { /* surfaced on use */ }
      try {
        const faculty = await listFacultyAdminApi();
        if (cancelled) return;
        const rows = (Array.isArray(faculty) ? faculty : []) as unknown as FacultyOption[];
        setFacultyNames(Object.fromEntries(rows.map((f) => [f.id, f.name])));
      } catch { /* names are best-effort enrichment */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const load = useCallback(async () => {
    if (!examId) return;
    setLoading(true);
    try {
      const data = await getExaminerReportsApi(examId);
      setReport(data);
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load examiner reports';
      setError(msg);
      setReport(null);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [examId, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(id);
  }, [load]);

  const workload = (report?.examinerWorkload ?? {}) as Workload;
  const progress = workload.evaluationProgress ?? [];
  const pendingScripts = progress.reduce((sum, b) => sum + (b.pendingCount ?? 0), 0);
  const examCode = report?.exam.examinationCode ?? report?.exam.id ?? 'exam';

  const exportEvaluation = () => downloadCsv(
    `evaluation-progress-${examCode}.csv`,
    ['Faculty', 'Subject', 'Role', 'Evaluated', 'Pending', 'Total', 'Deadline', 'Status'],
    progress.map((b) => [b.faculty?.name ?? '', b.subject?.code ?? '', b.role ?? '', b.evaluatedCount ?? 0, b.pendingCount ?? 0, b.totalScripts ?? 0, b.deadline ?? '', b.status ?? '']),
  );

  const exportPackets = () => downloadCsv(
    `script-packets-${examCode}.csv`,
    ['Packet Reference', 'Faculty', 'Scripts', 'Status', 'Dispatched', 'Received', 'Returned', 'Flag Reason'],
    (report?.scriptPackets.packets ?? []).map((p) => {
      const row = p as { packetReference?: string; facultyId?: string; scriptCount?: number; status?: string; dispatchedAt?: string | null; receivedAt?: string | null; returnedAt?: string | null; flagReason?: string | null };
      return [row.packetReference ?? '', row.facultyId ? (facultyNames[row.facultyId] ?? row.facultyId) : '', row.scriptCount ?? 0, row.status ?? '', row.dispatchedAt ?? '', row.receivedAt ?? '', row.returnedAt ?? '', row.flagReason ?? ''];
    }),
  );

  const exportClaims = () => downloadCsv(
    `remuneration-claims-${examCode}.csv`,
    ['Claim Reference', 'Faculty', 'Duty Type', 'Status', 'Quantity', 'Amount (INR)', 'Basis'],
    (report?.remunerationClaims.claims ?? []).map((c) => {
      const row = c as { claimReference?: string; faculty?: { name?: string } | null; dutyType?: string; status?: string; quantity?: number; amountPaise?: number; calculationBasis?: string };
      return [row.claimReference ?? '', row.faculty?.name ?? '', row.dutyType ?? '', row.status ?? '', row.quantity ?? 0, ((row.amountPaise ?? 0) / 100).toFixed(2), row.calculationBasis ?? ''];
    }),
  );

  const exportAllocation = () => downloadCsv(
    `examiner-allocation-${examCode}.csv`,
    ['Subject', 'Name', 'Evaluators', 'Question Setters', 'Authorized for Marks'],
    report?.subjectWiseAllocation.map((s) => {
      const row = s as { code?: string; name?: string; evaluators?: Array<{ name: string }>; setters?: Array<{ name: string }>; authorizedForMarks?: Array<{ name: string }> };
      return [
        row.code ?? '', row.name ?? '',
        (row.evaluators ?? []).map((e) => e.name).join('; '),
        (row.setters ?? []).map((e) => e.name).join('; '),
        (row.authorizedForMarks ?? []).map((e) => e.name).join('; '),
      ];
    }) ?? [],
  );

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeader
          title="Examiner Reports"
          description="Workload, allocation, evaluation progress, packet custody and claim status for one examination. Staff-only; examiners see their own workspace instead."
        />
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40"
          disabled={!examId || loading}
          onClick={() => void load()}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <div className="mb-4 max-w-md">
        <label className={labelCls} htmlFor="examiner-report-exam">Examination</label>
        <Select id="examiner-report-exam" value={examId} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setExamId(e.target.value)}>
          <option value="">Select examination…</option>
          {exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.name}</option>)}
        </Select>
      </div>

      {loading && !report ? <p className="py-6 text-center text-sm text-slate-500">Loading examiner reports…</p> : null}
      {error && !report ? <EmptyState title="Examiner reports unavailable" description={error} /> : null}

      {report ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Evaluation batches" tag="Progress" value={progress.length} subtext={`${pendingScripts} script(s) pending`} icon={<FileText className="h-4 w-4" />} />
            <StatCard label="Script packets" tag="Custody" value={report.scriptPackets.totalScriptsInPackets} subtext={`${Object.values(report.scriptPackets.byStatus).reduce((a, b) => a + b, 0)} packet(s)`} />
            <StatCard label="Lab records" tag="Awaiting review" value={workload.labRecordsAwaitingReview ?? 0} subtext="Submitted, unverified" />
            <StatCard label="Approved claims" tag="Remuneration" value={report.remunerationClaims.byStatus.APPROVED?.count ?? 0} subtext={report.remunerationClaims.byStatus.APPROVED ? inr(report.remunerationClaims.byStatus.APPROVED.amountPaise) : 'None'} />
          </div>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{report.note}</p>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">Evaluation Progress</h3>
              <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold hover:bg-slate-50" onClick={exportEvaluation}>
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
            {progress.length === 0 ? (
              <EmptyState title="No evaluation batches" description="No answer-script evaluation batches exist for this examination." />
            ) : (
              <TableWrap>
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="px-3 py-2">Examiner</th><th className="px-3 py-2">Subject</th><th className="px-3 py-2">Evaluated</th><th className="px-3 py-2">Deadline</th><th className="px-3 py-2">Status</th>
                  </tr></thead>
                  <tbody>
                    {progress.map((b) => (
                      <tr key={b.batchId} className="border-b border-slate-100">
                        <td className="px-3 py-2">{b.faculty?.name ?? '—'}</td>
                        <td className="px-3 py-2">{b.subject?.code ?? '—'} <span className="text-slate-500">({b.role ?? ''})</span></td>
                        <td className="px-3 py-2">{b.evaluatedCount ?? 0}/{b.totalScripts ?? 0} <span className="text-slate-500">({b.pendingCount ?? 0} pending)</span></td>
                        <td className="px-3 py-2">{b.deadline ?? '—'}</td>
                        <td className="px-3 py-2"><Badge tone={statusTone(b.status)}>{(b.status ?? '').replace(/_/g, ' ')}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">Subject-wise Examiner Allocation</h3>
              <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold hover:bg-slate-50" onClick={exportAllocation}>
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
            {report.subjectWiseAllocation.length === 0 ? (
              <EmptyState title="No allocation records" description="No examiner allocation exists for subjects in this examination." />
            ) : (
              <TableWrap>
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Evaluators</th><th className="px-3 py-2">Setters</th><th className="px-3 py-2">Authorized for marks</th>
                  </tr></thead>
                  <tbody>
                    {report.subjectWiseAllocation.map((s) => {
                      const row = s as { subjectId: string; code?: string; name?: string; evaluators?: Array<{ id: string; name: string }>; setters?: Array<{ id: string; name: string }>; authorizedForMarks?: Array<{ id: string; name: string }> };
                      return (
                        <tr key={row.subjectId} className="border-b border-slate-100">
                          <td className="px-3 py-2">{row.code} <span className="text-slate-500">{row.name}</span></td>
                          <td className="px-3 py-2">{(row.evaluators ?? []).map((e) => e.name).join(', ') || '—'}</td>
                          <td className="px-3 py-2">{(row.setters ?? []).map((e) => e.name).join(', ') || '—'}</td>
                          <td className="px-3 py-2">{(row.authorizedForMarks ?? []).map((e) => e.name).join(', ') || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-800">Question Papers & Moderation Status</h3>
              {(workload.questionPapers ?? []).length === 0 ? (
                <EmptyState title="No question papers" description="No question papers exist for this examination." />
              ) : (
                <TableWrap>
                  <table className="w-full text-left text-sm">
                    <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Setter</th><th className="px-3 py-2">Latest</th><th className="px-3 py-2">Status</th>
                    </tr></thead>
                    <tbody>
                      {(workload.questionPapers ?? []).map((p) => (
                        <tr key={p.id} className="border-b border-slate-100">
                          <td className="px-3 py-2">{p.subject?.code ?? '—'}</td>
                          <td className="px-3 py-2">{p.setterFaculty?.name ?? 'Unassigned'}</td>
                          <td className="px-3 py-2">{p.latestVersion ? `v${p.latestVersion.versionNumber ?? ''}` : '—'}</td>
                          <td className="px-3 py-2"><Badge tone={statusTone(p.status)}>{(p.status ?? '').replace(/_/g, ' ')}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-800">Pending Marks Submissions</h3>
              {report.pendingMarksSubmissions.length === 0 ? (
                <EmptyState title="No pending marks" description="No draft or submitted marks await processing for this examination." />
              ) : (
                <TableWrap>
                  <table className="w-full text-left text-sm">
                    <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="px-3 py-2">Entered by</th><th className="px-3 py-2">Draft</th><th className="px-3 py-2">Submitted</th>
                    </tr></thead>
                    <tbody>
                      {report.pendingMarksSubmissions.map((row, idx) => (
                        <tr key={idx} className="border-b border-slate-100">
                          <td className="px-3 py-2">{row.facultyId ? (facultyNames[row.facultyId] ?? `Faculty ${row.facultyId.slice(0, 8)}`) : 'Unattributed'}</td>
                          <td className="px-3 py-2">{row.draft}</td>
                          <td className="px-3 py-2">{row.submitted}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
              <h3 className="mb-2 mt-4 text-sm font-semibold text-slate-800">Practical & Viva Status</h3>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(workload.practicalEvaluationRecordsByStatus ?? {}).map(([status, count]) => (
                  <Badge key={status} tone={statusTone(status)}>{status}: {count}</Badge>
                ))}
                {(workload.practicalSessions ?? []).map((s) => (
                  <Badge key={s.id} tone={statusTone(s.status)}>{s.subject?.code ?? 'Practical'} {s.date} — {(s.status ?? '').replace(/_/g, ' ')}</Badge>
                ))}
                {Object.keys(workload.practicalEvaluationRecordsByStatus ?? {}).length === 0 && (workload.practicalSessions ?? []).length === 0 ? (
                  <span className="text-sm text-slate-500">No practical sessions or evaluation records.</span>
                ) : null}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">Answer Script Packet Custody</h3>
              <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold hover:bg-slate-50" onClick={exportPackets}>
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
            {report.scriptPackets.packets.length === 0 ? (
              <EmptyState title="No packets" description="No script packets have been created for this examination." />
            ) : (
              <TableWrap>
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="px-3 py-2">Packet</th><th className="px-3 py-2">Examiner</th><th className="px-3 py-2">Scripts</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Dispatched → Received → Returned</th>
                  </tr></thead>
                  <tbody>
                    {report.scriptPackets.packets.map((p) => {
                      const row = p as { id: string; packetReference?: string; facultyId?: string; scriptCount?: number; status?: string; dispatchedAt?: string | null; receivedAt?: string | null; returnedAt?: string | null; flagReason?: string | null };
                      return (
                        <tr key={row.id} className="border-b border-slate-100">
                          <td className="px-3 py-2 font-medium">{row.packetReference}</td>
                          <td className="px-3 py-2">{row.facultyId ? (facultyNames[row.facultyId] ?? row.facultyId) : '—'}</td>
                          <td className="px-3 py-2">{row.scriptCount}</td>
                          <td className="px-3 py-2"><Badge tone={statusTone(row.status)}>{(row.status ?? '').replace(/_/g, ' ')}</Badge>{row.flagReason ? <span className="ml-2 text-xs text-red-600">{row.flagReason}</span> : null}</td>
                          <td className="px-3 py-2 text-xs text-slate-500">
                            {row.dispatchedAt ? new Date(row.dispatchedAt).toLocaleString() : '—'} → {row.receivedAt ? new Date(row.receivedAt).toLocaleString() : '—'} → {row.returnedAt ? new Date(row.returnedAt).toLocaleString() : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">Invigilation & Remuneration Status</h3>
              <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold hover:bg-slate-50" onClick={exportClaims}>
                <Download className="h-3.5 w-3.5" /> Claims CSV
              </button>
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {(workload.invigilationDuties ?? []).slice(0, 12).map((d) => (
                <Badge key={d.id} tone={statusTone(d.status)}>{d.faculty?.name ?? '—'} · {d.date} {d.shift} · {(d.status ?? '').replace(/_/g, ' ')}</Badge>
              ))}
              {(workload.invigilationDuties ?? []).length === 0 ? <span className="text-sm text-slate-500">No invigilation duties recorded.</span> : null}
            </div>
            {report.remunerationClaims.claims.length === 0 ? (
              <EmptyState title="No remuneration claims" description="No examiner remuneration claims exist for this examination." />
            ) : (
              <TableWrap>
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="px-3 py-2">Claim</th><th className="px-3 py-2">Examiner</th><th className="px-3 py-2">Duty</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Status</th>
                  </tr></thead>
                  <tbody>
                    {report.remunerationClaims.claims.map((c) => {
                      const row = c as { id: string; claimReference?: string; faculty?: { name?: string } | null; dutyType?: string; amountPaise?: number; status?: string; calculationBasis?: string };
                      return (
                        <tr key={row.id} className="border-b border-slate-100">
                          <td className="px-3 py-2">{row.claimReference}</td>
                          <td className="px-3 py-2">{row.faculty?.name ?? '—'}</td>
                          <td className="px-3 py-2">{(row.dutyType ?? '').replace(/_/g, ' ')}</td>
                          <td className="px-3 py-2">{inr(row.amountPaise ?? 0)} <span className="text-xs text-slate-400">({row.calculationBasis === 'RATE_CONFIGURED' ? 'configured rate' : 'manual'})</span></td>
                          <td className="px-3 py-2"><Badge tone={statusTone(row.status)}>{(row.status ?? '').replace(/_/g, ' ')}</Badge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
