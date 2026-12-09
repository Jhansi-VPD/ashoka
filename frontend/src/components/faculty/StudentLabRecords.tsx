'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, TableWrap } from '@/components/ui/SharedUI';
import {
  LabRecordApi,
  apiRequest,
  getLabRecordAccessUrlApi,
  listLabRecordsApi,
  listPracticalBatchesApi,
  listPracticalSessionsApi,
  submitLabRecordApi,
} from '@/lib/apiClient';

const STATUS_TONE: Record<string, BadgeTone> = {
  SUBMITTED: 'blue',
  VERIFIED: 'green',
  RETURNED: 'amber',
};

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption { id: string; name: string; status: string }
interface BatchOption { id: string; name: string; subjectId: string }
interface SessionOption { id: string; batchId: string; date: string; shift: string; submissionDeadline?: string | null }

export function StudentLabRecords({ onToast }: { onToast: (msg: string) => void }) {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [records, setRecords] = useState<LabRecordApi[]>([]);
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [sessions, setSessions] = useState<SessionOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ subjectId: '', practicalBatchId: '', sessionId: '' });
  const [busy, setBusy] = useState(false);

  const loadRecords = useCallback(async () => {
    if (!examId) return;
    try {
      const rows = await listLabRecordsApi(examId);
      setRecords(Array.isArray(rows) ? rows : []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load lab records');
    } finally {
      setLoading(false);
    }
  }, [examId, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadRecords(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadRecords]);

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

  useEffect(() => {
    if (!examId) return;
    let cancelled = false;
    (async () => {
      const [b, s] = await Promise.allSettled([
        listPracticalBatchesApi(examId),
        listPracticalSessionsApi(examId),
      ]);
      if (cancelled) return;
      if (b.status === 'fulfilled') setBatches((b.value ?? []) as BatchOption[]);
      if (s.status === 'fulfilled') setSessions((s.value ?? []) as SessionOption[]);
    })();
    return () => { cancelled = true; };
  }, [examId]);

  const subjectIds = Array.from(new Set([
    ...batches.map((b) => b.subjectId),
    ...records.map((r) => r.subjectId),
  ]));

  const handleUpload = async (file: File | null) => {
    if (!file || !examId || !form.subjectId) {
      onToast('Select a subject and file first');
      return;
    }
    setBusy(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = String(reader.result ?? '');
        const base64 = result.includes(',') ? result.split(',').slice(1).join(',') : result;
        await submitLabRecordApi(examId, {
          subjectId: form.subjectId,
          practicalBatchId: form.practicalBatchId || undefined,
          sessionId: form.sessionId || undefined,
          fileName: file.name,
          contentBase64: base64,
          mimeType: file.type || undefined,
        });
        onToast(`Lab record submitted ("${file.name}")`);
        await loadRecords();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Submission failed');
      } finally {
        setBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const openRecord = async (recordId: string) => {
    try {
      const { url } = await getLabRecordAccessUrlApi(examId, recordId, 'view');
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not open lab record');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelCls}>Examination</label>
          <select value={examId} onChange={(e) => setExamId(e.target.value)} className={inputCls}>
            {exams.length === 0 && <option value="">No examinations</option>}
            {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>Subject</label>
          <select value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })} className={inputCls}>
            <option value="">Select subject</option>
            {subjectIds.map((sid) => <option key={sid} value={sid}>{sid}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>Practical session (optional)</label>
          <select value={form.sessionId} onChange={(e) => setForm({ ...form, sessionId: e.target.value })} className={inputCls}>
            <option value="">Not linked</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>{s.date} · {s.shift}{s.submissionDeadline ? ` · deadline ${s.submissionDeadline}` : ''}</option>
            ))}
          </select>
        </div>
      </div>

      <Card title="Submit Lab Record" topAccent="amber">
        <p className="mb-2 text-xs text-slate-500">Upload your lab record file (PDF/DOC/DOCX/TXT/RTF/images, max 10 MB). If your record was returned for correction, uploading again resubmits it as a new version.</p>
        <input type="file" disabled={busy || !form.subjectId} onChange={(e) => void handleUpload(e.target.files?.[0] ?? null)} className="text-sm" />
        {busy && <span className="ml-2 text-xs text-slate-500">Uploading…</span>}
      </Card>

      <Card title="My Lab Records" topAccent="blue">
        {loading && <p className="text-sm text-slate-500">Loading lab records…</p>}
        {!loading && records.length === 0 && (
          <EmptyState title="No lab records yet" description="Submitted lab records will appear here with their verification status." />
        )}
        {records.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Subject</th><th className="px-3 py-2">File</th>
                  <th className="px-3 py-2">Version</th><th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Faculty remarks</th><th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2">{r.subject ? `${r.subject.code} — ${r.subject.name}` : r.subjectId}</td>
                    <td className="px-3 py-2">{r.fileName}</td>
                    <td className="px-3 py-2">v{r.version}</td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{r.status}</Badge></td>
                    <td className="px-3 py-2">{r.reviewRemarks ?? (r.status === 'RETURNED' ? 'Returned — see remarks' : '—')}</td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => void openRecord(r.id)} className="font-semibold text-[#0052CC] hover:underline">View</button>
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
