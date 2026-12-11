'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  RemunerationClaimApi,
  RemunerationClaimStatusApi,
  RemunerationDutyTypeApi,
  RemunerationEligibilityApi,
  RemunerationSummaryApi,
  apiRequest,
  createRemunerationClaimApi,
  getRemunerationClaimApi,
  getRemunerationEligibilityApi,
  getRemunerationSummaryApi,
  listRemunerationClaimsApi,
  transitionRemunerationClaimApi,
} from '@/lib/apiClient';

const STATUS_TONE: Record<string, BadgeTone> = {
  SUBMITTED: 'blue',
  UNDER_REVIEW: 'amber',
  APPROVED: 'green',
  REJECTED: 'red',
  REVERSED: 'amber',
};
const ALL_STATUSES: RemunerationClaimStatusApi[] = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'REVERSED'];
const ALL_DUTY_TYPES: RemunerationDutyTypeApi[] = ['INVIGILATION', 'EVALUATION', 'PRACTICAL_EXAMINER'];

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption { id: string; name: string; status: string }

function inr(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function RemunerationPanel({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const rawRole = (currentUser as { role?: string } | null)?.role ?? '';
  const role = rawRole === 'exam' ? 'EXAMINATION' : rawRole === 'admin' ? 'SUPER_ADMIN' : rawRole === 'faculty' ? 'FACULTY' : rawRole === 'accounts' ? 'ACCOUNTS' : rawRole.toUpperCase();
  const canVerify = role === 'EXAMINATION' || role === 'SUPER_ADMIN';
  const canApprove = role === 'ACCOUNTS' || role === 'SUPER_ADMIN';
  const canReverse = role === 'SUPER_ADMIN';

  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [claims, setClaims] = useState<RemunerationClaimApi[]>([]);
  const [summary, setSummary] = useState<RemunerationSummaryApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [dutyTypeFilter, setDutyTypeFilter] = useState('');
  const [search, setSearch] = useState('');

  const [detail, setDetail] = useState<RemunerationClaimApi | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({ facultyId: '', dutyType: 'INVIGILATION' as RemunerationDutyTypeApi, dutyId: '', amountPaise: '', rateReference: '', notes: '' });
  const [eligibility, setEligibility] = useState<RemunerationEligibilityApi | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);

  const loadClaims = useCallback(async () => {
    if (!examId) return;
    try {
      const [rows, sum] = await Promise.all([
        listRemunerationClaimsApi(examId, {
          status: statusFilter || undefined,
          dutyType: dutyTypeFilter || undefined,
          search: search.trim() || undefined,
        }),
        getRemunerationSummaryApi(examId),
      ]);
      setError(null);
      setClaims(Array.isArray(rows) ? rows : []);
      setSummary(sum);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load remuneration claims';
      setError(msg);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [examId, statusFilter, dutyTypeFilter, search, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadClaims(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadClaims]);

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

  const checkEligibility = async () => {
    if (!examId || !form.facultyId || !form.dutyId) { onToast('Select examination, examiner and duty first'); return; }
    setEligibilityLoading(true);
    try {
      const el = await getRemunerationEligibilityApi(examId, form.dutyType, form.dutyId.trim(), form.facultyId.trim());
      setEligibility(el);
      // Do NOT auto-fill the amount field with the suggested rate amount: a
      // submitted amountPaise is recorded by the backend as a MANUAL claim,
      // whereas leaving it blank correctly uses the configured rate
      // (RATE_CONFIGURED with a unit-rate snapshot). The suggested amount is
      // shown in the eligibility message below for reference.
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Eligibility check failed');
    } finally {
      setEligibilityLoading(false);
    }
  };

  const openDetail = useCallback(async (claimId: string) => {
    if (!examId) return;
    setDetailLoading(true);
    try {
      setDetail(await getRemunerationClaimApi(examId, claimId));
      setRemarks('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load claim');
    } finally {
      setDetailLoading(false);
    }
  }, [examId, onToast]);

  const refresh = useCallback(async () => {
    await loadClaims();
    if (detail) await openDetail(detail.id);
  }, [loadClaims, detail, openDetail]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.facultyId || !form.dutyId) { onToast('Enter examiner and duty ID'); return; }
    setBusy(true);
    try {
      const created = await createRemunerationClaimApi(examId, {
        facultyId: form.facultyId.trim(),
        dutyType: form.dutyType,
        dutyId: form.dutyId.trim(),
        amountPaise: form.amountPaise ? Number(form.amountPaise) : undefined,
        rateReference: form.rateReference.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      onToast(`Remuneration claim ${created.claimReference} submitted`);
      setForm({ facultyId: '', dutyType: 'INVIGILATION', dutyId: '', amountPaise: '', rateReference: '', notes: '' });
      setEligibility(null);
      await loadClaims();
      await openDetail(created.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create remuneration claim');
    } finally {
      setBusy(false);
    }
  };

  const doTransition = async (toStatus: RemunerationClaimStatusApi, confirmMsg?: string) => {
    if (!detail) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true);
    try {
      await transitionRemunerationClaimApi(examId, detail.id, {
        toStatus, remarks: remarks.trim() || undefined,
      });
      onToast(`Claim moved to ${toStatus}`);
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
        title="Examiner Remuneration"
        description="Claims linked to completed duties (invigilation with hall attendance, completed evaluation batches, completed practical sessions). Amounts use an institution-configured rate when available, otherwise an approved manual amount verified at approval. Payment itself is executed outside this portal."
      />

      <Card title="Remuneration Claims" topAccent="amber">
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className={labelCls}>Examination</label>
            <Select value={examId} onChange={(e) => { setExamId(e.target.value); setDetail(null); setEligibility(null); }} className={inputCls}>
              {exams.length === 0 && <option value="">No examinations</option>}
              {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
          </div>
          <div>
            <label className={labelCls}>Duty Type</label>
            <Select value={dutyTypeFilter} onChange={(e) => setDutyTypeFilter(e.target.value)} className={inputCls}>
              <option value="">All duty types</option>
              {ALL_DUTY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
          </div>
          <div>
            <label className={labelCls}>Status</label>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
              <option value="">All statuses</option>
              {ALL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </div>
          <div>
            <label className={labelCls}>Search</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Reference, faculty code, name…" className={inputCls} />
          </div>
        </div>

        {summary && (
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Total claims</p><p className="text-lg font-semibold">{summary.totalClaims}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Approved total</p><p className="text-lg font-semibold">{inr(summary.approvedTotalPaise)}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Submitted / Under review</p><p className="text-lg font-semibold">{(summary.byStatus.SUBMITTED?.count ?? 0) + (summary.byStatus.UNDER_REVIEW?.count ?? 0)}</p></div>
            <div className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">Rejected / Reversed</p><p className="text-lg font-semibold">{(summary.byStatus.REJECTED?.count ?? 0) + (summary.byStatus.REVERSED?.count ?? 0)}</p></div>
          </div>
        )}

        {loading && <p className="text-sm text-slate-500">Loading…</p>}
        {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
        {!loading && claims.length === 0 && (
          <EmptyState title="No remuneration claims" description="No claims exist for this examination with the current filters." />
        )}
        {claims.length > 0 && (
          <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Reference</th><th className="px-3 py-2">Examiner</th>
                  <th className="px-3 py-2">Duty</th><th className="px-3 py-2">Qty</th>
                  <th className="px-3 py-2">Amount</th><th className="px-3 py-2">Basis</th><th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {claims.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => void openDetail(c.id)}>
                    <td className="px-3 py-2 font-semibold">{c.claimReference}</td>
                    <td className="px-3 py-2">{c.faculty ? `${c.faculty.facultyCode} — ${c.faculty.name}` : c.facultyId}</td>
                    <td className="px-3 py-2">{c.dutyType} ({c.dutyRole}){c.dutyDate ? ` · ${c.dutyDate}` : ''}</td>
                    <td className="px-3 py-2">{c.quantity}</td>
                    <td className="px-3 py-2 font-semibold">{inr(c.amountPaise)}</td>
                    <td className="px-3 py-2">{c.calculationBasis === 'RATE_CONFIGURED' ? `Rate ${c.unitPaiseSnapshot != null ? inr(c.unitPaiseSnapshot) : ''}` : 'Manual'}</td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[c.status] ?? 'blue'}>{c.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
          </TableWrap>
        )}
      </Card>

      <Card title="New Remuneration Claim" topAccent="amber">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={labelCls}>Examiner Faculty ID</label>
              <input value={form.facultyId} onChange={(e) => setForm((f) => ({ ...f, facultyId: e.target.value }))} className={inputCls} placeholder="Faculty record ID" />
            </div>
            <div>
              <label className={labelCls}>Duty Type</label>
              <Select value={form.dutyType} onChange={(e) => setForm((f) => ({ ...f, dutyType: e.target.value as RemunerationDutyTypeApi }))} className={inputCls}>
                {ALL_DUTY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </div>
            <div>
              <label className={labelCls}>Duty ID</label>
              <input value={form.dutyId} onChange={(e) => setForm((f) => ({ ...f, dutyId: e.target.value }))} className={inputCls} placeholder="Duty / batch / session ID" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={labelCls}>Amount (paise, optional)</label>
              <input type="number" min={1} value={form.amountPaise} onChange={(e) => setForm((f) => ({ ...f, amountPaise: e.target.value }))} className={inputCls} placeholder="Blank = use configured rate" />
            </div>
            <div>
              <label className={labelCls}>Rate / Approval Reference</label>
              <input value={form.rateReference} onChange={(e) => setForm((f) => ({ ...f, rateReference: e.target.value }))} className={inputCls} placeholder="Institution rate order reference" />
            </div>
            <div>
              <label className={labelCls}>Notes</label>
              <input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className={inputCls} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={eligibilityLoading || busy} onClick={() => void checkEligibility()} className="rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {eligibilityLoading ? 'Checking…' : 'Check Eligibility'}
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              Submit Claim
            </button>
          </div>
          {eligibility && (
            <p className={`text-sm ${eligibility.eligible ? 'text-emerald-700' : 'text-red-600'}`}>
              {eligibility.eligible
                ? `Eligible: ${eligibility.dutyType} as ${eligibility.dutyRole}, quantity ${eligibility.quantity}${eligibility.configuredRatePaise != null ? `, configured rate ${inr(eligibility.configuredRatePaise)}, suggested ${eligibility.suggestedAmountPaise != null ? inr(eligibility.suggestedAmountPaise) : ''}` : ', no rate configured — enter an approved manual amount'}.`
                : `Not eligible: ${eligibility.reason}`}
            </p>
          )}
        </form>
      </Card>

      {detailLoading && <p className="text-sm text-slate-500">Loading claim…</p>}
      {detail && (
        <Card title={`Claim ${detail.claimReference}`} topAccent="amber">
          <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            <p><strong>Examiner:</strong> {detail.faculty ? `${detail.faculty.facultyCode} — ${detail.faculty.name}` : detail.facultyId}</p>
            <p><strong>Status:</strong> <Badge tone={STATUS_TONE[detail.status] ?? 'blue'}>{detail.status}</Badge></p>
            <p><strong>Duty:</strong> {detail.dutyType} · {detail.dutyRole}{detail.dutyDate ? ` · ${detail.dutyDate}` : ''}</p>
            <p><strong>Subject:</strong> {detail.subject ? `${detail.subject.code} — ${detail.subject.name}` : detail.subjectId ?? '—'}</p>
            <p><strong>Quantity:</strong> {detail.quantity}{detail.dutyType === 'EVALUATION' ? ' evaluated script(s)' : ''}</p>
            <p><strong>Amount:</strong> {inr(detail.amountPaise)} ({detail.calculationBasis === 'RATE_CONFIGURED' ? `rate ${detail.unitPaiseSnapshot != null ? inr(detail.unitPaiseSnapshot) : ''} × ${detail.quantity}` : 'manual amount'})</p>
            {detail.rateReference && <p><strong>Rate reference:</strong> {detail.rateReference}</p>}
            {detail.claimNotes && <p><strong>Claim notes:</strong> {detail.claimNotes}</p>}
            {detail.reviewRemarks && <p><strong>Review remarks:</strong> {detail.reviewRemarks}</p>}
            {detail.reversalReason && <p><strong>Reversal reason:</strong> {detail.reversalReason} (by {detail.reversedByName ?? ''})</p>}
          </div>

          <div className="mt-4 border-t pt-3">
            <label className={labelCls}>Remarks (required for rejection / reversal)</label>
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Remarks…" className={inputCls} />
            <div className="mt-3 flex flex-wrap gap-2">
              {detail.status === 'SUBMITTED' && canVerify && (
                <button type="button" disabled={busy} onClick={() => void doTransition('UNDER_REVIEW')} className="rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Verify (Under Review)</button>
              )}
              {(detail.status === 'SUBMITTED' || detail.status === 'UNDER_REVIEW') && canApprove && (
                <>
                  {detail.status === 'UNDER_REVIEW' && (
                    <button type="button" disabled={busy} onClick={() => void doTransition('APPROVED', 'Approve this remuneration claim?')} className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve</button>
                  )}
                  <button type="button" disabled={busy} onClick={() => void doTransition('REJECTED', 'Reject this claim?')} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Reject</button>
                </>
              )}
              {detail.status === 'APPROVED' && canReverse && (
                <button type="button" disabled={busy} onClick={() => void doTransition('REVERSED', 'Reverse this approval?')} className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Reverse Approval</button>
              )}
            </div>
          </div>

          {detail.history && detail.history.length > 0 && (
            <div className="mt-4 border-t pt-3">
              <p className="mb-2 text-xs font-semibold uppercase text-slate-500">History</p>
              <ul className="space-y-1 text-xs text-slate-600">
                {detail.history.map((h) => (
                  <li key={h.id}>{new Date(h.createdAt).toLocaleString()} — {h.action}{h.toStatus ? ` → ${h.toStatus}` : ''} by {h.actorName}{h.notes ? `: ${h.notes}` : ''}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
