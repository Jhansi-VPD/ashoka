'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, TableWrap } from '@/components/ui/SharedUI';
import {
  RemunerationClaimApi,
  RemunerationDutyTypeApi,
  RemunerationEligibilityApi,
  RemunerationSummaryApi,
  apiRequest,
  createRemunerationClaimApi,
  getRemunerationEligibilityApi,
  getRemunerationSummaryApi,
  listRemunerationClaimsApi,
} from '@/lib/apiClient';

const STATUS_TONE: Record<string, BadgeTone> = {
  SUBMITTED: 'blue',
  UNDER_REVIEW: 'amber',
  APPROVED: 'green',
  REJECTED: 'red',
  REVERSED: 'amber',
};
const ALL_DUTY_TYPES: RemunerationDutyTypeApi[] = ['INVIGILATION', 'EVALUATION', 'PRACTICAL_EXAMINER'];

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption { id: string; name: string }

function inr(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function FacultyRemuneration({ onToast }: { onToast: (msg: string) => void }) {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [claims, setClaims] = useState<RemunerationClaimApi[]>([]);
  const [summary, setSummary] = useState<RemunerationSummaryApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({ dutyType: 'INVIGILATION' as RemunerationDutyTypeApi, dutyId: '', amountPaise: '', rateReference: '', notes: '' });
  const [eligibility, setEligibility] = useState<RemunerationEligibilityApi | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);

  const load = useCallback(async () => {
    if (!examId) return;
    try {
      const [rows, sum] = await Promise.all([
        listRemunerationClaimsApi(examId),
        getRemunerationSummaryApi(examId),
      ]);
      setClaims(Array.isArray(rows) ? rows : []);
      setSummary(sum);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load remuneration claims');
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

  const checkEligibility = async () => {
    if (!examId || !form.dutyId) { onToast('Select examination and duty first'); return; }
    setEligibilityLoading(true);
    try {
      const el = await getRemunerationEligibilityApi(examId, form.dutyType, form.dutyId.trim());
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.dutyId) { onToast('Enter the duty ID'); return; }
    setBusy(true);
    try {
      const created = await createRemunerationClaimApi(examId, {
        dutyType: form.dutyType,
        dutyId: form.dutyId.trim(),
        amountPaise: form.amountPaise ? Number(form.amountPaise) : undefined,
        rateReference: form.rateReference.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      onToast(`Remuneration claim ${created.claimReference} submitted`);
      setForm({ dutyType: 'INVIGILATION', dutyId: '', amountPaise: '', rateReference: '', notes: '' });
      setEligibility(null);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit claim');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="max-w-sm">
        <label className={labelCls}>Examination</label>
        <select value={examId} onChange={(e) => { setExamId(e.target.value); setEligibility(null); }} className={inputCls}>
          {exams.length === 0 && <option value="">No examinations</option>}
          {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </div>

      <Card title="New Remuneration Claim" topAccent="amber">
        <p className="mb-3 text-xs text-slate-500">
          Claims are linked to your completed duties: invigilation duty with hall attendance submitted, a completed evaluation batch (quantity = evaluated scripts), or a completed practical session where you were the examiner. The Examination Cell verifies the duty and Accounts approves the amount; payment is disbursed outside this portal.
        </p>
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Duty Type</label>
              <select value={form.dutyType} onChange={(e) => setForm((f) => ({ ...f, dutyType: e.target.value as RemunerationDutyTypeApi }))} className={inputCls}>
                {ALL_DUTY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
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
              <input value={form.rateReference} onChange={(e) => setForm((f) => ({ ...f, rateReference: e.target.value }))} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Notes</label>
              <input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className={inputCls} />
            </div>
          </div>
          <div className="flex items-center gap-3">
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
                ? `Eligible: ${eligibility.dutyType} as ${eligibility.dutyRole}, quantity ${eligibility.quantity}${eligibility.configuredRatePaise != null ? `, configured rate ${inr(eligibility.configuredRatePaise)}, suggested ${eligibility.suggestedAmountPaise != null ? inr(eligibility.suggestedAmountPaise) : ''}` : ', no rate configured — enter the amount claimed for verification'}.`
                : `Not eligible: ${eligibility.reason}`}
            </p>
          )}
        </form>
      </Card>

      <Card title="My Remuneration Claims" topAccent="amber">
        {summary && (
          <p className="mb-3 text-sm text-slate-600">
            {summary.totalClaims} claim(s) · Approved total: <strong>{inr(summary.approvedTotalPaise)}</strong>
          </p>
        )}
        {loading && <p className="text-sm text-slate-500">Loading…</p>}
        {!loading && claims.length === 0 && (
          <EmptyState title="No remuneration claims" description="You have not submitted any remuneration claims for this examination." />
        )}
        {claims.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Reference</th><th className="px-3 py-2">Duty</th>
                  <th className="px-3 py-2">Qty</th><th className="px-3 py-2">Amount</th>
                  <th className="px-3 py-2">Basis</th><th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {claims.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-semibold">{c.claimReference}</td>
                    <td className="px-3 py-2">{c.dutyType} ({c.dutyRole}){c.dutyDate ? ` · ${c.dutyDate}` : ''}</td>
                    <td className="px-3 py-2">{c.quantity}</td>
                    <td className="px-3 py-2 font-semibold">{inr(c.amountPaise)}</td>
                    <td className="px-3 py-2">{c.calculationBasis === 'RATE_CONFIGURED' ? 'Rate-configured' : 'Manual'}</td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[c.status] ?? 'blue'}>{c.status}</Badge></td>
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
