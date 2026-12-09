'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  GraceEligibilityApi,
  GraceMarkRequestApi,
  GraceMarkRequestStatusApi,
  apiRequest,
  createGraceMarkRequestApi,
  getGraceEligibilityApi,
  getGraceMarkRequestApi,
  listExamRegistrationsApi,
  listGraceMarkRequestsApi,
  listStudentsAdminApi,
  transitionGraceMarkRequestApi,
} from '@/lib/apiClient';

const STATUS_TONE: Record<string, BadgeTone> = {
  REQUESTED: 'blue',
  APPROVED: 'purple',
  REJECTED: 'red',
  APPLIED: 'green',
  REVERSED: 'amber',
};
const ALL_STATUSES: GraceMarkRequestStatusApi[] = ['REQUESTED', 'APPROVED', 'REJECTED', 'APPLIED', 'REVERSED'];

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption {
  id: string; name: string; status: string;
  subjects?: Array<{ subjectId: string; subject?: { id: string; code: string; name: string } }>;
}
interface StudentOption { id: string; rollNumber: string; name: string }

export function GraceMarkPanel({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const role = (currentUser as { role?: string } | null)?.role ?? '';
  const canDecide = role === 'SUPER_ADMIN';

  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [studentsById, setStudentsById] = useState<Record<string, StudentOption>>({});
  const [registeredIds, setRegisteredIds] = useState<string[]>([]);
  const [requests, setRequests] = useState<GraceMarkRequestApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [search, setSearch] = useState('');

  const [detail, setDetail] = useState<GraceMarkRequestApi | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({ studentId: '', subjectId: '', requestedGraceMarks: '', regulationReference: '', reason: '' });
  const [eligibility, setEligibility] = useState<GraceEligibilityApi | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);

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
      const rows = await listGraceMarkRequestsApi(examId, {
        status: statusFilter || undefined,
        subjectId: subjectFilter || undefined,
        search: search.trim() || undefined,
      });
      setError(null);
      setRequests(Array.isArray(rows) ? rows : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load grace mark requests';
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
      const [examsRes, studentsRes] = await Promise.allSettled([
        apiRequest<ExamOption[] | { exams?: ExamOption[]; data?: ExamOption[] }>('/examinations?page=1&limit=100'),
        listStudentsAdminApi(200),
      ]);
      if (cancelled) return;
      if (examsRes.status === 'fulfilled') {
        const res = examsRes.value;
        const list: ExamOption[] = Array.isArray(res) ? res : res?.exams ?? res?.data ?? [];
        setExams(list);
        if (list.length > 0) setExamId((prev) => prev || list[0].id);
      }
      if (studentsRes.status === 'fulfilled') {
        const map: Record<string, StudentOption> = {};
        (studentsRes.value?.data ?? []).forEach((s) => { map[s.id] = s; });
        setStudentsById(map);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!examId) return;
    let cancelled = false;
    (async () => {
      try {
        const rows = await listExamRegistrationsApi(examId);
        if (!cancelled) setRegisteredIds((rows ?? []).filter((r) => r.status !== 'WITHDRAWN').map((r) => r.studentId));
      } catch { /* student picker falls back to all loaded students */ }
    })();
    return () => { cancelled = true; };
  }, [examId]);

  const studentLabel = (id: string) => {
    const s = studentsById[id];
    return s ? `${s.rollNumber} — ${s.name}` : id;
  };

  const checkEligibility = async () => {
    if (!examId || !form.studentId || !form.subjectId) { onToast('Select examination, student and subject first'); return; }
    setEligibilityLoading(true);
    try {
      const el = await getGraceEligibilityApi(examId, form.studentId, form.subjectId);
      setEligibility(el);
      if (el.eligible && el.requiredGraceMarks != null) {
        setForm((f) => ({ ...f, requestedGraceMarks: String(el.requiredGraceMarks) }));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Eligibility check failed');
    } finally {
      setEligibilityLoading(false);
    }
  };

  const openDetail = useCallback(async (requestId: string) => {
    if (!examId) return;
    setDetailLoading(true);
    try {
      setDetail(await getGraceMarkRequestApi(examId, requestId));
      setRemarks('');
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.studentId || !form.subjectId) { onToast('Select a student and subject'); return; }
    setBusy(true);
    try {
      const created = await createGraceMarkRequestApi(examId, {
        studentId: form.studentId,
        subjectId: form.subjectId,
        requestedGraceMarks: form.requestedGraceMarks ? Number(form.requestedGraceMarks) : undefined,
        regulationReference: form.regulationReference.trim() || undefined,
        reason: form.reason.trim() || undefined,
      });
      onToast(`Grace request ${created.requestReference} created`);
      setForm({ studentId: '', subjectId: '', requestedGraceMarks: '', regulationReference: '', reason: '' });
      setEligibility(null);
      await loadRequests();
      await openDetail(created.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create grace request');
    } finally {
      setBusy(false);
    }
  };

  const studentOptions = useMemo(() => {
    const ids = registeredIds.length > 0 ? registeredIds : Object.keys(studentsById);
    return Array.from(new Set(ids)).map((id) => ({ id, label: studentLabel(id) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registeredIds, studentsById]);

  const doTransition = async (toStatus: GraceMarkRequestStatusApi, confirmMsg?: string) => {
    if (!detail) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true);
    try {
      await transitionGraceMarkRequestApi(examId, detail.id, {
        toStatus, remarks: remarks.trim() || undefined,
      });
      onToast(`Request moved to ${toStatus}`);
      setRemarks('');
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Transition failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Grace Marks"
        description="Shortfall-to-pass grace derived from each subject's existing passing marks. Original marks are preserved; approval is by an authorised administrator."
      />

      <Card title="Grace Mark Requests" topAccent="amber">
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className={labelCls}>Examination</label>
            <select value={examId} onChange={(e) => { setExamId(e.target.value); setDetail(null); setEligibility(null); }} className={inputCls}>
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
              {ALL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Search</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, roll no, student…" className={inputCls} />
          </div>
        </div>

        {loading && <p className="text-sm text-slate-500">Loading grace mark requests…</p>}
        {error && <p className="text-sm text-red-600">Could not load requests: {error}</p>}
        {!loading && !error && requests.length === 0 && (
          <EmptyState title="No grace mark requests" description="Grace requests for this examination will appear here." />
        )}
        {requests.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Reference</th><th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Original → Adjusted</th>
                  <th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-semibold">{r.requestReference}</td>
                    <td className="px-3 py-2">{r.student ? `${r.student.rollNumber} — ${r.student.name}` : studentLabel(r.studentId)}</td>
                    <td className="px-3 py-2">{r.subject ? `${r.subject.code} — ${r.subject.name}` : r.subjectId}</td>
                    <td className="px-3 py-2">
                      {r.originalMarks} +{r.requestedGraceMarks}
                      {r.adjustedMarks != null ? ` = ${r.adjustedMarks}` : ''}
                      {r.resultingGrade ? ` (${r.resultingGrade})` : ''}
                    </td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[r.status] ?? 'slate'}>{r.status}</Badge></td>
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

      <Card title="New Grace Request" topAccent="blue">
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={labelCls}>Student</label>
            <select value={form.studentId} onChange={(e) => { setForm({ ...form, studentId: e.target.value }); setEligibility(null); }} required className={inputCls}>
              <option value="">Select student</option>
              {studentOptions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Subject</label>
            <select value={form.subjectId} onChange={(e) => { setForm({ ...form, subjectId: e.target.value }); setEligibility(null); }} required className={inputCls}>
              <option value="">Select subject</option>
              {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Requested grace (≤ shortfall)</label>
            <input type="number" min={1} value={form.requestedGraceMarks} onChange={(e) => setForm({ ...form, requestedGraceMarks: e.target.value })} className={inputCls} placeholder="Defaults to shortfall" />
          </div>
          <div>
            <label className={labelCls}>Regulation reference (optional)</label>
            <input value={form.regulationReference} onChange={(e) => setForm({ ...form, regulationReference: e.target.value })} className={inputCls} placeholder="As cited by the institution" />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Reason</label>
            <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={inputCls} />
          </div>
          <div className="flex items-end gap-2 sm:col-span-3">
            <button type="button" disabled={eligibilityLoading} onClick={() => void checkEligibility()} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50">
              {eligibilityLoading ? 'Checking…' : 'Check Eligibility'}
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-[#6B46C1] px-4 py-2 text-sm font-semibold text-white hover:bg-[#805AD5] disabled:opacity-50">
              Create Request
            </button>
          </div>
        </form>
        {eligibility && (
          <p className={`mt-3 text-xs ${eligibility.eligible ? 'text-green-700' : 'text-red-600'}`}>
            {eligibility.eligible
              ? `Eligible: original ${eligibility.originalMarks}, passing ${eligibility.passingMarks}, shortfall ${eligibility.requiredGraceMarks} grace mark(s) required.`
              : `Not eligible: ${eligibility.reason ?? 'see server message'}`}
          </p>
        )}
      </Card>

      {(detail || detailLoading) && (
        <Card title={detail ? `Request ${detail.requestReference}` : 'Loading…'} topAccent="green">
          {!detail && detailLoading && <p className="text-sm text-slate-500">Loading request…</p>}
          {detail && (
            <div className="space-y-4 text-sm text-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[detail.status] ?? 'slate'}>{detail.status}</Badge>
                <span className="text-xs text-slate-500">
                  {detail.student ? `${detail.student.rollNumber} — ${detail.student.name}` : studentLabel(detail.studentId)}
                  {detail.subject ? ` · ${detail.subject.code} — ${detail.subject.name}` : ''}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
                <p><strong>Original marks:</strong> {detail.originalMarks}</p>
                <p><strong>Passing marks (snapshot):</strong> {detail.passingMarksSnapshot}</p>
                <p><strong>Required grace (shortfall):</strong> {detail.requiredGraceMarks}</p>
                <p><strong>Requested grace:</strong> +{detail.requestedGraceMarks}</p>
                {detail.adjustedMarks != null && (
                  <>
                    <p><strong>Adjusted marks:</strong> {detail.adjustedMarks}</p>
                    <p><strong>Resulting grade:</strong> {detail.resultingGrade} ({detail.resultingPassed ? 'PASS' : 'FAIL'})</p>
                  </>
                )}
                {detail.regulationReference && <p><strong>Regulation:</strong> {detail.regulationReference}</p>}
                {detail.reason && <p><strong>Reason:</strong> {detail.reason}</p>}
                {detail.reviewRemarks && <p><strong>Review remarks:</strong> {detail.reviewRemarks}</p>}
                {detail.reversalReason && <p><strong>Reversal reason:</strong> {detail.reversalReason}</p>}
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
                <div>
                  <label className={labelCls}>Remarks (required to reject / reverse)</label>
                  <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-wrap gap-2">
                  {detail.status === 'REQUESTED' && (
                    canDecide ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => void doTransition('APPROVED')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Approve</button>
                        <button type="button" disabled={busy || !remarks.trim()} onClick={() => void doTransition('REJECTED')} className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Reject</button>
                      </>
                    ) : (
                      <p className="text-xs text-slate-500">Approval/rejection is reserved for an authorised administrator (SUPER_ADMIN).</p>
                    )
                  )}
                  {detail.status === 'APPROVED' && (
                    <button type="button" disabled={busy} onClick={() => void doTransition('APPLIED', `Apply +${detail.requestedGraceMarks} grace mark(s)? Original marks are preserved on the record.`)} className="rounded-lg bg-green-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Apply Grace Marks</button>
                  )}
                  {detail.status === 'APPLIED' && (
                    canDecide ? (
                      <button type="button" disabled={busy || !remarks.trim()} onClick={() => void doTransition('REVERSED', 'Reverse these grace marks and restore the original marks?')} className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-700 disabled:opacity-50">Reverse</button>
                    ) : (
                      <p className="text-xs text-slate-500">Reversal is reserved for an authorised administrator (SUPER_ADMIN).</p>
                    )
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
