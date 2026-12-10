'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, BadgeTone, Card, EmptyState, SectionHeader, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import {
  ExaminationSessionApi,
  apiRequest,
  associateExamWithSessionApi,
  createExaminationSessionApi,
  deactivateExaminationSessionApi,
  deleteExaminationSessionApi,
  detachExamFromSessionApi,
  fetchMasterRefsApi,
  getExaminationSessionApi,
  activateExaminationSessionApi,
  listExaminationSessionsApi,
  updateExaminationSessionApi,
} from '@/lib/apiClient';

const SESSION_TYPES = ['SEMESTER', 'SUPPLEMENTARY', 'TERM', 'QUARTER', 'MODULE'];
const SESSION_STATUSES = ['DRAFT', 'ACTIVE', 'INACTIVE', 'LOCKED'] as const;

const STATUS_TONE: Record<string, BadgeTone> = {
  DRAFT: 'slate',
  ACTIVE: 'green',
  INACTIVE: 'amber',
  LOCKED: 'red',
};

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface ExamOption { id: string; name: string; status: string; sessionId?: string | null }
interface RefOption { id: string; label: string; isCurrent?: boolean }
interface ExamListRow { id: string; name: string; status: string; sessionId?: string | null }

function toDateInput(iso: string): string {
  return iso ? String(iso).slice(0, 10) : '';
}

export function SessionManagement({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const role = (currentUser as { role?: string } | null)?.role ?? '';
  const canManage = role === 'EXAMINATION' || role === 'SUPER_ADMIN';

  const [sessions, setSessions] = useState<ExaminationSessionApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [ayFilter, setAyFilter] = useState('');
  const [semFilter, setSemFilter] = useState('');
  const [search, setSearch] = useState('');

  const [academicYears, setAcademicYears] = useState<RefOption[]>([]);
  const [semesters, setSemesters] = useState<RefOption[]>([]);
  const [exams, setExams] = useState<ExamOption[]>([]);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '', description: '', sessionType: 'SEMESTER',
    academicYearId: '', semesterId: '', startDate: '', endDate: '',
  });
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState<ExaminationSessionApi | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [associateExamId, setAssociateExamId] = useState('');

  const loadSessions = useCallback(async () => {
    try {
      const rows = await listExaminationSessionsApi({
        status: statusFilter || undefined,
        academicYearId: ayFilter || undefined,
        semesterId: semFilter || undefined,
        sessionType: typeFilter || undefined,
        search: search.trim() || undefined,
      });
      setError(null);
      setSessions(Array.isArray(rows) ? rows : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load sessions';
      setError(msg);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, ayFilter, semFilter, typeFilter, search, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => { void loadSessions(); }, 0);
    return () => window.clearTimeout(id);
  }, [loadSessions]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [master, examsRes] = await Promise.allSettled([
          fetchMasterRefsApi(),
          apiRequest<ExamListRow[] | { exams?: ExamListRow[]; data?: ExamListRow[] }>('/examinations?page=1&limit=100'),
        ]);
        if (cancelled) return;
        if (master.status === 'fulfilled') {
          setAcademicYears(master.value.academicYears ?? []);
          setSemesters(master.value.semesters ?? []);
          setForm((f) => ({
            ...f,
            academicYearId: f.academicYearId || (master.value.academicYears ?? []).find((a) => a.isCurrent)?.id || '',
            semesterId: f.semesterId || (master.value.semesters ?? [])[0]?.id || '',
          }));
        }
        if (examsRes.status === 'fulfilled') {
          const rows: ExamListRow[] = Array.isArray(examsRes.value) ? examsRes.value : examsRes.value?.exams ?? examsRes.value?.data ?? [];
          setExams(rows.map((e) => ({ id: e.id, name: e.name, status: e.status, sessionId: e.sessionId ?? null })));
        }
      } catch { /* surfaced on use */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm({
      name: '', description: '', sessionType: 'SEMESTER',
      academicYearId: academicYears.find((a) => a.isCurrent)?.id ?? academicYears[0]?.id ?? '',
      semesterId: semesters[0]?.id ?? '', startDate: '', endDate: '',
    });
    setShowForm(true);
  };

  const openEdit = (s: ExaminationSessionApi) => {
    setEditingId(s.id);
    setForm({
      name: s.name, description: s.description ?? '', sessionType: s.sessionType,
      academicYearId: s.academicYearId, semesterId: s.semesterId,
      startDate: toDateInput(s.startDate), endDate: toDateInput(s.endDate),
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { onToast('Session name is required'); return; }
    if (!editingId && (!form.academicYearId || !form.semesterId)) { onToast('Academic year and semester are required'); return; }
    if (!form.startDate || !form.endDate) { onToast('Start and end dates are required'); return; }
    setSaving(true);
    try {
      if (editingId) {
        await updateExaminationSessionApi(editingId, {
          name: form.name.trim(), description: form.description.trim() || undefined,
          sessionType: form.sessionType, startDate: form.startDate, endDate: form.endDate,
        });
        onToast('Session updated');
      } else {
        await createExaminationSessionApi({
          name: form.name.trim(), description: form.description.trim() || undefined,
          sessionType: form.sessionType, academicYearId: form.academicYearId,
          semesterId: form.semesterId, startDate: form.startDate, endDate: form.endDate,
        });
        onToast('Session created');
      }
      setShowForm(false);
      await loadSessions();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save session');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      setDetail(await getExaminationSessionApi(id));
      setAssociateExamId('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load session');
    } finally {
      setDetailLoading(false);
    }
  }, [onToast]);

  const refreshDetailAndList = useCallback(async () => {
    if (detail) await openDetail(detail.id);
    await loadSessions();
  }, [detail, openDetail, loadSessions]);

  const handleDelete = async (s: ExaminationSessionApi) => {
    if (!window.confirm(`Delete session "${s.name}"? This is blocked while examinations are associated.`)) return;
    try {
      await deleteExaminationSessionApi(s.id);
      onToast('Session deleted');
      if (detail?.id === s.id) setDetail(null);
      await loadSessions();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete session');
    }
  };

  const handleActivate = async (s: ExaminationSessionApi) => {
    try { await activateExaminationSessionApi(s.id); onToast('Session activated'); await refreshDetailAndList(); }
    catch (err) { onToast(err instanceof Error ? err.message : 'Activation failed'); }
  };

  const handleDeactivate = async (s: ExaminationSessionApi) => {
    if (!window.confirm(`Deactivate session "${s.name}"?`)) return;
    try { await deactivateExaminationSessionApi(s.id); onToast('Session deactivated'); await refreshDetailAndList(); }
    catch (err) { onToast(err instanceof Error ? err.message : 'Deactivation failed'); }
  };

  const handleAssociate = async () => {
    if (!detail || !associateExamId) return;
    try {
      await associateExamWithSessionApi(associateExamId, detail.id);
      onToast('Examination associated with session');
      await refreshDetailAndList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Association failed');
    }
  };

  const handleDetach = async (examId: string) => {
    try {
      await detachExamFromSessionApi(examId);
      onToast('Examination detached from session');
      await refreshDetailAndList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Detach failed');
    }
  };

  const unassociatedExams = useMemo(
    () => exams.filter((e) => !e.sessionId),
    [exams],
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Examination Session Master"
        description="Create and manage examination sessions, then associate examinations with a session."
      />

      <Card title="Sessions" topAccent="blue">
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-5">
          <div>
            <label className={labelCls}>Status</label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
              <option value="">All statuses</option>
              {SESSION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Type</label>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={inputCls}>
              <option value="">All types</option>
              {SESSION_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Academic year</label>
            <select value={ayFilter} onChange={(e) => setAyFilter(e.target.value)} className={inputCls}>
              <option value="">All years</option>
              {academicYears.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Semester</label>
            <select value={semFilter} onChange={(e) => setSemFilter(e.target.value)} className={inputCls}>
              <option value="">All semesters</option>
              {semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Search</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Session name…" className={inputCls} />
          </div>
        </div>

        <div className="mb-3 flex justify-end">
          {canManage && (
            <button type="button" onClick={openCreate} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#805AD5]">
              New Session
            </button>
          )}
        </div>

        {loading && <p className="text-sm text-slate-500">Loading sessions…</p>}
        {error && <p className="text-sm text-red-600">Could not load sessions: {error}</p>}
        {!loading && !error && sessions.length === 0 && (
          <EmptyState title="No sessions found" description="Create a session or adjust the filters." />
        )}
        {sessions.length > 0 && (
          <TableWrap>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Session</th><th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Academic Year</th><th className="px-3 py-2">Semester</th>
                  <th className="px-3 py-2">Examinations</th><th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-semibold">{s.name}</td>
                    <td className="px-3 py-2">{s.sessionType}</td>
                    <td className="px-3 py-2">{s.academicYear?.label ?? '—'}</td>
                    <td className="px-3 py-2">{s.semester?.label ?? '—'}</td>
                    <td className="px-3 py-2">{s._count?.examinations ?? 0}</td>
                    <td className="px-3 py-2"><Badge tone={STATUS_TONE[s.status] ?? 'slate'}>{s.status}</Badge></td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => void openDetail(s.id)} className="font-semibold text-[#0052CC] hover:underline">View</button>
                      {canManage && s.status !== 'LOCKED' && (
                        <>
                          {' · '}<button type="button" onClick={() => openEdit(s)} className="font-semibold text-slate-600 hover:underline">Edit</button>
                          {' · '}<button type="button" onClick={() => void handleDelete(s)} className="font-semibold text-red-600 hover:underline">Delete</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      {showForm && canManage && (
        <Card title={editingId ? 'Edit Session' : 'Create Session'} topAccent="amber">
          <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Session name</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Description</label>
              <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Session type</label>
              <select value={form.sessionType} onChange={(e) => setForm({ ...form, sessionType: e.target.value })} className={inputCls}>
                {SESSION_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            {!editingId && (
              <>
                <div>
                  <label className={labelCls}>Academic year</label>
                  <select value={form.academicYearId} onChange={(e) => setForm({ ...form, academicYearId: e.target.value })} required className={inputCls}>
                    <option value="">Select academic year</option>
                    {academicYears.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Semester</label>
                  <select value={form.semesterId} onChange={(e) => setForm({ ...form, semesterId: e.target.value })} required className={inputCls}>
                    <option value="">Select semester</option>
                    {semesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </div>
              </>
            )}
            <div>
              <label className={labelCls}>Start date</label>
              <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>End date</label>
              <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} required className={inputCls} />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold">Cancel</button>
              <button type="submit" disabled={saving} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
                {saving ? 'Saving…' : editingId ? 'Update Session' : 'Create Session'}
              </button>
            </div>
          </form>
        </Card>
      )}

      {(detail || detailLoading) && (
        <Card title={detail ? `Session: ${detail.name}` : 'Loading session…'} topAccent="cyan">
          {!detail && detailLoading && <p className="text-sm text-slate-500">Loading session details…</p>}
          {detail && (
            <div className="space-y-4 text-sm text-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[detail.status] ?? 'slate'}>{detail.status}</Badge>
                <span className="text-xs text-slate-500">
                  {detail.sessionType} · {detail.academicYear?.label ?? ''} · {detail.semester?.label ?? ''} · {toDateInput(detail.startDate)} → {toDateInput(detail.endDate)}
                </span>
              </div>
              {detail.description && <p className="text-xs">{detail.description}</p>}
              {canManage && detail.status !== 'LOCKED' && (
                <div className="flex flex-wrap gap-2">
                  {(detail.status === 'DRAFT' || detail.status === 'INACTIVE') && (
                    <button type="button" onClick={() => void handleActivate(detail)} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white">Activate</button>
                  )}
                  {detail.status === 'ACTIVE' && (
                    <button type="button" onClick={() => void handleDeactivate(detail)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold">Deactivate</button>
                  )}
                </div>
              )}
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Associated examinations</h4>
                {(detail.examinations ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500">No examinations associated yet.</p>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {(detail.examinations ?? []).map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                        <span>
                          <strong>{e.name}</strong> · {e.type} · {e.status}
                          <span className="text-slate-400"> · {e._count?.subjects ?? 0} subjects · {e._count?.registrations ?? 0} registrations</span>
                        </span>
                        {canManage && (
                          <button type="button" onClick={() => void handleDetach(e.id)} className="font-semibold text-red-600 hover:underline">Detach</button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {canManage && detail.status !== 'LOCKED' && (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-[260px] flex-1">
                    <label className={labelCls}>Associate examination (currently unassociated)</label>
                    <select value={associateExamId} onChange={(e) => setAssociateExamId(e.target.value)} className={inputCls}>
                      <option value="">Select examination</option>
                      {unassociatedExams.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.status})</option>)}
                    </select>
                  </div>
                  <button type="button" disabled={!associateExamId} onClick={() => void handleAssociate()} className="rounded-lg bg-[#6B46C1] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
                    Associate
                  </button>
                </div>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
