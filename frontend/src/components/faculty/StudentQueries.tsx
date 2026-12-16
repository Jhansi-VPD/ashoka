'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Paperclip, Send } from 'lucide-react';
import { Badge, Card, ConfirmDialog, EmptyState, SectionHeader, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

interface QueryReplyRow {
  id: string;
  senderRole: string;
  senderName: string;
  message: string;
  attachmentName?: string | null;
  createdAt: string;
}

interface StudentQueryRow {
  id: string;
  title: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'OPEN' | 'RESOLVED' | 'ESCALATED';
  unreadByFaculty: boolean;
  lastUpdatedAt: string;
  student: { id: string; rollNumber: string; name: string };
  subject?: { id: string; code: string; name: string } | null;
  replies: QueryReplyRow[];
}

interface CannedReplyRow {
  id: string;
  title: string;
  content: string;
}

export function StudentQueries({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [queries, setQueries] = useState<StudentQueryRow[]>([]);
  const [canned, setCanned] = useState<CannedReplyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [subjectFilter, setSubjectFilter] = useState('ALL');

  const [replyText, setReplyText] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [escalateOpen, setEscalateOpen] = useState(false);

  const loadQueries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [qs, cr] = await Promise.all([
        apiRequest<StudentQueryRow[]>('/queries', { emailHint }),
        apiRequest<CannedReplyRow[]>('/queries/canned-replies', { emailHint }),
      ]);
      setQueries(qs);
      setCanned(cr);
      if (qs[0]) setSelectedId((p) => p || qs[0].id);
    } catch (err) {
      setQueries([]);
      const msg = err instanceof Error ? err.message : 'Failed to load student queries';
      setError(msg);
      onToast(msg);
    } finally {
      setLoading(false);
    }
  }, [emailHint, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadQueries();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadQueries]);

  const filtered = useMemo(() => {
    return queries.filter((q) => {
      if (statusFilter !== 'ALL' && q.status !== statusFilter) return false;
      if (priorityFilter !== 'ALL' && q.priority !== priorityFilter) return false;
      if (subjectFilter !== 'ALL' && q.subject?.id !== subjectFilter) return false;
      return true;
    });
  }, [queries, statusFilter, priorityFilter, subjectFilter]);

  const activeQuery = queries.find((q) => q.id === selectedId) ?? filtered[0] ?? null;

  const subjects = Array.from(
    new Map(queries.filter((q) => q.subject).map((q) => [q.subject!.id, q.subject!])).values()
  );

  const handleSelectQuery = async (q: StudentQueryRow) => {
    setSelectedId(q.id);
    if (q.unreadByFaculty) {
      await apiRequest(`/queries/${q.id}/read`, { method: 'POST', emailHint }).catch(() => {});
      setQueries((prev) => prev.map((x) => (x.id === q.id ? { ...x, unreadByFaculty: false } : x)));
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuery || !replyText.trim()) return;
    try {
      await apiRequest(`/queries/${activeQuery.id}/reply`, {
        method: 'POST',
        emailHint,
        body: JSON.stringify({
          message: replyText.trim(),
          attachmentName: attachmentName.trim() || undefined,
        }),
      });
      setReplyText('');
      setAttachmentName('');
      onToast('Reply sent to student.');
      void loadQueries();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reply failed');
    }
  };

  const handleStatusChange = async (status: 'OPEN' | 'RESOLVED' | 'ESCALATED') => {
    if (!activeQuery) return;
    try {
      await apiRequest(`/queries/${activeQuery.id}/status`, {
        method: 'PATCH',
        emailHint,
        body: JSON.stringify({ status }),
      });
      setEscalateOpen(false);
      onToast(`Query marked ${status.toLowerCase()}.`);
      void loadQueries();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Student Queries Inbox"
        description="Two-pane threaded support inbox for marks, attendance, and syllabus questions with canned replies and Admin escalation."
      />

      {/* Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
          <option value="ALL">All Statuses</option>
          <option value="OPEN">Open Only</option>
          <option value="RESOLVED">Resolved</option>
          <option value="ESCALATED">Escalated to Admin</option>
        </Select>
        <Select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
          <option value="ALL">All Priorities</option>
          <option value="HIGH">High Priority</option>
          <option value="MEDIUM">Medium Priority</option>
          <option value="LOW">Low Priority</option>
        </Select>
        <Select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
          <option value="ALL">All Subjects</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
        </Select>
      </div>

      {loading ? (
        <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading student queries...</div>
      ) : error ? (
        <div className="rounded-xl bg-rose-50 p-4 text-xs text-rose-700 border border-rose-200">{error}</div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left Pane */}
          <Card title={`Threads (${filtered.length})`} topAccent="blue" className="lg:col-span-1">
            {filtered.length === 0 ? (
              <EmptyState title="Inbox empty" description="No student queries match your active filters." />
            ) : (
              <div className="space-y-2">
                {filtered.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => void handleSelectQuery(q)}
                    className={`w-full text-left rounded-lg border p-3 text-xs transition-colors ${
                      activeQuery?.id === q.id
                        ? 'border-[#0061F2] bg-blue-50/60'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 truncate">
                        {q.unreadByFaculty && <span className="inline-block h-2 w-2 rounded-full bg-[#F64E60] mr-1.5" />}
                        {q.student.rollNumber} · {q.student.name}
                      </span>
                      <Badge tone={q.priority === 'HIGH' ? 'red' : 'amber'}>{q.priority}</Badge>
                    </div>
                    <p className="font-medium text-slate-700 mt-1 line-clamp-1">{q.title}</p>
                    <div className="flex items-center justify-between mt-1.5 text-[10px] text-slate-500">
                      <span>{q.subject?.code ?? 'General'} · {q.category}</span>
                      <Badge>{q.status}</Badge>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>

          {/* Right Pane */}
          <Card
            title={activeQuery ? activeQuery.title : 'Select a Query'}
            subtitle={activeQuery ? `${activeQuery.student.rollNumber} (${activeQuery.student.name}) · ${activeQuery.subject?.code ?? 'General'}` : undefined}
            topAccent="cyan"
            className="lg:col-span-2"
            action={
              activeQuery && (
                <div className="flex flex-wrap gap-1.5">
                  {activeQuery.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange('RESOLVED')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Mark Resolved
                    </button>
                  )}
                  {activeQuery.status !== 'ESCALATED' && (
                    <button
                      type="button"
                      onClick={() => setEscalateOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" /> Escalate to Admin
                    </button>
                  )}
                </div>
              )
            }
          >
            {!activeQuery ? (
              <EmptyState title="No conversation open" description="Select a query thread from the left pane." />
            ) : (
              <div className="space-y-4 text-xs">
                <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
                  {activeQuery.replies.map((r) => {
                    const isFac = r.senderRole === 'FACULTY';
                    return (
                      <div
                        key={r.id}
                        className={`rounded-xl p-3 border ${
                          isFac ? 'ml-6 bg-blue-50/70 border-blue-200' : 'mr-6 bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span className="font-bold text-slate-900">{r.senderName} ({r.senderRole})</span>
                          <span className="font-mono text-slate-400">{r.createdAt.slice(0, 16).replace('T', ' ')}</span>
                        </div>
                        <p className="text-slate-700 whitespace-pre-wrap">{r.message}</p>
                        {r.attachmentName && (
                          <p className="mt-1.5 inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[11px] font-mono text-[#0061F2] border border-slate-200">
                            <Paperclip className="h-3 w-3" /> {r.attachmentName}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleSendReply} className="space-y-2.5 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-500">Canned Replies:</span>
                    {canned.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setReplyText(c.content)}
                        className="rounded-full border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-blue-50"
                      >
                        {c.title}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={3}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write your reply to the student..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0">
                      <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={attachmentName}
                        onChange={(e) => setAttachmentName(e.target.value)}
                        placeholder="Optional attachment filename (e.g. BCNF-Solution.pdf)"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2]">
                      <Send className="h-3.5 w-3.5" /> Send Reply
                    </button>
                  </div>
                </form>
              </div>
            )}
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={escalateOpen}
        title="Escalate Student Query to Admin"
        message="This notifies College/Super Admin and flags the query thread as Escalated. Proceed?"
        confirmLabel="Escalate"
        danger
        onConfirm={() => void handleStatusChange('ESCALATED')}
        onCancel={() => setEscalateOpen(false)}
      />
    </div>
  );
}
