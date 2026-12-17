'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, ShieldAlert, Sparkles, Ticket } from 'lucide-react';
import {
  approveHallTicketsBatchApi,
  closeAndVerifyExamRegistrationsApi,
  ExamVerificationSummaryApi,
  generateHallTicketsBatchApi,
  generateNonAdjacentSeatingApi,
  getExamVerificationSummaryApi,
  getResultApprovalStatusApi,
  publishHallTicketsBatchApi,
  ResultApprovalStatusApi,
  validateExamSeatingApi,
  verifyAndSubmitResultsApi,
} from '@/lib/apiClient';
import { Badge, Card } from '@/components/ui/SharedUI';

export function ControllerStagesPanel({
  examId,
  stage,
  onToast,
  onUpdated,
}: {
  examId?: string;
  stage: 'registrations' | 'seating' | 'halltickets' | 'results';
  onToast: (msg: string) => void;
  onUpdated?: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [closingSummary, setClosingSummary] = useState<Awaited<ReturnType<typeof closeAndVerifyExamRegistrationsApi>> | null>(null);
  const [seatingCheck, setSeatingCheck] = useState<Awaited<ReturnType<typeof validateExamSeatingApi>> | null>(null);
  const [htSummary, setHtSummary] = useState<ExamVerificationSummaryApi | null>(null);
  const [resultStatus, setResultStatus] = useState<ResultApprovalStatusApi | null>(null);

  const loadData = useCallback(async () => {
    if (!examId) return;
    try {
      if (stage === 'seating') {
        setSeatingCheck(await validateExamSeatingApi(examId));
      } else if (stage === 'halltickets') {
        setHtSummary(await getExamVerificationSummaryApi(examId));
      } else if (stage === 'results') {
        setResultStatus(await getResultApprovalStatusApi(examId));
      }
    } catch {
      // Backend optional in local demo state
    }
  }, [examId, stage]);

  useEffect(() => {
    if (!examId) return;
    let active = true;
    (async () => {
      try {
        if (stage === 'seating') {
          const v = await validateExamSeatingApi(examId);
          if (active) setSeatingCheck(v);
        } else if (stage === 'halltickets') {
          const s = await getExamVerificationSummaryApi(examId);
          if (active) setHtSummary(s);
        } else if (stage === 'results') {
          const r = await getResultApprovalStatusApi(examId);
          if (active) setResultStatus(r);
        }
      } catch {
        // Backend optional in local demo state
      }
    })();
    return () => {
      active = false;
    };
  }, [examId, stage]);

  if (!examId) return null;

  if (stage === 'registrations') {
    return (
      <Card
        title="Backend Registration Closing & Automatic Verification (Stage 2)"
        topAccent="blue"
        subtitle="Closes registration window, re-verifies attendance + Accounts fee clearance, and surfaces non-registered students"
        action={
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await closeAndVerifyExamRegistrationsApi(examId);
                setClosingSummary(res);
                await onUpdated?.();
                onToast(`Verified ${res.summary.verifiedCount} registered candidates; ${res.summary.notRegisteredCount} class students not registered.`);
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to close & verify registrations on backend');
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
          >
            Close Registration & Run Batch Verification
          </button>
        }
      >
        {closingSummary ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
            <div className="rounded-lg bg-slate-50 p-2.5"><span className="text-slate-500">Registered</span><p className="text-base font-bold">{closingSummary.summary.registeredCount}</p></div>
            <div className="rounded-lg bg-emerald-50 p-2.5"><span className="text-emerald-700">Verified</span><p className="text-base font-bold text-emerald-800">{closingSummary.summary.verifiedCount}</p></div>
            <div className="rounded-lg bg-amber-50 p-2.5"><span className="text-amber-700">Payment Pending</span><p className="text-base font-bold text-amber-800">{closingSummary.summary.paymentPendingCount}</p></div>
            <div className="rounded-lg bg-rose-50 p-2.5"><span className="text-rose-700">Ineligible</span><p className="text-base font-bold text-rose-800">{closingSummary.summary.ineligibleCount}</p></div>
            <div className="rounded-lg bg-slate-100 p-2.5"><span className="text-slate-600">Not Registered</span><p className="text-base font-bold">{closingSummary.summary.notRegisteredCount}</p></div>
          </div>
        ) : (
          <p className="text-xs text-slate-600">Run batch verification at registration closing to audit every student status against Accounts and Attendance.</p>
        )}
      </Card>
    );
  }

  if (stage === 'seating') {
    return (
      <Card
        title="Backend Non-Adjacent Same-Subject Seating Engine (Stage 3)"
        topAccent="amber"
        subtitle="Guarantees horizontally adjacent desks (col ± 1) never seat two students taking the same subject"
        action={
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await generateNonAdjacentSeatingApi(examId, { policy: 'INTERLEAVED' });
                setSeatingCheck(await validateExamSeatingApi(examId));
                await onUpdated?.();
                onToast(`Generated ${res.allocations.length} non-adjacent seating allocation(s) on backend.`);
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Unable to generate backend seating');
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" /> Generate Non-Adjacent Backend Seating
          </button>
        }
      >
        {seatingCheck ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-700">
              Allocated: <strong>{seatingCheck.allocatedCount}</strong> · Confirmed Registrants: <strong>{seatingCheck.confirmedRegistrations}</strong> · Room Capacity: <strong>{seatingCheck.totalRoomCapacity}</strong>
            </span>
            <Badge tone={seatingCheck.valid ? 'green' : 'red'}>
              {seatingCheck.valid ? '0 Horizontal Subject Clashes' : `${seatingCheck.adjacencyConflicts.length} Adjacency Conflict(s)`}
            </Badge>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Live backend seating constraint validator ready.</p>
        )}
      </Card>
    );
  }

  if (stage === 'halltickets') {
    return (
      <Card
        title="3-Day Final Verification & Bulk Hall Ticket Batches (Backend)"
        topAccent="green"
        subtitle="Final eligibility gate -> Bulk generation (skips duplicates) -> Student release notifications"
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await generateHallTicketsBatchApi(examId);
                  await loadData();
                  await onUpdated?.();
                  onToast(`Generated ${res.generated} hall ticket(s), skipped ${res.skippedExisting} existing, blocked ${res.blocked} ineligible.`);
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Unable to generate hall ticket batch');
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
            >
              <Ticket className="h-3.5 w-3.5" /> Generate Verified Batch
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const latestBatchId = htSummary?.batches?.[0]?.id;
                  const res = await approveHallTicketsBatchApi(examId, latestBatchId);
                  await loadData();
                  await onUpdated?.();
                  onToast(`Verified ${res.count} generated hall ticket(s)${res.batchId ? ' in latest batch' : ''} — ready to release.`);
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Unable to verify hall ticket batch');
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <ClipboardCheck className="h-3.5 w-3.5" /> Verify Generated Batch
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await publishHallTicketsBatchApi(examId);
                  await loadData();
                  await onUpdated?.();
                  onToast(`Released ${res.count} hall ticket(s) & notified eligible students.`);
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Unable to publish hall tickets');
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Release & Notify Students
            </button>
          </div>
        }
      >
        {htSummary ? (
          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap gap-3 text-slate-700">
              <span>Registered: <strong>{htSummary.registeredCount}</strong></span>
              <span className="text-emerald-700">Eligible: <strong>{htSummary.eligibleCount}</strong></span>
              <span className="text-rose-700">Fee Pending: <strong>{htSummary.missingFeeCount}</strong></span>
              <span className="text-amber-700">Attendance Block: <strong>{htSummary.attendanceShortageCount}</strong></span>
              <span>Tickets Active: <strong>{htSummary.ticketsGeneratedCount}</strong></span>
            </div>
            {htSummary.batches.length > 0 && (
              <p className="text-[11px] text-slate-500">
                Latest Batch by {htSummary.batches[0].generatedBy}: {htSummary.batches[0].generatedCount} generated, {htSummary.batches[0].ineligibleCount} blocked
                {htSummary.batches[0].publishedAt ? ' · Released' : ' · Ready for release'}
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500">Connect as Examination Controller to inspect live eligibility readiness and release batches.</p>
        )}
      </Card>
    );
  }

  return (
    <Card
      title="Backend Result Completeness Verification & Admin Submission (Stages 5–6)"
      topAccent="blue"
      subtitle="Examination Controller verifies completeness & SGPA; Admin performs final result approval & publication"
      action={
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const res = await verifyAndSubmitResultsApi(examId);
              await loadData();
              await onUpdated?.();
              onToast(`Verified ${res.totalRecords} mark record(s) across ${res.totalStudents} students and submitted to Admin for final approval.`);
            } catch (err) {
              onToast(err instanceof Error ? err.message : 'Verification failed — ensure all confirmed candidates have marks');
            } finally {
              setBusy(false);
            }
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
        >
          <ClipboardCheck className="h-3.5 w-3.5" /> Verify Completeness & Submit to Admin
        </button>
      }
    >
      {resultStatus?.latestApproval ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-700">
            Submitted by <strong>{resultStatus.latestApproval.submittedByName}</strong> · {resultStatus.latestApproval.totalStudents} student(s) · {resultStatus.latestApproval.totalRecords} records
          </span>
          <Badge tone={resultStatus.latestApproval.status === 'APPROVED' ? 'green' : resultStatus.latestApproval.status === 'REJECTED' ? 'red' : 'amber'}>
            Admin Decision: {resultStatus.latestApproval.status}
          </Badge>
        </div>
      ) : (
        <p className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
          Verify that all Faculty external marks and Internal Assessments are finalized before submitting to Admin for final approval & publication.
        </p>
      )}
    </Card>
  );
}
