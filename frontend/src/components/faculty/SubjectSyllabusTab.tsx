'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Calendar, CheckSquare, Plus, Square } from 'lucide-react';
import { Badge, Card, EmptyState, Modal, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

interface SyllabusTopicRow {
  id: string;
  title: string;
  completed: boolean;
  plannedDate?: string | null;
  actualDate?: string | null;
}

interface SyllabusUnitRow {
  id: string;
  unitNumber: number;
  title: string;
  plannedDate?: string | null;
  actualDate?: string | null;
  topics: SyllabusTopicRow[];
}

export function SubjectSyllabusTab({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [subjects, setSubjects] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [subjectId, setSubjectId] = useState('');
  const [units, setUnits] = useState<SyllabusUnitRow[]>([]);
  const [progressPct, setProgressPct] = useState(0);
  const [completedTopics, setCompletedTopics] = useState(0);
  const [totalTopics, setTotalTopics] = useState(0);
  const [loading, setLoading] = useState(true);

  const [addOpen, setAddOpen] = useState(false);
  const [unitNumber, setUnitNumber] = useState(4);
  const [unitTitle, setUnitTitle] = useState('');
  const [unitPlannedDate, setUnitPlannedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [topicsText, setTopicsText] = useState('');

  const loadSubjects = useCallback(async () => {
    try {
      const allocs = await apiRequest<Array<{ subjectId: string; subject: { id: string; code: string; name: string } }>>('/faculty/me/allocations', { emailHint });
      const unique = Array.from(new Map(allocs.map((a) => [a.subjectId, a.subject])).values());
      setSubjects(unique);
      if (unique[0]) {
        setSubjectId((p) => p || unique[0].id);
      } else {
        setLoading(false);
      }
    } catch (err) {
      setSubjects([]);
      setLoading(false);
      onToast(err instanceof Error ? err.message : 'Failed to load assigned subjects');
    }
  }, [emailHint, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadSubjects();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadSubjects]);

  const loadSyllabus = useCallback(async () => {
    if (!subjectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        units: SyllabusUnitRow[];
        totalTopics: number;
        completedTopics: number;
        progressPct: number;
      }>(`/faculty/subjects/${subjectId}/syllabus`, { emailHint });
      setUnits(res.units);
      setTotalTopics(res.totalTopics);
      setCompletedTopics(res.completedTopics);
      setProgressPct(res.progressPct);
      setUnitNumber(res.units.length + 1);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load syllabus');
    } finally {
      setLoading(false);
    }
  }, [subjectId, emailHint, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadSyllabus();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadSyllabus]);

  const handleToggleTopic = async (topic: SyllabusTopicRow) => {
    try {
      await apiRequest(`/faculty/syllabus/topics/${topic.id}`, {
        method: 'PATCH',
        emailHint,
        body: JSON.stringify({ completed: !topic.completed }),
      });
      onToast(`Topic "${topic.title}" marked ${!topic.completed ? 'completed' : 'pending'}.`);
      void loadSyllabus();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleAddUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unitTitle.trim()) return;
    const topics = topicsText
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => ({ title: t, plannedDate: unitPlannedDate }));
    try {
      await apiRequest(`/faculty/subjects/${subjectId}/syllabus/units`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          unitNumber: Number(unitNumber),
          title: unitTitle.trim(),
          plannedDate: unitPlannedDate,
          topics,
        }),
      });
      onToast('Syllabus unit added.');
      setAddOpen(false);
      setUnitTitle('');
      setTopicsText('');
      void loadSyllabus();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add unit');
    }
  };

  return (
    <div className="space-y-6">
      <Card
        title="Syllabus Coverage Tracker"
        subtitle="Track unit-wise topic completion with planned vs. actual completion dates."
        topAccent="blue"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Select syllabus subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">
              {subjects.length === 0 && <option value="">No assigned subjects</option>}
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </Select>
            <button
              type="button"
              disabled={!subjectId}
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#14233C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0061F2] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Unit
            </button>
          </div>
        }
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
            <span>Overall Subject Progress</span>
            <span className="font-mono">{completedTopics}/{totalTopics} topics ({progressPct}%)</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-[#0061F2] transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </Card>

      {loading ? (
        <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading syllabus units...</div>
      ) : units.length === 0 ? (
        <EmptyState title="No syllabus units configured" description="Click 'Add Unit' to create the unit-wise syllabus for this subject." />
      ) : (
        <div className="space-y-4">
          {units.map((u) => {
            const done = u.topics.filter((t) => t.completed).length;
            const unitPct = u.topics.length ? Math.round((done / u.topics.length) * 100) : 0;
            return (
              <Card
                key={u.id}
                title={u.title}
                subtitle={`Planned: ${u.plannedDate || '—'} · Actual: ${u.actualDate || 'In Progress'}`}
                topAccent={unitPct === 100 ? 'green' : 'amber'}
                action={<Badge tone={unitPct === 100 ? 'green' : 'blue'}>{done}/{u.topics.length} ({unitPct}%)</Badge>}
              >
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden mb-4">
                  <div className="h-full bg-emerald-500 transition-all" style={{ width: `${unitPct}%` }} />
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {u.topics.map((t) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleTopic(t)}
                        className="flex items-center gap-2.5 text-left font-medium text-slate-800 hover:text-[#0061F2]"
                      >
                        {t.completed ? (
                          <CheckSquare className="h-4 w-4 text-emerald-600 shrink-0" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        <span className={t.completed ? 'line-through text-slate-500' : ''}>{t.title}</span>
                      </button>
                      <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                        <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" /> Plan: {t.plannedDate || '—'}</span>
                        <span>Actual: {t.actualDate || 'Pending'}</span>
                        <Badge tone={t.completed ? 'green' : 'amber'}>{t.completed ? 'Done' : 'Pending'}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Syllabus Unit" maxWidth="max-w-md">
        <form onSubmit={handleAddUnit} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Unit #</label>
              <input type="number" min={1} value={unitNumber} onChange={(e) => setUnitNumber(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-600 mb-1">Planned Completion</label>
              <input type="date" value={unitPlannedDate} onChange={(e) => setUnitPlannedDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Unit Title</label>
            <input type="text" required value={unitTitle} onChange={(e) => setUnitTitle(e.target.value)} placeholder="e.g. Unit 4: Recovery & Distributed DBs" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Topics (One per line)</label>
            <textarea rows={4} value={topicsText} onChange={(e) => setTopicsText(e.target.value)} placeholder="Shadow Paging & ARIES Recovery&#10;Distributed Query Optimization" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddOpen(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold">Cancel</button>
            <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#14233C] px-4 py-1.5 font-semibold text-white hover:bg-[#0061F2]">
              <BookOpen className="h-3.5 w-3.5" /> Save Unit
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
