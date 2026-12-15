'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, UserCheck } from 'lucide-react';
import { Badge, Card, EmptyState, SectionHeader, SubTabs, TableWrap, Select } from '@/components/ui/SharedUI';
import { AdminResultVerification } from './AdminResultVerification';
import { useCms } from '@/context/CmsContext';
import {
  ScriptPacketApi,
  apiRequest,
  createScriptPacketApi,
  listScriptPacketsApi,
  reassignEvaluationBatchApi,
  transitionScriptPacketApi,
} from '@/lib/apiClient';

interface BackendExam {
  id: string;
  name: string;
  shifts: string[];
}
interface BackendSubject {
  id: string;
  code: string;
  name: string;
}
interface BackendFaculty {
  id: string;
  name: string;
  facultyCode: string;
}
interface BackendRoom {
  id: string;
  roomNumber: string;
  building: string;
}
interface EvalBatch {
  id: string;
  role: string;
  scriptCount: number;
  deadline: string;
  status: string;
  conflictFlagged: boolean;
  evaluatedCount: number;
  totalScripts: number;
  exam: { name: string };
  subject: { code: string; name: string };
  faculty: { name: string; facultyCode: string };
}
interface DutyRow {
  id: string;
  date: string;
  shift: string;
  role: string;
  status: string;
  declineReason?: string;
  exam: { name: string };
  room: { roomNumber: string };
  faculty: { name: string; facultyCode: string };
}
interface SwapRow {
  id: string;
  reason: string;
  status: string;
  duty: { date: string; shift: string; room: { roomNumber: string }; exam: { name: string } };
  fromFaculty: { id: string; name: string; facultyCode: string };
  toFaculty?: { id: string; name: string; facultyCode: string } | null;
}
interface ReviewQueueData {
  examMarks: Array<{
    id: string;
    marksObtained: number;
    maxMarks: number;
    grade: string;
    status: string;
    hodVerifiedBy?: string | null;
    exam: { id: string; name: string };
    student: { rollNumber: string; name: string };
    subject: { id: string; code: string; name: string };
  }>;
  assessments: Array<{
    id: string;
    title: string;
    maxMarks: number;
    status: string;
    faculty: { name: string };
    subject: { code: string; name: string };
    batch: { name: string };
    marks: Array<{ id: string; status: string; marksObtained: number | null; student: { rollNumber: string; name: string } }>;
  }>;
  verifications: Array<{
    id: string;
    scopeLabel: string;
    action: string;
    comment?: string | null;
    decidedAt: string;
    decidedBy: { name: string };
  }>;
  correctionRequests: Array<{
    id: string;
    oldMarks: number | null;
    requestedMarks: number;
    reason: string;
    status: string;
    student: { rollNumber: string; name: string };
    subject: { code: string; name: string };
    faculty: { name: string };
    assessment?: { title: string } | null;
  }>;
}
interface RevalRow {
  id: string;
  type: string;
  status: string;
  originalMarks: number;
  revisedMarks?: number | null;
  revisedGrade?: string | null;
  marksDiffAlert?: boolean;
  reviewRemarks?: string | null;
  student: { rollNumber: string; name: string };
  subject: { code: string; name: string };
  examination: { name: string };
  assignedFacultyId?: string | null;
}

export function ExamFacultyBridge({
  onToast,
  showVerificationQueue = true,
}: {
  onToast: (msg: string) => void;
  showVerificationQueue?: boolean;
}) {
  const { currentUser } = useCms();
  const [subTab, setSubTab] = useState<'evaluators' | 'invigilation' | 'queue' | 'revaluation'>('evaluators');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [exams, setExams] = useState<BackendExam[]>([]);
  const [subjects, setSubjects] = useState<BackendSubject[]>([]);
  const [facultyList, setFacultyList] = useState<BackendFaculty[]>([]);
  const [rooms, setRooms] = useState<BackendRoom[]>([]);
  const [batches, setBatches] = useState<EvalBatch[]>([]);
  const [duties, setDuties] = useState<DutyRow[]>([]);
  const [swaps, setSwaps] = useState<SwapRow[]>([]);
  const [queue, setQueue] = useState<ReviewQueueData | null>(null);
  const [revals, setRevals] = useState<RevalRow[]>([]);

  // Form states
  const [evalExamId, setEvalExamId] = useState('');
  const [evalSubId, setEvalSubId] = useState('');
  const [evalFacId, setEvalFacId] = useState('');
  const [evalRole, setEvalRole] = useState<'EVALUATOR' | 'MODERATOR' | 'CHIEF_EXAMINER'>('EVALUATOR');
  const [evalCount, setEvalCount] = useState(3);
  const [evalDeadline, setEvalDeadline] = useState('2026-12-24');
  const [evalConflict, setEvalConflict] = useState(false);

  const [dutyExamId, setDutyExamId] = useState('');
  const [dutyRoomId, setDutyRoomId] = useState('');
  const [dutyFacId, setDutyFacId] = useState('');
  const [dutyDate, setDutyDate] = useState('2026-12-15');
  const [dutyShift, setDutyShift] = useState('Morning (09:30 - 12:30)');
  const [dutyRole, setDutyRole] = useState<'CHIEF_INVIGILATOR' | 'ROOM_INVIGILATOR'>('ROOM_INVIGILATOR');

  const [authExamId, setAuthExamId] = useState('');
  const [authSubId, setAuthSubId] = useState('');
  const [authFacId, setAuthFacId] = useState('');
  const [shiftOptions, setShiftOptions] = useState<string[]>([
    'Morning (09:30 - 12:30)',
    'Afternoon (14:00 - 17:00)',
  ]);
  const [revalAssignFac, setRevalAssignFac] = useState<Record<string, string>>({});
  const [revalAssignDeadline, setRevalAssignDeadline] = useState<Record<string, string>>({});
  const [defaultRevalDeadline] = useState(() => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));

  // Script packet custody + batch reassignment
  const [packetBatchId, setPacketBatchId] = useState('');
  const [packets, setPackets] = useState<ScriptPacketApi[]>([]);
  const [packetRef, setPacketRef] = useState('');
  const [packetCount, setPacketCount] = useState(1);
  const [packetBusy, setPacketBusy] = useState('');
  const [flagReasons, setFlagReasons] = useState<Record<string, string>>({});
  const [reassignFacId, setReassignFacId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [showAllLedgerMarks, setShowAllLedgerMarks] = useState(false);

  const emailHint = currentUser?.email;

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ex, sub, fac, rm, bt, dt, rq, rv, shiftsRaw] = await Promise.all([
        apiRequest<BackendExam[]>('/examinations', { emailHint }),
        apiRequest<BackendSubject[]>('/subjects', { emailHint }),
        apiRequest<BackendFaculty[]>('/faculty', { emailHint }),
        apiRequest<BackendRoom[]>('/exam-rooms', { emailHint }),
        apiRequest<EvalBatch[]>('/evaluation/batches', { emailHint }),
        apiRequest<{ duties: DutyRow[]; swapRequests: SwapRow[] }>('/invigilation/duties', { emailHint }),
        apiRequest<ReviewQueueData>('/results/review-queue', { emailHint }),
        apiRequest<RevalRow[]>('/results/revaluation', { emailHint }),
        apiRequest<Array<{ shiftCode: string; label: string; startTime: string; endTime: string; isActive?: boolean }>>('/examination-shifts', { emailHint }).catch((err) => {
          onToast(err instanceof Error ? err.message : 'Unable to load examination shifts; using defaults.');
          return [];
        }),
      ]);
      setExams(ex);
      setSubjects(sub);
      setFacultyList(fac);
      setRooms(rm);
      setBatches(bt);
      setDuties(dt.duties);
      setSwaps(dt.swapRequests);
      setQueue(rq);
      setRevals(rv);
      const activeShifts = shiftsRaw
        .filter((s) => s.isActive !== false)
        .map((s) => `${s.label} (${s.startTime} - ${s.endTime})`);
      if (activeShifts.length > 0) {
        setShiftOptions(activeShifts);
        setDutyShift((p) => (activeShifts.includes(p) ? p : activeShifts[0]));
      }

      if (ex[0]?.id) {
        setEvalExamId((p) => p || ex[0].id);
        setDutyExamId((p) => p || ex[0].id);
        setAuthExamId((p) => p || ex[0].id);
      }
      if (sub[0]?.id) {
        setEvalSubId((p) => p || sub[0].id);
        setAuthSubId((p) => p || sub[0].id);
      }
      if (fac[0]?.id) {
        setEvalFacId((p) => p || fac[0].id);
        setDutyFacId((p) => p || fac[0].id);
        setAuthFacId((p) => p || fac[0].id);
      }
      if (rm[0]?.id) setDutyRoomId((p) => p || rm[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load backend examination bridge');
    } finally {
      setLoading(false);
    }
  }, [emailHint, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  const handleAssignEvaluator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await apiRequest('/evaluation/batches', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          examId: evalExamId,
          subjectId: evalSubId,
          facultyId: evalFacId,
          role: evalRole,
          scriptCount: Number(evalCount),
          deadline: evalDeadline,
          conflictFlagged: evalConflict,
        }),
      });
      onToast('Evaluation batch assigned to faculty and notification dispatched.');
      void loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Assignment failed');
    } finally {
      setActionBusy(false);
    }
  };

  const loadPackets = useCallback(async (batchId: string) => {
    if (!batchId) {
      setPackets([]);
      return;
    }
    try {
      setPackets(await listScriptPacketsApi(batchId));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load script packets');
    }
  }, [onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadPackets(packetBatchId); }, 0);
    return () => window.clearTimeout(id);
  }, [loadPackets, packetBatchId]);

  const handleCreatePacket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packetBatchId || !packetRef.trim()) return;
    setPacketBusy('create');
    try {
      await createScriptPacketApi(packetBatchId, { packetReference: packetRef.trim(), scriptCount: Number(packetCount) });
      onToast('Script packet created.');
      setPacketRef('');
      void loadPackets(packetBatchId);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Packet creation failed');
    } finally {
      setPacketBusy('');
    }
  };

  const handlePacketTransition = async (packetId: string, toStatus: string) => {
    setPacketBusy(packetId);
    try {
      await transitionScriptPacketApi(packetId, {
        toStatus,
        flagReason: toStatus === 'FLAGGED' ? (flagReasons[packetId] ?? '') : undefined,
      });
      onToast(`Packet ${toStatus.toLowerCase()}.`);
      void loadPackets(packetBatchId);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Packet transition failed');
    } finally {
      setPacketBusy('');
    }
  };

  const handleReassignBatch = async () => {
    if (!packetBatchId || !reassignFacId) return;
    setPacketBusy('reassign');
    try {
      await reassignEvaluationBatchApi(packetBatchId, {
        facultyId: reassignFacId,
        reason: reassignReason.trim() || undefined,
      });
      onToast('Evaluation batch reassigned; new examiner notified.');
      void loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch reassignment failed');
    } finally {
      setPacketBusy('');
    }
  };

  const handleAssignDuty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await apiRequest('/invigilation/duties', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          examId: dutyExamId,
          roomId: dutyRoomId,
          facultyId: dutyFacId,
          date: dutyDate,
          shift: dutyShift,
          role: dutyRole,
        }),
      });
      onToast('Invigilation duty assigned and faculty notified.');
      void loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Duty assignment failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReviewSwap = async (swapId: string, decision: 'APPROVED' | 'REJECTED') => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await apiRequest(`/invigilation/swaps/${swapId}/review`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({ decision }),
      });
      onToast(`Swap request ${decision.toLowerCase()}.`);
      void loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Swap review failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAuthorizeFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetExamId = authExamId || evalExamId;
    if (!targetExamId || actionBusy) return;
    setActionBusy(true);
    try {
      await apiRequest(`/examinations/${targetExamId}/faculty-authorizations`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({ subjectId: authSubId, facultyId: authFacId }),
      });
      onToast('Faculty authorized for external exam marks entry.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Authorization failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReviewCorrection = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await apiRequest(`/marks/correction-requests/${id}/review`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({ decision }),
      });
      onToast(`Marks correction ${decision.toLowerCase()}.`);
      void loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Review failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAssignRevaluation = async (id: string) => {
    const fid = revalAssignFac[id] || facultyList[0]?.id;
    if (!fid || actionBusy) return;
    setActionBusy(true);
    const deadline = revalAssignDeadline[id] || defaultRevalDeadline;
    try {
      await apiRequest(`/results/revaluation/${id}/assign`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({ facultyId: fid, deadline }),
      });
      onToast('Revaluation request assigned to faculty.');
      void loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Revaluation assignment failed');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Faculty Evaluation, Invigilation & Review Integration"
        description="Live PostgreSQL sync with the Faculty Workspace (/faculty): assign script evaluators, invigilation duties, review swaps, authorize marks entry, and track HOD verification."
      />

      <SubTabs
        active={subTab}
        onChange={(id) => setSubTab(id as typeof subTab)}
        tabs={[
          { id: 'evaluators', label: 'Evaluator Assignments', badge: batches.length },
          { id: 'invigilation', label: 'Invigilation & Swaps', badge: swaps.filter((s) => s.status === 'PENDING').length },
          { id: 'queue', label: 'Marks Verification & Queue', badge: queue?.correctionRequests.filter((c) => c.status === 'PENDING').length ?? 0 },
          { id: 'revaluation', label: 'Revaluation Assignment', badge: revals.length },
        ]}
      />

      {loading && <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading live PostgreSQL records...</div>}
      {error && <div className="rounded-xl bg-rose-50 p-4 text-xs text-rose-700 border border-rose-200">{error}</div>}

      {!loading && subTab === 'evaluators' && (
        <>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card title="Assign Script Evaluation Batch" topAccent="blue">
            <form onSubmit={handleAssignEvaluator} className="space-y-3 text-xs">
              <div>
                <label htmlFor="eval-exam" className="block font-semibold text-slate-600 mb-1">Examination</label>
                <Select id="eval-exam" value={evalExamId} onChange={(e) => setEvalExamId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {exams.map((x) => <option key={x.id} value={x.id}>{x.name.replace(/\b(Semester\s+\d+)\s+\1\b/gi, '$1')}</option>)}
                </Select>
              </div>
              <div>
                <label htmlFor="eval-subject" className="block font-semibold text-slate-600 mb-1">Subject</label>
                <Select id="eval-subject" value={evalSubId} onChange={(e) => setEvalSubId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </Select>
              </div>
              <div>
                <label htmlFor="eval-faculty" className="block font-semibold text-slate-600 mb-1">Faculty Evaluator</label>
                <Select id="eval-faculty" value={evalFacId} onChange={(e) => setEvalFacId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {facultyList.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.facultyCode})</option>)}
                </Select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="eval-role" className="block font-semibold text-slate-600 mb-1">Role</label>
                  <Select id="eval-role" value={evalRole} onChange={(e) => setEvalRole(e.target.value as typeof evalRole)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2">
                    <option value="EVALUATOR">Evaluator</option>
                    <option value="MODERATOR">Moderator</option>
                    <option value="CHIEF_EXAMINER">Chief Examiner</option>
                  </Select>
                </div>
                <div>
                  <label htmlFor="eval-scripts" className="block font-semibold text-slate-600 mb-1">Scripts</label>
                  <input id="eval-scripts" name="evalCount" type="number" min={1} max={100} value={evalCount} onChange={(e) => setEvalCount(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                </div>
              </div>
              <div>
                <label htmlFor="eval-deadline" className="block font-semibold text-slate-600 mb-1">Deadline</label>
                <input id="eval-deadline" name="evalDeadline" type="date" value={evalDeadline} onChange={(e) => setEvalDeadline(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <label htmlFor="eval-conflict" className="flex items-center gap-2 text-slate-600 cursor-pointer">
                <input id="eval-conflict" name="evalConflict" type="checkbox" checked={evalConflict} onChange={(e) => setEvalConflict(e.target.checked)} />
                Flag same-department conflict block
              </label>
              <button type="submit" disabled={actionBusy} className="w-full rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-50">
                {actionBusy ? 'Assigning...' : 'Assign Blinded Batch'}
              </button>
            </form>
          </Card>

          <Card title={`Assigned Evaluator Batches (${batches.length})`} topAccent="cyan" className="lg:col-span-2">
            {batches.length === 0 ? (
              <EmptyState title="No evaluator batches" description="Assign an evaluation batch using the form." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Subject</th>
                    <th className="px-4 py-2.5">Faculty</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Progress</th>
                    <th className="px-4 py-2.5">Deadline</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-2.5 font-semibold">{b.subject.code} — {b.subject.name}</td>
                      <td className="px-4 py-2.5">{b.faculty.name}</td>
                      <td className="px-4 py-2.5">{b.role.replaceAll('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\B\w+/g, (m) => m.toLowerCase())}</td>
                      <td className="px-4 py-2.5 font-mono">{b.evaluatedCount}/{b.totalScripts}</td>
                      <td className="px-4 py-2.5 font-mono whitespace-nowrap">{b.deadline}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <Badge tone={b.conflictFlagged ? 'red' : undefined}>
                          {b.conflictFlagged ? 'Conflict Blocked' : b.status.replaceAll('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\B\w+/g, (m) => m.toLowerCase())}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </div>

        <Card title="Answer Script Packet Custody & Batch Reassignment" topAccent="cyan">
          <div className="mb-3 grid gap-3 text-xs md:grid-cols-2">
            <div>
              <label htmlFor="packet-batch-select" className="block font-semibold text-slate-600 mb-1">Evaluation batch</label>
              <Select id="packet-batch-select" value={packetBatchId} onChange={(e) => setPacketBatchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                <option value="">Select a batch…</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>{b.subject.code} — {b.faculty.name} ({b.evaluatedCount}/{b.totalScripts} evaluated)</option>
                ))}
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label htmlFor="packet-reassign-fac" className="block font-semibold text-slate-600 mb-1">Reassign batch to faculty</label>
                <Select id="packet-reassign-fac" value={reassignFacId} onChange={(e) => setReassignFacId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  <option value="">Select faculty…</option>
                  {facultyList.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.facultyCode})</option>)}
                </Select>
                <input id="packet-reassign-reason" name="reassignReason" aria-label="Reassignment reason" value={reassignReason} onChange={(e) => setReassignReason(e.target.value)} placeholder="Reason (optional)" className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2" />
              </div>
              <button
                type="button"
                disabled={!packetBatchId || !reassignFacId || packetBusy === 'reassign'}
                onClick={() => void handleReassignBatch()}
                className="rounded-lg bg-[#14233C] px-3 py-2 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-40"
              >
                Reassign
              </button>
            </div>
          </div>
          <p className="mb-3 text-[11px] text-slate-500">
            Reassignment is blocked once any script in the batch has been evaluated. Packet counts are reconciled against the batch total; references carry no student information.
          </p>

          <form onSubmit={handleCreatePacket} className="mb-3 flex flex-wrap items-end gap-2 text-xs">
            <div>
              <label htmlFor="packet-ref-input" className="block font-semibold text-slate-600 mb-1">Packet reference</label>
              <input id="packet-ref-input" name="packetRef" value={packetRef} onChange={(e) => setPacketRef(e.target.value)} placeholder="e.g. PKT-2026-001" className="w-48 rounded-lg border border-slate-300 px-2.5 py-2" required />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Scripts in packet</label>
              <input type="number" min={1} value={packetCount} onChange={(e) => setPacketCount(Number(e.target.value))} className="w-28 rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
            <button type="submit" disabled={!packetBatchId || packetBusy === 'create'} className="rounded-lg bg-[#14233C] px-3 py-2 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-40">
              Create Packet
            </button>
            {packetBatchId ? (
              <span className="text-slate-500">
                Packed: {packets.reduce((sum, p) => sum + p.scriptCount, 0)} of {batches.find((b) => b.id === packetBatchId)?.scriptCount ?? '—'} scripts
              </span>
            ) : null}
          </form>

          {!packetBatchId ? (
            <EmptyState title="Select a batch" description="Choose an evaluation batch to manage its script packets." />
          ) : packets.length === 0 ? (
            <EmptyState title="No packets yet" description="Create a packet for this batch, then dispatch it to the examiner." />
          ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Packet</th>
                  <th className="px-4 py-2.5">Scripts</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Custody timestamps</th>
                  <th className="px-4 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {packets.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-semibold">{p.packetReference}</td>
                    <td className="px-4 py-2.5">{p.scriptCount}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={p.status === 'FLAGGED' ? 'red' : p.status === 'RECEIVED' ? 'green' : p.status === 'RETURNED' ? 'slate' : 'blue'}>{p.status}</Badge>
                      {p.flagReason ? <span className="ml-1 text-red-600">{p.flagReason}</span> : null}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {p.dispatchedAt ? `Out ${new Date(p.dispatchedAt).toLocaleString()}` : '—'}
                      {p.receivedAt ? ` · In ${new Date(p.receivedAt).toLocaleString()} (${p.receivedByName ?? ''})` : ''}
                      {p.returnedAt ? ` · Returned ${new Date(p.returnedAt).toLocaleString()}` : ''}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {p.status === 'CREATED' || p.status === 'FLAGGED' ? (
                          <button type="button" disabled={packetBusy === p.id} onClick={() => void handlePacketTransition(p.id, 'DISPATCHED')} className="rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40">Dispatch</button>
                        ) : null}
                        {p.status === 'DISPATCHED' ? (
                          <button type="button" disabled={packetBusy === p.id} onClick={() => void handlePacketTransition(p.id, 'RECEIVED')} className="rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40">Record receipt</button>
                        ) : null}
                        {p.status === 'RECEIVED' ? (
                          <button type="button" disabled={packetBusy === p.id} onClick={() => void handlePacketTransition(p.id, 'RETURNED')} className="rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40">Record return</button>
                        ) : null}
                        {p.status !== 'RETURNED' ? (
                          <>
                            <input
                              value={flagReasons[p.id] ?? ''}
                              onChange={(e) => setFlagReasons((prev) => ({ ...prev, [p.id]: e.target.value }))}
                              placeholder="Missing/damaged reason"
                              className="w-36 rounded border border-slate-300 px-2 py-1"
                            />
                            <button type="button" disabled={packetBusy === p.id || !(flagReasons[p.id] ?? '').trim()} onClick={() => void handlePacketTransition(p.id, 'FLAGGED')} className="rounded border border-red-300 px-2 py-1 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40">Flag</button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
        </>
      )}

      {!loading && subTab === 'invigilation' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="Assign Invigilation Duty" topAccent="blue">
              <form onSubmit={handleAssignDuty} className="space-y-3 text-xs">
                <div>
                  <label htmlFor="duty-exam" className="block font-semibold text-slate-600 mb-1">Examination</label>
                  <Select id="duty-exam" value={dutyExamId} onChange={(e) => setDutyExamId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    {exams.map((x) => <option key={x.id} value={x.id}>{x.name.replace(/\b(Semester\s+\d+)\s+\1\b/gi, '$1')}</option>)}
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="duty-room" className="block font-semibold text-slate-600 mb-1">Room</label>
                    <Select id="duty-room" value={dutyRoomId} onChange={(e) => setDutyRoomId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2">
                      {rooms.map((r) => <option key={r.id} value={r.id}>{r.roomNumber}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label htmlFor="duty-role" className="block font-semibold text-slate-600 mb-1">Role</label>
                    <Select id="duty-role" value={dutyRole} onChange={(e) => setDutyRole(e.target.value as typeof dutyRole)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2">
                      <option value="ROOM_INVIGILATOR">Room Invigilator</option>
                      <option value="CHIEF_INVIGILATOR">Chief Invigilator</option>
                    </Select>
                  </div>
                </div>
                <div>
                  <label htmlFor="duty-faculty" className="block font-semibold text-slate-600 mb-1">Faculty</label>
                  <Select id="duty-faculty" value={dutyFacId} onChange={(e) => setDutyFacId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                    {facultyList.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="duty-date" className="block font-semibold text-slate-600 mb-1">Date</label>
                    <input id="duty-date" name="dutyDate" type="date" value={dutyDate} onChange={(e) => setDutyDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
                  </div>
                  <div>
                    <label htmlFor="duty-shift" className="block font-semibold text-slate-600 mb-1">Shift</label>
                    <Select id="duty-shift" value={dutyShift} onChange={(e) => setDutyShift(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2">
                      {shiftOptions.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <button type="submit" disabled={actionBusy} className="w-full rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-50">
                  {actionBusy ? 'Assigning...' : 'Assign Duty'}
                </button>
              </form>
            </Card>

            <Card title={`Swap Requests (${swaps.length})`} topAccent="amber" className="lg:col-span-2">
              {swaps.length === 0 ? (
                <EmptyState title="No swap requests" description="Faculty duty swap requests appear here for Admin approval." />
              ) : (
                <div className="space-y-2.5 text-xs">
                  {swaps.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-900">
                          {s.fromFaculty.name} → {s.toFaculty?.name ?? 'Open Swap'} · Room {s.duty.room.roomNumber} ({s.duty.date})
                        </p>
                        <p className="text-slate-500 mt-0.5">Reason: {s.reason}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge>{s.status}</Badge>
                        {s.status === 'PENDING' && (
                          <>
                            <button type="button" disabled={actionBusy} onClick={() => void handleReviewSwap(s.id, 'APPROVED')} className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white disabled:opacity-50">Approve</button>
                            <button type="button" disabled={actionBusy} onClick={() => void handleReviewSwap(s.id, 'REJECTED')} className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white disabled:opacity-50">Reject</button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card title={`All Invigilation Duties (${duties.length})`} topAccent="cyan">
            {duties.length === 0 ? (
              <EmptyState title="No invigilation duties assigned" description="Assign faculty invigilators to rooms and shifts above." />
            ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Date & Shift</th>
                  <th className="px-4 py-2.5">Faculty</th>
                  <th className="px-4 py-2.5">Room</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {duties.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2 font-mono whitespace-nowrap">{d.date} · {d.shift}</td>
                    <td className="px-4 py-2">{d.faculty.name}</td>
                    <td className="px-4 py-2">{d.room.roomNumber}</td>
                    <td className="px-4 py-2">{d.role.replaceAll('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\B\w+/g, (m) => m.toLowerCase())}</td>
                    <td className="px-4 py-2"><Badge>{d.status.replaceAll('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\B\w+/g, (m) => m.toLowerCase())}</Badge>{d.declineReason && <span className="ml-2 text-rose-600">({d.declineReason})</span>}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            )}
          </Card>
        </div>
      )}

      {!loading && subTab === 'queue' && queue && (
        <div className="space-y-6">
          <Card title="Authorize Faculty for External Exam Marks Entry" topAccent="blue">
            <form onSubmit={handleAuthorizeFaculty} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs items-end">
              <div>
                <label htmlFor="auth-exam" className="block font-semibold text-slate-600 mb-1">Examination</label>
                <Select id="auth-exam" value={authExamId} onChange={(e) => setAuthExamId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name.replace(/\b(Semester\s+\d+)\s+\1\b/gi, '$1')}</option>)}
                </Select>
              </div>
              <div>
                <label htmlFor="auth-subject" className="block font-semibold text-slate-600 mb-1">Subject</label>
                <Select id="auth-subject" value={authSubId} onChange={(e) => setAuthSubId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </Select>
              </div>
              <div>
                <label htmlFor="auth-faculty" className="block font-semibold text-slate-600 mb-1">Faculty</label>
                <Select id="auth-faculty" value={authFacId} onChange={(e) => setAuthFacId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2">
                  {facultyList.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.facultyCode})</option>)}
                </Select>
              </div>
              <button type="submit" disabled={actionBusy} className="min-h-[40px] rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-50">
                {actionBusy ? 'Granting...' : 'Grant Exam Session Access'}
              </button>
            </form>
          </Card>

          <Card title="Marks Correction Requests (Locked Marks)" topAccent="amber">
            {queue.correctionRequests.length === 0 ? (
              <EmptyState title="No correction requests" description="Post-submission marks correction requests from faculty appear here." />
            ) : (
              <div className="space-y-2 text-xs">
                {queue.correctionRequests.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900">
                        {c.student.rollNumber} {c.student.name} · {c.subject.code} ({c.assessment?.title ?? 'Exam'})
                      </p>
                      <p className="text-slate-600">
                        By {c.faculty.name}: {c.oldMarks ?? 0} → <strong>{c.requestedMarks}</strong> · Reason: {c.reason}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge>{c.status}</Badge>
                      {c.status === 'PENDING' && (
                        <>
                          <button type="button" onClick={() => void handleReviewCorrection(c.id, 'APPROVED')} className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white">Approve</button>
                          <button type="button" onClick={() => void handleReviewCorrection(c.id, 'REJECTED')} className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white">Reject</button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {showVerificationQueue && <AdminResultVerification onToast={onToast} compact />}

          <Card
            title={`Faculty Marks Ledger (${queue.examMarks.length})`}
            topAccent="cyan"
            action={
              queue.examMarks.length > 15 && (
                <button
                  type="button"
                  onClick={() => setShowAllLedgerMarks((v) => !v)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {showAllLedgerMarks ? 'Show Latest 15' : `Show All (${queue.examMarks.length})`}
                </button>
              )
            }
          >
            {queue.examMarks.length === 0 ? (
              <EmptyState title="No exam marks recorded" description="Faculty-submitted external exam marks appear here once entered." />
            ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Subject</th>
                  <th className="px-3 py-2 text-right">Marks</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {(showAllLedgerMarks ? queue.examMarks : queue.examMarks.slice(0, 15)).map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2">{m.student.rollNumber} — {m.student.name}</td>
                    <td className="px-3 py-2">{m.subject.code}</td>
                    <td className="px-3 py-2 text-right font-semibold">{m.marksObtained}/{m.maxMarks} ({m.grade})</td>
                    <td className="px-3 py-2"><Badge>{m.status.replaceAll('_', ' ').replace(/\b\w/g, (x) => x.toUpperCase()).replace(/\B\w+/g, (x) => x.toLowerCase())}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            )}
          </Card>
        </div>
      )}

      {!loading && subTab === 'revaluation' && (
        <Card title={`Revaluation Requests & Faculty Assignments (${revals.length})`} topAccent="blue">
          {revals.length === 0 ? (
            <EmptyState title="No revaluation requests" description="Revaluation requests from students will appear here for faculty assignment." />
          ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Student & Subject</th>
                  <th className="px-4 py-2.5 text-right">Original</th>
                  <th className="px-4 py-2.5 text-right">Revised</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Assign Evaluator</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {revals.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold">{r.student.rollNumber} — {r.student.name}</p>
                      <p className="text-slate-500">{r.subject.code} · {r.type.replaceAll('_', ' ').replace(/\b\w/g, (m) => m.toUpperCase()).replace(/\B\w+/g, (m) => m.toLowerCase())}</p>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{r.originalMarks}</td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      {r.revisedMarks ?? '—'}
                      {r.marksDiffAlert && (
                        <span className="ml-1 inline-flex items-center gap-0.5 text-rose-600 font-semibold">
                          <ShieldAlert className="h-3 w-3" /> Alert
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5"><Badge>{r.status}</Badge></td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          value={revalAssignFac[r.id] || r.assignedFacultyId || facultyList[0]?.id || ''}
                          onChange={(e) => setRevalAssignFac((p) => ({ ...p, [r.id]: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          {facultyList.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                        </Select>
                        <input
                          type="date"
                          aria-label="Revaluation evaluation deadline"
                          value={revalAssignDeadline[r.id] || defaultRevalDeadline}
                          onChange={(e) => setRevalAssignDeadline((p) => ({ ...p, [r.id]: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleAssignRevaluation(r.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded bg-[#14233C] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0061F2] disabled:opacity-50"
                        >
                          <UserCheck className="h-3 w-3" /> {actionBusy ? 'Assigning...' : 'Assign'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      )}
    </div>
  );
}
