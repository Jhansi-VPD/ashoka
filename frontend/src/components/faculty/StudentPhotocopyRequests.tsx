'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, TableWrap } from '@/components/ui/SharedUI';
import {
  PhotocopyRequestApi,
  apiRequest,
  createPhotocopyRequestApi,
  getPhotocopyScanAccessUrlApi,
  listPhotocopyRequestsApi,
} from '@/lib/apiClient';

const STATUS_TONE: Record<string, BadgeTone> = {
  SUBMITTED: 'blue',
  UNDER_REVIEW: 'cyan',
  APPROVED: 'purple',
  READY: 'amber',
  RELEASED: 'green',
  REJECTED: 'red',
};

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption {
  id: string; name: string; status: string;
  subjects?: Array<{ subjectId: string; subject?: { id: string; code: string; name: string } }>;
}

export function StudentPhotocopyRequests({ onToast }: { onToast: (msg: string) => void }) {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [requests, setRequests] = useState<PhotocopyRequestApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [subjectId, setSubjectId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const loadRequests = useCallback(async () => {
    if (!examId) return;
    try {
      const rows = await listPhotocopyRequestsApi(examId);
      setRequests(Array.isArray(rows) ? rows : []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load photocopy requests');
    } finally {
      setLoading(false);
    }
  }, [examId, onToast]);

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

  const subjectOptions = useMemo(() => {
    const exam = exams.find((e) => e.id === examId);
    const seen = new Set<string>();
    return (exam?.subjects ?? [])
      .map((s) => s.subject ?? ({ id: s.subjectId, code: s.subjectId, name: s.subjectId } as { id: string; code: string; name: string }))
      .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  }, [exams, examId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examId || !subjectId) { onToast('Select an examination and subject'); return; }
    setBusy(true);
    try {
      const created = await createPhotocopyRequestApi(examId, {
        subjectId, reason: reason.trim() || undefined,
      });
      onToast(`Photocopy request ${created.requestReference} submitted`);
      setReason('');
      await loadRequests();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const openScan = async (requestId: string, disposition: 'view' | 'download') => {
    try {
      const { url } = await getPhotocopyScanAccessUrlApi(examId, requestId, disposition);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Scan not available yet');
    }
  };

  return (
    <div className="space-y-6">
      <Card title="Request Answer-Script Photocopy" topAccent="amber">
        <p className="mb-3 text-xs text-slate-500">
          Photocopies can be requested for subjects whose results have been published. You will be notified when your scanned script is released.
        </p>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={labelCls}>Examination</label>
            <select value={examId} onChange={(e) => { setExamId(e.target.value); setSubjectId(''); }} className={inputCls}>
              {exams.length === 0 && <option value="">No examinations</option>}
              {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Subject</label>
            <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required className={inputCls}>
              <option value="">Select subject</option>
              {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Reason (optional)</label>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end sm:col-span-3">
            <button type="submit" disabled={busy} className="rounded-lg bg-[#6B46C1] px-4 py-2 text-sm font-semibold text-white hover:bg-[#805AD5] disabled:opacity-50">
              {busy ? 'Submitting…' : 'Submit Photocopy Request'}
            </button>
          </div>
        </form>
      </Card>

      <Card title="My Photocopy Requests" topAccent="blue">
        {loading && <p className="text-sm text-slate-500">Loading requests…</p>}
        {!loading && requests.length === 0 && (
          <EmptyState title="No requests yet" description="Your photocopy requests will appear here with their processing status." />
        )}
        {requests.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Reference</th><th className="px-3 py-2">Subject</th>
                  <th className="px-3 py-2">Status</th><th className="px-3 py-2">Scan</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-semibold">{r.requestReference}</td>
                    <td className="px-3 py-2">{r.subject ? `${r.subject.code} — ${r.subject.name}` : r.subjectId}</td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{r.status}</Badge></td>
                    <td className="px-3 py-2">{r.scanFileName ?? 'Not uploaded yet'}</td>
                    <td className="px-3 py-2 text-right">
                      {r.status === 'RELEASED' ? (
                        <>
                          <button type="button" onClick={() => void openScan(r.id, 'view')} className="font-semibold text-[#0052CC] hover:underline">View</button>
                          {' · '}
                          <button type="button" onClick={() => void openScan(r.id, 'download')} className="font-semibold text-slate-600 hover:underline">Download</button>
                        </>
                      ) : (
                        <span className="text-slate-400">Available after release</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
