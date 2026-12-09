'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { apiRequest, getPhotocopyRequestApi, getPhotocopyScanAccessUrlApi, listPhotocopyRequestsApi, transitionPhotocopyRequestApi, uploadPhotocopyScanApi, PhotocopyRequestApi, PhotocopyRequestStatusApi } from '@/lib/apiClient';

const STATUS_LABEL: Record<string, string> = {
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  APPROVED: 'Approved',
  READY: 'Ready',
  RELEASED: 'Released',
  REJECTED: 'Rejected',
};
const STATUS_TONE: Record<string, BadgeTone> = {
  SUBMITTED: 'blue',
  UNDER_REVIEW: 'cyan',
  APPROVED: 'purple',
  READY: 'amber',
  RELEASED: 'green',
  REJECTED: 'red',
};
const ALL_STATUSES: PhotocopyRequestStatusApi[] = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'READY', 'RELEASED', 'REJECTED'];

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption {
  id: string; name: string; status: string;
  subjects?: Array<{ subjectId: string; subject?: { id: string; code: string; name: string } }>;
}

export function PhotocopyPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [requests, setRequests] = useState<PhotocopyRequestApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [search, setSearch] = useState('');

  const [detail, setDetail] = useState<PhotocopyRequestApi | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [feeReference, setFeeReference] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [busy, setBusy] = useState(false);

  const subjectOptions = useMemo(() => {
    const exam = exams.find((e) => e.id === examId);
    const seen = new Set<string>();
    return (exam?.subjects ?? [])
      .map((s) => s.subject ?? ({ id: s.subjectId, code: s.subjectId, name: s.subjectId } as { id: string; code: string; name: string }))
      .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  }, [exams, examId]);

  const loadRequests = useCallback(async () => {
    if (!examId) return;
    try {
      const rows = await listPhotocopyRequestsApi(examId, {
        status: statusFilter || undefined,
        subjectId: subjectFilter || undefined,
        search: search.trim() || undefined,
      });
      setError(null);
      setRequests(Array.isArray(rows) ? rows : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load photocopy requests';
      setError(msg);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [examId, statusFilter, subjectFilter, search, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadRequests(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadRequests]);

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
    })();
    return () => { cancelled = true; };
  }, []);

  const openDetail = useCallback(async (requestId: string) => {
    if (!examId) return;
    setDetailLoading(true);
    try {
      setDetail(await getPhotocopyRequestApi(examId, requestId));
      setRemarks(''); setFeeReference(''); setDeliveryNote('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load request');
    } finally {
      setDetailLoading(false);
    }
  }, [examId, onToast]);

  const refresh = useCallback(async () => {
    await loadRequests();
    if (detail) await openDetail(detail.id);
  }, [loadRequests, detail, openDetail]);

  const doTransition = async (toStatus: PhotocopyRequestStatusApi, confirmMsg?: string) => {
    if (!detail) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true);
    try {
      await transitionPhotocopyRequestApi(examId, detail.id, {
        toStatus,
        remarks: remarks.trim() || undefined,
        deliveryNote: deliveryNote.trim() || undefined,
        feeReference: feeReference.trim() || undefined,
      });
      onToast(`Request moved to ${STATUS_LABEL[toStatus]}`);
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Transition failed');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadScan = async (file: File | null) => {
    if (!detail || !file) return;
    setBusy(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = String(reader.result ?? '');
        const base64 = result.includes(',') ? result.split(',').slice(1).join(',') : result;
        await uploadPhotocopyScanApi(examId, detail.id, {
          fileName: file.name, contentBase64: base64, mimeType: file.type || undefined,
          feeReference: feeReference.trim() || undefined,
        });
        onToast(`Scanned script uploaded ("${file.name}")`);
        await refresh();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Scan upload failed');
      } finally {
        setBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const openScan = async (disposition: 'view' | 'download') => {
    if (!detail) return;
    try {
      const { url } = await getPhotocopyScanAccessUrlApi(examId, detail.id, disposition);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not open scan');
    }
  };

  const canUploadScan = Boolean(detail && ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(detail.status));

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Script Photocopies"
        description="Review student photocopy requests, upload scanned answer scripts, and release them to students. Scans are never exposed before release."
      />

      <Card title="Photocopy Requests" topAccent="coral">
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className={labelCls}>Examination</label>
            <select value={examId} onChange={(e) => { setExamId(e.target.value); setDetail(null); }} className={inputCls}>
              {exams.length === 0 && <option value="">No examinations</option>}
              {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Subject</label>
            <select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)} className={inputCls}>
              <option value="">All subjects</option>
              {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Status</label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
              <option value="">All statuses</option>
              {ALL_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Search</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, roll no, student…" className={inputCls} />
          </div>
        </div>

        {loading && <p className="text-sm text-slate-500">Loading photocopy requests…</p>}
        {error && <p className="text-sm text-red-600">Could not load requests: {error}</p>}
        {!loading && !error && requests.length === 0 && (
          <EmptyState title="No photocopy requests" description="Student requests for this examination will appear here." />
        )}
        {requests.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Reference</th><th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Scan</th>
                  <th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-semibold">{r.requestReference}</td>
                    <td className="px-3 py-2">{r.student ? `${r.student.rollNumber} — ${r.student.name}` : r.studentId}</td>
                    <td className="px-3 py-2">{r.subject ? `${r.subject.code} — ${r.subject.name}` : r.subjectId}</td>
                    <td className="px-3 py-2">{r.scanFileName ?? '—'}</td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{STATUS_LABEL[r.status] ?? r.status}</Badge></td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => void openDetail(r.id)} className="font-semibold text-[#0052CC] hover:underline">View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      {(detail || detailLoading) && (
        <Card title={detail ? `Request ${detail.requestReference}` : 'Loading…'} topAccent="amber">
          {detailLoading && !detail && <p className="text-sm text-slate-500">Loading request…</p>}
          {detail && (
            <div className="space-y-5 text-sm text-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[detail.status] ?? 'slate'}>{STATUS_LABEL[detail.status] ?? detail.status}</Badge>
                <span className="text-xs text-slate-500">
                  {detail.student ? `${detail.student.rollNumber} — ${detail.student.name}` : detail.studentId}
                  {detail.subject ? ` · ${detail.subject.code} — ${detail.subject.name}` : ''}
                  {detail.scriptEvaluation ? ` · Barcode ${detail.scriptEvaluation.barcode}` : ''}
                </span>
              </div>
              {detail.reason && <p className="text-xs"><strong>Student reason:</strong> {detail.reason}</p>}
              {detail.scanFileName && (
                <p className="text-xs">
                  <strong>Scan:</strong> {detail.scanFileName}
                  {detail.scanChecksumSha256 ? ` · sha256 ${detail.scanChecksumSha256.slice(0, 12)}…` : ''}
                  {' · '}
                  <button type="button" onClick={() => void openScan('view')} className="font-semibold text-[#0052CC] hover:underline">View scan</button>
                  {' · '}
                  <button type="button" onClick={() => void openScan('download')} className="font-semibold text-slate-600 hover:underline">Download</button>
                </p>
              )}
              {detail.reviewRemarks && <p className="text-xs"><strong>Review remarks:</strong> {detail.reviewRemarks}</p>}
              {detail.deliveryNote && <p className="text-xs"><strong>Delivery:</strong> {detail.deliveryNote}</p>}

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">History</h4>
                {(detail.history ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">No history recorded.</p>
                ) : (
                  <ol className="space-y-1.5 text-xs">
                    {(detail.history ?? []).map((h) => (
                      <li key={h.id} className="rounded-lg bg-slate-50 px-3 py-2">
                        <strong>{h.action}</strong>
                        {h.fromStatus || h.toStatus ? ` · ${h.fromStatus ?? '—'} → ${h.toStatus ?? '—'}` : ''}
                        {` · ${h.actorName}`}
                        {h.notes ? <span className="block text-slate-600">{h.notes}</span> : null}
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Processing</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className={labelCls}>Remarks (required to reject)</label>
                    <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Fee reference (optional)</label>
                    <input value={feeReference} onChange={(e) => setFeeReference(e.target.value)} className={inputCls} placeholder="Recorded for Accounts if a fee applies" />
                  </div>
                  <div>
                    <label className={labelCls}>Delivery note (on release)</label>
                    <input value={deliveryNote} onChange={(e) => setDeliveryNote(e.target.value)} className={inputCls} />
                  </div>
                </div>
                {canUploadScan && (
                  <div>
                    <label className={labelCls}>Upload scanned answer script (PDF/JPG/PNG, max 10 MB)</label>
                    <input type="file" disabled={busy} onChange={(e) => void handleUploadScan(e.target.files?.[0] ?? null)} className="text-xs" />
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {detail.status === 'SUBMITTED' && (
                    <button type="button" disabled={busy} onClick={() => void doTransition('UNDER_REVIEW')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Start Review</button>
                  )}
                  {detail.status === 'UNDER_REVIEW' && (
                    <>
                      <button type="button" disabled={busy} onClick={() => void doTransition('APPROVED')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Approve</button>
                      <button type="button" disabled={busy || !remarks.trim()} onClick={() => void doTransition('REJECTED')} className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Reject</button>
                    </>
                  )}
                  {detail.status === 'APPROVED' && (
                    <button type="button" disabled={busy || !detail.scanFileName} onClick={() => void doTransition('READY')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
                      Mark Ready{detail.scanFileName ? '' : ' (upload scan first)'}
                    </button>
                  )}
                  {detail.status === 'READY' && (
                    <button type="button" disabled={busy} onClick={() => void doTransition('RELEASED', 'Release the scanned script to the student? The student will be notified.')} className="rounded-lg bg-green-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Release to Student</button>
                  )}
                  {(detail.status === 'RELEASED' || detail.status === 'REJECTED') && (
                    <p className="text-xs text-slate-500">This request is closed (terminal state).</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
