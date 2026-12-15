'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Clock, ShieldCheck, XCircle } from 'lucide-react';
import {
  adminApproveResultsApi,
  adminPublishResultsApi,
  adminRejectResultsApi,
  FeeExtensionRequestApi,
  getAdminExamOversightApi,
  getResultApprovalStatusApi,
  listFeeExtensionRequestsApi,
  PlannedExaminationApi,
  ResultApprovalStatusApi,
  reviewFeeExtensionRequestApi,
} from '@/lib/apiClient';
import { Badge, Card, EmptyState, TableWrap, Select } from '@/components/ui/SharedUI';

export function AdminFeeExtensionsPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [requests, setRequests] = useState<FeeExtensionRequestApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deadlines, setDeadlines] = useState<Record<string, string>>({});
  const [remarks, setRemarks] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    try {
      const list = await listFeeExtensionRequestsApi();
      setRequests(list);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to refresh fee extension requests.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    let active = true;
    listFeeExtensionRequestsApi()
      .then((list) => {
        if (active) setRequests(list);
      })
      .catch((err) => {
        if (active) onToast(err instanceof Error ? err.message : 'Unable to load fee extension requests.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const handleReview = async (req: FeeExtensionRequestApi, decision: 'APPROVED' | 'REJECTED') => {
    setBusyId(req.id);
    try {
      await reviewFeeExtensionRequestApi(req.id, {
        decision,
        extendedDeadline: decision === 'APPROVED' ? deadlines[req.id] || req.requestedPaymentDate : undefined,
        remarks: remarks[req.id] || undefined,
      });
      onToast(
        decision === 'APPROVED'
          ? `Fee extension approved for ${req.student?.rollNumber ?? 'student'} (Accounts payment remains required before Hall Ticket).`
          : `Fee extension rejected for ${req.student?.rollNumber ?? 'student'}.`,
      );
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to review fee extension request');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card
      title={`Fee Payment Extension Requests (${requests.length})`}
      topAccent="amber"
      subtitle="Approving sets an extended payment deadline without bypassing Accounts clearance"
    >
      {loading ? (
        <p className="text-xs text-slate-500">Loading fee extension queue...</p>
      ) : requests.length === 0 ? (
        <EmptyState title="No fee extension requests" description="Student fee payment extension requests will appear here for Admin approval." />
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-900">
                    {r.student?.rollNumber ?? '-'} — {r.student?.name ?? 'Student'}
                  </span>
                  <span className="ml-2 text-slate-500">
                    Outstanding Rs {(r.outstandingPaise / 100).toLocaleString('en-IN')} · Requested until {r.requestedPaymentDate}
                  </span>
                </div>
                <Badge tone={r.status === 'APPROVED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'amber'}>
                  {r.status}
                </Badge>
              </div>
              <p className="text-slate-600">{r.reason}</p>
              {r.status === 'PENDING' ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="date"
                    value={deadlines[r.id] ?? r.requestedPaymentDate}
                    onChange={(e) => setDeadlines((p) => ({ ...p, [r.id]: e.target.value }))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <input
                    value={remarks[r.id] ?? ''}
                    onChange={(e) => setRemarks((p) => ({ ...p, [r.id]: e.target.value }))}
                    placeholder="Admin remarks..."
                    className="w-full sm:w-auto sm:flex-1 sm:min-w-[160px] min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => handleReview(r, 'APPROVED')}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> {busyId === r.id ? 'Saving...' : 'Approve Extension'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => handleReview(r, 'REJECTED')}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Reviewed by {r.reviewedBy ?? 'Admin'} {r.extendedDeadline ? `· Extended deadline: ${r.extendedDeadline}` : ''} {r.reviewRemarks ? `· ${r.reviewRemarks}` : ''}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function AdminResultApprovalPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [exams, setExams] = useState<PlannedExaminationApi[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [statusData, setStatusData] = useState<ResultApprovalStatusApi | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [comments, setComments] = useState('');
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async (examId: string) => {
    if (!examId) return;
    setStatusLoading(true);
    try {
      const data = await getResultApprovalStatusApi(examId);
      setStatusData(data);
    } catch (err) {
      setStatusData(null);
      onToast(err instanceof Error ? err.message : 'Failed to load result approval status.');
    } finally {
      setStatusLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    let active = true;
    getAdminExamOversightApi()
      .then((oversight) => {
        if (!active) return;
        setExams(oversight.examinations);
        if (oversight.examinations[0]?.id) {
          setSelectedExamId((prev) => prev || oversight.examinations[0].id);
        }
      })
      .catch((err) => {
        if (active) onToast(err instanceof Error ? err.message : 'Failed to load examinations.');
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  useEffect(() => {
    if (!selectedExamId) return;
    let active = true;
    getResultApprovalStatusApi(selectedExamId)
      .then((data) => {
        if (active) setStatusData(data);
      })
      .catch((err) => {
        if (active) {
          setStatusData(null);
          onToast(err instanceof Error ? err.message : 'Failed to load result approval status.');
        }
      });
    return () => {
      active = false;
    };
  }, [selectedExamId, onToast]);

  const handleAction = async (action: 'APPROVE' | 'REJECT' | 'PUBLISH') => {
    if (!selectedExamId) return;
    setBusy(true);
    try {
      if (action === 'APPROVE') {
        await adminApproveResultsApi(selectedExamId, comments || undefined);
        onToast('Results officially approved by Admin. Ready for publication.');
      } else if (action === 'REJECT') {
        await adminRejectResultsApi(selectedExamId, comments || 'Returned for verification adjustments');
        onToast('Results returned to Examination Controller for correction.');
      } else {
        const res = await adminPublishResultsApi(selectedExamId);
        onToast(`Results officially published for ${res.publishedStudents} student(s) & Faculty notified.`);
      }
      await loadStatus(selectedExamId);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Result approval action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Final Result Approval & Publication Authority"
      topAccent="green"
      subtitle="Examination Controller verifies & submits → Admin reviews SGPA and holds final approval & publication authority"
      action={
        <Select
          id="admin-final-res-exam"
          aria-label="Select examination for final result approval"
          value={selectedExamId}
          onChange={(e) => setSelectedExamId(e.target.value)}
          className="w-full sm:w-auto max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
        >
          {exams.length === 0 ? (
            <option value="">No examinations found</option>
          ) : (
            exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name.replace(/\b(Semester\s+\d+)\s+\1\b/gi, '$1')}
              </option>
            ))
          )}
        </Select>
      }
    >
      {statusLoading ? (
        <p className="text-xs text-slate-500">Loading result verification &amp; SGPA summary...</p>
      ) : !statusData || statusData.totalRecords === 0 ? (
        <EmptyState
          title="No submitted marks yet for selected exam"
          description="Faculty enter external marks, Controller verifies completeness and submits for Admin final approval."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-5 gap-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <p className="text-slate-500">Draft</p>
              <p className="text-base font-bold text-slate-900">{statusData.statuses.draft}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <p className="text-slate-500">Submitted</p>
              <p className="text-base font-bold text-blue-700">{statusData.statuses.submitted}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <p className="text-slate-500">Verified</p>
              <p className="text-base font-bold text-amber-700">{statusData.statuses.reviewed}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <p className="text-slate-500">Approved</p>
              <p className="text-base font-bold text-indigo-700">{statusData.statuses.approved}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <p className="text-slate-500">Published</p>
              <p className="text-base font-bold text-emerald-700">{statusData.statuses.published}</p>
            </div>
          </div>

          {statusData.latestApproval && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                Submitted by {statusData.latestApproval.submittedByName} ({statusData.latestApproval.totalStudents} students / {statusData.latestApproval.totalRecords} records)
              </span>
              <Badge tone={statusData.latestApproval.status === 'APPROVED' ? 'green' : statusData.latestApproval.status === 'REJECTED' ? 'red' : 'amber'}>
                {statusData.latestApproval.status}
              </Badge>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Approval comments or return-for-correction reason..."
              className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('REJECT')}
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            >
              Return for Correction
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('APPROVE')}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Admin Approve Results
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction('PUBLISH')}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Award className="h-3.5 w-3.5" /> Official Publish Results & SGPA Memos
            </button>
          </div>

          {statusData.studentSummaries.length > 0 && (
            <TableWrap>
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Roll No</th>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Marks</th>
                  <th className="px-3 py-2">Credits</th>
                  <th className="px-3 py-2">SGPA</th>
                  <th className="px-3 py-2">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {statusData.studentSummaries.map((s) => (
                  <tr key={s.studentId}>
                    <td className="px-3 py-2 font-mono">{s.rollNumber}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{s.studentName}</td>
                    <td className="px-3 py-2">{s.totalMarks} / {s.maxMarks}</td>
                    <td className="px-3 py-2">{s.earnedCredits} / {s.totalCredits}</td>
                    <td className="px-3 py-2 font-bold text-slate-900">{s.sgpa.toFixed(2)}</td>
                    <td className="px-3 py-2">
                      <Badge tone={s.overallPass ? 'green' : 'red'}>{s.overallPass ? 'PASS' : `FAIL (${s.backlogCount})`}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </div>
      )}
    </Card>
  );
}
