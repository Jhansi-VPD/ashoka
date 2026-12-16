'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { Badge, Card, ConfirmDialog, EmptyState, Modal, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

interface AnonRevaluation {
  id: string;
  anonymizedRef: string;
  type: 'REVALUATION' | 'RECOUNT';
  subject: { id: string; code: string; name: string; maxMarks: number };
  examination: { id: string; name: string };
  originalMarks: number;
  revisedMarks?: number | null;
  revisedGrade?: string | null;
  deadline?: string | null;
  status: string;
  reason?: string | null;
  reviewRemarks?: string | null;
  marksDiffAlert: boolean;
}

export function RevaluationRequests({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [requests, setRequests] = useState<AnonRevaluation[]>([]);
  const [threshold, setThreshold] = useState(5);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeReq, setActiveReq] = useState<AnonRevaluation | null>(null);
  const [revisedMarks, setRevisedMarks] = useState('');
  const [remarks, setRemarks] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadRevals = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ threshold: number; requests: AnonRevaluation[] }>('/faculty/revaluations', { emailHint });
      setThreshold(res.threshold);
      setRequests(res.requests);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load revaluation requests');
    } finally {
      setLoading(false);
    }
  }, [emailHint]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadRevals();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadRevals]);

  const diff = activeReq && revisedMarks !== '' ? Math.abs(Number(revisedMarks) - activeReq.originalMarks) : 0;
  const exceedsThreshold = diff >= threshold;
  const isLockedStatus = (status: string) =>
    ['Faculty_Submitted', 'Approved', 'Completed', 'Rejected'].includes(status);

  const handleConfirmSubmit = async () => {
    setConfirmOpen(false);
    if (!activeReq) return;
    if (isLockedStatus(activeReq.status)) {
      onToast('This revaluation request has already been submitted.');
      return;
    }
    const parsedMarks = Number(revisedMarks);
    if (revisedMarks.trim() === '' || Number.isNaN(parsedMarks) || parsedMarks < 0 || parsedMarks > activeReq.subject.maxMarks) {
      onToast(`Revised marks must be between 0 and ${activeReq.subject.maxMarks}.`);
      return;
    }
    if (!remarks.trim()) {
      onToast('Mandatory remarks are required.');
      return;
    }
    try {
      await apiRequest(`/faculty/revaluations/${activeReq.id}/submit`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          revisedMarks: parsedMarks,
          remarks: remarks.trim(),
        }),
      });
      onToast('Re-evaluation submitted to Examination Cell and audit logged.');
      setActiveReq(null);
      void loadRevals();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Submission failed');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Revaluation & Recounting Requests"
        description={`Anonymized scripts assigned by the Examination Cell. Marks changes >= ${threshold} trigger a System Settings threshold alert.`}
      />

      <Card title={`Assigned Revaluations (${requests.length})`} topAccent="blue">
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-500">Loading revaluation requests...</div>
        ) : error ? (
          <div className="rounded-lg bg-rose-50 p-4 text-xs text-rose-700">{error}</div>
        ) : requests.length === 0 ? (
          <EmptyState title="No revaluation requests assigned" description="Requests assigned to you from Supplementary & Revaluation appear here." />
        ) : (
          <TableWrap>
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Anonymized ID</th>
                <th className="px-4 py-2.5">Subject & Exam</th>
                <th className="px-4 py-2.5 text-right">Original</th>
                <th className="px-4 py-2.5 text-right">Re-Evaluated</th>
                <th className="px-4 py-2.5">Deadline</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {requests.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5 font-mono font-bold text-slate-900">{r.anonymizedRef}</td>
                  <td className="px-4 py-2.5">
                    <p className="font-semibold">{r.subject.code} — {r.subject.name}</p>
                    <p className="text-[11px] text-slate-500">{r.examination.name} · {r.type}</p>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold">{r.originalMarks}/{r.subject.maxMarks}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold">
                    {r.revisedMarks ?? '—'}
                    {r.marksDiffAlert && (
                      <span className="ml-1.5 inline-flex items-center gap-0.5 text-rose-600 font-semibold">
                        <AlertTriangle className="h-3 w-3" /> Alert
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono">{r.deadline ?? '—'}</td>
                  <td className="px-4 py-2.5"><Badge>{r.status}</Badge></td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveReq(r);
                        setRevisedMarks(String(r.revisedMarks ?? r.originalMarks));
                        setRemarks(r.reviewRemarks ?? '');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#14233C] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0061F2]"
                    >
                      <RefreshCw className="h-3 w-3" /> {isLockedStatus(r.status) ? 'View' : 'Re-Evaluate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>

      <Modal open={!!activeReq} onClose={() => setActiveReq(null)} title={`Revaluation — ${activeReq?.anonymizedRef}`} maxWidth="max-w-lg">
        {activeReq && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
              <p className="font-semibold text-slate-900">{activeReq.subject.code} — {activeReq.subject.name}</p>
              <p className="text-slate-600">Student Identity: <strong>Anonymized ({activeReq.anonymizedRef})</strong></p>
              {activeReq.reason && <p className="text-slate-600">Candidate Reason: {activeReq.reason}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 p-3">
                <p className="text-[11px] uppercase font-semibold text-slate-500">Original Marks</p>
                <p className="text-xl font-bold font-mono text-slate-900 mt-1">{activeReq.originalMarks} / {activeReq.subject.maxMarks}</p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <label className="block text-[11px] uppercase font-semibold text-slate-500 mb-1">Re-Evaluated Marks</label>
                <input
                  type="number"
                  min={0}
                  max={activeReq.subject.maxMarks}
                  disabled={isLockedStatus(activeReq.status)}
                  value={revisedMarks}
                  onChange={(e) => setRevisedMarks(e.target.value)}
                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-base font-bold font-mono disabled:bg-slate-100"
                />
              </div>
            </div>

            {exceedsThreshold && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-800">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Difference Threshold Alert (±{diff} marks)</p>
                  <p>Marks variance meets or exceeds the institutional threshold ({threshold} marks). Mandatory remarks will be flagged for Examination Cell review.</p>
                </div>
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-600 mb-1">Mandatory Re-Evaluation Remarks</label>
              <textarea rows={3} disabled={isLockedStatus(activeReq.status)} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Detail question-wise re-check or recount findings..." className="w-full rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100" />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setActiveReq(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold">
                {isLockedStatus(activeReq.status) ? 'Close' : 'Cancel'}
              </button>
              {!isLockedStatus(activeReq.status) && (
                <button
                  type="button"
                  onClick={() => {
                    const parsedMarks = Number(revisedMarks);
                    if (revisedMarks.trim() === '' || Number.isNaN(parsedMarks) || parsedMarks < 0 || parsedMarks > activeReq.subject.maxMarks) {
                      onToast(`Revised marks must be between 0 and ${activeReq.subject.maxMarks}.`);
                      return;
                    }
                    if (!remarks.trim()) {
                      onToast('Mandatory remarks are required.');
                      return;
                    }
                    setConfirmOpen(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#14233C] px-4 py-1.5 font-semibold text-white hover:bg-[#0061F2]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Submit Revaluation
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        title="Submit Revaluation Result"
        message="This updates the revaluation status in the Admin portal and writes a permanent Audit Log entry. Proceed?"
        confirmLabel="Submit"
        onConfirm={() => void handleConfirmSubmit()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
