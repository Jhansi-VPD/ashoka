'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Badge, Card, EmptyState, SectionHeader, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

interface EligibilityError {
  studentId: string;
  rollNumber: string;
  reason: string;
}

interface BulkResultsProcessingState {
  examId: string | null;
  examName: string | null;
  generating: boolean;
  preview: boolean;
  processingResults: {
    eligible: number;
    ineligible: number;
    missingMarks: number;
    alreadyProcessed: number;
    errors: EligibilityError[];
  };
  selectedFilter: string;
  branchId: string | undefined;
  semesterId: string | undefined;
  batchId: string | undefined;
}

const FILTER_OPTIONS = [
  { value: 'all', label: 'All Registered Students' },
  { value: 'branch', label: 'Filter by Branch' },
  { value: 'semester', label: 'Filter by Semester' },
  { value: 'batch', label: 'Filter by Batch' },
];

export function BulkResultsProcessing({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;
  const [state, setState] = useState<BulkResultsProcessingState>({
    examId: null,
    examName: null,
    generating: false,
    preview: false,
    processingResults: {
      eligible: 0,
      ineligible: 0,
      missingMarks: 0,
      alreadyProcessed: 0,
      errors: [],
    },
    selectedFilter: 'all',
    branchId: undefined,
    semesterId: undefined,
    batchId: undefined,
  });

  // Load examination configuration
  const loadExamConfig = useCallback(async (examId: string, branchId?: string, semesterId?: string, batchId?: string) => {
    try {
      setState(prev => ({ ...prev, generating: true }));
      const config = await apiRequest<{ examName: string }>('/examinations/' + examId + '/results/bulk-process', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          branchId,
          semesterId,
          batchId,
          preview: true,
        }),
      });
      setState(prev => ({
        ...prev,
        examId,
        examName: config.examName,
        generating: false,
      }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load examination configuration');
      setState(prev => ({ ...prev, generating: false }));
    }
  }, [emailHint, onToast]);

  // Process results
  const handleProcess = useCallback(async () => {
    if (!state.examId) return;
    try {
      setState(prev => ({ ...prev, generating: true }));
      const result: any = await apiRequest<any>('/examinations/' + state.examId + '/results/bulk-process', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          branchId: state.selectedFilter === 'branch' ? state.branchId : undefined,
          semesterId: state.selectedFilter === 'semester' ? state.semesterId : undefined,
          batchId: state.selectedFilter === 'batch' ? state.batchId : undefined,
          preview: false,
        }),
      });
      onToast('Results processed: ' + result.eligible + ' eligible, ' + result.ineligible + ' ineligible, ' + result.missingMarks + ' missing marks, ' + result.alreadyProcessed + ' already processed');
      setState(prev => ({ ...prev, generating: false }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to process results');
      setState(prev => ({ ...prev, generating: false }));
    }
  }, [state.examId, onToast]);

  // Handle filter change
  const handleFilterChange = useCallback((value: string) => {
    setState(prev => ({ ...prev, selectedFilter: value }));
    if (value !== 'all') {
      setState(prev2 => ({ ...prev2, branchId: undefined, semesterId: undefined, batchId: undefined }));
    }
  }, []);

  // Load examination data when component mounts or exam changes
  useEffect(() => {
    // Would be triggered by exam selection in dashboard
  }, [state.examId]);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Bulk Results Processing"
        description="Process examination results in bulk with eligibility validation and missing marks identification."
      />

      {/* Configuration Card */}
      {state.examId && (
        <Card title="Results Processing Configuration" topAccent="green">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <strong className="font-medium text-slate-600 text-xs mb-1">Examination</strong>
              <p className="font-medium text-slate-900">{state.examName}</p>
              <p className="text-slate-500 text-xs">Type: Regular</p>
              <p className="text-slate-500 text-xs">Registered Students: -</p>
            </div>
            <div>
              <strong className="font-medium text-slate-600 text-xs mb-1">Filter</strong>
              <Select
                value={state.selectedFilter}
                onChange={(e) => handleFilterChange(e.target.value)}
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
            <strong className="font-medium text-slate-600 text-xs mb-2">Processing Summary</strong>
            <p className="text-slate-500 text-sm">
              Eligible: {state.processingResults.eligible}<br/>
              Ineligible: {state.processingResults.ineligible}<br/>
              Missing Marks: {state.processingResults.missingMarks}<br/>
              Already Processed: {state.processingResults.alreadyProcessed}
            </p>
            {state.processingResults.errors.length > 0 && (
              <div className="mt-2 text-slate-600 text-xs">
                <strong>Errors:</strong> {state.processingResults.errors.map((e: any) => e.reason).join('; ')}
              </div>
            )}
          </div>

          {/* Action Button */}
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              onClick={handleProcess}
              disabled={state.generating}
              className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[#052E16] text-white hover:bg-[#07662B] disabled:opacity-50"
            >
              {state.generating ? 'Processing...' : 'Process Results'}
            </button>
            <button
              onClick={() => window.history.back()}
              className="inline-flex items-center gap-1 px-3 py-1 rounded border border-slate-300 text-sm hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </Card>
      )}

      {/* Empty state */}
      {!state.examId && state.processingResults.errors.length === 0 && (
        <EmptyState
          title="Select an Examination"
          description="Navigate to the examination dashboard and select an examination to process results."
        >
        </EmptyState>
      )}
    </div>
  );
}