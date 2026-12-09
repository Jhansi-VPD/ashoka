'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  apiRequest,
  MalpracticeCaseApi,
  MalpracticeCaseStatusApi,
  getMalpracticeCaseApi,
  getMalpracticeCaseSummaryApi,
  getMalpracticeEvidenceAccessUrlApi,
  listExamRegistrationsApi,
  listExamRoomsApi,
  listExamTimetableSlotsApi,
  listFacultyAdminApi,
  listMalpracticeCasesApi,
  listStudentsAdminApi,
  registerMalpracticeCaseApi,
  transitionMalpracticeCaseApi,
  uploadMalpracticeEvidenceApi,
} from '@/lib/apiClient';

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under Review',
  INVESTIGATION: 'Investigation',
  DECISION_PENDING: 'Decision Pending',
  CLOSED: 'Closed',
};

const STATUS_TONE: Record<string, BadgeTone> = {
  DRAFT: 'slate',
  SUBMITTED: 'blue',
  UNDER_REVIEW: 'cyan',
  INVESTIGATION: 'purple',
  DECISION_PENDING: 'amber',
  CLOSED: 'green',
};

const ALL_STATUSES: MalpracticeCaseStatusApi[] = [
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'INVESTIGATION', 'DECISION_PENDING', 'CLOSED',
];

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption { id: string; name: string; code?: string | null; status?: string; subjects?: Array<{ subjectId: string; subject?: { id: string; code: string; name: string } }> }
interface SlotOption { id: string; subjectId: string; date: string; shift: string; subject?: { code: string; name: string } }
interface RegOption { id: string; studentId: string; applicationNo: string; subjectIds: string[]; status: string }
interface RoomOption { id: string; roomNumber: string; building?: string }
interface StudentOption { id: string; rollNumber: string; name: string }
interface FacultyOption { id: string; facultyCode?: string; name: string; status?: string }
interface Summary { total: number; draft: number; submitted: number; underReview: number; investigation: number; decisionPending: number; closed: number; open: number }

export function MalpracticeCasePanel({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const role = (currentUser as { role?: string } | null)?.role ?? '';
  const isStaff = role === 'EXAMINATION' || role === 'SUPER_ADMIN';
  const canDecide = role === 'SUPER_ADMIN';

  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [regs, setRegs] = useState<RegOption[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [studentsById, setStudentsById] = useState<Record<string, StudentOption>>({});
  const [faculty, setFaculty] = useState<FacultyOption[]>([]);

  const [cases, setCases] = useState<MalpracticeCaseApi[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [search, setSearch] = useState('');

  const [detail, setDetail] = useState<MalpracticeCaseApi | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [form, setForm] = useState({
    studentId: '', slotId: '', subjectId: '', roomId: '',
    caseCategory: '', description: '', incidentDate: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [actionNotes, setActionNotes] = useState('');
  const [assignedToId, setAssignedToId] = useState('');
  const [officerUserId, setOfficerUserId] = useState('');
  const [recommendation, setRecommendation] = useState('');
  const [findings, setFindings] = useState('');
  const [decision, setDecision] = useState('');
  const [penaltyOutcome, setPenaltyOutcome] = useState('');
  const [decisionRemarks, setDecisionRemarks] = useState('');
  const [acting, setActing] = useState(false);

  const subjectOptions = useMemo(() => {
    const exam = exams.find((e) => e.id === examId);
    const fromExam = (exam?.subjects ?? [])
      .map((s) => s.subject ?? ({ id: s.subjectId, code: s.subjectId, name: s.subjectId } as { id: string; code: string; name: string }))
      .filter(Boolean);
    const seen = new Set<string>();
    return fromExam.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  }, [exams, examId]);

  const slotSubjectLabel = useCallback((slotId: string) => {
    const slot = slots.find((s) => s.id === slotId);
    if (!slot) return '';
    const subj = subjectOptions.find((s) => s.id === slot.subjectId);
    return subj ? `${subj.code} — ${subj.name}` : slot.subjectId;
  }, [slots, subjectOptions]);

  const loadCases = useCallback(async () => {
    if (!examId) return;
    try {
      const [list, sum] = await Promise.all([
        listMalpracticeCasesApi(examId, {
          status: statusFilter || undefined,
          subjectId: subjectFilter || undefined,
          search: search.trim() || undefined,
        }),
        getMalpracticeCaseSummaryApi(examId),
      ]);
      setError(null);
      setCases(Array.isArray(list) ? list : []);
      setSummary(sum);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load malpractice cases';
      setError(msg);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [examId, statusFilter, subjectFilter, search, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadCases(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadCases]);

  // Initial data: exams, students, faculty, rooms
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [examsRes, studentsRes, facultyRes, roomsRes] = await Promise.allSettled([
          apiRequest<ExamOption[] | { exams?: ExamOption[]; data?: ExamOption[] }>('/examinations?page=1&limit=100'),
          listStudentsAdminApi(200),
          listFacultyAdminApi(),
          listExamRoomsApi(),
        ]);
        if (!cancelled && examsRes.status === 'fulfilled') {
          const res = examsRes.value;
          const list: ExamOption[] = Array.isArray(res) ? res : res?.exams ?? res?.data ?? [];
          setExams(list);
          if (list.length > 0) setExamId((prev) => prev || list[0].id);
        }
        if (!cancelled && studentsRes.status === 'fulfilled') {
          const rows: StudentOption[] = studentsRes.value?.data ?? [];
          const map: Record<string, StudentOption> = {};
          rows.forEach((s) => { map[s.id] = s; });
          setStudentsById(map);
        }
        if (!cancelled && facultyRes.status === 'fulfilled') {
          setFaculty((facultyRes.value ?? []).filter((f: FacultyOption) => !f.status || f.status === 'Active'));
        }
        if (!cancelled && roomsRes.status === 'fulfilled') {
          setRooms(roomsRes.value ?? []);
        }
      } catch { /* individual loads are best-effort; errors toast on use */ }
    })();
    return () => { cancelled = true; };
  }, []);

  // Per-examination data: slots + registrations
  useEffect(() => {
    if (!examId) return;
    let cancelled = false;
    (async () => {
      const [slotsRes, regsRes] = await Promise.allSettled([
        listExamTimetableSlotsApi(examId),
        listExamRegistrationsApi(examId),
      ]);
      if (cancelled) return;
      if (slotsRes.status === 'fulfilled') setSlots(slotsRes.value ?? []);
      if (regsRes.status === 'fulfilled') setRegs((regsRes.value ?? []).filter((r: RegOption) => r.status !== 'WITHDRAWN'));
    })();
    return () => { cancelled = true; };
  }, [examId]);

  const openDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const row = await getMalpracticeCaseApi(id);
      setDetail(row);
      setActionNotes(''); setRecommendation(''); setFindings(''); setDecision(''); setPenaltyOutcome(''); setDecisionRemarks('');
      setAssignedToId(row.assignedToId ?? ''); setOfficerUserId('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load case details');
    } finally {
      setDetailLoading(false);
    }
  }, [onToast]);

  const refreshDetail = useCallback(async () => {
    if (detail) await openDetail(detail.id);
    await loadCases();
  }, [detail, openDetail, loadCases]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examId) { onToast('Select an examination first'); return; }
    if (!form.studentId) { onToast('Select a registered student'); return; }
    if (!form.caseCategory.trim() || !form.description.trim()) { onToast('Case category and description are required'); return; }
    setSubmitting(true);
    try {
      const created = await registerMalpracticeCaseApi(examId, {
        studentId: form.studentId,
        slotId: form.slotId || undefined,
        subjectId: form.slotId ? undefined : (form.subjectId || undefined),
        roomId: form.roomId || undefined,
        caseCategory: form.caseCategory.trim(),
        description: form.description.trim(),
        incidentDate: form.incidentDate || undefined,
      });
      onToast(`Case ${created.caseReference} registered`);
      setForm({ studentId: '', slotId: '', subjectId: '', roomId: '', caseCategory: '', description: '', incidentDate: '' });
      await loadCases();
      await openDetail(created.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to register case');
    } finally {
      setSubmitting(false);
    }
  };

  const doTransition = async (toStatus: MalpracticeCaseStatusApi, confirmMsg?: string) => {
    if (!detail) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setActing(true);
    try {
      await transitionMalpracticeCaseApi(detail.id, {
        toStatus,
        notes: actionNotes.trim() || undefined,
        assignedToId: (officerUserId.trim() || assignedToId) || undefined,
        recommendation: recommendation.trim() || undefined,
        findings: findings.trim() || undefined,
        decision: decision.trim() || undefined,
        penaltyOutcome: penaltyOutcome.trim() || undefined,
        decisionRemarks: decisionRemarks.trim() || undefined,
      });
      onToast(`Case moved to ${STATUS_LABEL[toStatus]}`);
      await refreshDetail();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Transition failed');
    } finally {
      setActing(false);
    }
  };

  const handleEvidenceFile = async (file: File | null) => {
    if (!detail || !file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = String(reader.result ?? '');
        const base64 = result.includes(',') ? result.split(',').slice(1).join(',') : result;
        await uploadMalpracticeEvidenceApi(detail.id, {
          fileName: file.name,
          contentBase64: base64,
          mimeType: file.type || undefined,
        });
        onToast(`Evidence "${file.name}" uploaded`);
        await refreshDetail();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Evidence upload failed');
      }
    };
    reader.readAsDataURL(file);
  };

  const openEvidence = async (evidenceId: string) => {
    if (!detail) return;
    try {
      const { url } = await getMalpracticeEvidenceAccessUrlApi(detail.id, evidenceId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not open evidence');
    }
  };

  const studentLabel = (studentId: string) => {
    const s = studentsById[studentId];
    return s ? `${s.rollNumber} — ${s.name}` : studentId;
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Malpractice / UFM Cases"
        description="Register, investigate and decide malpractice cases. Registering a case never alters marks; decisions are applied only through the controlled marks workflows."
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        {[
          ['Total', summary?.total ?? 0], ['Open', summary?.open ?? 0],
          ['Draft', summary?.draft ?? 0], ['Submitted', summary?.submitted ?? 0],
          ['Under Review', summary?.underReview ?? 0], ['Investigation', summary?.investigation ?? 0],
          ['Decision Pending', summary?.decisionPending ?? 0], ['Closed', summary?.closed ?? 0],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
            <p className="text-lg font-bold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      <Card title="Cases" topAccent="coral">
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
            <label className={labelCls}>Search (student / case ref)</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Roll no, name or MP-…" className={inputCls} />
          </div>
        </div>

        {loading && <p className="text-sm text-slate-500">Loading cases…</p>}
        {error && <p className="text-sm text-red-600">Could not load cases: {error}</p>}
        {!loading && !error && cases.length === 0 && (
          <EmptyState title="No malpractice cases" description="No cases match the current filters for this examination." />
        )}
        {cases.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Case</th><th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Subject</th><th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cases.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-semibold">{c.caseReference}</td>
                    <td className="px-3 py-2">{c.student ? `${c.student.rollNumber} — ${c.student.name}` : studentLabel(c.studentId)}</td>
                    <td className="px-3 py-2">{c.subject ? `${c.subject.code} — ${c.subject.name}` : c.subjectId}</td>
                    <td className="px-3 py-2">{c.caseCategory}</td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[c.status] ?? 'slate'}>{STATUS_LABEL[c.status] ?? c.status}</Badge></td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => void openDetail(c.id)} className="font-semibold text-[#0052CC] hover:underline">View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      {isStaff && (
        <Card title="Register Malpractice Case" topAccent="amber">
          <form onSubmit={handleRegister} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Student (registered for this examination)</label>
              <select value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })} required className={inputCls}>
                <option value="">Select student</option>
                {regs.map((r) => (
                  <option key={r.id} value={r.studentId}>
                    {studentLabel(r.studentId)} · {r.applicationNo}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Examination slot (optional)</label>
              <select value={form.slotId} onChange={(e) => setForm({ ...form, slotId: e.target.value })} className={inputCls}>
                <option value="">Not linked to a slot</option>
                {slots.map((s) => (
                  <option key={s.id} value={s.id}>{s.date} · {s.shift} · {slotSubjectLabel(s.id)}</option>
                ))}
              </select>
              {form.slotId && <p className="mt-1 text-[11px] text-slate-500">Subject is taken from the slot: {slotSubjectLabel(form.slotId)}</p>}
            </div>
            {!form.slotId && (
              <div>
                <label className={labelCls}>Subject</label>
                <select value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })} className={inputCls}>
                  <option value="">Select subject</option>
                  {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className={labelCls}>Room (optional, auto-filled from seating if available)</label>
              <select value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })} className={inputCls}>
                <option value="">Auto / not specified</option>
                {rooms.map((r) => <option key={r.id} value={r.id}>{r.roomNumber}{r.building ? ` · ${r.building}` : ''}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Case category</label>
              <input value={form.caseCategory} onChange={(e) => setForm({ ...form, caseCategory: e.target.value })} required placeholder="As reported (e.g. possession of unauthorized material)" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Incident date</label>
              <input type="date" value={form.incidentDate} onChange={(e) => setForm({ ...form, incidentDate: e.target.value })} className={inputCls} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Description</label>
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required rows={3} className={inputCls} />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button type="submit" disabled={submitting} className="rounded-lg bg-[#6B46C1] px-4 py-2 text-sm font-semibold text-white hover:bg-[#805AD5] disabled:opacity-50">
                {submitting ? 'Registering…' : 'Register Case'}
              </button>
            </div>
          </form>
        </Card>
      )}

      {(detail || detailLoading) && (
        <Card title={detail ? `Case ${detail.caseReference}` : 'Loading case…'} topAccent="blue">
          {!detail && detailLoading && <p className="text-sm text-slate-500">Loading case details…</p>}
          {detail && (
            <div className="space-y-5 text-sm text-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[detail.status] ?? 'slate'}>{STATUS_LABEL[detail.status] ?? detail.status}</Badge>
                <span className="text-xs text-slate-500">{detail.caseCategory} · Reported by {detail.reportedByName}{detail.incidentDate ? ` · ${detail.incidentDate}` : ''}</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                <p><strong>Student:</strong> {detail.student ? `${detail.student.rollNumber} — ${detail.student.name}` : studentLabel(detail.studentId)}</p>
                <p><strong>Subject:</strong> {detail.subject ? `${detail.subject.code} — ${detail.subject.name}` : detail.subjectId}</p>
                <p><strong>Slot:</strong> {detail.slot ? `${detail.slot.date} · ${detail.slot.shift}` : '—'}</p>
                <p><strong>Room / Seat:</strong> {detail.room ? detail.room.roomNumber : '—'}{detail.seatNumber ? ` · ${detail.seatNumber}` : ''}</p>
                <p><strong>Registration:</strong> {detail.registration ? detail.registration.applicationNo : '—'}</p>
                <p><strong>Exam-day attendance:</strong> {detail.candidateAttendance ? `${detail.candidateAttendance.status}${detail.candidateAttendance.incidentNote ? ` (${detail.candidateAttendance.incidentNote})` : ''}` : 'Not recorded'}</p>
                <p className="sm:col-span-2"><strong>Description:</strong> {detail.description}</p>
                {detail.assignedToName && <p><strong>Investigating officer:</strong> {detail.assignedToName}</p>}
                {detail.studentResponse && <p className="sm:col-span-2"><strong>Student response:</strong> {detail.studentResponse}</p>}
                {detail.recommendation && <p className="sm:col-span-2"><strong>Recommendation:</strong> {detail.recommendation} ({detail.recommendationByName ?? ''})</p>}
                {detail.status === 'CLOSED' && (
                  <>
                    <p className="sm:col-span-2"><strong>Findings:</strong> {detail.findings ?? '—'}</p>
                    <p className="sm:col-span-2"><strong>Decision:</strong> {detail.decision ?? '—'}</p>
                    <p className="sm:col-span-2"><strong>Penalty / outcome:</strong> {detail.penaltyOutcome ?? '—'}</p>
                    <p className="text-slate-500">Decided by {detail.decisionByName ?? '—'}{detail.decisionDate ? ` · ${String(detail.decisionDate).slice(0, 19).replace('T', ' ')}` : ''}</p>
                  </>
                )}
              </div>

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Evidence</h4>
                {(detail.evidence ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">No evidence uploaded yet.</p>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {(detail.evidence ?? []).map((ev) => (
                      <li key={ev.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                        <span>{ev.fileName} <span className="text-slate-400">· {ev.uploadedByName}{ev.byteLength ? ` · ${ev.byteLength} bytes` : ''}</span></span>
                        <button type="button" onClick={() => void openEvidence(ev.id)} className="font-semibold text-[#0052CC] hover:underline">Open</button>
                      </li>
                    ))}
                  </ul>
                )}
                {detail.status !== 'CLOSED' && (
                  <div className="mt-2">
                    <label className={labelCls}>Upload evidence (PDF/document, max 10 MB)</label>
                    <input type="file" onChange={(e) => void handleEvidenceFile(e.target.files?.[0] ?? null)} className="text-xs" />
                  </div>
                )}
              </div>

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Case history</h4>
                {(detail.history ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">No history recorded.</p>
                ) : (
                  <ol className="space-y-1.5 text-xs">
                    {(detail.history ?? []).map((h) => (
                      <li key={h.id} className="rounded-lg bg-slate-50 px-3 py-2">
                        <strong>{h.action}</strong>
                        {h.fromStatus || h.toStatus ? ` · ${h.fromStatus ?? '—'} → ${h.toStatus ?? '—'}` : ''}
                        {` · ${h.actorName}${h.createdAt ? ` · ${String(h.createdAt).slice(0, 19).replace('T', ' ')}` : ''}`}
                        {h.notes ? <span className="block text-slate-600">{h.notes}</span> : null}
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {isStaff && detail.status !== 'CLOSED' && (
                <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Review / investigation / decision</h4>
                  <div>
                    <label className={labelCls}>Notes</label>
                    <input value={actionNotes} onChange={(e) => setActionNotes(e.target.value)} className={inputCls} placeholder="Optional note recorded in case history" />
                  </div>
                  {detail.status === 'UNDER_REVIEW' && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className={labelCls}>Investigating officer (faculty)</label>
                        <select value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)} className={inputCls}>
                          <option value="">Select faculty</option>
                          {faculty.map((f) => <option key={f.id} value={f.id}>{f.name}{f.facultyCode ? ` (${f.facultyCode})` : ''}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Or examination staff user ID</label>
                        <input value={officerUserId} onChange={(e) => setOfficerUserId(e.target.value)} className={inputCls} placeholder="User ID (overrides faculty selection)" />
                      </div>
                    </div>
                  )}
                  {detail.status === 'INVESTIGATION' && (
                    <div>
                      <label className={labelCls}>Recommendation (required to move to decision)</label>
                      <textarea value={recommendation} onChange={(e) => setRecommendation(e.target.value)} rows={2} className={inputCls} />
                    </div>
                  )}
                  {detail.status === 'DECISION_PENDING' && canDecide && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div><label className={labelCls}>Findings</label><textarea value={findings} onChange={(e) => setFindings(e.target.value)} rows={2} className={inputCls} /></div>
                      <div><label className={labelCls}>Decision</label><textarea value={decision} onChange={(e) => setDecision(e.target.value)} rows={2} className={inputCls} /></div>
                      <div><label className={labelCls}>Penalty / outcome (as decided by authority)</label><input value={penaltyOutcome} onChange={(e) => setPenaltyOutcome(e.target.value)} className={inputCls} /></div>
                      <div><label className={labelCls}>Decision remarks / references</label><input value={decisionRemarks} onChange={(e) => setDecisionRemarks(e.target.value)} className={inputCls} /></div>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {detail.status === 'DRAFT' && (
                      <button type="button" disabled={acting} onClick={() => void doTransition('SUBMITTED')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Submit Case</button>
                    )}
                    {detail.status === 'SUBMITTED' && (
                      <button type="button" disabled={acting} onClick={() => void doTransition('UNDER_REVIEW')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Start Review</button>
                    )}
                    {detail.status === 'UNDER_REVIEW' && (
                      <button type="button" disabled={acting} onClick={() => void doTransition('INVESTIGATION')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Start Investigation</button>
                    )}
                    {detail.status === 'INVESTIGATION' && (
                      <button type="button" disabled={acting} onClick={() => void doTransition('DECISION_PENDING')} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Move to Decision</button>
                    )}
                    {detail.status === 'DECISION_PENDING' && (
                      <>
                        {canDecide ? (
                          <button type="button" disabled={acting} onClick={() => void doTransition('CLOSED', 'Record this decision and close the case? This cannot be undone.')} className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Record Decision &amp; Close</button>
                        ) : (
                          <p className="text-xs text-slate-500">Final decision can only be recorded by an authorised administrator (SUPER_ADMIN).</p>
                        )}
                        <button type="button" disabled={acting} onClick={() => void doTransition('INVESTIGATION', 'Send this case back for further investigation? Notes are required.')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold disabled:opacity-50">Send Back to Investigation</button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
