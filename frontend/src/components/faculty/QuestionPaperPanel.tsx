'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  QuestionPaperApi,
  QuestionPaperStatusApi,
  apiRequest,
  createQuestionPaperApi,
  getQuestionPaperAccessUrlApi,
  getQuestionPaperApi,
  listExamTimetableSlotsApi,
  listQuestionPapersApi,
  transitionQuestionPaperApi,
  uploadQuestionPaperVersionApi,
} from '@/lib/apiClient';

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  APPROVED: 'Approved',
  REVISION_REQUIRED: 'Revision Required',
  REJECTED: 'Rejected',
};
const STATUS_TONE: Record<string, BadgeTone> = {
  DRAFT: 'slate',
  SUBMITTED: 'blue',
  UNDER_REVIEW: 'cyan',
  APPROVED: 'green',
  REVISION_REQUIRED: 'amber',
  REJECTED: 'red',
};
const ALL_STATUSES: QuestionPaperStatusApi[] = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REVISION_REQUIRED', 'REJECTED'];

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption {
  id: string; name: string; status: string;
  subjects?: Array<{ subjectId: string; subject?: { id: string; code: string; name: string } }>;
}
interface SlotOption { id: string; subjectId: string; date: string; shift: string }

export function QuestionPaperPanel({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const role = (currentUser as { role?: string } | null)?.role ?? '';
  const isStaff = role === 'EXAMINATION' || role === 'SUPER_ADMIN';
  const canDecide = role === 'SUPER_ADMIN';
  const isFaculty = role === 'FACULTY';

  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [papers, setPapers] = useState<QuestionPaperApi[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [search, setSearch] = useState('');

  const [detail, setDetail] = useState<QuestionPaperApi | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [createForm, setCreateForm] = useState({ subjectId: '', slotId: '', title: '' });
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [acting, setActing] = useState(false);

  const subjectOptions = useMemo(() => {
    const exam = exams.find((e) => e.id === examId);
    const seen = new Set<string>();
    return (exam?.subjects ?? [])
      .map((s) => s.subject ?? ({ id: s.subjectId, code: s.subjectId, name: s.subjectId } as { id: string; code: string; name: string }))
      .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  }, [exams, examId]);

  const loadPapers = useCallback(async () => {
    if (!examId) return;
    try {
      const list = await listQuestionPapersApi(examId, {
        status: statusFilter || undefined,
        subjectId: subjectFilter || undefined,
        search: search.trim() || undefined,
      });
      setError(null);
      setPapers(Array.isArray(list) ? list : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load question papers';
      setError(msg);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [examId, statusFilter, subjectFilter, search, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadPapers(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadPapers]);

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
      try {
        const rows = await listExamTimetableSlotsApi(examId);
        if (!cancelled) setSlots(rows ?? []);
      } catch { /* slots are optional */ }
    })();
    return () => { cancelled = true; };
  }, [examId]);

  const openDetail = useCallback(async (paperId: string) => {
    if (!examId) return;
    setDetailLoading(true);
    try {
      setDetail(await getQuestionPaperApi(examId, paperId));
      setRemarks('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load question paper');
    } finally {
      setDetailLoading(false);
    }
  }, [examId, onToast]);

  const refreshDetailAndList = useCallback(async () => {
    if (detail) await openDetail(detail.id);
    await loadPapers();
  }, [detail, openDetail, loadPapers]);

  const currentVersion = detail?.versions?.[0] ?? null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examId || !createForm.subjectId) { onToast('Select an examination and subject'); return; }
    setCreating(true);
    try {
      const created = await createQuestionPaperApi(examId, {
        subjectId: createForm.subjectId,
        slotId: createForm.slotId || undefined,
        title: createForm.title.trim() || undefined,
      });
      onToast('Question paper created — upload the first version below');
      setCreateForm({ subjectId: '', slotId: '', title: '' });
      await loadPapers();
      await openDetail(created.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create question paper');
    } finally {
      setCreating(false);
    }
  };

  const handleUpload = async (file: File | null) => {
    if (!detail || !file) return;
    setUploading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = String(reader.result ?? '');
        const base64 = result.includes(',') ? result.split(',').slice(1).join(',') : result;
        await uploadQuestionPaperVersionApi(examId, detail.id, {
          fileName: file.name, contentBase64: base64, mimeType: file.type || undefined,
        });
        onToast(`Version uploaded ("${file.name}")`);
        await refreshDetailAndList();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Upload failed');
      } finally {
        setUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const doTransition = async (toStatus: QuestionPaperStatusApi, confirmMsg?: string) => {
    if (!detail) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setActing(true);
    try {
      await transitionQuestionPaperApi(examId, detail.id, {
        toStatus, remarks: remarks.trim() || undefined,
      });
      onToast(`Paper moved to ${STATUS_LABEL[toStatus]}`);
      setRemarks('');
      await refreshDetailAndList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Transition failed');
    } finally {
      setActing(false);
    }
  };

  const openVersion = async (versionId: string, disposition: 'view' | 'download') => {
    if (!detail) return;
    try {
      const { url } = await getQuestionPaperAccessUrlApi(examId, detail.id, versionId, disposition);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not open paper file');
    }
  };

  const canUploadAny = Boolean(detail && (!currentVersion || currentVersion.status === 'REVISION_REQUIRED'));

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Question Papers"
        description="Secure setter uploads with moderation. Files are stored privately and opened only through short-lived signed links; no storage credentials are exposed."
      />

      <Card title="Question Papers" topAccent="blue">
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
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Title, subject code, setter…" className={inputCls} />
          </div>
        </div>

        {loading && <p className="text-sm text-slate-500">Loading question papers…</p>}
        {error && <p className="text-sm text-red-600">Could not load question papers: {error}</p>}
        {!loading && !error && papers.length === 0 && (
          <EmptyState title="No question papers" description="No papers match the current filters for this examination." />
        )}
        {papers.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Title</th>
                  <th className="px-3 py-2">Setter</th><th className="px-3 py-2">Current Version</th>
                  <th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {papers.map((p) => {
                  const v = p.versions?.[0];
                  return (
                    <tr key={p.id}>
                      <td className="px-3 py-2 font-semibold">{p.subject ? `${p.subject.code} — ${p.subject.name}` : p.subjectId}</td>
                      <td className="px-3 py-2">{p.title ?? '—'}</td>
                      <td className="px-3 py-2">{p.setterFaculty?.name ?? p.createdByName}</td>
                      <td className="px-3 py-2">{v ? `v${v.versionNumber}` : '—'}</td>
                      <td className="px-3 py-2"><Badge tone={STATUS_TONE[p.status] ?? 'slate'}>{STATUS_LABEL[p.status] ?? p.status}</Badge></td>
                      <td className="px-3 py-2 text-right">
                        <button type="button" onClick={() => void openDetail(p.id)} className="font-semibold text-[#0052CC] hover:underline">View</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      {(isStaff || isFaculty) && (
        <Card title="New Question Paper" topAccent="amber">
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={labelCls}>Subject</label>
              <select value={createForm.subjectId} onChange={(e) => setCreateForm({ ...createForm, subjectId: e.target.value })} required className={inputCls}>
                <option value="">Select subject</option>
                {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Timetable slot (optional)</label>
              <select value={createForm.slotId} onChange={(e) => setCreateForm({ ...createForm, slotId: e.target.value })} className={inputCls}>
                <option value="">Not linked</option>
                {slots
                  .filter((s) => !createForm.subjectId || s.subjectId === createForm.subjectId)
                  .map((s) => <option key={s.id} value={s.id}>{s.date} · {s.shift}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Title (optional)</label>
              <input value={createForm.title} onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })} className={inputCls} />
            </div>
            <div className="flex justify-end sm:col-span-3">
              <button type="submit" disabled={creating} className="rounded-lg bg-[#6B46C1] px-4 py-2 text-sm font-semibold text-white hover:bg-[#805AD5] disabled:opacity-50">
                {creating ? 'Creating…' : 'Create Paper Record'}
              </button>
            </div>
          </form>
        </Card>
      )}

      {(detail || detailLoading) && (
        <Card title={detail ? `Question Paper — ${detail.subject ? `${detail.subject.code} — ${detail.subject.name}` : detail.subjectId}` : 'Loading…'} topAccent="cyan">
          {!detail && detailLoading && <p className="text-sm text-slate-500">Loading question paper…</p>}
          {detail && (
            <div className="space-y-5 text-sm text-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[detail.status] ?? 'slate'}>{STATUS_LABEL[detail.status] ?? detail.status}</Badge>
                <span className="text-xs text-slate-500">
                  Setter: {detail.setterFaculty?.name ?? detail.createdByName}
                  {detail.slot ? ` · Slot ${detail.slot.date} ${detail.slot.shift}` : ''}
                  {detail.title ? ` · ${detail.title}` : ''}
                </span>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Versions</h4>
                {(detail.versions ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">No file uploaded yet.</p>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {(detail.versions ?? []).map((v) => (
                      <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                        <span>
                          <strong>v{v.versionNumber}</strong> · {v.fileName}
                          <span className="text-slate-400"> · {v.status}{v.byteLength ? ` · ${v.byteLength} bytes` : ''} · sha256 {v.checksumSha256.slice(0, 12)}…</span>
                          {v.remarks && <span className="block text-slate-500">Moderation: {v.remarks}</span>}
                          {v.rejectedReason && <span className="block text-red-600">Rejected: {v.rejectedReason}</span>}
                        </span>
                        <span className="flex gap-2">
                          <button type="button" onClick={() => void openVersion(v.id, 'view')} className="font-semibold text-[#0052CC] hover:underline">View</button>
                          <button type="button" onClick={() => void openVersion(v.id, 'download')} className="font-semibold text-slate-600 hover:underline">Download</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {canUploadAny && (
                  <div className="mt-2">
                    <label className={labelCls}>Upload paper file (PDF/DOC/DOCX/TXT/RTF, max 10 MB)</label>
                    <input type="file" disabled={uploading} onChange={(e) => void handleUpload(e.target.files?.[0] ?? null)} className="text-xs" />
                    {uploading && <span className="ml-2 text-xs text-slate-500">Uploading…</span>}
                  </div>
                )}
                {detail && currentVersion && currentVersion.status !== 'REVISION_REQUIRED' && (detail.versions ?? []).length > 0 && (
                  <p className="mt-2 text-[11px] text-slate-500">A new version can be uploaded only for the initial draft or after a revision is requested.</p>
                )}
              </div>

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
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Moderation</h4>
                <div>
                  <label className={labelCls}>Remarks (required for revision request / rejection)</label>
                  <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-wrap gap-2">
                  {currentVersion?.status === 'DRAFT' && (
                    <button type="button" disabled={acting} onClick={() => void doTransition('SUBMITTED')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Submit Paper</button>
                  )}
                  {currentVersion?.status === 'SUBMITTED' && isStaff && (
                    <button type="button" disabled={acting} onClick={() => void doTransition('UNDER_REVIEW')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Start Review</button>
                  )}
                  {currentVersion?.status === 'UNDER_REVIEW' && isStaff && (
                    <>
                      <button type="button" disabled={acting || !remarks.trim()} onClick={() => void doTransition('REVISION_REQUIRED')} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-semibold disabled:opacity-50">Request Revision</button>
                      {canDecide ? (
                        <>
                          <button type="button" disabled={acting} onClick={() => void doTransition('APPROVED', 'Approve this question paper version? Approved versions are locked.')} className="rounded-lg bg-green-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Approve</button>
                          <button type="button" disabled={acting || !remarks.trim()} onClick={() => void doTransition('REJECTED', 'Reject this question paper version?')} className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Reject</button>
                        </>
                      ) : (
                        <p className="text-xs text-slate-500">Final approval/rejection is reserved for an authorised administrator (SUPER_ADMIN).</p>
                      )}
                    </>
                  )}
                  {!currentVersion && <p className="text-xs text-slate-500">Upload a file version before submitting for moderation.</p>}
                </div>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
