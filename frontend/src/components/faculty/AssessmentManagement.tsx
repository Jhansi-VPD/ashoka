'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Edit3, Lock, Plus, Trash2 } from 'lucide-react';
import { Badge, Card, ConfirmDialog, EmptyState, Modal, SectionHeader, StatCard, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

interface AllocationItem {
  id: string;
  subjectId: string;
  batchId: string;
  className: string;
  subject: { id: string; code: string; name: string };
  batch: { id: string; name: string };
}

export interface BackendAssessment {
  id: string;
  title: string;
  type: 'INTERNAL_TEST' | 'QUIZ' | 'PRACTICAL' | 'MID_TERM';
  subjectId: string;
  batchId: string;
  maxMarks: number;
  passMarks: number;
  weightagePct: number;
  date: string;
  durationMinutes: number;
  syllabusCoverage: string;
  status: 'DRAFT' | 'SCHEDULED' | 'CONDUCTED' | 'MARKS_ENTERED' | 'LOCKED';
  subject: { id: string; code: string; name: string };
  batch: { id: string; name: string };
  _count: { marks: number };
}

const NEXT_STATUS: Record<string, { label: string; next: BackendAssessment['status'] } | null> = {
  DRAFT: { label: 'Mark Scheduled', next: 'SCHEDULED' },
  SCHEDULED: { label: 'Mark Conducted', next: 'CONDUCTED' },
  CONDUCTED: { label: 'Mark Marks Entered', next: 'MARKS_ENTERED' },
  MARKS_ENTERED: { label: 'Lock Assessment', next: 'LOCKED' },
  LOCKED: null,
};

export function AssessmentManagement({
  onToast,
  onOpenMarks,
}: {
  onToast: (msg: string) => void;
  onOpenMarks: (assessmentId: string) => void;
}) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allocations, setAllocations] = useState<AllocationItem[]>([]);
  const [assessments, setAssessments] = useState<BackendAssessment[]>([]);

  const [filterSub, setFilterSub] = useState('ALL');
  const [filterBatch, setFilterBatch] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BackendAssessment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackendAssessment | null>(null);

  // Form
  const [title, setTitle] = useState('');
  const [type, setType] = useState<BackendAssessment['type']>('INTERNAL_TEST');
  const [subjectId, setSubjectId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [maxMarks, setMaxMarks] = useState(25);
  const [passMarks, setPassMarks] = useState(10);
  const [weightagePct, setWeightagePct] = useState(20);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [syllabusCoverage, setSyllabusCoverage] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [allocs, rows] = await Promise.all([
        apiRequest<AllocationItem[]>('/faculty/me/allocations', { emailHint }),
        apiRequest<BackendAssessment[]>('/assessments', { emailHint }),
      ]);
      setAllocations(allocs);
      setAssessments(rows);
      if (allocs[0]) {
        setSubjectId((p) => p || allocs[0].subjectId);
        setBatchId((p) => p || allocs[0].batchId);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load assessments');
    } finally {
      setLoading(false);
    }
  }, [emailHint]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadData]);

  const uniqueSubjects = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    allocations.forEach((a) => map.set(a.subject.id, a.subject));
    return Array.from(map.values());
  }, [allocations]);

  const uniqueBatches = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    allocations.forEach((a) => map.set(a.batch.id, a.batch));
    return Array.from(map.values());
  }, [allocations]);

  const modalBatchesForSubject = useMemo(() => {
    const scoped = subjectId ? allocations.filter((a) => a.subjectId === subjectId) : allocations;
    const map = new Map<string, { id: string; name: string }>();
    scoped.forEach((a) => map.set(a.batch.id, a.batch));
    return Array.from(map.values());
  }, [allocations, subjectId]);

  const filtered = useMemo(() => {
    return assessments.filter((a) => {
      if (filterSub !== 'ALL' && a.subjectId !== filterSub) return false;
      if (filterBatch !== 'ALL' && a.batchId !== filterBatch) return false;
      if (filterType !== 'ALL' && a.type !== filterType) return false;
      if (filterStatus !== 'ALL' && a.status !== filterStatus) return false;
      return true;
    });
  }, [assessments, filterSub, filterBatch, filterType, filterStatus]);

  const weightByAllocation = useMemo(() => {
    const map = new Map<string, number>();
    assessments.forEach((a) => {
      const key = `${a.subjectId}:${a.batchId}`;
      map.set(key, (map.get(key) ?? 0) + a.weightagePct);
    });
    return map;
  }, [assessments]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setType('INTERNAL_TEST');
    setSubjectId(allocations[0]?.subjectId ?? '');
    setBatchId(allocations[0]?.batchId ?? '');
    setMaxMarks(25);
    setPassMarks(10);
    setWeightagePct(20);
    setDate(new Date().toISOString().slice(0, 10));
    setDurationMinutes(60);
    setSyllabusCoverage('');
    setModalOpen(true);
  };

  const openEdit = (a: BackendAssessment) => {
    setEditing(a);
    setTitle(a.title);
    setType(a.type);
    setSubjectId(a.subjectId);
    setBatchId(a.batchId);
    setMaxMarks(a.maxMarks);
    setPassMarks(a.passMarks);
    setWeightagePct(a.weightagePct);
    setDate(a.date);
    setDurationMinutes(a.durationMinutes);
    setSyllabusCoverage(a.syllabusCoverage);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onToast('Assessment title is required.');
      return;
    }
    if (passMarks > maxMarks) {
      onToast('Pass marks cannot exceed max marks.');
      return;
    }
    const otherWeight = assessments
      .filter((a) => a.subjectId === subjectId && a.batchId === batchId && a.id !== editing?.id)
      .reduce((s, a) => s + a.weightagePct, 0);
    if (otherWeight + Number(weightagePct) > 100.0001) {
      onToast(`Weightage exceeds 100% for this subject/batch (currently ${otherWeight}% used).`);
      return;
    }

    try {
      if (editing) {
        await apiRequest(`/assessments/${editing.id}`, {
          method: 'PATCH',
          emailHint,
          body: JSON.stringify({
            title: title.trim(),
            type,
            maxMarks: Number(maxMarks),
            passMarks: Number(passMarks),
            weightagePct: Number(weightagePct),
            date,
            durationMinutes: Number(durationMinutes),
            syllabusCoverage,
          }),
        });
        onToast('Assessment updated.');
      } else {
        await apiRequest('/assessments', {
          method: 'POST',
          emailHint,
          body: JSON.stringify({
            title: title.trim(),
            type,
            subjectId,
            batchId,
            maxMarks: Number(maxMarks),
            passMarks: Number(passMarks),
            weightagePct: Number(weightagePct),
            date,
            durationMinutes: Number(durationMinutes),
            syllabusCoverage,
          }),
        });
        onToast('Assessment created.');
      }
      setModalOpen(false);
      void loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save assessment');
    }
  };

  const handleTransition = async (a: BackendAssessment, nextStatus: BackendAssessment['status']) => {
    try {
      await apiRequest(`/assessments/${a.id}/status`, {
        method: 'PATCH',
        emailHint,
        body: JSON.stringify({ status: nextStatus }),
      });
      onToast(`Assessment moved to ${nextStatus.replace('_', ' ')}.`);
      void loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/assessments/${deleteTarget.id}`, { method: 'DELETE', emailHint });
      onToast('Assessment deleted.');
      setDeleteTarget(null);
      void loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Assessment Management"
        description="Configure internal tests, quizzes, practicals, and mid-terms with weightage validation (<= 100%) and full lifecycle tracking."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#14233C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0061F2]"
          >
            <Plus className="h-3.5 w-3.5" /> New Assessment
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          loading={loading}
          tag="Total"
          label="Configured Assessments"
          value={assessments.length}
          subtext={`${uniqueSubjects.length} allocated subjects`}
          accent="blue"
          icon={<Calendar className="h-5 w-5" />}
        />
        <StatCard
          loading={loading}
          tag="Pending"
          label="Ready for Marks Entry"
          value={assessments.filter((a) => a.status === 'CONDUCTED').length}
          subtext="Conducted assessments awaiting marks"
          accent="amber"
          icon={<Edit3 className="h-5 w-5" />}
        />
        <StatCard
          loading={loading}
          tag="Locked"
          label="Finalized Assessments"
          value={assessments.filter((a) => a.status === 'LOCKED').length}
          subtext="Immutable assessment records"
          accent="green"
          icon={<Lock className="h-5 w-5" />}
        />
      </div>

      {/* Subject & Batch Weightage Tracker */}
      <Card title="Weightage Allocation per Subject & Batch (Max 100%)" topAccent="cyan">
        {allocations.length === 0 ? (
          <EmptyState title="No allocations yet" description="Assigned subject and batch weightage progress appears here." />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {allocations.map((al) => {
              const pct = Math.min(100, Math.round((weightByAllocation.get(`${al.subjectId}:${al.batchId}`) ?? 0) * 10) / 10);
              return (
                <div key={al.id} className="rounded-lg border border-slate-200 p-3 bg-slate-50/70">
                  <div className="flex justify-between gap-2 font-semibold text-slate-800 mb-1.5">
                    <span className="truncate">{al.subject.code} · {al.batch.name}</span>
                    <span className="font-mono shrink-0">{pct}% / 100%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div className="h-full bg-[#0061F2]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Filters */}
      <Card title={`Assessments (${filtered.length})`} topAccent="blue">
        <div className="mb-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <Select value={filterSub} onChange={(e) => setFilterSub(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="ALL">All Subjects</option>
            {uniqueSubjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
          </Select>
          <Select value={filterBatch} onChange={(e) => setFilterBatch(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="ALL">All Batches</option>
            {uniqueBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
          <Select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="ALL">All Types</option>
            <option value="INTERNAL_TEST">Internal Test</option>
            <option value="QUIZ">Quiz</option>
            <option value="PRACTICAL">Practical</option>
            <option value="MID_TERM">Mid-Term</option>
          </Select>
          <Select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="ALL">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="CONDUCTED">Conducted</option>
            <option value="MARKS_ENTERED">Marks Entered</option>
            <option value="LOCKED">Locked</option>
          </Select>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-slate-500">Loading assessments...</div>
        ) : error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">{error}</div>
        ) : filtered.length === 0 ? (
          <EmptyState title="No assessments found" description="Create an assessment or adjust your filters." />
        ) : (
          <TableWrap>
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Assessment</th>
                <th className="px-4 py-2.5">Subject & Batch</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5 text-right">Marks / Weight</th>
                <th className="px-4 py-2.5">Date & Duration</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((a) => {
                const next = NEXT_STATUS[a.status];
                const hasMarks = a._count.marks > 0;
                return (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-slate-900">{a.title}</p>
                      <p className="text-[11px] text-slate-500 truncate max-w-xs">{a.syllabusCoverage || 'No syllabus scope specified'}</p>
                    </td>
                    <td className="px-4 py-2.5">{a.subject.code} · {a.batch.name}</td>
                    <td className="px-4 py-2.5">{a.type.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      {a.maxMarks} (pass {a.passMarks}) · <strong>{a.weightagePct}%</strong>
                    </td>
                    <td className="px-4 py-2.5 font-mono">{a.date} · {a.durationMinutes}m</td>
                    <td className="px-4 py-2.5"><Badge>{a.status}</Badge></td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {next && (
                          <button
                            type="button"
                            onClick={() => void handleTransition(a, next.next)}
                            className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-1 text-[11px] font-semibold text-[#0061F2] hover:bg-blue-100"
                          >
                            <CheckCircle2 className="h-3 w-3" /> {next.label}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenMarks(a.id)}
                          className="rounded bg-[#14233C] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0061F2]"
                        >
                          Marks
                        </button>
                        {a.status !== 'LOCKED' && (
                          <button
                            type="button"
                            onClick={() => openEdit(a)}
                            className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={hasMarks}
                          title={hasMarks ? 'Cannot delete once marks exist' : 'Delete assessment'}
                          onClick={() => setDeleteTarget(a)}
                          className="rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Assessment' : 'Create Assessment'} maxWidth="max-w-lg">
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Title</label>
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Unit 3 Internal Test" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Type</label>
              <Select value={type} onChange={(e) => setType(e.target.value as BackendAssessment['type'])} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="INTERNAL_TEST">Internal Test</option>
                <option value="QUIZ">Quiz</option>
                <option value="PRACTICAL">Practical</option>
                <option value="MID_TERM">Mid-Term</option>
              </Select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Date</label>
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          {!editing && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Subject</label>
                <Select
                  value={subjectId}
                  onChange={(e) => {
                    const nextSubject = e.target.value;
                    const validBatch = allocations.some((a) => a.subjectId === nextSubject && a.batchId === batchId)
                      ? batchId
                      : (allocations.find((a) => a.subjectId === nextSubject)?.batchId ?? '');
                    setSubjectId(nextSubject);
                    setBatchId(validBatch);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {uniqueSubjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </Select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Batch</label>
                <Select value={batchId} onChange={(e) => setBatchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                  {modalBatchesForSubject.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Max Marks</label>
              <input type="number" min={1} max={500} value={maxMarks} onChange={(e) => setMaxMarks(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Pass Marks</label>
              <input type="number" min={0} value={passMarks} onChange={(e) => setPassMarks(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Weight %</label>
              <input type="number" min={1} max={100} value={weightagePct} onChange={(e) => setWeightagePct(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Duration (m)</label>
              <input type="number" min={5} max={360} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-2.5 py-2" />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Syllabus Coverage</label>
            <textarea rows={2} value={syllabusCoverage} onChange={(e) => setSyllabusCoverage(e.target.value)} placeholder="Units & topics covered" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-300 px-3 py-2 font-semibold text-slate-700">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2]">
              {editing ? 'Save Changes' : 'Create Assessment'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Assessment"
        message={`Are you sure you want to delete "${deleteTarget?.title}"? This action cannot be undone.`}
        confirmLabel="Delete"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
