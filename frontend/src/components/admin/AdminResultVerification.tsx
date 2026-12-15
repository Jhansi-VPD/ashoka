'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw, ShieldCheck, XCircle } from 'lucide-react';
import { Badge, Card, EmptyState, Modal, SectionHeader, StatCard, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

interface VerificationQueueItem {
  targetType: 'ASSESSMENT' | 'EXAM';
  targetId: string;
  departmentId: string;
  subjectId: string;
  batchId?: string | null;
  title: string;
  subjectCode: string;
  subjectName: string;
  batchName: string;
  facultyName: string;
  totalStudents: number;
  averageScore: number;
  maxMarks: number;
  passRatePct: number;
  anomalies: { missingCount: number; absentCount: number; outlierCount: number };
  status: string;
  rows: Array<{ rollNumber: string; name: string; marksObtained: number | null; grade: string | null; flag: string | null; status: string }>;
}

interface VerificationHistory {
  id: string;
  scopeLabel: string;
  action: string;
  comment?: string | null;
  decidedAt: string;
  decidedByName?: string;
  decidedByRole?: string;
  department?: { code: string; name: string };
}

export function AdminResultVerification({ onToast, compact = false }: { onToast: (msg: string) => void; compact?: boolean }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [departments, setDepartments] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [queue, setQueue] = useState<VerificationQueueItem[]>([]);
  const [history, setHistory] = useState<VerificationHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [inspectItem, setInspectItem] = useState<VerificationQueueItem | null>(null);
  const [decisionModal, setDecisionModal] = useState<{
    item: VerificationQueueItem;
    action: 'VERIFIED' | 'APPROVED' | 'REJECTED' | 'SENT_BACK';
  } | null>(null);
  const [comment, setComment] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = deptFilter !== 'ALL' ? `?departmentId=${deptFilter}` : '';
      const res = await apiRequest<{
        departments: Array<{ id: string; code: string; name: string }>;
        queue: VerificationQueueItem[];
        history: VerificationHistory[];
      }>(`/results/verifications${qs}`, { emailHint });
      setDepartments(res.departments);
      setQueue(res.queue);
      setHistory(res.history);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load Admin Result Verification queue');
    } finally {
      setLoading(false);
    }
  }, [deptFilter, emailHint]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadQueue();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadQueue]);

  const handleDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionModal) return;
    const { item, action } = decisionModal;
    if ((action === 'REJECTED' || action === 'SENT_BACK') && !comment.trim()) {
      onToast('Comment is required when rejecting or sending marks back to faculty.');
      return;
    }
    setDecisionBusy(true);
    try {
      await apiRequest('/results/verifications/decide', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          targetType: item.targetType,
          targetId: item.targetId,
          subjectId: item.subjectId,
          batchId: item.batchId ?? undefined,
          action,
          comment: comment.trim(),
        }),
      });
      onToast(`Result batch marked as ${action.replace('_', ' ')} and logged.`);
      setDecisionModal(null);
      setComment('');
      void loadQueue();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Verification action failed');
    } finally {
      setDecisionBusy(false);
    }
  };

  const pendingCount = queue.filter(
    (q) =>
      q.status === 'PENDING_VERIFICATION' ||
      q.status === 'SUBMITTED' ||
      q.status === 'HOD_VERIFIED' ||
      q.status === 'REVIEWED',
  ).length;

  return (
    <div className="space-y-6">
      {!compact && (
        <SectionHeader
          title="Result Verification & Approval"
          description="Verify and approve faculty-submitted assessment and exam marks, inspect anomaly flags (missing marks, absentees, outliers), or send back for correction."
          actions={
            <Select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
              ))}
            </Select>
          }
        />
      )}

      {!compact && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard tag="Pending" label="Awaiting Admin Verification" value={pendingCount} subtext="Submitted by Faculty" accent="amber" icon={<ShieldCheck className="h-5 w-5" />} />
          <StatCard tag="Submissions" label="Total Mark Batches" value={queue.length} subtext="Internal assessments & exam sessions" accent="blue" icon={<CheckCircle2 className="h-5 w-5" />} />
          <StatCard tag="Audit" label="Verification Decisions" value={history.length} subtext="Logged with actor & timestamp" accent="green" icon={<ShieldCheck className="h-5 w-5" />} />
        </div>
      )}

      {loading ? (
        <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading result verification queue...</div>
      ) : error ? (
        <div className="rounded-xl bg-rose-50 p-4 text-xs text-rose-700 border border-rose-200">{error}</div>
      ) : (
        <>
          <Card
            title={`Admin Result Verification Queue (${queue.length})`}
            topAccent="blue"
            action={
              compact && (
                <Select
                  id="res-verif-dept-filter"
                  aria-label="Filter verification queue by department"
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                >
                  <option value="ALL">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.code}</option>
                  ))}
                </Select>
              )
            }
          >
            {queue.length === 0 ? (
              <EmptyState title="No submissions awaiting verification" description="Marks submitted by faculty appear here for Admin verification and approval." />
            ) : (
              <div className="space-y-3">
                {queue.map((item) => {
                  const hasAnomaly =
                    item.anomalies.missingCount > 0 ||
                    item.anomalies.absentCount > 0 ||
                    item.anomalies.outlierCount > 0;
                  return (
                    <div key={`${item.targetType}-${item.targetId}-${item.subjectId}`} className="rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm text-slate-900">
                              {item.subjectCode} — {item.subjectName}
                            </span>
                            <Badge tone="blue">{item.targetType === 'EXAM' ? 'Exam' : 'Internal'}</Badge>
                            <Badge>{item.status.replaceAll('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\B\w+/g, (m) => m.toLowerCase())}</Badge>
                          </div>
                          <p className="text-slate-600 mt-0.5">
                            {item.title} · Batch: {item.batchName} · Submitted by: <strong>{item.facultyName}</strong>
                          </p>
                          <p className="text-slate-500 font-mono mt-1">
                            Students: {item.totalStudents} · Avg: {item.averageScore}/{item.maxMarks} · Pass Rate: {item.passRatePct}%
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectItem(item)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Inspect Rows
                          </button>
                          {item.status !== 'APPROVED' && item.status !== 'REJECTED' && (
                            <>
                              {item.status !== 'VERIFIED' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDecisionModal({ item, action: 'VERIFIED' });
                                    setComment('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                                </button>
                              )}
                              {(item.targetType !== 'EXAM' || currentUser?.role === 'admin') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDecisionModal({ item, action: 'APPROVED' });
                                    setComment('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" /> Approve
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionModal({ item, action: 'SENT_BACK' });
                                  setComment('');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-100"
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Send Back
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionModal({ item, action: 'REJECTED' });
                                  setComment('');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {hasAnomaly && (
                        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>Anomaly Flags:</span>
                          {item.anomalies.missingCount > 0 && <Badge tone="red">{item.anomalies.missingCount} Missing Marks</Badge>}
                          {item.anomalies.absentCount > 0 && <Badge tone="amber">{item.anomalies.absentCount} Absentees</Badge>}
                          {item.anomalies.outlierCount > 0 && <Badge tone="purple">{item.anomalies.outlierCount} Score Outliers</Badge>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card title="Admin Verification & Approval History" topAccent="cyan">
            {history.length === 0 ? (
              <EmptyState title="No verification logs yet" description="Admin verification and approval actions appear here." />
            ) : (
              <div className="space-y-2 text-xs">
                {history.map((h) => (
                  <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900">{h.scopeLabel}</p>
                      <p className="text-slate-500">
                        {h.decidedByName || 'Admin'} ({h.decidedByRole || 'ADMIN'}) · {h.comment || h.action}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <Badge tone={h.action === 'APPROVED' || h.action === 'VERIFIED' ? 'green' : 'red'}>{h.action.replaceAll('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\B\w+/g, (m) => m.toLowerCase())}</Badge>
                      <p className="text-[10px] font-mono text-slate-400 mt-0.5">{String(h.decidedAt).slice(0, 16).replace('T', ' ')}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}

      <Modal open={!!inspectItem} onClose={() => setInspectItem(null)} title={`Student Marks — ${inspectItem?.subjectCode}`} maxWidth="max-w-2xl">
        {inspectItem && (
          <TableWrap>
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Roll No.</th>
                <th className="px-3 py-2">Student</th>
                <th className="px-3 py-2 text-right">Marks</th>
                <th className="px-3 py-2 text-center">Grade / Flag</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {inspectItem.rows.map((r) => (
                <tr key={r.rollNumber}>
                  <td className="px-3 py-2 font-mono">{r.rollNumber}</td>
                  <td className="px-3 py-2 font-medium">{r.name}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">{r.marksObtained ?? '—'}</td>
                  <td className="px-3 py-2 text-center"><Badge>{r.flag || r.grade || '—'}</Badge></td>
                  <td className="px-3 py-2"><Badge>{r.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Modal>

      <Modal open={!!decisionModal} onClose={() => { if (!decisionBusy) setDecisionModal(null); }} title={`Admin Action: ${decisionModal?.action.replace('_', ' ')}`} maxWidth="max-w-md">
        {decisionModal && (
          <form onSubmit={handleDecision} className="space-y-3 text-xs">
            <p className="text-slate-600">
              Subject: <strong>{decisionModal.item.subjectCode} — {decisionModal.item.title}</strong>
            </p>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                {decisionModal.action === 'VERIFIED' || decisionModal.action === 'APPROVED' ? 'Verification / Approval Note (Optional)' : 'Mandatory Comment'}
              </label>
              <textarea
                rows={3}
                required={decisionModal.action === 'REJECTED' || decisionModal.action === 'SENT_BACK'}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Enter remarks for faculty..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={decisionBusy} onClick={() => setDecisionModal(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={decisionBusy} className="rounded-lg bg-[#14233C] px-4 py-1.5 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-50">
                {decisionBusy ? 'Saving...' : `Confirm ${decisionModal.action.replace('_', ' ')}`}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
