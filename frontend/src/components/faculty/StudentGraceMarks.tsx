'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, TableWrap } from '@/components/ui/SharedUI';
import { GraceMarkRequestApi, apiRequest, listGraceMarkRequestsApi } from '@/lib/apiClient';

const STATUS_TONE: Record<string, BadgeTone> = {
  REQUESTED: 'blue',
  APPROVED: 'purple',
  REJECTED: 'red',
  APPLIED: 'green',
  REVERSED: 'amber',
};

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption { id: string; name: string }

export function StudentGraceMarks({ onToast }: { onToast: (msg: string) => void }) {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [requests, setRequests] = useState<GraceMarkRequestApi[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!examId) return;
    try {
      const rows = await listGraceMarkRequestsApi(examId);
      setRequests(Array.isArray(rows) ? rows : []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load grace mark requests');
    } finally {
      setLoading(false);
    }
  }, [examId, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(id);
  }, [load]);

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

  return (
    <div className="space-y-6">
      <div className="max-w-sm">
        <label className={labelCls}>Examination</label>
        <select value={examId} onChange={(e) => setExamId(e.target.value)} className={inputCls}>
          {exams.length === 0 && <option value="">No examinations</option>}
          {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </div>
      <Card title="My Grace Mark Requests" topAccent="amber">
        <p className="mb-3 text-xs text-slate-500">
          Grace marks are shortfall-to-pass adjustments applied by the Examination Cell with administrator approval. Original marks are always preserved on your record.
        </p>
        {loading && <p className="text-sm text-slate-500">Loading…</p>}
        {!loading && requests.length === 0 && (
          <EmptyState title="No grace requests" description="No grace mark requests exist for you in this examination." />
        )}
        {requests.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Reference</th><th className="px-3 py-2">Subject</th>
                  <th className="px-3 py-2">Original → Adjusted</th><th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-semibold">{r.requestReference}</td>
                    <td className="px-3 py-2">{r.subject ? `${r.subject.code} — ${r.subject.name}` : r.subjectId}</td>
                    <td className="px-3 py-2">
                      {r.originalMarks} +{r.requestedGraceMarks}
                      {r.adjustedMarks != null ? ` = ${r.adjustedMarks}` : ''}
                      {r.resultingGrade ? ` (${r.resultingGrade})` : ''}
                    </td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{r.status}</Badge></td>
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
