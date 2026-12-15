'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Archive, CalendarClock, CheckCircle2, Clock, Search, ShieldAlert, Sliders, XCircle } from 'lucide-react';
import {
  createExamShiftApi,
  EnrichedElectiveChangeRequestApi,
  ExamShiftConfigApi,
  getInstitutionSettingsApi,
  getStudentArchiveApi,
  listElectiveChangeQueueApi,
  listExamShiftsApi,
  listGenerationBatchesApi,
  listPassedOutStudentsApi,
  putInstitutionSettingApi,
  reviewElectiveChangeApi,
  updateExamShiftApi,
} from '@/lib/apiClient';
import { Badge, Card, EmptyState, TableWrap, Select } from '@/components/ui/SharedUI';

export function ExamAdminElectiveQueuePanel({ onToast }: { onToast: (msg: string) => void }) {
  const [rows, setRows] = useState<EnrichedElectiveChangeRequestApi[]>([]);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setRows(await listElectiveChangeQueueApi());
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to refresh elective change queue.');
    }
  }, [onToast]);

  useEffect(() => {
    let active = true;
    listElectiveChangeQueueApi()
      .then((res) => {
        if (active) setRows(res);
      })
      .catch((err) => {
        if (active) onToast(err instanceof Error ? err.message : 'Unable to load elective change queue.');
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const handleDecision = async (req: EnrichedElectiveChangeRequestApi, approve: boolean) => {
    setBusyId(req.id);
    try {
      await reviewElectiveChangeApi(req.id, { approve, remarks: remarks[req.id] || undefined });
      onToast(
        approve
          ? `Elective change approved for ${req.student.rollNumber}; prior attendance preserved & student notified.`
          : `Elective change rejected for ${req.student.rollNumber}.`,
      );
      await reload();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to process elective change request');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card
      title={`Examination Controller — Elective Change Review Queue (${rows.length})`}
      topAccent="blue"
      subtitle="Displays student details, current subject attendance %, open exam registration status, and full transition history"
    >
      {rows.length === 0 ? (
        <EmptyState
          title="No elective change requests"
          description="Student elective-change submissions arrive here routed to Examination Controller."
        />
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-900">
                    {r.student.rollNumber} — {r.student.name}
                  </span>
                  <span className="ml-2 text-slate-500">
                    {r.student.course?.name ?? ''} {r.student.branch?.code ?? ''} · {r.student.semester?.label ?? ''}
                  </span>
                </div>
                <Badge tone={r.status === 'APPROVED' ? 'green' : r.status === 'REJECTED' ? 'red' : 'amber'}>
                  {r.workflowStatus || r.status}
                </Badge>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px] bg-white rounded-lg border border-slate-100 p-2">
                <div>
                  <span className="text-slate-400">Switch Requested:</span>
                  <p className="font-semibold text-slate-800">{r.currentSubject.code} → {r.requestedSubject.code}</p>
                </div>
                <div>
                  <span className="text-slate-400">Current Elective Attendance:</span>
                  <p className="font-semibold text-slate-800">
                    {r.liveAttendance
                      ? `${r.liveAttendance.percentage}% (${r.liveAttendance.attended}/${r.liveAttendance.conducted})`
                      : `${r.attendancePctSnapshot ?? '—'}%`}
                  </p>
                </div>
                <div>
                  <span className="text-slate-400">Exam Registration Status:</span>
                  <p className="font-semibold text-slate-800">
                    {r.examRegistrationContext
                      ? `${r.examRegistrationContext.examName} · ${r.examRegistrationContext.registrationStatus}`
                      : r.examRegistrationStatus || 'NOT_REGISTERED'}
                  </p>
                </div>
              </div>
              <p className="text-slate-700"><strong>Reason:</strong> {r.reason}</p>
              {r.history && r.history.length > 0 && (
                <p className="text-[11px] text-slate-500">
                  Trail: {r.history.map((h) => `${h.toStatus}${h.actorRole ? ` (${h.actorRole})` : ''}`).join(' → ')}
                </p>
              )}
              {r.status === 'PENDING' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    value={remarks[r.id] ?? ''}
                    onChange={(e) => setRemarks((p) => ({ ...p, [r.id]: e.target.value }))}
                    placeholder="Decision remarks for student & audit log..."
                    className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => handleDecision(r, true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve Change
                  </button>
                  <button
                    type="button"
                    disabled={busyId === r.id}
                    onClick={() => handleDecision(r, false)}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function ExamShiftAndDraftBatchPanel({ examId, onToast }: { examId?: string; onToast: (msg: string) => void }) {
  const [shifts, setShifts] = useState<ExamShiftConfigApi[]>([]);
  const [batches, setBatches] = useState<Awaited<ReturnType<typeof listGenerationBatchesApi>>>([]);
  const [shiftCode, setShiftCode] = useState('');
  const [label, setLabel] = useState('');
  const [startTime, setStartTime] = useState('09:30');
  const [endTime, setEndTime] = useState('12:30');
  const [reportingTime, setReportingTime] = useState('09:00');
  const [durationMinutes, setDurationMinutes] = useState(180);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    listExamShiftsApi()
      .then((s) => {
        if (active) setShifts(s);
      })
      .catch(() => undefined);
    if (examId) {
      listGenerationBatchesApi(examId)
        .then((b) => {
          if (active) setBatches(b);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [examId]);

  const handleAddShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftCode.trim() || !label.trim()) return;
    if (endTime <= startTime) {
      onToast(`Shift endTime (${endTime}) must be after startTime (${startTime}).`);
      return;
    }
    if (durationMinutes < 15) {
      onToast('Shift duration must be at least 15 minutes.');
      return;
    }
    setBusy(true);
    try {
      const created = await createExamShiftApi({
        shiftCode: shiftCode.trim(),
        label: label.trim(),
        startTime,
        endTime,
        reportingTime,
        durationMinutes,
      });
      setShifts((p) => [...p, created]);
      setShiftCode('');
      setLabel('');
      onToast(`Configured examination shift ${created.label}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save shift configuration');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleShiftActive = async (shift: ExamShiftConfigApi) => {
    try {
      const updated = await updateExamShiftApi(shift.id, { isActive: !shift.isActive });
      setShifts((p) => p.map((s) => (s.id === shift.id ? updated : s)));
      onToast(`Shift ${updated.label} marked ${updated.isActive ? 'Active' : 'Inactive'}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update shift');
    }
  };

  return (
    <div className="space-y-4">
      <Card
        title="Configurable Examination Shifts"
        topAccent="cyan"
        subtitle="Institution-configured shifts and timings used by timetable and seating generation (never hardcoded)"
      >
        <form onSubmit={handleAddShift} className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <input value={shiftCode} onChange={(e) => setShiftCode(e.target.value)} placeholder="Code (e.g. FN)" className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5" />
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (e.g. Morning Session)" className="w-full sm:w-auto sm:flex-1 sm:min-w-[160px] min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5" />
          <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5" />
          <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5" />
          <input type="time" value={reportingTime} onChange={(e) => setReportingTime(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5" />
          <input
            type="number"
            min={15}
            max={480}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value) || 180)}
            placeholder="Mins"
            aria-label="Duration minutes"
            className="w-20 rounded-lg border border-slate-300 px-2 py-1.5"
          />
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]">
            <CalendarClock className="h-3.5 w-3.5" /> Add Shift
          </button>
        </form>
        {shifts.length === 0 ? (
          <p className="text-xs text-slate-500">No custom shifts saved in backend yet; exam defaults remain active.</p>
        ) : (
          <div className="flex flex-wrap gap-2 text-xs">
            {shifts.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => void handleToggleShiftActive(s)}
                title="Click to toggle shift active/inactive"
                className={`rounded-lg border px-2.5 py-1 text-left transition-colors ${
                  s.isActive
                    ? 'border-cyan-200 bg-cyan-50 text-cyan-900 hover:bg-cyan-100'
                    : 'border-slate-200 bg-slate-100 text-slate-500 line-through hover:bg-slate-200'
                }`}
              >
                <strong>{s.shiftCode}</strong> · {s.label} ({s.startTime}–{s.endTime}, {s.durationMinutes}m, report {s.reportingTime})
              </button>
            ))}
          </div>
        )}
      </Card>

      {batches.length > 0 && (
        <Card title="One-Click Draft Generation Batches & Conflict Reports" topAccent="amber">
          <div className="space-y-2 text-xs">
            {batches.map((b) => (
              <div key={b.id} className="rounded-lg border border-slate-200 p-2.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    Batch by {b.generatedBy} · Candidates: {b.totalStudents} · Unallocated: {b.unallocatedCount}
                  </span>
                  <Badge tone={b.conflictCount === 0 ? 'green' : 'red'}>
                    {b.conflictCount === 0 ? 'Conflict-Free Draft' : `${b.conflictCount} Conflict(s)`}
                  </Badge>
                </div>
                {b.conflicts.map((c) => (
                  <p key={c.id} className="inline-flex items-center gap-1 text-rose-700">
                    <ShieldAlert className="h-3.5 w-3.5" /> [{c.conflictType}] {c.description}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

export function PassedOutArchiveSearchPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listPassedOutStudentsApi>>['data']>([]);
  const [selectedArchive, setSelectedArchive] = useState<Awaited<ReturnType<typeof getStudentArchiveApi>> | null>(null);

  useEffect(() => {
    let active = true;
    listPassedOutStudentsApi()
      .then((res) => {
        if (active) setRows(res.data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const runSearch = async () => {
    try {
      const res = await listPassedOutStudentsApi(search.trim() || undefined);
      setRows(res.data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to query passed-out records');
    }
  };

  const inspectArchive = async (studentId: string) => {
    try {
      setSelectedArchive(await getStudentArchiveApi(studentId));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load student archive');
    }
  };

  return (
    <Card
      title={`Passed-Out Student Archive Search (${rows.length})`}
      topAccent="cyan"
      subtitle="Historical records remain preserved and searchable without deleting attendance, exams, or marks memos"
      action={
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <input
            aria-label="Search archive roll number or name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search roll no or name..."
            className="min-w-0 flex-1 sm:w-48 rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
          />
          <button type="button" onClick={runSearch} className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-2.5 py-1 text-xs font-semibold text-white shrink-0">
            <Search className="h-3.5 w-3.5" /> Search
          </button>
        </div>
      }
    >
      {rows.length === 0 ? (
        <EmptyState title="No passed-out archive records loaded" description="Graduated/passed-out students appear here for authorized archival lookup." />
      ) : (
        <div className="space-y-3">
          <TableWrap>
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Roll No</th>
                <th className="px-3 py-2">Student Name</th>
                <th className="px-3 py-2">Program / Branch</th>
                <th className="px-3 py-2">Aadhaar</th>
                <th className="px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2 font-mono whitespace-nowrap">{s.rollNumber}</td>
                  <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">{s.name}</td>
                  <td className="px-3 py-2">{s.course?.name ?? '-'} · {s.branch?.name ?? '-'}</td>
                  <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{s.aadhaarMasked}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <button type="button" onClick={() => inspectArchive(s.id)} className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-[#0061F2] hover:underline">
                      <Archive className="h-3.5 w-3.5" /> View Historical Archive
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>

          {selectedArchive && (
            <div className="rounded-xl border border-cyan-200 bg-cyan-50/50 p-3 text-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-slate-900">
                  Archive Snapshot: {selectedArchive.rollNumber} — {selectedArchive.name}
                  {selectedArchive.archiveRecord?.graduatedAt ? ` (Graduated: ${selectedArchive.archiveRecord.graduatedAt})` : ''}
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedArchive(null)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close Snapshot
                </button>
              </div>
              <p className="text-slate-700">
                Marks Memos: <strong>{selectedArchive.marksMemos.length}</strong> · Exam Attempts: <strong>{selectedArchive.examRegistrations.length}</strong> · Certificates: <strong>{selectedArchive.certificates.length}</strong>
              </p>
              {selectedArchive.marksMemos.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-slate-800">Marks Memos</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {selectedArchive.marksMemos.map((m, idx) => (
                      <div key={String(m.id ?? idx)} className="rounded border border-cyan-200 bg-white px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-800">{m.memoNumber || m.exam?.name || `Memo #${idx + 1}`}</span>
                        <span className="font-mono text-slate-600">{m.sgpa != null ? `SGPA ${m.sgpa}` : m.overallPass ? 'Pass' : 'Fail'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {selectedArchive.examRegistrations.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-slate-800">Examination Attempts</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {selectedArchive.examRegistrations.map((er, idx) => (
                      <div key={String(er.id ?? idx)} className="rounded border border-cyan-200 bg-white px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2">
                        <span className="font-mono text-slate-800">{String(er.applicationNo ?? `Attempt #${idx + 1}`)}</span>
                        <Badge>{String(er.status ?? 'RECORDED')}</Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {selectedArchive.certificates.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-slate-800">Archived Certificates</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {selectedArchive.certificates.map((cert, idx) => (
                      <div key={String(cert.id ?? idx)} className="rounded border border-cyan-200 bg-white px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-800">{String(cert.title ?? cert.certificateNo ?? `Certificate #${idx + 1}`)}</span>
                        <span className="font-mono text-slate-500">{String(cert.certificateNo ?? '')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

export function PendingPolicyConfigPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [htPolicy, setHtPolicy] = useState<'BLOCK_ALL' | 'PARTIAL_ELIGIBLE_SUBJECTS'>('BLOCK_ALL');
  const [adjMode, setAdjMode] = useState<'HORIZONTAL' | 'CHECKERBOARD_2D'>('HORIZONTAL');
  const [electiveAtt, setElectiveAtt] = useState<'SEPARATE_HISTORY' | 'CARRY_FORWARD'>('SEPARATE_HISTORY');

  useEffect(() => {
    let active = true;
    getInstitutionSettingsApi()
      .then((rows) => {
        if (!active) return;
        for (const r of rows) {
          if (r.key === 'exams.hallTicketShortagePolicy' && (r.value === 'BLOCK_ALL' || r.value === 'PARTIAL_ELIGIBLE_SUBJECTS')) {
            setHtPolicy(r.value);
          }
          if (r.key === 'exams.seatingAdjacencyMode' && (r.value === 'HORIZONTAL' || r.value === 'CHECKERBOARD_2D')) {
            setAdjMode(r.value);
          }
          if (r.key === 'attendance.electiveTransitionPolicy' && (r.value === 'SEPARATE_HISTORY' || r.value === 'CARRY_FORWARD')) {
            setElectiveAtt(r.value);
          }
        }
      })
      .catch((err) => {
        if (active) onToast(err instanceof Error ? err.message : 'Unable to load policy configuration.');
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const savePolicy = async (key: string, val: string) => {
    try {
      await putInstitutionSettingApi(key, val);
      onToast(`Saved configurable policy ${key} = ${val}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : `Unable to save ${key}`);
    }
  };

  return (
    <Card
      title="Examination & Attendance Policy Decisions"
      topAccent="amber"
      subtitle="Saved dynamically to institutional settings across all portals"
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
        <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
          <label htmlFor="policy-d1-select" className="inline-flex items-center gap-1 font-semibold text-slate-900">
            <Sliders className="h-3.5 w-3.5 text-amber-600" /> D1: Subject Shortage vs Hall Ticket
          </label>
          <Select
            id="policy-d1-select"
            value={htPolicy}
            onChange={(e) => {
              const v = e.target.value as 'BLOCK_ALL' | 'PARTIAL_ELIGIBLE_SUBJECTS';
              setHtPolicy(v);
              savePolicy('exams.hallTicketShortagePolicy', v);
            }}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
          >
            <option value="BLOCK_ALL">Hold Entire Hall Ticket (Default)</option>
            <option value="PARTIAL_ELIGIBLE_SUBJECTS">Issue Only for Eligible Subjects</option>
          </Select>
        </div>

        <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
          <label htmlFor="policy-d2-select" className="inline-flex items-center gap-1 font-semibold text-slate-900">
            <Clock className="h-3.5 w-3.5 text-amber-600" /> D2: Elective Change Attendance
          </label>
          <Select
            id="policy-d2-select"
            value={electiveAtt}
            onChange={(e) => {
              const v = e.target.value as 'SEPARATE_HISTORY' | 'CARRY_FORWARD';
              setElectiveAtt(v);
              savePolicy('attendance.electiveTransitionPolicy', v);
            }}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
          >
            <option value="SEPARATE_HISTORY">Separate History (Preserve Original)</option>
            <option value="CARRY_FORWARD">Authorized Carry-Forward Adjustment</option>
          </Select>
        </div>

        <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
          <label htmlFor="policy-d3-select" className="inline-flex items-center gap-1 font-semibold text-slate-900">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" /> D3: Seating Non-Adjacency Axis
          </label>
          <Select
            id="policy-d3-select"
            value={adjMode}
            onChange={(e) => {
              const v = e.target.value as 'HORIZONTAL' | 'CHECKERBOARD_2D';
              setAdjMode(v);
              savePolicy('exams.seatingAdjacencyMode', v);
            }}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
          >
            <option value="HORIZONTAL">Horizontal Side-by-Side (col ± 1)</option>
            <option value="CHECKERBOARD_2D">2D Grid (Horizontal + Vertical row ± 1)</option>
          </Select>
        </div>
      </div>
    </Card>
  );
}
