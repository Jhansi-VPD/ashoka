'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Award, Building2, Clock, CreditCard, ShieldCheck } from 'lucide-react';
import {
  createFeeExtensionRequestApi,
  EligibilityPrecheckApi,
  FeeExtensionRequestApi,
  getMyExamSeatingApi,
  getMyMarksMemosApi,
  getMyResultsApi,
  listMyFeeExtensionRequestsApi,
  precheckExamEligibilityApi,
} from '@/lib/apiClient';
import { Badge, Card, TableWrap } from '@/components/ui/SharedUI';

export function StudentExamGateAndSeatingPanel({
  activeExamId,
  refreshKey = 0,
  onToast,
}: {
  activeExamId?: string;
  refreshKey?: number;
  onToast: (msg: string) => void;
}) {
  const [precheck, setPrecheck] = useState<EligibilityPrecheckApi | null>(null);
  const [extensions, setExtensions] = useState<FeeExtensionRequestApi[]>([]);
  const [seating, setSeating] = useState<Awaited<ReturnType<typeof getMyExamSeatingApi>>>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reqDate, setReqDate] = useState('2026-12-12');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoadError(null);
      const [exts, seat] = await Promise.all([listMyFeeExtensionRequestsApi(), getMyExamSeatingApi()]);
      setExtensions(exts);
      setSeating(seat);
      if (activeExamId) {
        setPrecheck(await precheckExamEligibilityApi(activeExamId));
      } else {
        setPrecheck(null);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load examination gate data');
    }
  }, [activeExamId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!active) return;
        setLoadError(null);
        const [exts, seat] = await Promise.all([listMyFeeExtensionRequestsApi(), getMyExamSeatingApi()]);
        if (!active) return;
        setExtensions(exts);
        setSeating(seat);
        if (activeExamId) {
          const p = await precheckExamEligibilityApi(activeExamId);
          if (active) setPrecheck(p);
        } else if (active) {
          setPrecheck(null);
        }
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : 'Unable to load examination gate data');
      }
    })();
    return () => {
      active = false;
    };
  }, [activeExamId, refreshKey]);

  const handleSubmitExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setBusy(true);
    try {
      await createFeeExtensionRequestApi({
        examId: activeExamId,
        reason: reason.trim(),
        requestedPaymentDate: reqDate,
      });
      setReason('');
      onToast('Fee payment extension request submitted to Admin for review.');
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit fee extension request');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {loadError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {loadError}
        </div>
      )}
      {precheck && (
        <Card
          title={`Live Pre-Registration Eligibility Gate — ${precheck.examName}`}
          topAccent={precheck.eligibleToRegister ? 'green' : 'amber'}
          subtitle={`Attendance Required: ${precheck.requiredPct}% (Current: ${precheck.overallAttendancePct}%) · Outstanding Fee: Rs ${Math.round(precheck.outstandingFeePaise / 100)}`}
          action={
            <Badge tone={precheck.eligibleToRegister ? 'green' : 'amber'}>
              {precheck.eligibleToRegister ? 'Eligible to Register' : 'Action Required'}
            </Badge>
          }
        >
          {precheck.blockReasons.length > 0 && (
            <ul className="mb-3 space-y-1 text-xs text-rose-700 list-disc pl-4">
              {precheck.blockReasons.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}

          {precheck.outstandingFeePaise > 0 && (
            <form onSubmit={handleSubmitExtension} className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2 text-xs">
              <p className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                <CreditCard className="h-3.5 w-3.5" /> Request Fee Payment Extension (Does not bypass Accounts clearance before Hall Ticket)
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason for fee extension request..."
                  className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5"
                />
                <input
                  type="date"
                  value={reqDate}
                  onChange={(e) => setReqDate(e.target.value)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  Submit Extension Request
                </button>
              </div>
            </form>
          )}
        </Card>
      )}

      {extensions.length > 0 && (
        <Card title="My Fee Extension Requests" topAccent="cyan">
          <div className="space-y-2 text-xs">
            {extensions.map((ex) => (
              <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5">
                <div>
                  <p className="font-semibold text-slate-900">
                    Rs {Math.round(ex.outstandingPaise / 100)} · Requested payment date: {ex.requestedPaymentDate}
                  </p>
                  <p className="text-slate-600">{ex.reason}</p>
                  {ex.extendedDeadline && (
                    <p className="inline-flex items-center gap-1 text-emerald-700 font-medium mt-0.5">
                      <Clock className="h-3 w-3" /> Extended deadline: {ex.extendedDeadline} (Clear fee in Accounts before Hall Ticket release)
                    </p>
                  )}
                </div>
                <Badge tone={ex.status === 'APPROVED' ? 'green' : ex.status === 'REJECTED' ? 'red' : 'amber'}>
                  {ex.status}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {seating.length > 0 && (
        <Card title="Approved Exam Room & Seat Allocation" topAccent="blue">
          <TableWrap>
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Shift</th>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Block / Floor</th>
                <th className="px-3 py-2">Room / Building</th>
                <th className="px-3 py-2">Bench</th>
                <th className="px-3 py-2">Seat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {seating.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2">{s.slot.date}</td>
                  <td className="px-3 py-2">{s.slot.shift}</td>
                  <td className="px-3 py-2 font-medium text-slate-900">
                    {s.slot.subject.code} — {s.slot.subject.name}
                  </td>
                  <td className="px-3 py-2">{s.room.blockCode ?? '—'} · {s.room.floor ?? '—'}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" /> {s.room.roomNumber} ({s.room.building})
                    </span>
                  </td>
                  <td className="px-3 py-2">{s.benchNumber ?? (s.rowLabel ? `Bench ${s.rowLabel}` : '—')}</td>
                  <td className="px-3 py-2 font-mono font-bold text-[#0061F2]">{s.seatNumber}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
      )}
    </div>
  );
}

export function StudentSgpaMemosPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const [memos, setMemos] = useState<Awaited<ReturnType<typeof getMyMarksMemosApi>>>([]);
  const [records, setRecords] = useState<Awaited<ReturnType<typeof getMyResultsApi>>>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getMyMarksMemosApi(), getMyResultsApi()])
      .then(([m, r]) => {
        setMemos(m);
        setRecords(r);
        setLoadError(null);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load published results');
      });
  }, [refreshKey]);

  if (!loadError && memos.length === 0 && records.length === 0) return null;

  return (
    <Card
      title="Official Published SGPA & Marks Memos (Verified by Admin)"
      topAccent="green"
      subtitle="Weighted SGPA calculated from Internal + External combined grades and subject credits"
    >
      <div className="space-y-4">
        {loadError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {loadError}
          </div>
        )}
        {memos.map((m) => (
          <div key={m.id} className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-emerald-700" />
                <span className="font-bold text-slate-900">{m.exam.name}</span>
                <span className="font-mono text-slate-500">({m.memoNumber})</span>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="blue">SGPA: {m.sgpa != null ? m.sgpa.toFixed(2) : '—'}</Badge>
                <Badge tone={m.overallPass ? 'green' : 'red'}>
                  {m.overallPass ? 'PASS' : `BACKLOGS: ${m.backlogCount}`}
                </Badge>
                {m.signedUrl && (
                  <a
                    href={m.signedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md bg-[#0061F2] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0052CC]"
                  >
                    Download PDF
                  </a>
                )}
              </div>
            </div>
            <p className="inline-flex items-center gap-1.5 text-slate-600">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Credits Earned: {m.earnedCredits}/{m.totalCredits} · Total: {m.totalMarks}/{m.maxMarks} · Approved by {m.approvedBy ?? 'Admin'}
            </p>
          </div>
        ))}

        {records.length > 0 && (
          <TableWrap>
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Code</th>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Internal</th>
                <th className="px-3 py-2">External</th>
                <th className="px-3 py-2">Total</th>
                <th className="px-3 py-2">Grade</th>
                <th className="px-3 py-2">GP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {records.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-mono">{r.subject.code}</td>
                  <td className="px-3 py-2 font-medium text-slate-900">{r.subject.name}</td>
                  <td className="px-3 py-2">{r.internalMarks ?? '—'}</td>
                  <td className="px-3 py-2">{r.externalMarks ?? '—'}</td>
                  <td className="px-3 py-2 font-semibold">{r.marksObtained}/{r.maxMarks}</td>
                  <td className="px-3 py-2 font-bold">{r.grade}</td>
                  <td className="px-3 py-2">{r.gradePoints ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </div>
    </Card>
  );
}
