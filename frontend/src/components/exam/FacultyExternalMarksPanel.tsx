'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Save, Send } from 'lucide-react';
import {
  FacultyMarksWorkbenchApi,
  getFacultyMarksWorkbenchApi,
  getFacultyPublishedResultsApi,
  saveFacultyExternalMarksApi,
} from '@/lib/apiClient';
import { Badge, Card, EmptyState, SectionHeader, TableWrap, Select } from '@/components/ui/SharedUI';

export function FacultyExternalMarksPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [workbench, setWorkbench] = useState<FacultyMarksWorkbenchApi | null>(null);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [extInputs, setExtInputs] = useState<Record<string, string>>({});
  const [pubResults, setPubResults] = useState<Awaited<ReturnType<typeof getFacultyPublishedResultsApi>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadError(null);
    try {
      const [wb, pr] = await Promise.all([getFacultyMarksWorkbenchApi(), getFacultyPublishedResultsApi()]);
      setWorkbench(wb);
      setPubResults(pr);
      if (!selectedExamId && wb.exams[0]?.id) {
        setSelectedExamId(wb.exams[0].id);
        setSelectedSubjectId(wb.exams[0].subjects[0]?.subjectId ?? '');
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load external marks workbench');
    } finally {
      setLoading(false);
    }
  }, [selectedExamId]);

  useEffect(() => {
    let active = true;
    Promise.all([getFacultyMarksWorkbenchApi(), getFacultyPublishedResultsApi()])
      .then(([wb, pr]) => {
        if (!active) return;
        setWorkbench(wb);
        setPubResults(pr);
        setLoadError(null);
        if (wb.exams[0]?.id) {
          setSelectedExamId((prev) => prev || wb.exams[0].id);
          setSelectedSubjectId((prev) => prev || wb.exams[0].subjects[0]?.subjectId || '');
        }
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : 'Failed to load external marks workbench');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentExam = workbench?.exams.find((e) => e.id === selectedExamId) ?? workbench?.exams[0];
  const currentSubjectConfig =
    currentExam?.subjects.find((s) => s.subjectId === selectedSubjectId) ?? currentExam?.subjects[0];
  const activeSubjectId = currentSubjectConfig?.subjectId ?? '';
  const extMaxMarks =
    currentSubjectConfig?.externalMaxMarks ??
    (currentSubjectConfig?.subject as { maxMarks?: number } | undefined)?.maxMarks ??
    100;
  const [actionError, setActionError] = useState<string | null>(null);

  const candidates = (currentExam?.registrations ?? []).filter((r) =>
    r.subjectIds.includes(activeSubjectId),
  );

  const handleSave = async (submit: boolean) => {
    if (!currentExam || !activeSubjectId) return;
    setBusy(true);
    try {
      const rows = candidates
        .map((c) => {
          const existing = currentExam.marksRecords.find(
            (m) => m.studentId === c.studentId && m.subjectId === activeSubjectId,
          );
          const rawVal = extInputs[c.studentId] ?? (existing?.externalMarks != null ? String(existing.externalMarks) : '');
          if (rawVal === '') return null;
          return { studentId: c.studentId, externalMarks: Number(rawVal) };
        })
        .filter((x): x is { studentId: string; externalMarks: number } => Boolean(x));

      const invalid = rows.find((r) => Number.isNaN(r.externalMarks) || r.externalMarks < 0 || r.externalMarks > extMaxMarks);
      if (invalid) {
        const msg = `External marks must be between 0 and ${extMaxMarks}.`;
        setActionError(msg);
        onToast(msg);
        setBusy(false);
        return;
      }

      if (rows.length === 0) {
        onToast('Enter external marks for at least one student first.');
        setBusy(false);
        return;
      }
      setActionError(null);
      const res = await saveFacultyExternalMarksApi(currentExam.id, {
        subjectId: activeSubjectId,
        rows,
        submit,
      });
      onToast(
        submit
          ? `Submitted ${res.savedCount} external mark entry/entries to Examination Controller.`
          : `Saved ${res.savedCount} draft external mark entry/entries.`,
      );
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save external marks';
      setActionError(msg);
      onToast(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="External Examination Marks Entry & Subject Results (Stages 5–6)"
        description="Enter external marks only for your allocated subjects. Internal Assessment marks combine automatically using configured weighting."
      />

      <Card
        title="External Marks Entry Workbench"
        topAccent="blue"
        subtitle={
          currentSubjectConfig
            ? `Internal ${currentSubjectConfig.internalWeightPct}% (max ${currentSubjectConfig.internalMaxMarks}) + External ${currentSubjectConfig.externalWeightPct}% (max ${currentSubjectConfig.externalMaxMarks})`
            : 'Select an examination and assigned subject'
        }
        action={
          workbench && workbench.exams.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <Select
                value={currentExam?.id ?? ''}
                onChange={(e) => {
                  const ex = workbench.exams.find((x) => x.id === e.target.value);
                  setSelectedExamId(e.target.value);
                  setSelectedSubjectId(ex?.subjects[0]?.subjectId ?? '');
                  setExtInputs({});
                  setActionError(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                {workbench.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name}
                  </option>
                ))}
              </Select>
              <Select
                value={activeSubjectId}
                onChange={(e) => {
                  setSelectedSubjectId(e.target.value);
                  setExtInputs({});
                  setActionError(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                {(currentExam?.subjects ?? []).map((s) => (
                  <option key={s.subjectId} value={s.subjectId}>
                    {s.subject.code} — {s.subject.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null
        }
      >
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-500">Loading external examination workbench...</div>
        ) : loadError ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">{loadError}</div>
        ) : !currentExam || candidates.length === 0 ? (
          <EmptyState
            title="No confirmed exam candidates for your assigned subjects"
            description="Confirmed registered candidates for examinations mapped to your faculty allocations appear here."
          />
        ) : (
          <div className="space-y-4">
            <TableWrap>
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Roll No</th>
                  <th className="px-3 py-2">Student Name</th>
                  <th className="px-3 py-2">Internal (Auto)</th>
                  <th className="px-3 py-2">External (/{extMaxMarks})</th>
                  <th className="px-3 py-2">Combined Total</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {candidates.map((c) => {
                  const ia = workbench?.iaResults.find(
                    (r) => r.studentId === c.studentId && r.subjectId === activeSubjectId,
                  );
                  const rec = currentExam.marksRecords.find(
                    (m) => m.studentId === c.studentId && m.subjectId === activeSubjectId,
                  );
                  const locked = rec && ['REVIEWED', 'APPROVED', 'PUBLISHED'].includes(rec.status);
                  return (
                    <tr key={c.studentId}>
                      <td className="px-3 py-2 font-mono">{c.student.rollNumber}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{c.student.name}</td>
                      <td className="px-3 py-2">{ia ? `${ia.totalMarks} / ${ia.maxMarks}` : rec?.internalMarks ?? '—'}</td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={extMaxMarks}
                          disabled={Boolean(locked)}
                          value={extInputs[c.studentId] ?? (rec?.externalMarks != null ? String(rec.externalMarks) : '')}
                          onChange={(e) => setExtInputs((p) => ({ ...p, [c.studentId]: e.target.value }))}
                          placeholder={`0-${extMaxMarks}`}
                          className="w-24 rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100"
                        />
                      </td>
                      <td className="px-3 py-2 font-semibold">
                        {rec ? `${rec.marksObtained}/${rec.maxMarks} (${rec.grade})` : '—'}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={rec?.status === 'PUBLISHED' ? 'green' : rec?.status === 'SUBMITTED' ? 'blue' : 'slate'}>
                          {rec?.status ?? 'PENDING'}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>

            {actionError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {actionError}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" /> Save External Marks Draft
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" /> Submit to Examination Controller
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Published Results for My Assigned Subjects" topAccent="green" subtitle="Synced automatically once Admin publishes official results">
        {!pubResults || pubResults.subjectSummaries.length === 0 ? (
          <EmptyState title="No published subject results yet" description="Once Admin publishes exam results, your class pass rate and averages appear here." />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {pubResults.subjectSummaries.map((sub) => (
                <div key={`${sub.subjectId}-${sub.className}`} className="rounded-xl border border-slate-200 bg-emerald-50/40 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{sub.subjectCode} · {sub.className}</span>
                    <Award className="h-4 w-4 text-emerald-600" />
                  </div>
                  <p className="text-slate-600 mt-0.5">{sub.subjectName}</p>
                  <p className="mt-2 font-semibold text-emerald-800">
                    Pass Rate: {sub.passRatePct}% ({sub.passedCount}/{sub.totalPublished}) · Avg: {sub.avgMarks}
                  </p>
                </div>
              ))}
            </div>
            {pubResults.records.length > 0 && (
              <p className="inline-flex items-center gap-1.5 text-xs text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Showing {pubResults.records.length} published result record(s) scoped strictly to your allocated subjects.
              </p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
