'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, TableWrap, Select } from '@/components/ui/SharedUI';
import {
  ExaminerWorkspaceApi,
  RemunerationClaimApi,
  RemunerationDutyTypeApi,
  RemunerationEligibilityApi,
  RemunerationSummaryApi,
  apiRequest,
  createRemunerationClaimApi,
  getExaminerWorkspaceApi,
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
  const [workspace, setWorkspace] = useState<ExaminerWorkspaceApi | null>(null);
  const [claims, setClaims] = useState<RemunerationClaimApi[]>([]);
  const [summary, setSummary] = useState<RemunerationSummaryApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    dutyType: 'INVIGILATION' as RemunerationDutyTypeApi,
    dutyId: '',
    amountRupees: '',
    rateReference: '',
    notes: '',
  });
  const [eligibility, setEligibility] = useState<RemunerationEligibilityApi | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);

  const load = useCallback(async () => {
    if (!examId) {
      setLoading(false);
      return;
    }
    setLoading(true);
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
        const [res, ws] = await Promise.all([
          apiRequest<ExamOption[] | { exams?: ExamOption[]; data?: ExamOption[] }>('/examinations?page=1&limit=100'),
          getExaminerWorkspaceApi().catch(() => null),
        ]);
        if (cancelled) return;
        const list: ExamOption[] = Array.isArray(res) ? res : res?.exams ?? res?.data ?? [];
        setExams(list);
        setWorkspace(ws);
        if (list.length > 0) {
          setExamId((prev) => prev || list[0].id);
        } else {
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLoading(false);
          onToast(err instanceof Error ? err.message : 'Failed to load examinations');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [onToast]);

  const dutyOptions = useMemo(() => {
    if (!workspace || !examId) return [];
    if (form.dutyType === 'INVIGILATION') {
      return (workspace.invigilationDuties ?? [])
        .filter((d) => String(d.examId ?? (d.exam as { id?: string } | undefined)?.id ?? '') === examId)
        .map((d) => {
          const room = d.room as { roomNumber?: string } | undefined;
          const sub = d.subject as { code?: string } | undefined;
          return {
            id: String(d.id ?? ''),
            label: `${String(d.date ?? '')} · ${String(d.shift ?? '')} · Room ${room?.roomNumber ?? '—'}${sub?.code ? ` · ${sub.code}` : ''} (${String(d.status ?? '')})`,
          };
        })
        .filter((o) => o.id);
    }
    if (form.dutyType === 'EVALUATION') {
      return (workspace.evaluationBatches ?? [])
        .filter((b) => String(b.examId ?? (b.exam as { id?: string } | undefined)?.id ?? '') === examId)
        .map((b) => {
          const sub = b.subject as { code?: string; name?: string } | undefined;
          return {
            id: String(b.id ?? ''),
            label: `${sub?.code ?? 'Subject'} — ${String(b.evaluatedCount ?? 0)}/${String(b.totalScripts ?? b.scriptCount ?? 0)} scripts (${String(b.status ?? '')})`,
          };
        })
        .filter((o) => o.id);
    }
    return (workspace.practicalSessions ?? [])
      .filter((p) => String(p.examId ?? '') === examId)
      .map((p) => {
        const sub = p.subject as { code?: string } | undefined;
        return {
          id: String(p.id ?? ''),
          label: `${sub?.code ?? 'Practical'} · ${String(p.date ?? '')} ${String(p.shift ?? '')} (${String(p.status ?? '')})`,
        };
      })
      .filter((o) => o.id);
  }, [workspace, examId, form.dutyType]);

  const checkEligibility = async () => {
    if (!examId || !form.dutyId) { onToast('Select examination and duty first'); return; }
    setEligibilityLoading(true);
    try {
      const el = await getRemunerationEligibilityApi(examId, form.dutyType, form.dutyId.trim());
      setEligibility(el);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Eligibility check failed');
    } finally {
      setEligibilityLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examId || !form.dutyId.trim()) { onToast('Select examination and duty first'); return; }
    const rupeesNum = form.amountRupees.trim() === '' ? undefined : Number(form.amountRupees);
    if (rupeesNum !== undefined && (Number.isNaN(rupeesNum) || rupeesNum <= 0)) {
      onToast('Enter a valid positive amount in Rupees or leave blank to use the configured rate.');
      return;
    }
    setBusy(true);
    try {
      const created = await createRemunerationClaimApi(examId, {
        dutyType: form.dutyType,
        dutyId: form.dutyId.trim(),
        amountPaise: rupeesNum !== undefined ? Math.round(rupeesNum * 100) : undefined,
        rateReference: form.rateReference.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      onToast(`Remuneration claim ${created.claimReference} submitted`);
      setForm({ dutyType: form.dutyType, dutyId: '', amountRupees: '', rateReference: '', notes: '' });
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
        <label htmlFor="remun-exam" className={labelCls}>Examination</label>
        <Select
          id="remun-exam"
          value={examId}
          onChange={(e) => {
            setExamId(e.target.value);
            setForm((f) => ({ ...f, dutyId: '' }));
            setEligibility(null);
          }}
          className={inputCls}
        >
          {exams.length === 0 && <option value="">No examinations</option>}
          {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </Select>
      </div>

      <Card title="New Remuneration Claim" topAccent="amber">
        <p className="mb-3 text-xs text-slate-500">
          Claims are linked to your completed duties: invigilation duty with hall attendance submitted, a completed evaluation batch (quantity = evaluated scripts), or a completed practical session where you were the examiner. The Examination Cell verifies the duty and Accounts approves the amount; payment is disbursed outside this portal.
        </p>
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="remun-duty-type" className={labelCls}>Duty Type</label>
              <Select
                id="remun-duty-type"
                value={form.dutyType}
                onChange={(e) => {
                  setForm((f) => ({ ...f, dutyType: e.target.value as RemunerationDutyTypeApi, dutyId: '' }));
                  setEligibility(null);
                }}
                className={inputCls}
              >
                {ALL_DUTY_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
              </Select>
            </div>
            <div>
              <label htmlFor="remun-duty-id" className={labelCls}>Assigned Duty / Batch / Session</label>
              {dutyOptions.length > 0 ? (
                <Select
                  id="remun-duty-id"
                  value={form.dutyId}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, dutyId: e.target.value }));
                    setEligibility(null);
                  }}
                  className={inputCls}
                >
                  <option value="">Select {form.dutyType.toLowerCase().replace(/_/g, ' ')}...</option>
                  {dutyOptions.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </Select>
              ) : (
                <input
                  id="remun-duty-id"
                  value={form.dutyId}
                  onChange={(e) => setForm((f) => ({ ...f, dutyId: e.target.value }))}
                  className={inputCls}
                  placeholder="No duties found for this exam — enter duty ID"
                />
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="remun-amount-inr" className={labelCls}>Amount Claimed (₹, optional)</label>
              <input
                id="remun-amount-inr"
                type="number"
                min={1}
                step="0.01"
                value={form.amountRupees}
                onChange={(e) => setForm((f) => ({ ...f, amountRupees: e.target.value }))}
                className={inputCls}
                placeholder="Blank = use configured rate"
              />
            </div>
            <div>
              <label htmlFor="remun-rate-ref" className={labelCls}>Rate / Approval Reference</label>
              <input
                id="remun-rate-ref"
                value={form.rateReference}
                onChange={(e) => setForm((f) => ({ ...f, rateReference: e.target.value }))}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="remun-notes" className={labelCls}>Notes</label>
              <input
                id="remun-notes"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={eligibilityLoading || busy || !examId} onClick={() => void checkEligibility()} className="rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {eligibilityLoading ? 'Checking…' : 'Check Eligibility'}
            </button>
            <button type="submit" disabled={busy || !examId} className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              Submit Claim
            </button>
          </div>
          {eligibility && (
            <p className={`text-sm ${eligibility.eligible ? 'text-emerald-700' : 'text-red-600'}`}>
              {eligibility.eligible
                ? `Eligible: ${eligibility.dutyType} as ${eligibility.dutyRole}, quantity ${eligibility.quantity}${eligibility.configuredRatePaise != null ? `, configured rate ${inr(eligibility.configuredRatePaise)}, suggested ${eligibility.suggestedAmountPaise != null ? inr(eligibility.suggestedAmountPaise) : ''}` : ', no rate configured — enter the amount claimed in ₹ for verification'}.`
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
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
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
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
