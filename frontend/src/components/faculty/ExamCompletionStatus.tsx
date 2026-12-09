'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Badge, EmptyState, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest, updatePlannedExamApi } from '@/lib/apiClient';

interface ExaminationStatus {
  examId: string;
  examName: string;
  status: string;
  statusLabel: string;
  statusColor: React.ComponentProps<typeof Badge>['tone'];
  completionReady: boolean;
  pendingRequirements: string[];
  completedRequirements: string[];
  canComplete: boolean;
  canReopen: boolean;
  lastCompletedBy: string | null;
  completedAt: string | null;
  daysSinceCompletion: number | null;
}

const STATUS_INFO: Record<string, { label: string; tone: string }> = {
  DRAFT: { label: 'Draft', tone: 'slate' },
  REGISTRATION_OPEN: { label: 'Registration Open', tone: 'green' },
  REGISTRATION_CLOSED: { label: 'Registration Closed', tone: 'purple' },
  ELIGIBILITY_EVALUATED: { label: 'Eligibility Evaluated', tone: 'cyan' },
  TIMETABLE_SEATING_APPROVED: { label: 'Timetable Seating Approved', tone: 'teal' },
  COMPLETED: { label: 'Completed', tone: 'amber' },
  RESULTS_PUBLISHED: { label: 'Results Published', tone: 'green' },
};

interface ExamListRow {
  id: string;
  name: string;
  status?: string;
  completedRequirements?: string[];
  pendingRequirements?: string[];
  lastCompletedBy?: string | null;
  completedAt?: string | null;
  daysSinceCompletion?: number | null;
}

interface ExamCompletionState {
  exams: ExaminationStatus[];
  loading: boolean;
}

export function ExamCompletionStatus({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;
  const [state, setState] = useState<ExamCompletionState>({
    exams: [],
    loading: true,
  });

  // Load examination statuses
  const loadExaminations = useCallback(async () => {
    try {
      const exams = await apiRequest<ExamListRow[] | { exams?: ExamListRow[]; data?: ExamListRow[] }>('/examinations?page=1&limit=100', { emailHint });
      const rows: ExamListRow[] = Array.isArray(exams) ? exams : exams?.exams ?? exams?.data ?? [];
      const processedExams = rows.map((ex) => {
        const status = ex.status ?? 'DRAFT';
        const statusInfo = STATUS_INFO[status] || { label: status, tone: 'slate' };
        // Server lifecycle: COMPLETED is only reachable from
        // TIMETABLE_SEATING_APPROVED (and is blocked while an open malpractice
        // case links an unpublished malpractice/withheld mark).
        const canComplete = status === 'TIMETABLE_SEATING_APPROVED';
        const completedRequirements = ex.completedRequirements || [];
        const pendingRequirements = ex.pendingRequirements || (
          canComplete || status === 'COMPLETED' || status === 'RESULTS_PUBLISHED'
            ? []
            : ['Reach Timetable & Seating Approved']
        );

        return {
          examId: ex.id,
          examName: ex.name,
          status,
          statusLabel: statusInfo.label,
          statusColor: statusInfo.tone as ExaminationStatus['statusColor'],
          completionReady: canComplete,
          pendingRequirements,
          completedRequirements,
          canComplete,
          // Reopening a COMPLETED examination is not supported by the server
          // lifecycle matrix (COMPLETED -> RESULTS_PUBLISHED only).
          canReopen: false,
          lastCompletedBy: ex.lastCompletedBy || null,
          completedAt: ex.completedAt || null,
          daysSinceCompletion: ex.daysSinceCompletion ?? null,
        };
      });
      setState(prev => ({ ...prev, exams: processedExams, loading: false }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load examination statuses');
      setState(prev => ({ ...prev, loading: false }));
    }
  }, [emailHint, onToast]);

  // Initialize on mount
  useEffect(() => {
    const id = window.setTimeout(() => { void loadExaminations(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadExaminations]);

  // Handle complete examination
  const handleComplete = useCallback(async (examId: string) => {
    try {
      onToast('Examination completion in progress...');

      await updatePlannedExamApi(examId, { status: 'COMPLETED' });

      onToast('Examination marked as COMPLETED successfully');
      setState(prev => ({
        ...prev,
        exams: prev.exams.map(e =>
          e.examId === examId
            ? { ...e, status: 'COMPLETED', completionReady: false, pendingRequirements: [] }
            : e
        ),
      }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to complete examination');
    }
  }, [onToast]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Examination Completion Lifecycle"
        description="Manage examination status transitions and completion workflow."
      />

      {state.loading && (
        <div className="p-4">Loading examination statuses...</div>
      )}

      {state.exams.length > 0 && (
        <TableWrap>
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">Examination</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Completion Ready</th>
              <th className="px-3 py-2">Pending</th>
              <th className="px-3 py-2">Completed</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {state.exams.map((ex) => (
              <tr key={ex.examId}>
                <td className="px-3 py-2 font-medium">{ex.examName}</td>
                <td className="px-3 py-2">
                  <Badge tone={ex.statusColor}>
                    {ex.statusLabel}
                  </Badge>
                </td>
                <td className="px-3 py-2">
                  {ex.completionReady ? (
                    <Badge tone="green">Yes</Badge>
                  ) : (
                    <Badge tone="red">No</Badge>
                  )}
                </td>
                <td className="px-3 py-2 text-slate-500">
                  {ex.pendingRequirements.length > 0
                    ? ex.pendingRequirements.join(', ')
                    : '—'}
                </td>
                <td className="px-3 py-2 text-slate-500">
                  {ex.completedRequirements.length > 0
                    ? ex.completedRequirements.join(', ')
                    : '—'}
                </td>
                <td className="px-3 py-2 text-right">
                  {ex.canComplete && ex.status !== 'COMPLETED' && (
                    <button
                      onClick={() => handleComplete(ex.examId)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#6B46C1] text-white text-sm hover:#805AD5"
                    >
                      Complete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}

      {/* Empty state */}
      {state.exams.length === 0 && state.loading && (
        <EmptyState
          title="No Examinations Found"
          description="Examinations will appear here after creation."
        >
        </EmptyState>
      )}
    </div>
  );
}