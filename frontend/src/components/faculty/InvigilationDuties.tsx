'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calendar, CheckCircle2, Download, List, RefreshCw, XCircle } from 'lucide-react';
import { Badge, Card, EmptyState, Modal, SectionHeader, SubTabs, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest, downloadBackendFile } from '@/lib/apiClient';

export interface InvigilationDutyRow {
  id: string;
  date: string;
  shift: string;
  role: 'CHIEF_INVIGILATOR' | 'ROOM_INVIGILATOR';
  status: 'ASSIGNED' | 'ACCEPTED' | 'DECLINED' | 'SWAP_REQUESTED';
  declineReason?: string | null;
  conflicts: string[];
  exam: { id: string; name: string };
  subject?: { id: string; code: string; name: string } | null;
  centre?: { id: string; code: string; name: string } | null;
  room: { id: string; roomNumber: string; building: string };
}

interface SwapRequestRow {
  id: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewRemarks?: string | null;
  duty: { date: string; shift: string; room: { roomNumber: string }; exam: { name: string } };
  fromFaculty: { id: string; name: string; facultyCode: string };
  toFaculty?: { id: string; name: string; facultyCode: string } | null;
}

interface ColleagueOption {
  id: string;
  name: string;
  facultyCode: string;
}

export function InvigilationDuties({
  onToast,
  onOpenSeating,
}: {
  onToast: (msg: string) => void;
  onOpenSeating: (dutyId: string) => void;
}) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [subTab, setSubTab] = useState<'upcoming' | 'past' | 'swaps'>('upcoming');
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [duties, setDuties] = useState<InvigilationDutyRow[]>([]);
  const [colleagues, setColleagues] = useState<ColleagueOption[]>([]);
  const [swaps, setSwaps] = useState<SwapRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [declineDuty, setDeclineDuty] = useState<InvigilationDutyRow | null>(null);
  const [declineReason, setDeclineReason] = useState('');

  const [swapDuty, setSwapDuty] = useState<InvigilationDutyRow | null>(null);
  const [swapToFacultyId, setSwapToFacultyId] = useState('');
  const [swapReason, setSwapReason] = useState('');

  const loadDuties = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        duties: InvigilationDutyRow[];
        colleagues: ColleagueOption[];
        swapRequests: SwapRequestRow[];
      }>('/invigilation/duties', { emailHint });
      setDuties(res.duties);
      setColleagues(res.colleagues);
      setSwaps(res.swapRequests);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load invigilation duties');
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

  const today = new Date().toISOString().slice(0, 10);
  const upcomingDuties = useMemo(() => duties.filter((d) => d.date >= today), [duties, today]);
  const pastDuties = useMemo(() => duties.filter((d) => d.date < today), [duties, today]);
  const visibleDuties = subTab === 'upcoming' ? upcomingDuties : pastDuties;

  const handleAccept = async (duty: InvigilationDutyRow) => {
    try {
      await apiRequest(`/invigilation/duties/${duty.id}/respond`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({ decision: 'ACCEPTED' }),
      });
      onToast(`Accepted invigilation duty for Room ${duty.room.roomNumber}.`);
      void loadDuties();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to accept duty');
    }
  };

  const handleDeclineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declineDuty || !declineReason.trim()) return;
    try {
      await apiRequest(`/invigilation/duties/${declineDuty.id}/respond`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({ decision: 'DECLINED', declineReason: declineReason.trim() }),
      });
      onToast('Duty declined and Examination Cell notified.');
      setDeclineDuty(null);
      setDeclineReason('');
      void loadDuties();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Decline failed');
    }
  };

  const handleSwapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapDuty || !swapReason.trim()) return;
    try {
      await apiRequest(`/invigilation/duties/${swapDuty.id}/swap`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          toFacultyId: swapToFacultyId || undefined,
          reason: swapReason.trim(),
        }),
      });
      onToast('Swap request submitted for Admin/Examination Cell approval.');
      setSwapDuty(null);
      setSwapReason('');
      void loadDuties();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Swap request failed');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Invigilation Duties"
        description="Manage assigned exam hall duties, check teaching timetable conflicts, submit swaps for Admin approval, and download official Duty Orders."
        actions={
          subTab !== 'swaps' && (
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold ${viewMode === 'list' ? 'bg-[#14233C] text-white' : 'text-slate-600'}`}
              >
                <List className="h-3.5 w-3.5" /> List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold ${viewMode === 'calendar' ? 'bg-[#14233C] text-white' : 'text-slate-600'}`}
              >
                <Calendar className="h-3.5 w-3.5" /> Calendar
              </button>
            </div>
          )
        }
      />

      <SubTabs
        active={subTab}
        onChange={(id) => setSubTab(id as typeof subTab)}
        tabs={[
          { id: 'upcoming', label: 'Upcoming Duties', badge: upcomingDuties.filter((d) => d.status === 'ASSIGNED').length },
          { id: 'past', label: 'Past Duties' },
          { id: 'swaps', label: 'Swap Requests', badge: swaps.filter((s) => s.status === 'PENDING').length },
        ]}
      />

      {loading ? (
        <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading invigilation schedule...</div>
      ) : error ? (
        <div className="rounded-xl bg-rose-50 p-4 text-xs text-rose-700 border border-rose-200">{error}</div>
      ) : subTab === 'swaps' ? (
        <Card title={`Duty Swap Requests (${swaps.length})`} topAccent="amber">
          {swaps.length === 0 ? (
            <EmptyState title="No swap requests" description="Use 'Request Swap' on an upcoming duty to transfer it with Admin approval." />
          ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Exam & Room</th>
                  <th className="px-4 py-2.5">Date & Shift</th>
                  <th className="px-4 py-2.5">From → To</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {swaps.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5 font-semibold">{s.duty.exam.name} · Room {s.duty.room.roomNumber}</td>
                    <td className="px-4 py-2.5 font-mono">{s.duty.date} · {s.duty.shift}</td>
                    <td className="px-4 py-2.5">{s.fromFaculty.name} → {s.toFaculty?.name ?? 'Open Request'}</td>
                    <td className="px-4 py-2.5 text-slate-600">{s.reason}</td>
                    <td className="px-4 py-2.5"><Badge>{s.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      ) : visibleDuties.length === 0 ? (
        <EmptyState title={`No ${subTab} duties`} description="Invigilation duties assigned by the Examination Cell appear here." />
      ) : viewMode === 'calendar' ? (
        <Card title={`Calendar View (${subTab})`} topAccent="blue">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {visibleDuties.map((d) => (
              <div key={d.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-[#0061F2]">{d.date}</span>
                  <Badge>{d.status}</Badge>
                </div>
                <p className="font-bold text-slate-900">{d.subject ? `${d.subject.code} — ${d.subject.name}` : d.exam.name}</p>
                <p className="text-slate-600">{d.shift}</p>
                <p className="text-slate-600">{d.centre?.name ?? d.room.building} · <strong>Room {d.room.roomNumber}</strong></p>
                {d.conflicts.length > 0 && (
                  <div className="rounded bg-amber-50 border border-amber-200 p-2 text-[11px] text-amber-800">
                    {d.conflicts.join(' | ')}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button type="button" onClick={() => onOpenSeating(d.id)} className="rounded bg-[#14233C] px-2.5 py-1 font-semibold text-white">
                    Seating & Hall
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadBackendFile(
                        `/invigilation/duties/${d.id}/duty-order.pdf`,
                        `duty-order-${d.room.roomNumber}.pdf`,
                        emailHint,
                      ).catch((err) => onToast(err instanceof Error ? err.message : 'Failed to download Duty Order PDF'))
                    }
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700"
                  >
                    Duty Order PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          {visibleDuties.map((d) => (
            <Card key={d.id} topAccent={d.conflicts.length > 0 ? 'amber' : 'blue'}>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#0061F2]">{d.date}</span>
                    <span className="text-slate-500">·</span>
                    <span className="font-semibold text-slate-800">{d.shift}</span>
                    <Badge>{d.role.replace('_', ' ')}</Badge>
                    <Badge>{d.status}</Badge>
                  </div>
                  <p className="text-sm font-bold text-slate-900">
                    {d.exam.name} {d.subject ? `· ${d.subject.code} (${d.subject.name})` : ''}
                  </p>
                  <p className="text-slate-600">
                    Centre: <strong>{d.centre?.name ?? d.room.building}</strong> · Room: <strong>{d.room.roomNumber}</strong>
                  </p>
                  {d.conflicts.map((c, i) => (
                    <div key={i} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-medium text-amber-800 mr-2">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {c}
                    </div>
                  ))}
                  {d.declineReason && <p className="text-rose-600">Decline Reason: {d.declineReason}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {d.status === 'ASSIGNED' && subTab === 'upcoming' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleAccept(d)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeclineDuty(d);
                          setDeclineReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Decline
                      </button>
                    </>
                  )}
                  {(d.status === 'ASSIGNED' || d.status === 'ACCEPTED') && subTab === 'upcoming' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSwapDuty(d);
                        setSwapToFacultyId('');
                        setSwapReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Request Swap
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenSeating(d.id)}
                    className="rounded-lg bg-[#14233C] px-3 py-1.5 font-semibold text-white hover:bg-[#0061F2]"
                  >
                    Room & Seating
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void downloadBackendFile(
                        `/invigilation/duties/${d.id}/duty-order.pdf`,
                        `duty-order-${d.room.roomNumber}.pdf`,
                        emailHint,
                      ).catch((err) => onToast(err instanceof Error ? err.message : 'Failed to download Duty Order PDF'))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Duty Order PDF
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={!!declineDuty} onClose={() => setDeclineDuty(null)} title="Decline Invigilation Duty" maxWidth="max-w-md">
        <form onSubmit={handleDeclineSubmit} className="space-y-3 text-xs">
          <p className="text-slate-600">Provide a mandatory reason for declining Room <strong>{declineDuty?.room.roomNumber}</strong> ({declineDuty?.date}).</p>
          <textarea rows={3} required value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} placeholder="e.g. Timetable clash / medical leave" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeclineDuty(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#F64E60] px-4 py-1.5 font-semibold text-white">Submit Decline</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!swapDuty} onClose={() => setSwapDuty(null)} title="Request Invigilation Duty Swap" maxWidth="max-w-md">
        <form onSubmit={handleSwapSubmit} className="space-y-3 text-xs">
          <p className="text-slate-600">Swaps require Examination Cell / Admin approval before reassignment.</p>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Proposed Colleague (Optional — leave blank for Open Request)</label>
            <Select value={swapToFacultyId} onChange={(e) => setSwapToFacultyId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="">Open Swap Request (Admin assigns replacement)</option>
              {colleagues.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.facultyCode})</option>)}
            </Select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Reason for Swap</label>
            <textarea rows={3} required value={swapReason} onChange={(e) => setSwapReason(e.target.value)} placeholder="Explain swap reason" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSwapDuty(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#14233C] px-4 py-1.5 font-semibold text-white hover:bg-[#0061F2]">Submit Swap Request</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
