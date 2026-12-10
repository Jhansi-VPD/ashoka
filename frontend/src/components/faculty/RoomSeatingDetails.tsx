'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, Grid, Search, X } from 'lucide-react';
import { Badge, Card, ConfirmDialog, EmptyState, SectionHeader, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest, downloadBackendFile } from '@/lib/apiClient';
import type { InvigilationDutyRow } from './InvigilationDuties';

interface SeatStatus {
  status: 'available' | 'occupied' | 'unavailable' | 'blocked';
  studentId?: string;
  seatNumber: string;
}

interface BlockSeatDto {
  seatNumber: string;
}

interface SeatingPayload {
  duty: {
    id: string;
    date: string;
    shift: string;
    exam: { name: string };
    subject?: { code: string; name: string } | null;
    centre?: { name: string } | null;
    room: {
      id: string;
      roomNumber: string;
      building: string;
      rowsCount: number;
      columnsCount: number;
      capacity: number;
      unavailableSeats?: string[];
      blockedSeats?: string[];
    };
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
  const isSuperAdmin = ((currentUser?.role as string) ?? '').toUpperCase() === 'SUPER_ADMIN';
  const emailHint = currentUser?.email;

  const [duties, setDuties] = useState<InvigilationDutyRow[]>([]);
  const [selectedDutyId, setSelectedDutyId] = useState(initialDutyId || '');
  const [data, setData] = useState<SeatingPayload | null>(null);
  const isDataReady = data !== null && data.allocations !== undefined && data.duty !== undefined;
  const [loading, setLoading] = useState(true);
  const [seatSearch, setSeatSearch] = useState('');
  const [attState, setAttState] = useState<Record<string, { status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'; note: string }>>({});
  const [hallRemarks, setHallRemarks] = useState('');
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [blockedSeats, setBlockedSeats] = useState<string[]>([]);
  const [blockOperationStatus, setBlockOperationStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [unblockOperationStatus, setUnblockOperationStatus] = useState<'idle' | 'success' | 'error'>('idle');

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
      const payload = await apiRequest<SeatingPayload>(
        `/invigilation/duties/${selectedDutyId}/seating-attendance`,
        { emailHint }
      );
      const duty = payload.duty as { blockedSeats?: string[]; [key: string]: unknown };
      const roomBlocked = duty.blockedSeats ?? [];
      setBlockedSeats(roomBlocked);

      const map: Record<string, { status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE'; note: string }> = {};
      payload.allocations.forEach((a) => {
        const existing = payload.attendanceRows.find((r) => r.studentId === a.student.id);
        map[a.student.id] = { status: existing?.status ?? 'PRESENT', note: existing?.incidentNote ?? '' };
      });
      setAttState(map);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load room seating');
    } finally {
      setLoading(false);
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

  // Determine seat visual class
  const getSeatClass = (isBlocked: boolean, isOccupied: boolean, isUnavailable: boolean) => {
    if (isBlocked) return 'border-red-500 bg-red-100 ring-2 ring-red-500';
    if (isUnavailable) return 'border-slate-300 bg-slate-50';
    if (isOccupied) return 'border-slate-300 bg-slate-50';
    return isSuperAdmin ? 'border-slate-300 bg-slate-50 hover:border-primary-600 hover:bg-primary-50 cursor-pointer' : 'border-slate-300 bg-slate-50 cursor-not-allowed';
  };

  // Determine seat status text
  const getSeatStatusText = (isBlocked: boolean, isOccupied: boolean, isUnavailable: boolean) => {
    if (isBlocked) return 'blocked';
    if (isUnavailable) return 'unavailable';
    if (isOccupied) return 'occupied';
    return 'available';
  };

  // Determine seat content
  const getSeatContent = (status: string, studentId?: string) => {
    if (status === 'blocked') {
      return <span className="text-xs font-bold text-red-500 block mt-1">BLOCKED</span>;
    }
    if (status === 'unavailable') {
      return <span className="text-xs font-semibold text-slate-500">UNAVAILABLE</span>;
    }
    if (status === 'occupied') {
      return <span className="text-xs font-medium text-[#0061F2] truncate">{studentId}</span>;
    }
    return <span className="text-xs">Empty</span>;
  };

  // Get attendance button class
  const getAttendanceButtonClass = (status: 'PRESENT' | 'ABSENT' | 'MALPRACTICE', entryStatus: 'PRESENT' | 'ABSENT' | 'MALPRACTICE') => {
    const base = 'px-2.5 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-semibold rounded border transition-colors ';
    if (status === entryStatus) {
      return base + (status === 'PRESENT'
        ? 'bg-emerald-600 text-white border-emerald-600'
        : 'bg-[#F64E60] text-white border-[#F64E60]');
    }
    return base + 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50';
  };

  // Block a seat
  const handleBlockSeat = async (seatNumber: string) => {
    if (!isSuperAdmin) {
      onToast('Only SUPER_ADMIN can block/unblock seats');
      return;
    }
    setBlockOperationStatus('success');
    try {
      if (data?.duty?.room?.id) {
        await apiRequest(`/exam-rooms/${data.duty.room.id}/block-seat`, {
          method: 'POST',
          body: JSON.stringify({ seatNumber }),
          emailHint,
        });
        setBlockedSeats((prev) => [...new Set([...prev, seatNumber])]);
        onToast(`Seat ${seatNumber} blocked successfully`);
      }
    } catch (err) {
      setBlockOperationStatus('error');
      onToast(err instanceof Error ? err.message : 'Failed to block seat');
    }
  };

  // Unblock a seat
  const handleUnblockSeat = async (seatNumber: string) => {
    if (!isSuperAdmin) {
      onToast('Only SUPER_ADMIN can block/unblock seats');
      return;
    }
    setUnblockOperationStatus('success');
    try {
      if (data?.duty?.room?.id) {
        await apiRequest(`/exam-rooms/${data.duty.room.id}/unblock-seat`, {
          method: 'POST',
          body: JSON.stringify({ seatNumber }),
          emailHint,
        });
        setBlockedSeats((prev) => prev.filter((s) => s !== seatNumber));
        onToast(`Seat ${seatNumber} unblocked successfully`);
      }
    } catch (err) {
      setUnblockOperationStatus('error');
      onToast(err instanceof Error ? err.message : 'Failed to unblock seat');
    }
  };

  // Toggle block/unblock with confirmation
  const handleToggleBlock = (seatNumber: string) => {
    if (!isSuperAdmin) {
      onToast('Only SUPER_ADMIN can block/unblock seats');
      return;
    }
    if (blockedSeats.includes(seatNumber)) {
      if (window.confirm(`Are you sure you want to unblock seat ${seatNumber}?`)) {
        handleUnblockSeat(seatNumber);
      }
    } else {
      if (window.confirm(`Are you sure you want to block seat ${seatNumber} for this examination?`)) {
        handleBlockSeat(seatNumber);
      }
    }
  };

  // Initial load effects
  useEffect(() => {
    if (initialDutyId) setSelectedDutyId(initialDutyId);
  }, [initialDutyId]);

  useEffect(() => {
    void loadDuties();
  }, [loadDuties]);

  // Render mode based on state
  if (!data && !loading) {
    return (
      <div className="space-y-6">
        <SectionHeader title="Room & Seating Details" description="Room seating layout, student seat lookup, and exam-hall attendance submission." />
        <EmptyState title="No room duty selected" description="Select an assigned invigilation duty above to inspect its seating grid." />
      </div>
    );
  }
  if (loading) {
    return (
      <div className="space-y-6">
        <SectionHeader title="Room & Seating Details" description="Room seating layout, student seat lookup, and exam-hall attendance submission." />
        <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading room layout...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Room & Seating Details"
        description="Room seating layout, student seat lookup, and exam-hall attendance submission."
        actions={
          selectedDutyId && (
            <div className="flex gap-2">
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setBlockOperationStatus('idle')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  title="Block Seat"
                >
                  <Grid className="h-3.5 w-3.5" />
                  Block
                </button>
              )}
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setUnblockOperationStatus('idle')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  title="Unblock Seat"
                >
                  <X className="h-3.5 w-3.5" />
                  Unblock
                </button>
              )}
            </div>
          )
        }
      />

      <Card title="Select Assigned Exam Hall & Slot" topAccent="blue">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <Select value={selectedDutyId} onChange={(e) => setSelectedDutyId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            {duties.map((d) => (
              <option key={d.id} value={d.id}>
                {d.date} · Room {d.room.roomNumber} · {d.subject?.code ?? d.exam.name} ({d.shift})
              </option>
            ))}
          </Select>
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

      {isDataReady ? (
        <Card
          title={`Seating Grid — Room ${data!.duty.room.roomNumber} (${data!.duty.room.rowsCount} Rows × ${data!.duty.room.columnsCount} Columns)`}
          subtitle={`${data!.duty.centre?.name ?? data!.duty.room.building} · ${data!.allocations.length}/${data!.duty.room.capacity} seats filled`}
          topAccent="cyan"
        >
          <div className="p-4">
            {data.allocations.length === 0 ? (
              <EmptyState title="No seating allocated for this slot" description="Ask the Examination Cell to generate seating allocations for this slot." />
            ) : (
              <div className="overflow-x-auto">
                <div className="grid gap-2 min-w-[560px]" style={{ gridTemplateColumns: `repeat(${data!.duty.room.columnsCount}, minmax(90px, 1fr))` }}>
                  {Array.from({ length: data!.duty.room.rowsCount }).map((_, rIdx) => {
                    const rowLabel = `R${rIdx + 1}`;
                    return Array.from({ length: data!.duty.room.columnsCount }).map((__, cIdx) => {
                      const colNo = cIdx + 1;
                      const alloc = data!.allocations.find(
                        (a) => (a.rowLabel === rowLabel && a.colNumber === colNo) || a.seatNumber.endsWith(`${rowLabel}C${colNo}`)
                      );

                      // Determine seat status
                      let isBlocked = false;
                      let isOccupied = false;
                      let isUnavailable = false;

                      if (alloc) {
                        isOccupied = true;
                      } else {
                        const unavailableSeats = data!.duty?.room?.unavailableSeats ?? [];
                        const upperSeat = `${rowLabel}C${colNo}`.toUpperCase();
                        if (unavailableSeats.includes(upperSeat)) {
                          isUnavailable = true;
                        }
                        const blockedSeatsList = data!.duty?.room?.blockedSeats ?? [];
                        if (blockedSeatsList.includes(upperSeat)) {
                          isBlocked = true;
                        }
                      }

                      const seatStatus = getSeatStatusText(isBlocked, isOccupied, isUnavailable);

                      return (
                        <div
                          key={`${rowLabel}-${colNo}`}
                          className={getSeatClass(isBlocked, isOccupied, isUnavailable)}
                          title={seatStatus}
                        >
                          <span className="font-mono font-bold text-slate-700">{`${rowLabel}C${colNo}`}</span>
                          {getSeatContent(seatStatus)}
                          {isBlocked && (
                            <span className="text-xs font-bold text-red-500 mt-1">BLOCKED</span>
                          )}
                          {alloc ? (
                            <span className="text-xs font-medium text-[#0061F2] truncate">{alloc.student.rollNumber}</span>
                          ) : null}
                        </div>
                      );
                    });
                  })}
                </div>
              </div>
            )}
          </div>
        </Card>
      ) : (
        <EmptyState title="No room duty selected" description="Select an assigned invigilation duty above to inspect its seating grid." />
      )}

      {isDataReady ? (
        <Card title="Exam-Hall Attendance Sheet" topAccent="amber">
          {data.allocations.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmSubmit(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#14233C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0061F2]"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> {data.submission ? 'Update & Re-Submit Report' : 'Submit Hall Attendance'}
            </button>
          )}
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
                                onClick={() => setAttState((prev) => ({ ...prev, [a.student.id]: { ...entry, status: st } }))}
                                className={getAttendanceButtonClass(st, entry.status)}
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
                            onChange={(e) => setAttState((prev) => ({ ...prev, [a.student.id]: { ...entry, note: e.target.value } }))}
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
          <ConfirmDialog
            open={confirmSubmit}
            title="Submit Exam-Hall Attendance Report"
            message="Submit present/absent/malpractice counts for this room to the Examination Cell?"
            confirmLabel="Submit Report"
            onConfirm={() => void handleSubmitHallAttendance()}
            onCancel={() => setConfirmSubmit(false)}
          />
        </Card>
      ) : null}

    </div>
  );
}

function seatStatusText(isBlocked: boolean, isOccupied: boolean, isUnavailable: boolean) {
  if (isBlocked) return 'blocked';
  if (isUnavailable) return 'unavailable';
  if (isOccupied) return 'occupied';
  return 'available';
}