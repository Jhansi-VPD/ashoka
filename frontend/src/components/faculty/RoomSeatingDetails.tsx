'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, Grid, Search } from 'lucide-react';
import { Badge, Card, ConfirmDialog, EmptyState, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest, downloadBackendFile } from '@/lib/apiClient';
import type { InvigilationDutyRow } from './InvigilationDuties';

interface SeatingPayload {
  duty: {
    id: string;
    date: string;
    shift: string;
    exam: { name: string };
    subject?: { code: string; name: string } | null;
    centre?: { name: string } | null;
    room: { id: string; roomNumber: string; building: string; rowsCount: number; columnsCount: number; capacity: number };
  };
  allocations: Array<{
    id: string;
    seatNumber: string;
    rowLabel?: string | null;
    colNumber?: number | null;
    student: { id: string; rollNumber: string; name: string };
  }>;
  attendanceRows: Array<{ studentId: string; status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'; incidentNote?: string | null }>;
  submission: { presentCount: number; absentCount: number; malpracticeCount: number; submittedAt: string } | null;
}

export function RoomSeatingDetails({
  initialDutyId,
  onToast,
}: {
  initialDutyId?: string;
  onToast: (msg: string) => void;
}) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [duties, setDuties] = useState<InvigilationDutyRow[]>([]);
  const [selectedDutyId, setSelectedDutyId] = useState(initialDutyId || '');
  const [data, setData] = useState<SeatingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [seatSearch, setSeatSearch] = useState('');
  const [attState, setAttState] = useState<Record<string, { status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'; note: string }>>({});
  const [hallRemarks, setHallRemarks] = useState('');
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  useEffect(() => {
    if (!initialDutyId) return;
    const id = window.setTimeout(() => setSelectedDutyId(initialDutyId), 0);
    return () => window.clearTimeout(id);
  }, [initialDutyId]);

  const loadDuties = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ duties: InvigilationDutyRow[] }>('/invigilation/duties', { emailHint });
      setDuties(res.duties);
      const today = new Date().toISOString().slice(0, 10);
      const preferred = res.duties.find((d) => d.date >= today) ?? res.duties[0];
      if (preferred) setSelectedDutyId((p) => p || preferred.id);
    } catch {
      setDuties([]);
    } finally {
      setLoading(false);
    }
  }, [emailHint]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadDuties();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadDuties]);

  const loadSeating = useCallback(async () => {
    if (!selectedDutyId) return;
    try {
      const payload = await apiRequest<SeatingPayload>(`/invigilation/duties/${selectedDutyId}/seating-attendance`, { emailHint });
      setData(payload);
      const map: Record<string, { status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'; note: string }> = {};
      payload.allocations.forEach((a) => {
        const existing = payload.attendanceRows.find((r) => r.studentId === a.student.id);
        map[a.student.id] = { status: existing?.status ?? 'PRESENT', note: existing?.incidentNote ?? '' };
      });
      setAttState(map);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load room seating');
    }
  }, [selectedDutyId, emailHint, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadSeating();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadSeating]);

  const handleSubmitHallAttendance = async () => {
    setConfirmSubmit(false);
    if (!data) return;
    try {
      await apiRequest(`/invigilation/duties/${selectedDutyId}/hall-attendance`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          entries: data.allocations.map((a) => ({
            studentId: a.student.id,
            seatNumber: a.seatNumber,
            status: attState[a.student.id]?.status ?? 'PRESENT',
            incidentNote: attState[a.student.id]?.note || undefined,
          })),
          remarks: hallRemarks,
        }),
      });
      onToast('Exam-hall attendance report submitted to Examination Cell.');
      void loadSeating();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Submission failed');
    }
  };

  const q = seatSearch.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Room & Seating Details"
        description="Read-only room seating layout allocated by Exam Centres & Rooms, student seat lookup, and exam-hall attendance submission."
        actions={
          selectedDutyId && (
            <button
              type="button"
              onClick={() => void downloadBackendFile(`/invigilation/duties/${selectedDutyId}/seating-sheet.pdf`, 'seating-attendance-sheet.pdf', emailHint)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> Printable Seating & Attendance PDF
            </button>
          )
        }
      />

      <Card title="Select Assigned Exam Hall & Slot" topAccent="blue">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <select value={selectedDutyId} onChange={(e) => setSelectedDutyId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            {duties.map((d) => (
              <option key={d.id} value={d.id}>
                {d.date} · Room {d.room.roomNumber} · {d.subject?.code ?? d.exam.name} ({d.shift})
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={seatSearch}
              onChange={(e) => setSeatSearch(e.target.value)}
              placeholder="Search student seat by roll number or name..."
              className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2"
            />
          </div>
        </div>
      </Card>

      {loading ? (
        <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading room layout...</div>
      ) : !data ? (
        <EmptyState title="No room duty selected" description="Select an assigned invigilation duty above to inspect its seating grid." />
      ) : (
        <>
          <Card
            title={`Seating Grid — Room ${data.duty.room.roomNumber} (${data.duty.room.rowsCount} Rows × ${data.duty.room.columnsCount} Columns)`}
            subtitle={`${data.duty.centre?.name ?? data.duty.room.building} · Read-only allocation (${data.allocations.length}/${data.duty.room.capacity} seats filled)`}
            topAccent="cyan"
            action={<Badge tone="blue"><Grid className="inline h-3 w-3 mr-1" /> Read-Only Allocation</Badge>}
          >
            {data.allocations.length === 0 ? (
              <EmptyState title="No seating allocated for this slot" description="Ask the Examination Cell to generate seating allocations for this slot." />
            ) : (
              <div className="overflow-x-auto">
                <div
                  className="grid gap-2 min-w-[560px]"
                  style={{ gridTemplateColumns: `repeat(${data.duty.room.columnsCount}, minmax(90px, 1fr))` }}
                >
                  {Array.from({ length: data.duty.room.rowsCount }).map((_, rIdx) => {
                    const rowLabel = `R${rIdx + 1}`;
                    return Array.from({ length: data.duty.room.columnsCount }).map((__, cIdx) => {
                      const colNo = cIdx + 1;
                      const alloc = data.allocations.find(
                        (a) => (a.rowLabel === rowLabel && a.colNumber === colNo) || a.seatNumber.endsWith(`${rowLabel}C${colNo}`)
                      );
                      const isMatch =
                        alloc &&
                        q &&
                        (alloc.student.rollNumber.toLowerCase().includes(q) ||
                          alloc.student.name.toLowerCase().includes(q) ||
                          alloc.seatNumber.toLowerCase().includes(q));
                      return (
                        <div
                          key={`${rowLabel}-${colNo}`}
                          className={`rounded-lg border p-2 text-[11px] ${
                            isMatch
                              ? 'border-[#0061F2] bg-blue-100 ring-2 ring-[#0061F2]'
                              : alloc
                              ? 'border-slate-300 bg-slate-50'
                              : 'border-dashed border-slate-200 bg-white text-slate-300'
                          }`}
                        >
                          <p className="font-mono font-bold text-slate-700">{rowLabel}C{colNo}</p>
                          {alloc ? (
                            <>
                              <p className="font-mono font-semibold text-[#0061F2] truncate">{alloc.student.rollNumber}</p>
                              <p className="text-[10px] text-slate-600 truncate">{alloc.student.name}</p>
                            </>
                          ) : (
                            <p className="text-[10px]">Empty</p>
                          )}
                        </div>
                      );
                    });
                  })}
                </div>
              </div>
            )}
          </Card>

          <Card
            title="Exam-Hall Attendance Sheet"
            subtitle={
              data.submission
                ? `Submitted: ${data.submission.presentCount} Present, ${data.submission.absentCount} Absent, ${data.submission.malpracticeCount} Malpractice`
                : 'Mark Present / Absent / Malpractice and submit hall attendance report'
            }
            topAccent="amber"
            action={
              data.allocations.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmSubmit(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#14233C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0061F2]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> {data.submission ? 'Update & Re-Submit Report' : 'Submit Hall Attendance'}
                </button>
              )
            }
          >
            {data.allocations.length === 0 ? (
              <EmptyState title="No candidates assigned to this hall" description="Attendance rows appear once students are seated." />
            ) : (
              <div className="space-y-4">
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Seat</th>
                      <th className="px-4 py-2.5">Roll No.</th>
                      <th className="px-4 py-2.5">Candidate</th>
                      <th className="px-4 py-2.5">Hall Status</th>
                      <th className="px-4 py-2.5">Incident / Malpractice Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {data.allocations.map((a) => {
                      const entry = attState[a.student.id] ?? { status: 'PRESENT', note: '' };
                      return (
                        <tr key={a.id}>
                          <td className="px-4 py-2 font-mono font-semibold">{a.seatNumber}</td>
                          <td className="px-4 py-2 font-mono">{a.student.rollNumber}</td>
                          <td className="px-4 py-2 font-medium">{a.student.name}</td>
                          <td className="px-4 py-2">
                            <div className="inline-flex gap-1">
                              {(['PRESENT', 'ABSENT', 'MALPRACTICE'] as const).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() =>
                                    setAttState((prev) => ({ ...prev, [a.student.id]: { ...entry, status: st } }))
                                  }
                                  className={`rounded px-2.5 py-1 text-[10px] font-bold border ${
                                    entry.status === st
                                      ? st === 'PRESENT'
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-[#F64E60] text-white border-[#F64E60]'
                                      : 'bg-white text-slate-600 border-slate-300'
                                  }`}
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-2">
                            <input
                              type="text"
                              value={entry.note}
                              onChange={(e) =>
                                setAttState((prev) => ({ ...prev, [a.student.id]: { ...entry, note: e.target.value } }))
                              }
                              placeholder="Optional malpractice / hall note"
                              className="w-full rounded border border-slate-300 px-2.5 py-1 text-xs"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Invigilator Hall Remarks</label>
                  <input
                    type="text"
                    value={hallRemarks}
                    onChange={(e) => setHallRemarks(e.target.value)}
                    placeholder="Overall hall conduct notes"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}
          </Card>
        </>
      )}

      <ConfirmDialog
        open={confirmSubmit}
        title="Submit Exam-Hall Attendance Report"
        message="Submit present/absent/malpractice counts for this room to the Examination Cell?"
        confirmLabel="Submit Report"
        onConfirm={() => void handleSubmitHallAttendance()}
        onCancel={() => setConfirmSubmit(false)}
      />
    </div>
  );
}
