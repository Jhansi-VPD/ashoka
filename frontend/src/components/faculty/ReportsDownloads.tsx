'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { Badge, Card, EmptyState, SectionHeader, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest, downloadBackendFile, getMyFacultyAllocationsApi } from '@/lib/apiClient';

interface ReportHistoryRow {
  id: string;
  reportType: string;
  title: string;
  format: 'PDF' | 'EXCEL' | 'CSV';
  rowCount: number;
  generatedAt: string;
}

const PRESET_REPORTS = [
  { id: 'ATTENDANCE_REPORT', label: 'Attendance Report' },
  { id: 'MARKS_SHEET', label: 'Marks Sheet' },
  { id: 'ASSESSMENT_RESULT', label: 'Assessment-Wise Result' },
  { id: 'EVALUATION_SUMMARY', label: 'Evaluation Summary' },
  { id: 'INVIGILATION_ORDER', label: 'Invigilation Duty Order' },
  { id: 'SEATING_ATTENDANCE', label: 'Seating & Attendance Sheet' },
  { id: 'CLASS_PERFORMANCE', label: 'Class Performance Summary' },
];

export function ReportsDownloads({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [reportType, setReportType] = useState('ATTENDANCE_REPORT');
  const [format, setFormat] = useState<'PDF' | 'EXCEL' | 'CSV'>('PDF');
  const [subjectId, setSubjectId] = useState('');
  const [batchId] = useState('');
  const [allocations, setAllocations] = useState<Awaited<ReturnType<typeof getMyFacultyAllocationsApi>>>([]);

  const [preview, setPreview] = useState<{
    title: string;
    headers: string[];
    rows: Array<Array<string | number | boolean | null>>;
    csv: string;
    pdfBase64: string;
  } | null>(null);
  const [history, setHistory] = useState<ReportHistoryRow[]>([]);
  const [generating, setGenerating] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const [rows, allocs] = await Promise.all([
        apiRequest<ReportHistoryRow[]>('/reports/faculty/history', { emailHint }),
        getMyFacultyAllocationsApi().catch(() => []),
      ]);
      setHistory(rows);
      setAllocations(allocs);
    } catch {
      setHistory([]);
    }
  }, [emailHint]);

  const assignedSubjects = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    allocations.forEach((a) => map.set(a.subject.id, a.subject));
    return Array.from(map.values());
  }, [allocations]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadHistory();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadHistory]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const res = await apiRequest<{
        title: string;
        headers: string[];
        rows: Array<Array<string | number | boolean | null>>;
        csv: string;
        pdfBase64: string;
      }>('/reports/faculty/generate', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          reportType,
          format,
          subjectId: subjectId || undefined,
          batchId: batchId || undefined,
        }),
      });
      setPreview(res);
      onToast(`Generated ${res.title} (${res.rows.length} rows).`);
      void loadHistory();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Report generation failed');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadPreview = () => {
    if (!preview) return;
    if (format === 'PDF') {
      const bytes = Uint8Array.from(atob(preview.pdfBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportType.toLowerCase()}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const mime = format === 'EXCEL' ? 'application/vnd.ms-excel' : 'text/csv';
      const ext = format === 'EXCEL' ? 'xls' : 'csv';
      const blob = new Blob([preview.csv], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportType.toLowerCase()}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Reports & Downloads"
        description="Generate, preview, and export preset faculty reports in PDF, Excel, or CSV with full re-download history."
      />

      <Card title="Generate Preset Report" topAccent="blue">
        <form onSubmit={handleGenerate} className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs items-end">
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-600 mb-1">Preset Report</label>
            <Select value={reportType} onChange={(e) => setReportType(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              {PRESET_REPORTS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </Select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Subject (Optional)</label>
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="">All My Subjects</option>
              {assignedSubjects.map((s) => (
                <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Format</label>
            <Select value={format} onChange={(e) => setFormat(e.target.value as typeof format)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="PDF">PDF Document</option>
              <option value="EXCEL">Excel (.xls)</option>
              <option value="CSV">CSV (.csv)</option>
            </Select>
          </div>
          <button type="submit" disabled={generating} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-50">
            <FileSpreadsheet className="h-3.5 w-3.5" /> {generating ? 'Generating...' : 'Generate & Preview'}
          </button>
        </form>
      </Card>

      {preview && (
        <Card
          title={`Preview: ${preview.title}`}
          subtitle={`${preview.rows.length} rows ready for ${format} download`}
          topAccent="cyan"
          action={
            <button
              type="button"
              onClick={handleDownloadPreview}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
            >
              <Download className="h-3.5 w-3.5" /> Download {format}
            </button>
          }
        >
          {preview.rows.length === 0 ? (
            <EmptyState title="No rows matched parameters" description="Try broadening your subject or batch filter." />
          ) : (
            <TableWrap>
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>{preview.headers.map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {preview.rows.map((row, idx) => (
                  <tr key={idx}>
                    {row.map((cell, cIdx) => <td key={cIdx} className="px-3 py-2">{String(cell ?? '—')}</td>)}
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      )}

      <Card title={`Report Generation History (${history.length})`} topAccent="amber">
        {history.length === 0 ? (
          <EmptyState title="No reports generated yet" description="Generated reports are logged here for 1-click re-download." />
        ) : (
          <TableWrap>
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Report Title</th>
                <th className="px-4 py-2.5">Format</th>
                <th className="px-4 py-2.5 text-right">Rows</th>
                <th className="px-4 py-2.5">Generated At</th>
                <th className="px-4 py-2.5 text-right">Re-Download</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="px-4 py-2.5 font-semibold"><FileText className="inline h-3.5 w-3.5 mr-1.5 text-[#0061F2]" />{h.title}</td>
                  <td className="px-4 py-2.5"><Badge>{h.format}</Badge></td>
                  <td className="px-4 py-2.5 text-right font-mono">{h.rowCount}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">{h.generatedAt.slice(0, 16).replace('T', ' ')}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        void downloadBackendFile(
                          `/reports/faculty/${h.id}/download`,
                          `${h.reportType.toLowerCase()}.${h.format === 'PDF' ? 'pdf' : h.format === 'EXCEL' ? 'xls' : 'csv'}`,
                          emailHint
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3 w-3" /> Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}
