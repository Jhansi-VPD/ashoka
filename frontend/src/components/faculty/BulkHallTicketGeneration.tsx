'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Card, EmptyState, SectionHeader, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

interface HallTicketGenerationConfig {
  examId: string;
  examName: string;
  branchId?: string;
  semesterId?: string;
  batchId?: string;
  registeredStudents: number;
  eligibleStudents: number;
  alreadyHasTicket: number;
  blockedStudents: number;
  blockedReasons: Array<{ studentId: string; summary: string; reasonCodes: string[] }>;
}

interface HallTicketPreview {
  studentId: string;
  rollNumber: string;
  studentName: string;
  ticketNumber: string;
  status: string;
  subjectCode: string;
}

interface BulkHallTicketState {
  config: HallTicketGenerationConfig | null;
  preview: HallTicketPreview[] | null;
  generating: boolean;
  approving: boolean;
  selectedFilter: string;
  selectedBranchId: string | undefined;
  selectedSemesterId: string | undefined;
  selectedBatchId: string | undefined;
}

const FILTER_OPTIONS = [
  { value: 'all', label: 'All Registered Students' },
  { value: 'branch', label: 'Filter by Branch' },
  { value: 'semester', label: 'Filter by Semester' },
  { value: 'batch', label: 'Filter by Batch' },
];

export function BulkHallTicketGeneration({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;
  const [state, setState] = useState<BulkHallTicketState>({
    config: null,
    preview: null,
    generating: false,
    approving: false,
    selectedFilter: 'all',
    selectedBranchId: undefined,
    selectedSemesterId: undefined,
    selectedBatchId: undefined,
  });

  // Load generation configuration
  const loadConfig = useCallback(async (examId: string, branchId?: string, semesterId?: string, batchId?: string) => {
    try {
      const config = await apiRequest<HallTicketGenerationConfig>('/examinations/' + examId + '/hall-tickets/generate', {
        emailHint,
        body: JSON.stringify({
          branchId,
          semesterId,
          batchId,
          preview: true,
        }),
      });
      setState((s) => ({ ...s, config }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load generation configuration');
    }
  }, [emailHint, onToast]);

  // Generate hall tickets
  const handleGenerate = useCallback(async () => {
    if (!state.config) return;
    try {
      setState((s) => ({ ...s, generating: true }));
      const result: any = await apiRequest<any>('/examinations/' + state.config.examId + '/hall-tickets/generate', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          branchId: state.selectedFilter === 'branch' ? state.selectedBranchId : undefined,
          semesterId: state.selectedFilter === 'semester' ? state.selectedSemesterId : undefined,
          batchId: state.selectedFilter === 'batch' ? state.selectedBatchId : undefined,
          preview: false,
        }),
      });
      onToast('Hall tickets generated: ' + result.eligible + ' eligible, ' + result.blocked + ' blocked, ' + result.skippedExisting + ' skipped existing');
      setState((s) => ({ ...s, generating: false }));
      onToast('Generation complete. Tickets ready for publication.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to generate hall tickets');
      setState((s) => ({ ...s, generating: false }));
    }
  }, [state.config, onToast]);

  // Approve hall tickets
  const handleApprove = useCallback(async () => {
    if (!state.preview) return;
    try {
      setState((s) => ({ ...s, approving: true }));
      const result: any = await apiRequest<{ approved: boolean; count: number }>('/examinations/' + (state.config?.examId || '') + '/hall-tickets/approve', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({}),
      });
      onToast(result.approved ? 'Hall tickets approved successfully' : 'Failed to approve hall tickets');
      setState((s) => ({ ...s, approving: false }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to approve hall tickets');
      setState((s) => ({ ...s, approving: false }));
    }
  }, [state.preview, onToast, state.config]);

  useEffect(() => {
    // Effect would be triggered by exam selection
  }, []);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Bulk Hall Ticket Generation"
        description="Generate, preview, and approve examination hall tickets with eligibility validation and capacity management."
      />

      {/* Configuration Card */}
      {state.config && (
        <Card title="Generation Configuration" topAccent="blue">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <strong className="font-medium text-slate-600 text-xs mb-1">Examination</strong>
              <p className="font-medium text-slate-900">{state.config.examName}</p>
              <p className="text-slate-500 text-xs">Type: {state.config.examName?.includes('Supplementary') ? 'Supplementary' : 'Regular'}</p>
              <p className="text-slate-500 text-xs">Registered Students: {state.config.registeredStudents}</p>
            </div>
            <div>
              <strong className="font-medium text-slate-600 text-xs mb-1">Filter</strong>
              <Select
                value={state.selectedFilter}
                onChange={(e: any) => {
                  setState(e.target.value);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {FILTER_OPTIONS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Summary */}
          <div className="mt-4 p-3 bg-gray-50 rounded-lg">
            <strong className="font-medium text-slate-600 text-xs mb-2">Eligibility Summary</strong>
            <p className="text-slate-500 text-sm">
              Registered: {state.config.registeredStudents}<br/>
              Eligible: {state.config.eligibleStudents}<br/>
              Already Has Ticket: {state.config.alreadyHasTicket}<br/>
              Blocked: {state.config.blockedStudents}
            </p>
            {state.config.blockedReasons && state.config.blockedReasons.length > 0 && (
              <div className="mt-2 text-slate-600 text-xs">
                <strong>Blocked Reason Codes:</strong> {state.config.blockedReasons.map((r: any) => r.reasonCodes.join(', ')).join(', ')}
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              onClick={() => window.history.back()}
              className="inline-flex items-center gap-1 px-3 py-1 rounded border border-slate-300 text-sm hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              onClick={handleGenerate}
              disabled={state.generating}
              className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[#14233C] text-white hover:bg-[#0061F2] disabled:opacity-50"
            >
              {state.generating ? 'Generating...' : 'Generate Hall Tickets'}
            </button>
          </div>
        </Card>
      )}

      {/* Preview Card */}
      {state.preview && state.preview.length > 0 && (
        <Card title="Hall Ticket Preview" topAccent="cyan">
          <div className="grid grid-cols-1 gap-3">
            <strong className="font-semibold text-sm mb-2">Generation Summary</strong>
            <p>Eligible: {state.config?.eligibleStudents}</p>
            <p>Blocked: {state.config?.blockedStudents}</p>
            <p>Skipped Existing: {state.config?.alreadyHasTicket}</p>
          </div>

          {/* Ticket Table */}
          {state.preview && state.preview.length > 0 && (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Roll</th>
                  <th className="px-3 py-2">Ticket</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Subject</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.preview.map((t: HallTicketPreview) => (
                  <tr key={t.studentId}>
                    <td className="px-3 py-2 font-medium">{t.studentName}</td>
                    <td className="px-3 py-2 font-mono">{t.rollNumber}</td>
                    <td className="px-3 py-2">
                      {t.ticketNumber ?? '—'}
                    </td>
                    <td className="px-3 py-2">
                      {t.status}
                    </td>
                    <td className="px-3 py-2 text-slate-500">{t.subjectCode}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}

          {/* Action Buttons */}
          {state.config && (
            <div className="mt-6 flex gap-3">
              <button
                onClick={() => window.history.back()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded border border-slate-300 text-sm hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handleApprove}
                disabled={state.approving}
                className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[#14233C] text-white hover:bg-[#0061F2] disabled:opacity-50"
              >
                {state.approving ? 'Approving...' : 'Approve Tickets'}
              </button>
            </div>
          )}
        </Card>
      )}

      {/* Empty state */}
      {!state.config && !state.preview && (
        <EmptyState
          title="Select an Examination"
          description="Navigate to the examination dashboard and select an examination to generate hall tickets."
        >
        </EmptyState>
      )}
    </div>
  );
}