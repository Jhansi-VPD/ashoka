'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Card, EmptyState, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

export function BulkSeatingArrangement({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;
  const navigate = () => window.history.back();

  const [config, setConfig] = useState<any>(null);
  const [preview, setPreview] = useState<any>(null);
  const [generating, setGenerating] = useState(false);
  const [approving, setApproving] = useState(false);

  // Load bulk seating configuration
  const loadConfig = useCallback(async (examId: string) => {
    try {
      setConfig(await apiRequest<any>('/examinations/' + examId + '/seating/bulk-config', { emailHint }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load seating configuration');
    }
  }, [emailHint, onToast]);

  // Bulk generate seating
  const handleBulkGenerate = useCallback(async () => {
    if (!config) return;
    try {
      setGenerating(true);
      const result: any = await apiRequest<any>('/examinations/' + config.examId + '/seating/bulk-generate', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          policy: 'INTERLEAVED',
          adjacencyMode: 'HORIZONTAL',
          slotIds: [],
        }),
      });
      const allocations: any[] = (result.allocations || []).map((a: any) => ({
        studentId: a.studentId,
        rollNumber: a.student?.rollNumber ?? a.rollNumber ?? '',
        studentName: a.student?.name ?? '',
        seatNumber: a.seatNumber ?? '',
        roomNumber: a.room?.roomNumber ?? a.roomNumber ?? '',
        building: a.room?.building ?? '',
        slotId: a.slotId ?? '',
        subjectId: a.subjectId ?? '',
        approved: false,
      }));
      const byRoom: Record<string, number> = {};
      const bySubject: Record<string, number> = {};
      allocations.forEach((a: any) => {
        if (a.roomNumber) {
          byRoom[a.roomNumber] = (byRoom[a.roomNumber] ?? 0) + 1;
        }
        if (a.subjectId) {
          bySubject[a.subjectId] = (bySubject[a.subjectId] ?? 0) + 1;
        }
      });
      setPreview({
        plan: result,
        allocations,
        summary: {
          totalStudents: result.totalStudents,
          seatedCount: result.seatedStudents,
          unseatedCount: result.unplacedStudents,
          byRoom,
          bySubject,
        },
      });
      onToast('Seating generated: ' + result.seatedStudents + ' seated, ' + result.unplacedStudents + ' unplaced');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to generate seating');
    } finally {
      setGenerating(false);
    }
  }, [config, onToast]);

  // Bulk approve seating
  const handleBulkApprove = useCallback(async () => {
    if (!preview || !preview.plan) return;
    try {
      setApproving(true);
      const result: any = await apiRequest<any>('/examinations/' + preview.plan.examId + '/seating/bulk-approve', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({}),
      });
      onToast(result.approved ? 'Seating arrangement approved successfully' : 'Failed to approve seating');
      navigate();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to approve seating');
    } finally {
      setApproving(false);
    }
  }, [preview, onToast, navigate]);

  useEffect(() => {
    // Load config would be triggered by exam selection
  }, []);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Bulk Seating Arrangement"
        description="Generate seating arrangements for examinations with automatic non-adjacent allocation and capacity management."
      />

      {/* Configuration Card */}
      {config && (
        <Card title="Seating Configuration" topAccent="blue">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <strong className="font-medium text-slate-600 text-xs mb-1">Examination</strong>
              <p className="font-medium text-slate-900">{config.examName}</p>
              <p className="text-slate-500 text-xs">Type: {config.type}</p>
              <p className="text-slate-500 text-xs">Registered Students: {config.registeredStudents}</p>
            </div>
            <div>
              <strong className="font-medium text-slate-600 text-xs mb-1">Adjacency Mode</strong>
              <span className="text-slate-500 text-sm">
                HORIZONTAL default
              </span>
            </div>
            <div>
              <strong className="font-medium text-slate-600 text-xs mb-1">Policy</strong>
              <span className="text-slate-500 text-sm">INTERLEAVED</span>
            </div>
          </div>

          {/* Subjects */}
          <div className="mt-4">
            <strong className="font-medium text-slate-600 text-xs mb-1">Subjects</strong>
            <p className="text-slate-500 text-sm">
              {config.subjects.map((s: any) => s.code + ': ' + s.name).join(', ') || 'None'}
            </p>
          </div>

          {/* Rooms */}
          <div className="mt-4">
            <strong className="font-medium text-slate-600 text-xs mb-1">Available Rooms</strong>
            <p className="text-slate-500 text-sm">
              {config.availableRooms.length} rooms available<br/>
              {config.availableRooms.map((r: any) => `${r.roomNumber} (${r.capacity} capacity)`).join(', ') || 'None'}
            </p>
          </div>

          {/* Timetable Slots */}
          <div className="mt-4">
            <strong className="font-medium text-slate-600 text-xs mb-1">Timetable Slots</strong>
            <p className="text-slate-500 text-sm">
              {config.timetableSlots.length} slots<br/>
              {config.timetableSlots.map((s: any) => `${s.date} ${s.shift}`).join(', ') || 'None'}
            </p>
          </div>

          {/* Slot Selection */}
          <div className="mt-4">
            <strong className="font-medium text-slate-600 text-xs mb-1">Select Slots</strong>
            <select
              multiple
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
              style={{ height: '200px' }}
            >
              {config.timetableSlots.map((s: any) => (
                <option key={s.id} value={s.id}>
                  {s.date} - {s.shift} ({s.subjectId})
                </option>
              ))}
            </select>
          </div>

          {/* Action Buttons */}
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              onClick={() => navigate()}
              className="inline-flex items-center gap-1 px-3 py-1 rounded border border-slate-300 text-sm hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              onClick={handleBulkGenerate}
              disabled={generating}
              className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[#14233C] text-white hover:bg-[#0061F2] disabled:opacity-50"
            >
              {generating ? 'Generating...' : 'Generate Seating'}
            </button>
          </div>
        </Card>
      )}

      {/* Preview Card */}
      {preview && (
        <Card title="Seating Preview" topAccent="cyan">
          <div className="grid grid-cols-1 gap-3">
            <div className="border rounded-lg p-3">
              <strong className="font-semibold text-sm mb-2">Plan Summary</strong>
              <p>Plan ID: {preview.plan.id}</p>
              <p>Version: {preview.plan.version}</p>
              <p>Allocation Method: {preview.plan.allocationMethod}</p>
              <p>Status: {preview.plan.status}</p>
            </div>
            <div className="border rounded-lg p-3">
              <strong className="font-semibold text-sm mb-2">Allocation Summary</strong>
              <p>Total Students: {preview.summary.totalStudents}</p>
              <p>Seated: {preview.summary.seatedCount}</p>
              <p>Unseated: {preview.summary.unseatedCount}</p>
            </div>
          </div>

          {/* Allocation Table */}
          {preview.allocations && preview.allocations.length > 0 && (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Roll</th>
                  <th className="px-3 py-2">Seat</th>
                  <th className="px-3 py-2">Room</th>
                  <th className="px-3 py-2">Subject</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {preview.allocations.map((a: any) => (
                  <tr key={a.studentId}>
                    <td className="px-3 py-2 font-medium">{a.studentName}</td>
                    <td className="px-3 py-2 font-mono">{a.rollNumber}</td>
                    <td className="px-3 py-2">{a.seatNumber}</td>
                    <td className="px-3 py-2">{a.roomNumber}</td>
                    <td className="px-3 py-2 text-slate-500">{a.subjectId}</td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={a.approved ? 'slate' : 'blue'}
                      >
                        {a.approved ? 'Approved' : 'Pending'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}

          {/* Unplaced Students */}
          {preview.summary && preview.summary.unseatedCount > 0 && (
            <div className="mt-4 p-3 bg-yellow-50 rounded-lg">
              <strong className="font-semibold text-sm mb-2">Unplaced Students ({preview.summary.unseatedCount})</strong>
              <p className="text-slate-600 text-xs">
                Insufficient room capacity for non-adjacent seating. Consider adding rooms or adjusting seating policy.
              </p>
            </div>
          )}

          {/* Action Buttons */}
          {preview.plan && preview.plan.status === 'GENERATED' && (
            <div className="mt-6 flex flex-wrap gap-2">
              <button
                onClick={() => navigate()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded border border-slate-300 text-sm hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleBulkApprove}
                disabled={approving}
                className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[#14233C] text-white hover:bg-[#0061F2] disabled:opacity-50"
              >
                {approving ? 'Approving...' : 'Approve Seating'}
              </button>
            </div>
          )}
        </Card>
      )}

      {/* Empty state */}
      {!config && !preview && (
        <EmptyState
          title="Select an Examination"
          description="Navigate to the examination dashboard and select an examination to generate a bulk seating arrangement."
        >
        </EmptyState>
      )}
    </div>
  );
}