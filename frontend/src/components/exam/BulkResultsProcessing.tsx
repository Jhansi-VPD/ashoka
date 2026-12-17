'use client';

import React, { useState } from 'react';
import { Archive, Award, ClipboardCheck, Download, FileSpreadsheet, FileText } from 'lucide-react';
import {
  bulkProcessResultsApi,
  downloadBulkMemosApi,
  downloadConsolidatedResultsApi,
  type BulkProcessResultsApi,
} from '@/lib/apiClient';
import { Badge, Card } from '@/components/ui/SharedUI';

export function BulkResultsProcessing({
  examId,
  emailHint,
  onToast,
  onUpdated,
}: {
  examId?: string;
  emailHint?: string;
  onToast: (msg: string) => void;
  onUpdated?: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<BulkProcessResultsApi | null>(null);

  if (!examId) return null;

  const runProcess = async (preview: boolean) => {
    setBusy(preview ? 'preview' : 'process');
    try {
      const res = await bulkProcessResultsApi(examId, { preview });
      setResult(res);
      await onUpdated?.();
      onToast(
        preview
          ? `Bulk preview: ${res.eligible} ready, ${res.ineligible} blocked, ${res.missingMarks} incomplete, ${res.absent ?? 0} absent.`
          : `Bulk processing complete: ${res.processedStudents ?? res.eligible} student(s) marked Reviewed for Admin approval.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bulk result processing failed');
    } finally {
      setBusy('');
    }
  };

  const runDownload = async (kind: 'memos-zip' | 'memos-pdf' | 'consolidated-pdf' | 'consolidated-xlsx') => {
    setBusy(kind);
    try {
      if (kind === 'memos-zip') await downloadBulkMemosApi(examId, 'zip', emailHint);
      else if (kind === 'memos-pdf') await downloadBulkMemosApi(examId, 'pdf', emailHint);
      else if (kind === 'consolidated-pdf') await downloadConsolidatedResultsApi(examId, 'pdf', emailHint);
      else await downloadConsolidatedResultsApi(examId, 'xlsx', emailHint);
      onToast('Downloaded bulk results file.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Download failed — publish results first so memos are generated');
    } finally {
      setBusy('');
    }
  };

  const counts = result?.counts;
  const exceptionRows = result?.exceptions
    ? [
        ...result.exceptions.absent,
        ...result.exceptions.incomplete,
        ...result.exceptions.malpractice,
        ...result.exceptions.withheld,
      ]
    : [];

  return (
    <Card
      title="Bulk Results Processing & Publication"
      topAccent="green"
      subtitle="Preview classification (Absent / Incomplete / Malpractice / Withheld) with SGPA & CGPA, run bulk processing to mark ready results Reviewed, then download memos and the consolidated gazette. Final approval & publication stay with Admin (Super Admin)."
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy !== ''}
            onClick={() => void runProcess(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            {busy === 'preview' ? 'Previewing...' : 'Preview Bulk Process'}
          </button>
          <button
            type="button"
            disabled={busy !== ''}
            onClick={() => void runProcess(false)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0061F2] px-3 py-2 font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
          >
            <Award className="h-3.5 w-3.5" />
            {busy === 'process' ? 'Processing...' : 'Run Bulk Process'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={busy !== ''}
            onClick={() => void runDownload('memos-zip')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Archive className="h-3.5 w-3.5" />
            {busy === 'memos-zip' ? 'Building ZIP...' : 'Memos ZIP'}
          </button>
          <button
            type="button"
            disabled={busy !== ''}
            onClick={() => void runDownload('memos-pdf')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5" />
            {busy === 'memos-pdf' ? 'Building PDF...' : 'Memos Combined PDF'}
          </button>
          <button
            type="button"
            disabled={busy !== ''}
            onClick={() => void runDownload('consolidated-pdf')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {busy === 'consolidated-pdf' ? 'Building PDF...' : 'Consolidated Gazette PDF'}
          </button>
          <button
            type="button"
            disabled={busy !== ''}
            onClick={() => void runDownload('consolidated-xlsx')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {busy === 'consolidated-xlsx' ? 'Building XLSX...' : 'Consolidated Gazette XLSX'}
          </button>
        </div>

        {result ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-2.5">
                <span className="text-slate-500">Ready</span>
                <p className="text-base font-bold">
                  {counts?.ready ?? result.eligible}
                  <span className="text-xs font-normal text-slate-500"> / {counts?.totalStudents ?? '—'}</span>
                </p>
              </div>
              <div className="rounded-lg bg-rose-50 p-2.5">
                <span className="text-rose-700">Blocked / Incomplete</span>
                <p className="text-base font-bold">{(counts?.blocked ?? result.ineligible)} / {(counts?.incompleteStudents ?? result.missingMarks)}</p>
              </div>
              <div className="rounded-lg bg-amber-50 p-2.5">
                <span className="text-amber-700">Absent</span>
                <p className="text-base font-bold">{counts?.absentStudents ?? result.absent ?? 0}</p>
              </div>
              <div className="rounded-lg bg-purple-50 p-2.5">
                <span className="text-purple-700">Malpractice / Withheld</span>
                <p className="text-base font-bold">
                  {counts?.malpracticeStudents ?? result.malpractice ?? 0} / {counts?.withheldStudents ?? result.withheld ?? 0}
                </p>
              </div>
            </div>

            {exceptionRows.length > 0 && (
              <div>
                <p className="mb-1 font-semibold text-slate-700">Exceptions ({exceptionRows.length})</p>
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {exceptionRows.slice(0, 20).map((e, idx) => (
                    <li key={`${e.studentId}-${e.subjectId}-${e.type}-${idx}`} className="flex flex-wrap items-center gap-2 text-slate-600">
                      <Badge tone={e.type === 'ABSENT' ? 'amber' : e.type === 'INCOMPLETE' ? 'slate' : 'red'}>{e.type}</Badge>
                      <span>
                        {e.rollNumber} — {e.studentName}: {e.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.students && result.students.length > 0 && (
              <div>
                <p className="mb-1 font-semibold text-slate-700">Student SGPA / CGPA (first {Math.min(result.students.length, 10)})</p>
                <ul className="space-y-1">
                  {result.students.slice(0, 10).map((s) => (
                    <li key={s.studentId} className="flex flex-wrap items-center gap-2 text-slate-600">
                      <span className="font-medium text-slate-800">
                        {s.rollNumber} — {s.studentName}
                      </span>
                      <span>
                        SGPA {s.sgpa.toFixed(2)} · CGPA {s.cgpa != null ? s.cgpa.toFixed(2) : '—'} · Backlogs {s.backlogCount}
                      </span>
                      <Badge tone={s.outcome === 'PASS' ? 'green' : s.readyToProcess ? 'blue' : 'amber'}>{s.outcome}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-slate-500">
              Next: use “Verify Completeness &amp; Submit to Admin” above, then Admin portal → Approve → Official Publish to generate official
              memos for download.
            </p>
          </div>
        ) : (
          <p className="text-slate-500">
            Run a preview to classify every confirmed candidate before bulk processing. Students with incomplete, malpractice or withheld
            subjects are excluded from bulk processing and listed as exceptions.
          </p>
        )}
      </div>
    </Card>
  );
}
