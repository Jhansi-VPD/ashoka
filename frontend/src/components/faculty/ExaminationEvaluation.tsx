'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock, FileCheck, Lock } from 'lucide-react';
import { Badge, Card, ConfirmDialog, EmptyState, SectionHeader, StatCard, TableWrap } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { ScriptPacketApi, apiRequest, listScriptPacketsApi, transitionScriptPacketApi } from '@/lib/apiClient';

interface EvalBatchRow {
  id: string;
  role: string;
  scriptCount: number;
  deadline: string;
  status: 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE';
  conflictFlagged: boolean;
  conflictReason?: string | null;
  evaluatedCount: number;
  totalScripts: number;
  exam: { id: string; name: string };
  subject: { id: string; code: string; name: string; maxMarks: number };
}

interface QuestionMark {
  qNo: string;
  max: number;
  marks: number;
}

interface BlindedScript {
  id: string;
  barcode: string;
  maxMarks: number;
  questionMarks: QuestionMark[];
  totalMarks: number | null;
  status: 'PENDING' | 'SAVED' | 'SUBMITTED';
  remarks?: string | null;
}

export function ExaminationEvaluation({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [batches, setBatches] = useState<EvalBatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [batchDetail, setBatchDetail] = useState<(EvalBatchRow & { scripts: BlindedScript[] }) | null>(null);
  const [selectedScriptId, setSelectedScriptId] = useState<string | null>(null);
  const [qMarks, setQMarks] = useState<QuestionMark[]>([]);
  const [scriptRemarks, setScriptRemarks] = useState('');
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [packets, setPackets] = useState<ScriptPacketApi[]>([]);
  const [packetBusyId, setPacketBusyId] = useState('');
  const [flagReasons, setFlagReasons] = useState<Record<string, string>>({});

  const loadBatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<EvalBatchRow[]>('/evaluation/batches', { emailHint });
      setBatches(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load evaluation batches');
    } finally {
      setLoading(false);
    }
  }, [emailHint]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadBatches();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadBatches]);

  const openBatch = useCallback(
    async (id: string, preserveScriptId?: string) => {
      try {
        const detail = await apiRequest<EvalBatchRow & { scripts: BlindedScript[] }>(`/evaluation/batches/${id}`, { emailHint });
        setActiveBatchId(id);
        setBatchDetail(detail);
        try {
          setPackets(await listScriptPacketsApi(id));
        } catch {
          setPackets([]);
        }
        const target =
          (preserveScriptId ? detail.scripts.find((s) => s.id === preserveScriptId) : undefined) ??
          detail.scripts[0];
        if (target) {
          setSelectedScriptId(target.id);
          setQMarks(Array.isArray(target.questionMarks) ? target.questionMarks : []);
          setScriptRemarks(target.remarks ?? '');
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to open evaluation batch');
      }
    },
    [emailHint, onToast]
  );

  const selectScript = (sc: BlindedScript) => {
    setSelectedScriptId(sc.id);
    setQMarks(Array.isArray(sc.questionMarks) ? sc.questionMarks : []);
    setScriptRemarks(sc.remarks ?? '');
  };

  const totalCalc = qMarks.reduce((s, q) => s + (Number(q.marks) || 0), 0);

  const handleSaveScript = async () => {
    if (!activeBatchId || !selectedScriptId) return;
    for (const q of qMarks) {
      if (q.marks < 0 || q.marks > q.max) {
        onToast(`${q.qNo} marks must be between 0 and ${q.max}.`);
        return;
      }
    }
    try {
      await apiRequest(`/evaluation/batches/${activeBatchId}/scripts/${selectedScriptId}`, {
        method: 'PUT',
        emailHint,
        body: JSON.stringify({ questionMarks: qMarks, remarks: scriptRemarks }),
      });
      onToast('Script marks saved.');
      void openBatch(activeBatchId, selectedScriptId);
      void loadBatches();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save script marks');
    }
  };

  const handlePacketTransition = async (packetId: string, toStatus: string) => {
    setPacketBusyId(packetId);
    try {
      await transitionScriptPacketApi(packetId, {
        toStatus,
        flagReason: toStatus === 'FLAGGED' ? (flagReasons[packetId] ?? '') : undefined,
      });
      onToast(toStatus === 'RECEIVED' ? 'Packet receipt confirmed. Custody recorded.' : 'Packet flagged for the Examination Cell.');
      if (activeBatchId) {
        try {
          setPackets(await listScriptPacketsApi(activeBatchId));
        } catch {
          setPackets([]);
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Packet update failed');
    } finally {
      setPacketBusyId('');
    }
  };

  const handleSubmitBatch = async () => {
    setConfirmSubmit(false);
    if (!activeBatchId) return;
    try {
      await apiRequest(`/evaluation/batches/${activeBatchId}/submit`, { method: 'POST', emailHint });
      onToast('Evaluation batch submitted and fed into Examiner Marks & Results queue.');
      setActiveBatchId(null);
      setBatchDetail(null);
      void loadBatches();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch submission failed');
    }
  };

  if (activeBatchId && batchDetail) {
    const selectedScript = batchDetail.scripts.find((s) => s.id === selectedScriptId);
    const evalDone = batchDetail.scripts.filter((s) => s.status !== 'PENDING' && s.totalMarks !== null).length;
    const isCompleted = batchDetail.status === 'COMPLETED';
    const pct = batchDetail.scripts.length ? Math.round((evalDone / batchDetail.scripts.length) * 100) : 0;

    return (
      <div className="space-y-6">
        <SectionHeader
          title={`Script Evaluation — ${batchDetail.subject.code} (${batchDetail.exam.name})`}
          description={`Blinded evaluation mode (student identity hidden). Role: ${batchDetail.role} · Deadline: ${batchDetail.deadline}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveBatchId(null);
                  setBatchDetail(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> All Batches
              </button>
              {!isCompleted && !batchDetail.conflictFlagged && (
                <button
                  type="button"
                  onClick={() => setConfirmSubmit(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#14233C] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0061F2]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Submit Batch ({evalDone}/{batchDetail.scripts.length})
                </button>
              )}
            </div>
          }
        />

        {batchDetail.conflictFlagged && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Evaluation Blocked (Conflict of Interest)</p>
              <p className="mt-0.5">{batchDetail.conflictReason || 'Own-department or instructor conflict flagged; marks entry disabled.'}</p>
            </div>
          </div>
        )}

        <Card title={`Progress: ${evalDone} / ${batchDetail.scripts.length} Scripts Evaluated (${pct}%)`} topAccent="cyan">
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-[#0061F2] transition-all" style={{ width: `${pct}%` }} />
          </div>
        </Card>

        {packets.length > 0 && (
          <Card title="Script Packets — Custody" topAccent="cyan">
            <div className="space-y-2 text-xs">
              {packets.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                  <span className="font-mono font-bold">{p.packetReference}</span>
                  <span className="text-slate-500">{p.scriptCount} scripts</span>
                  <Badge tone={p.status === 'FLAGGED' ? 'red' : p.status === 'RECEIVED' ? 'green' : p.status === 'RETURNED' ? 'slate' : 'blue'}>{p.status}</Badge>
                  {p.flagReason ? <span className="text-red-600">{p.flagReason}</span> : null}
                  <span className="ml-auto flex items-center gap-1">
                    {p.status === 'DISPATCHED' && (
                      <button
                        type="button"
                        disabled={packetBusyId === p.id}
                        onClick={() => void handlePacketTransition(p.id, 'RECEIVED')}
                        className="rounded-lg bg-[#14233C] px-2.5 py-1 font-semibold text-white hover:bg-[#0061F2] disabled:opacity-40"
                      >
                        Confirm receipt
                      </button>
                    )}
                    {p.status !== 'RETURNED' && p.status !== 'FLAGGED' && (
                      <>
                        <input
                          value={flagReasons[p.id] ?? ''}
                          onChange={(e) => setFlagReasons((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          placeholder="Missing/damaged reason"
                          className="w-40 rounded border border-slate-300 px-2 py-1"
                        />
                        <button
                          type="button"
                          disabled={packetBusyId === p.id || !(flagReasons[p.id] ?? '').trim()}
                          onClick={() => void handlePacketTransition(p.id, 'FLAGGED')}
                          className="rounded-lg border border-red-300 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40"
                        >
                          Report damaged/missing
                        </button>
                      </>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card title="Blinded Scripts (Barcode)" topAccent="blue">
            <div className="space-y-2">
              {batchDetail.scripts.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => selectScript(sc)}
                  className={`w-full flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs transition-colors ${
                    sc.id === selectedScriptId
                      ? 'border-[#0061F2] bg-blue-50/60'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div>
                    <p className="font-mono font-bold text-slate-900">{sc.barcode}</p>
                    <p className="text-[11px] text-slate-500">Identity Hidden · Max {sc.maxMarks}</p>
                  </div>
                  <div className="text-right">
                    <Badge tone={sc.status === 'PENDING' ? 'amber' : 'green'}>
                      {sc.totalMarks !== null ? `${sc.totalMarks}/${sc.maxMarks}` : 'Pending'}
                    </Badge>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          <Card
            title={selectedScript ? `Question-Wise Marks — ${selectedScript.barcode}` : 'Select a Script'}
            topAccent="amber"
            className="lg:col-span-2"
          >
            {!selectedScript ? (
              <EmptyState title="No script selected" description="Choose a barcode script from the left panel." />
            ) : (
              <div className="space-y-4 text-xs">
                <TableWrap>
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Question</th>
                      <th className="px-4 py-2 text-right">Max Marks</th>
                      <th className="px-4 py-2 text-right">Marks Awarded</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {qMarks.map((q, idx) => (
                      <tr key={q.qNo}>
                        <td className="px-4 py-2.5 font-semibold">{q.qNo}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{q.max}</td>
                        <td className="px-4 py-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            max={q.max}
                            disabled={isCompleted || batchDetail.conflictFlagged}
                            value={q.marks}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const val = raw === '' ? 0 : Math.max(0, Math.min(q.max, Number(raw)));
                              setQMarks((prev) => prev.map((item, i) => (i === idx ? { ...item, marks: Number.isNaN(val) ? 0 : val } : item)));
                            }}
                            className="w-24 rounded border border-slate-300 px-2.5 py-1.5 text-right font-mono disabled:bg-slate-100"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>

                <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-4 py-3">
                  <span className="font-semibold text-slate-700">Auto-Calculated Total</span>
                  <span className="text-base font-bold font-mono text-[#14233C]">
                    {totalCalc} / {selectedScript.maxMarks}
                  </span>
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Evaluator Remarks</label>
                  <input
                    type="text"
                    disabled={isCompleted || batchDetail.conflictFlagged}
                    value={scriptRemarks}
                    onChange={(e) => setScriptRemarks(e.target.value)}
                    placeholder="Optional question observation"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100"
                  />
                </div>

                {!isCompleted && !batchDetail.conflictFlagged && (
                  <button
                    type="button"
                    onClick={() => void handleSaveScript()}
                    className="rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2]"
                  >
                    Save Script Marks
                  </button>
                )}
                {isCompleted && (
                  <Badge tone="green">
                    <Lock className="inline h-3 w-3 mr-1" /> Batch Submitted & Locked
                  </Badge>
                )}
              </div>
            )}
          </Card>
        </div>

        <ConfirmDialog
          open={confirmSubmit}
          title="Submit Evaluated Script Batch"
          message="Submitting locks all script marks and sends them to the Examiner Marks & Results flow. Continue?"
          confirmLabel="Submit Batch"
          onConfirm={() => void handleSubmitBatch()}
          onCancel={() => setConfirmSubmit(false)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Examination Script Evaluation"
        description="Blinded answer-script evaluation batches assigned by the Examination Cell. Student identities remain hidden during grading."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          tag="Assigned"
          label="Evaluation Batches"
          value={batches.length}
          subtext="From Examiner Assignments"
          accent="blue"
          icon={<FileCheck className="h-5 w-5" />}
        />
        <StatCard
          tag="Pending"
          label="Pending Scripts"
          value={batches.reduce((s, b) => s + Math.max(0, b.totalScripts - b.evaluatedCount), 0)}
          subtext="Awaiting question-wise marks"
          accent="amber"
          icon={<Clock className="h-5 w-5" />}
        />
        <StatCard
          tag="Overdue"
          label="Overdue / Conflict"
          value={batches.filter((b) => b.status === 'OVERDUE' || b.conflictFlagged).length}
          subtext="Requires attention"
          accent="coral"
          icon={<AlertTriangle className="h-5 w-5" />}
        />
      </div>

      <Card title={`Assigned Script Batches (${batches.length})`} topAccent="blue">
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-500">Loading evaluation batches...</div>
        ) : error ? (
          <div className="rounded-lg bg-rose-50 p-4 text-xs text-rose-700">{error}</div>
        ) : batches.length === 0 ? (
          <EmptyState title="No evaluation batches assigned" description="Assigned script bundles from the Examination portal appear here." />
        ) : (
          <div className="space-y-3">
            {batches.map((b) => {
              const pct = b.totalScripts > 0 ? Math.round((b.evaluatedCount / b.totalScripts) * 100) : 0;
              return (
                <div
                  key={b.id}
                  className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    b.status === 'OVERDUE' ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900">
                        {b.subject.code} — {b.subject.name}
                      </p>
                      <Badge>{b.role}</Badge>
                      <Badge tone={b.conflictFlagged ? 'red' : b.status === 'OVERDUE' ? 'red' : undefined}>
                        {b.conflictFlagged ? 'Conflict Blocked' : b.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-500">
                      {b.exam.name} · Deadline: <span className="font-mono font-semibold">{b.deadline}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <div className="h-2 w-full sm:w-48 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full bg-[#0061F2]" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-[11px] font-mono text-slate-600">
                        {b.evaluatedCount}/{b.totalScripts} scripts ({pct}%)
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openBatch(b.id)}
                    className="shrink-0 rounded-lg bg-[#14233C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0061F2]"
                  >
                    {b.status === 'COMPLETED' ? 'View Submitted' : b.conflictFlagged ? 'Inspect Block' : 'Evaluate Scripts'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
