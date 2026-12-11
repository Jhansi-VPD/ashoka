'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  LabRecordApi,
  PracticalBatchApi,
  PracticalEvaluationsApi,
  PracticalSessionApi,
  apiRequest,
  allocatePracticalStudentsApi,
  assignPracticalExaminersApi,
  autoAllocatePracticalStudentsApi,
  cancelPracticalSessionApi,
  completePracticalSessionApi,
  createPracticalBatchApi,
  createPracticalSessionApi,
  getLabRecordAccessUrlApi,
  getPracticalBatchApi,
  listExamRegistrationsApi,
  listExamRoomsApi,
  listFacultyAdminApi,
  listLabRecordsApi,
  listPracticalBatchesApi,
  listPracticalEvaluationsApi,
  listPracticalSessionsApi,
  listStudentsAdminApi,
  removePracticalStudentApi,
  reviewLabRecordApi,
  verifyPracticalEvaluationApi,
} from '@/lib/apiClient';

const LAB_STATUS_TONE: Record<string, BadgeTone> = {
  SUBMITTED: 'blue',
  VERIFIED: 'green',
  RETURNED: 'amber',
};
const SESSION_STATUS_TONE: Record<string, BadgeTone> = {
  SCHEDULED: 'blue',
  COMPLETED: 'green',
  CANCELLED: 'red',
};

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption {
  id: string; name: string; status: string;
  subjects?: Array<{ subjectId: string; subject?: { id: string; code: string; name: string } }>;
}
interface RoomOption { id: string; roomNumber: string; building?: string; capacity: number; status?: string; blockedSeats?: string[] }
interface FacultyOption { id: string; name: string; facultyCode?: string }
interface StudentOption { id: string; rollNumber: string; name: string }
interface RegOption { id: string; studentId: string; subjectIds: string[]; status: string }

export function PracticalPanel({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const rawRole = (currentUser as { role?: string } | null)?.role ?? '';
  const role = rawRole === 'exam' ? 'EXAMINATION' : rawRole === 'admin' ? 'SUPER_ADMIN' : rawRole === 'faculty' ? 'FACULTY' : rawRole === 'accounts' ? 'ACCOUNTS' : rawRole.toUpperCase();
  const isStaff = role === 'EXAMINATION' || role === 'SUPER_ADMIN';

  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [faculty, setFaculty] = useState<FacultyOption[]>([]);
  const [studentsById, setStudentsById] = useState<Record<string, StudentOption>>({});
  const [regs, setRegs] = useState<RegOption[]>([]);

  const [batches, setBatches] = useState<PracticalBatchApi[]>([]);
  const [sessions, setSessions] = useState<PracticalSessionApi[]>([]);
  const [labRecords, setLabRecords] = useState<LabRecordApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [batchSubject, setBatchSubject] = useState('');
  const [batchForm, setBatchForm] = useState({ subjectId: '', name: '', maxStudents: '' });
  const [detail, setDetail] = useState<PracticalBatchApi | null>(null);
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const [sessionForm, setSessionForm] = useState({
    roomId: '', date: '', shift: 'Morning', startTime: '', endTime: '',
    examinerFacultyId: '', externalExaminerFacultyId: '', submissionDeadline: '',
  });
  const [busy, setBusy] = useState(false);

  // Practical/viva marks review (staff) for a selected session
  const [marksSession, setMarksSession] = useState<PracticalSessionApi | null>(null);
  const [marksData, setMarksData] = useState<PracticalEvaluationsApi | null>(null);
  const [examinerDraft, setExaminerDraft] = useState({ examinerFacultyId: '', externalExaminerFacultyId: '' });
  const [marksBusy, setMarksBusy] = useState(false);

  const subjectOptions = useMemo(() => {
    const exam = exams.find((e) => e.id === examId);
    const seen = new Set<string>();
    return (exam?.subjects ?? [])
      .map((s) => s.subject ?? ({ id: s.subjectId, code: s.subjectId, name: s.subjectId } as { id: string; code: string; name: string }))
      .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  }, [exams, examId]);

  const loadAll = useCallback(async () => {
    if (!examId) return;
    try {
      const [b, s, l] = await Promise.all([
        listPracticalBatchesApi(examId, batchSubject ? { subjectId: batchSubject } : undefined),
        listPracticalSessionsApi(examId),
        listLabRecordsApi(examId, batchSubject ? { subjectId: batchSubject } : undefined),
      ]);
      setError(null);
      setBatches(Array.isArray(b) ? b : []);
      setSessions(Array.isArray(s) ? s : []);
      setLabRecords(Array.isArray(l) ? l : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load practicals';
      setError(msg);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [examId, batchSubject, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadAll(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [examsRes, roomsRes, facultyRes, studentsRes] = await Promise.allSettled([
        apiRequest<ExamOption[] | { exams?: ExamOption[]; data?: ExamOption[] }>('/examinations?page=1&limit=100'),
        listExamRoomsApi(),
        listFacultyAdminApi(),
        listStudentsAdminApi(200),
      ]);
      if (cancelled) return;
      if (examsRes.status === 'fulfilled') {
        const res = examsRes.value;
        const list: ExamOption[] = Array.isArray(res) ? res : res?.exams ?? res?.data ?? [];
        setExams(list);
        if (list.length > 0) setExamId((prev) => prev || list[0].id);
      }
      if (roomsRes.status === 'fulfilled') setRooms(roomsRes.value ?? []);
      if (facultyRes.status === 'fulfilled') setFaculty(facultyRes.value ?? []);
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
        if (!cancelled) setRegs((rows ?? []).filter((r) => r.status !== 'WITHDRAWN'));
      } catch { /* registrations only enhance the allocate picker */ }
    })();
    return () => { cancelled = true; };
  }, [examId]);

  const studentLabel = (id: string) => {
    const s = studentsById[id];
    return s ? `${s.rollNumber} — ${s.name}` : id;
  };

  const eligibleStudentIds = useMemo(() => {
    if (!detail) return [] as string[];
    const allocated = new Set((detail.students ?? []).filter((a) => a.active).map((a) => a.studentId));
    return regs
      .filter((r) => (!r.subjectIds?.length || r.subjectIds.includes(detail.subjectId)) && !allocated.has(r.studentId))
      .map((r) => r.studentId);
  }, [detail, regs]);

  const openDetail = useCallback(async (batchId: string) => {
    if (!examId) return;
    try {
      setDetail(await getPracticalBatchApi(examId, batchId));
      setSelectedStudents([]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load batch');
    }
  }, [examId, onToast]);

  const refresh = useCallback(async () => {
    await loadAll();
    if (detail) await openDetail(detail.id);
  }, [loadAll, detail, openDetail]);

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const max = Number(batchForm.maxStudents);
    if (!batchForm.subjectId || !batchForm.name.trim() || !Number.isInteger(max) || max < 1) {
      onToast('Subject, batch name and a positive capacity are required');
      return;
    }
    setBusy(true);
    try {
      const created = await createPracticalBatchApi(examId, {
        subjectId: batchForm.subjectId, name: batchForm.name.trim(), maxStudents: max,
      });
      onToast(`Batch "${created.name}" created`);
      setBatchForm({ subjectId: '', name: '', maxStudents: '' });
      await loadAll();
      await openDetail(created.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create batch');
    } finally {
      setBusy(false);
    }
  };

  const handleAllocate = async () => {
    if (!detail || selectedStudents.length === 0) return;
    setBusy(true);
    try {
      const res = await allocatePracticalStudentsApi(examId, detail.id, selectedStudents);
      onToast(`Allocated ${res.allocated} student(s)`);
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Allocation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoAllocate = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await autoAllocatePracticalStudentsApi(examId, detail.id);
      onToast(`Auto-allocated ${res.allocated} eligible student(s)`);
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Auto-allocation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (studentId: string) => {
    if (!detail) return;
    if (!window.confirm('Remove this student from the batch? The allocation record is preserved.')) return;
    try {
      await removePracticalStudentApi(examId, detail.id, studentId);
      onToast('Student removed from batch');
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Removal failed');
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !sessionForm.roomId || !sessionForm.date || !sessionForm.shift) {
      onToast('Room, date and shift are required');
      return;
    }
    setBusy(true);
    try {
      await createPracticalSessionApi(examId, {
        batchId: detail.id, roomId: sessionForm.roomId, date: sessionForm.date, shift: sessionForm.shift,
        startTime: sessionForm.startTime || undefined, endTime: sessionForm.endTime || undefined,
        examinerFacultyId: sessionForm.examinerFacultyId || undefined,
        externalExaminerFacultyId: sessionForm.externalExaminerFacultyId || undefined,
        submissionDeadline: sessionForm.submissionDeadline || undefined,
      });
      onToast('Practical session scheduled');
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Scheduling failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSessionStatus = async (session: PracticalSessionApi, to: 'COMPLETED' | 'CANCELLED') => {
    try {
      if (to === 'COMPLETED') await completePracticalSessionApi(examId, session.id);
      else await cancelPracticalSessionApi(examId, session.id);
      onToast(`Session ${to.toLowerCase()}`);
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Session update failed');
    }
  };

  const handleReview = async (record: LabRecordApi, toStatus: 'VERIFIED' | 'RETURNED') => {
    const remarks = window.prompt(toStatus === 'VERIFIED' ? 'Verification remarks (optional)' : 'Reason for returning (required)');
    if (toStatus === 'RETURNED' && !remarks?.trim()) { onToast('Remarks are required when returning a record'); return; }
    try {
      await reviewLabRecordApi(examId, record.id, { toStatus, remarks: remarks?.trim() || undefined });
      onToast(`Lab record ${toStatus.toLowerCase()}`);
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Review failed');
    }
  };

  const openSessionMarks = async (session: PracticalSessionApi) => {
    setMarksSession(session);
    setExaminerDraft({
      examinerFacultyId: session.examinerFacultyId ?? '',
      externalExaminerFacultyId: session.externalExaminerFacultyId ?? '',
    });
    try {
      setMarksData(await listPracticalEvaluationsApi(examId, session.id));
    } catch (err) {
      setMarksData(null);
      onToast(err instanceof Error ? err.message : 'Failed to load practical marks');
    }
  };

  const handleAssignExaminers = async () => {
    if (!marksSession) return;
    setMarksBusy(true);
    try {
      const updated = await assignPracticalExaminersApi(examId, marksSession.id, {
        examinerFacultyId: examinerDraft.examinerFacultyId,
        externalExaminerFacultyId: examinerDraft.externalExaminerFacultyId,
      });
      onToast('Session examiners updated; newly assigned examiners notified.');
      setMarksSession(updated);
      await refresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Examiner assignment failed');
    } finally {
      setMarksBusy(false);
    }
  };

  const handleVerifyMark = async (studentId: string, toStatus: 'VERIFIED' | 'RETURNED') => {
    if (!marksSession) return;
    const remarks = window.prompt(toStatus === 'VERIFIED' ? 'Verification remarks (optional)' : 'Reason for returning (required)');
    if (toStatus === 'RETURNED' && !remarks?.trim()) { onToast('Remarks are required when returning a record'); return; }
    setMarksBusy(true);
    try {
      await verifyPracticalEvaluationApi(examId, marksSession.id, studentId, {
        toStatus, remarks: remarks?.trim() || undefined,
      });
      onToast(`Practical/viva record ${toStatus.toLowerCase()}`);
      setMarksData(await listPracticalEvaluationsApi(examId, marksSession.id));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Marks review failed');
    } finally {
      setMarksBusy(false);
    }
  };

  const openLabRecord = async (recordId: string) => {
    try {
      const { url } = await getLabRecordAccessUrlApi(examId, recordId, 'view');
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not open lab record');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Practical Batches & Lab Records"
        description="Organize eligible students into practical batches, schedule laboratory sessions, and review lab-record submissions."
      />

      <Card title="Practical Batches" topAccent="blue">
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className={labelCls}>Examination</label>
            <Select value={examId} onChange={(e) => { setExamId(e.target.value); setDetail(null); }} className={inputCls}>
              {exams.length === 0 && <option value="">No examinations</option>}
              {exams.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.status})</option>)}
            </Select>
          </div>
          <div>
            <label className={labelCls}>Subject filter</label>
            <Select value={batchSubject} onChange={(e) => setBatchSubject(e.target.value)} className={inputCls}>
              <option value="">All subjects</option>
              {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </Select>
          </div>
        </div>

        {loading && <p className="text-sm text-slate-500">Loading practical batches…</p>}
        {error && <p className="text-sm text-red-600">Could not load practicals: {error}</p>}
        {!loading && !error && batches.length === 0 && (
          <EmptyState title="No practical batches" description="Create a batch for a subject of this examination." />
        )}
        {batches.length > 0 && (
          <TableWrap>
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Batch</th><th className="px-3 py-2">Subject</th>
                  <th className="px-3 py-2">Students</th><th className="px-3 py-2">Sessions</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2 font-semibold">{b.name}</td>
                    <td className="px-3 py-2">{b.subject ? `${b.subject.code} — ${b.subject.name}` : b.subjectId}</td>
                    <td className="px-3 py-2">{(b.students ?? []).filter((s) => s.active).length} / {b.maxStudents}</td>
                    <td className="px-3 py-2">{(b.sessions ?? []).length}</td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => void openDetail(b.id)} className="font-semibold text-[#0052CC] hover:underline">View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
          </TableWrap>
        )}
      </Card>

      {isStaff && (
        <Card title="New Practical Batch" topAccent="amber">
          <form onSubmit={handleCreateBatch} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={labelCls}>Subject</label>
              <Select value={batchForm.subjectId} onChange={(e) => setBatchForm({ ...batchForm, subjectId: e.target.value })} required className={inputCls}>
                <option value="">Select subject</option>
                {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </Select>
            </div>
            <div>
              <label className={labelCls}>Batch name</label>
              <input value={batchForm.name} onChange={(e) => setBatchForm({ ...batchForm, name: e.target.value })} required placeholder="e.g. Batch A" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Max students (capacity)</label>
              <input type="number" min={1} value={batchForm.maxStudents} onChange={(e) => setBatchForm({ ...batchForm, maxStudents: e.target.value })} required className={inputCls} />
            </div>
            <div className="flex justify-end sm:col-span-3">
              <button type="submit" disabled={busy} className="rounded-lg bg-[#6B46C1] px-4 py-2 text-sm font-semibold text-white hover:bg-[#805AD5] disabled:opacity-50">Create Batch</button>
            </div>
          </form>
        </Card>
      )}

      {detail && (
        <Card title={`Batch: ${detail.name}`} topAccent="cyan">
          <div className="space-y-5 text-sm text-slate-700">
            <p className="text-xs text-slate-500">
              {(detail.students ?? []).filter((s) => s.active).length} of {detail.maxStudents} seats filled
            </p>

            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Allocated students</h4>
              {(detail.students ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No students allocated yet.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {(detail.students ?? []).map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                      <span>{a.student ? `${a.student.rollNumber} — ${a.student.name}` : studentLabel(a.studentId)}</span>
                      {isStaff && (
                        <button type="button" onClick={() => void handleRemove(a.studentId)} className="font-semibold text-red-600 hover:underline">Remove</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {isStaff && (
                <div className="mt-3 space-y-2">
                  <label className={labelCls}>Eligible unallocated students (registered for this subject)</label>
                  <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                    {eligibleStudentIds.length === 0 && <p className="text-xs text-slate-500">No eligible unallocated students remaining.</p>}
                    {eligibleStudentIds.map((sid) => (
                      <label key={sid} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={selectedStudents.includes(sid)}
                          onChange={(e) => setSelectedStudents((prev) => (e.target.checked ? [...prev, sid] : prev.filter((x) => x !== sid)))}
                        />
                        {studentLabel(sid)}
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy || selectedStudents.length === 0} onClick={() => void handleAllocate()} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
                      Allocate Selected
                    </button>
                    <button type="button" disabled={busy} onClick={() => void handleAutoAllocate()} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold disabled:opacity-50">
                      Auto-allocate Eligible
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Sessions</h4>
              {(detail.sessions ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No sessions scheduled for this batch.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {(detail.sessions ?? []).map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                      <span>{s.date} · {s.shift} · {s.room?.roomNumber ?? s.roomId} · {s.status}{s.examinerFaculty ? ` · Examiner ${s.examinerFaculty.name}` : ''}{s.externalExaminerFaculty ? ` · External ${s.externalExaminerFaculty.name}` : ''}</span>
                      {isStaff && (
                        <span className="flex gap-2">
                          <button type="button" onClick={() => void openSessionMarks(s)} className="font-semibold text-[#0052CC] hover:underline">Marks</button>
                          {s.status === 'SCHEDULED' && (
                            <>
                              <button type="button" onClick={() => void handleSessionStatus(s, 'COMPLETED')} className="font-semibold text-green-700 hover:underline">Complete</button>
                              <button type="button" onClick={() => void handleSessionStatus(s, 'CANCELLED')} className="font-semibold text-red-600 hover:underline">Cancel</button>
                            </>
                          )}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {isStaff && (
                <form onSubmit={handleCreateSession} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className={labelCls}>Laboratory / room</label>
                    <Select value={sessionForm.roomId} onChange={(e) => setSessionForm({ ...sessionForm, roomId: e.target.value })} required className={inputCls}>
                      <option value="">Select room</option>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.roomNumber}{r.building ? ` · ${r.building}` : ''} · capacity {r.capacity - (r.blockedSeats?.length ?? 0)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className={labelCls}>Date</label>
                    <input type="date" value={sessionForm.date} onChange={(e) => setSessionForm({ ...sessionForm, date: e.target.value })} required className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Shift</label>
                    <input value={sessionForm.shift} onChange={(e) => setSessionForm({ ...sessionForm, shift: e.target.value })} required className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Examiner (optional)</label>
                    <Select value={sessionForm.examinerFacultyId} onChange={(e) => setSessionForm({ ...sessionForm, examinerFacultyId: e.target.value })} className={inputCls}>
                      <option value="">Not assigned</option>
                      {faculty.map((f) => <option key={f.id} value={f.id}>{f.name}{f.facultyCode ? ` (${f.facultyCode})` : ''}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className={labelCls}>External examiner (optional)</label>
                    <Select value={sessionForm.externalExaminerFacultyId} onChange={(e) => setSessionForm({ ...sessionForm, externalExaminerFacultyId: e.target.value })} className={inputCls}>
                      <option value="">Not assigned</option>
                      {faculty.map((f) => <option key={f.id} value={f.id}>{f.name}{f.facultyCode ? ` (${f.facultyCode})` : ''}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className={labelCls}>Lab-record deadline (optional)</label>
                    <input type="date" value={sessionForm.submissionDeadline} onChange={(e) => setSessionForm({ ...sessionForm, submissionDeadline: e.target.value })} className={inputCls} />
                  </div>
                  <div className="flex items-end">
                    <button type="submit" disabled={busy} className="rounded-lg bg-[#6B46C1] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Schedule Session</button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </Card>
      )}

      {marksSession && (
        <Card title={`Practical / Viva Marks — ${marksSession.subject?.code ?? marksSession.subjectId} · ${marksSession.date} ${marksSession.shift}`} topAccent="cyan">
          <div className="space-y-3 text-sm text-slate-700">
            {isStaff && marksSession.status === 'SCHEDULED' && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[200px]">
                  <label className={labelCls}>Internal examiner</label>
                  <Select value={examinerDraft.examinerFacultyId} onChange={(e) => setExaminerDraft((d) => ({ ...d, examinerFacultyId: e.target.value }))} className={inputCls}>
                    <option value="">Not assigned</option>
                    {faculty.map((f) => <option key={f.id} value={f.id}>{f.name}{f.facultyCode ? ` (${f.facultyCode})` : ''}</option>)}
                  </Select>
                </div>
                <div className="min-w-[200px]">
                  <label className={labelCls}>External examiner</label>
                  <Select value={examinerDraft.externalExaminerFacultyId} onChange={(e) => setExaminerDraft((d) => ({ ...d, externalExaminerFacultyId: e.target.value }))} className={inputCls}>
                    <option value="">Not assigned</option>
                    {faculty.map((f) => <option key={f.id} value={f.id}>{f.name}{f.facultyCode ? ` (${f.facultyCode})` : ''}</option>)}
                  </Select>
                </div>
                <button type="button" disabled={marksBusy} onClick={() => void handleAssignExaminers()} className="rounded-lg bg-[#6B46C1] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  Assign Examiners
                </button>
              </div>
            )}
            {!marksData ? (
              <p className="text-sm text-slate-500">Loading practical/viva records…</p>
            ) : marksData.records.length === 0 ? (
              <EmptyState title="No marks entered yet" description="The assigned examiners enter practical/viva marks from their Examiner Workspace." />
            ) : (
              <TableWrap>
                <thead className="bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Student</th><th className="px-3 py-2">Attendance</th>
                    <th className="px-3 py-2">Practical</th><th className="px-3 py-2">Viva</th>
                    <th className="px-3 py-2">Examiner</th><th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {marksData.records.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2">{r.student ? `${r.student.rollNumber} — ${r.student.name}` : r.studentId}</td>
                      <td className="px-3 py-2">{r.attendanceStatus}</td>
                      <td className="px-3 py-2">{r.practicalMarks ?? '—'}{r.practicalMaxMarks != null ? ` / ${r.practicalMaxMarks}` : ''}</td>
                      <td className="px-3 py-2">{r.vivaMarks ?? '—'}{r.vivaMaxMarks != null ? ` / ${r.vivaMaxMarks}` : ''}</td>
                      <td className="px-3 py-2">{r.examinerFaculty?.name ?? '—'}{r.examinerFaculty?.isExternalExaminer ? ' (External)' : ''}</td>
                      <td className="px-3 py-2">
                        <Badge tone={r.status === 'VERIFIED' ? 'green' : r.status === 'SUBMITTED' ? 'blue' : 'slate'}>{r.status}</Badge>
                        {r.returnRemarks ? <span className="block text-xs text-amber-700">Returned: {r.returnRemarks}</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {isStaff && r.status === 'SUBMITTED' && (
                          <>
                            <button type="button" disabled={marksBusy} onClick={() => void handleVerifyMark(r.studentId, 'VERIFIED')} className="font-semibold text-green-700 hover:underline">Verify</button>
                            {' · '}<button type="button" disabled={marksBusy} onClick={() => void handleVerifyMark(r.studentId, 'RETURNED')} className="font-semibold text-red-600 hover:underline">Return</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
            <p className="text-xs text-slate-400">Component records do not alter published results; how practical/viva components combine into results awaits an institutional decision.</p>
          </div>
        </Card>
      )}

      <Card title="Scheduled Practical Sessions" topAccent="green">
        {sessions.length === 0 ? (
          <EmptyState title="No sessions" description="Sessions for this examination will appear here." />
        ) : (
          <TableWrap>
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Date / Shift</th><th className="px-3 py-2">Batch</th>
                  <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Room</th>
                  <th className="px-3 py-2">Examiner</th><th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2">{s.date} · {s.shift}</td>
                    <td className="px-3 py-2">{s.batch?.name ?? s.batchId}</td>
                    <td className="px-3 py-2">{s.subject ? `${s.subject.code} — ${s.subject.name}` : s.subjectId}</td>
                    <td className="px-3 py-2">{s.room?.roomNumber ?? s.roomId}</td>
                    <td className="px-3 py-2">
                      {s.examinerFaculty?.name ?? '—'}
                      {s.externalExaminerFaculty ? <span className="block text-xs text-slate-500">External: {s.externalExaminerFaculty.name}</span> : null}
                    </td>
                    <td className="px-3 py-2"><Badge tone={SESSION_STATUS_TONE[s.status] ?? 'slate'}>{s.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
          </TableWrap>
        )}
      </Card>

      <Card title="Lab Records" topAccent="amber">
        {labRecords.length === 0 ? (
          <EmptyState title="No lab records" description="Student lab-record submissions for this examination will appear here." />
        ) : (
          <TableWrap>
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Student</th><th className="px-3 py-2">Subject</th>
                  <th className="px-3 py-2">File</th><th className="px-3 py-2">Version</th>
                  <th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {labRecords.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2">{r.student ? `${r.student.rollNumber} — ${r.student.name}` : studentLabel(r.studentId)}</td>
                    <td className="px-3 py-2">{r.subject ? `${r.subject.code} — ${r.subject.name}` : r.subjectId}</td>
                    <td className="px-3 py-2">{r.fileName}</td>
                    <td className="px-3 py-2">v{r.version}</td>
                    <td className="px-3 py-2"><Badge tone={LAB_STATUS_TONE[r.status] ?? 'slate'}>{r.status}</Badge></td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => void openLabRecord(r.id)} className="font-semibold text-[#0052CC] hover:underline">View</button>
                      {r.status === 'SUBMITTED' && (
                        <>
                          {' · '}<button type="button" onClick={() => void handleReview(r, 'VERIFIED')} className="font-semibold text-green-700 hover:underline">Verify</button>
                          {' · '}<button type="button" onClick={() => void handleReview(r, 'RETURNED')} className="font-semibold text-red-600 hover:underline">Return</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
