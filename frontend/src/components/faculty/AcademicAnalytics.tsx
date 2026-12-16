'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, ShieldAlert, TrendingUp, Users } from 'lucide-react';
import { Badge, Card, EmptyState, SectionHeader, StatCard, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest, getMyFacultyAllocationsApi } from '@/lib/apiClient';
import { downloadCsv } from '@/lib/cmsUtils';

interface AnalyticsData {
  filters: { minAttendancePct: number };
  distribution: Array<{ label: string; count: number }>;
  passFail: { passCount: number; failCount: number; passRatePct: number };
  subjectComparison: Array<{ subjectCode: string; subjectName: string; avgMarksPct: number; avgAttendancePct: number }>;
  attendanceTrend: Array<{ date: string; subjectCode: string; presentPct: number }>;
  assessmentTrend: Array<{ title: string; date: string; subjectCode: string; averagePct: number }>;
  correlation: Array<{ rollNumber: string; name: string; attendancePct: number; marksPct: number }>;
  atRiskStudents: Array<{ studentId: string; rollNumber: string; name: string; attendancePct: number; avgMarksPct: number }>;
  toppers: Array<{ studentId: string; rollNumber: string; name: string; attendancePct: number; avgMarksPct: number }>;
  ineligibleStudents: Array<{ studentId: string; rollNumber: string; name: string; attendancePct: number; reason: string }>;
}

function downloadSvgElement(svgId: string, filename: string) {
  const el = document.getElementById(svgId);
  if (!el) return;
  const serialized = new XMLSerializer().serializeToString(el);
  const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function AcademicAnalytics() {
  const { currentUser } = useCms();
  const emailHint = currentUser?.email;

  const [semFilter, setSemFilter] = useState('ALL');
  const [subFilter, setSubFilter] = useState('ALL');
  const [batchFilter, setBatchFilter] = useState('ALL');
  const [assessFilter, setAssessFilter] = useState('ALL');

  const [data, setData] = useState<AnalyticsData | null>(null);
  const [assessmentsList, setAssessmentsList] = useState<Array<{ id: string; title: string; subjectId?: string; batchId?: string }>>([]);
  const [allocations, setAllocations] = useState<Awaited<ReturnType<typeof getMyFacultyAllocationsApi>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (semFilter !== 'ALL') qs.set('semesterId', semFilter);
      if (subFilter !== 'ALL') qs.set('subjectId', subFilter);
      if (batchFilter !== 'ALL') qs.set('batchId', batchFilter);
      if (assessFilter !== 'ALL') qs.set('assessmentId', assessFilter);
      const [res, asgns, allocs] = await Promise.all([
        apiRequest<AnalyticsData>(`/faculty/analytics?${qs.toString()}`, { emailHint }),
        apiRequest<Array<{ id: string; title: string; subjectId?: string; batchId?: string }>>('/assessments', { emailHint }),
        getMyFacultyAllocationsApi().catch(() => []),
      ]);
      setData(res);
      setAssessmentsList(asgns);
      setAllocations(allocs);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : 'Failed to load academic analytics');
    } finally {
      setLoading(false);
    }
  }, [semFilter, subFilter, batchFilter, assessFilter, emailHint]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadAnalytics();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadAnalytics]);

  const filterSemesters = useMemo(() => {
    const map = new Map<string, string>();
    allocations.forEach((a) => map.set(a.semester.id, a.semester.label));
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [allocations]);

  const filterSubjects = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    allocations.forEach((a) => map.set(a.subject.id, a.subject));
    return Array.from(map.values());
  }, [allocations]);

  const filterBatches = useMemo(() => {
    const scoped = subFilter === 'ALL' ? allocations : allocations.filter((a) => a.subject.id === subFilter);
    const map = new Map<string, { id: string; name: string }>();
    scoped.forEach((a) => map.set(a.batch.id, a.batch));
    return Array.from(map.values());
  }, [allocations, subFilter]);

  const filteredAssessmentsList = useMemo(
    () =>
      assessmentsList.filter(
        (a) =>
          (subFilter === 'ALL' || a.subjectId === subFilter) &&
          (batchFilter === 'ALL' || a.batchId === batchFilter),
      ),
    [assessmentsList, subFilter, batchFilter],
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Academic Analytics"
        description="Class performance distribution, pass/fail ratios, attendance correlation, at-risk learners, toppers, and read-only eligibility insights."
      />

      {/* Filters */}
      <Card title="Analytics Filters" topAccent="blue">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <Select aria-label="Filter by semester" value={semFilter} onChange={(e) => setSemFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="ALL">All Semesters</option>
            {filterSemesters.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
          <Select
            aria-label="Filter by subject"
            value={subFilter}
            onChange={(e) => {
              setSubFilter(e.target.value);
              setBatchFilter('ALL');
              setAssessFilter('ALL');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            <option value="ALL">All My Subjects</option>
            {filterSubjects.map((s) => (
              <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
            ))}
          </Select>
          <Select
            aria-label="Filter by batch"
            value={batchFilter}
            onChange={(e) => {
              setBatchFilter(e.target.value);
              setAssessFilter('ALL');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            <option value="ALL">All Batches</option>
            {filterBatches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
          <Select aria-label="Filter by assessment" value={assessFilter} onChange={(e) => setAssessFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
            <option value="ALL">All Assessments</option>
            {filteredAssessmentsList.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </Select>
        </div>
      </Card>

      {loading ? (
        <div className="rounded-xl bg-white p-6 text-xs text-slate-500 border border-slate-200">Loading academic analytics...</div>
      ) : error || !data ? (
        <div className="rounded-xl bg-rose-50 p-4 text-xs text-rose-700 border border-rose-200 flex items-center justify-between gap-3">
          <span>{error ?? 'Analytics data unavailable.'}</span>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="rounded-lg border border-rose-300 bg-white px-3 py-1 font-semibold text-rose-700 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* Insight KPIs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <StatCard tag="Outcome" label="Overall Pass Ratio" value={`${data.passFail.passRatePct}%`} subtext={`${data.passFail.passCount} pass · ${data.passFail.failCount} fail`} accent="green" icon={<Award className="h-5 w-5" />} />
            <StatCard tag="At-Risk" label="At-Risk Students" value={data.atRiskStudents.length} subtext={`Attendance < ${data.filters.minAttendancePct}% or Marks < 45%`} accent="coral" icon={<ShieldAlert className="h-5 w-5" />} />
            <StatCard tag="Eligibility" label="Attendance Ineligible" value={data.ineligibleStudents.length} subtext="Read-only exam eligibility check" accent="amber" icon={<Users className="h-5 w-5" />} />
            <StatCard tag="Topper" label="Top Class Score" value={`${data.toppers[0]?.avgMarksPct ?? 0}%`} subtext={data.toppers[0]?.name ?? 'No marks yet'} accent="blue" icon={<TrendingUp className="h-5 w-5" />} />
          </div>

          {/* Charts Grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* 1. Performance Distribution */}
            <Card
              title="Class Performance Distribution"
              topAccent="blue"
              action={
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => downloadSvgElement('chart-dist', 'performance-distribution.svg')} className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">SVG</button>
                  <button type="button" onClick={() => downloadCsv('performance-distribution.csv', ['Bucket', 'Students'], data.distribution.map((d) => [d.label, d.count]))} className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">CSV</button>
                </div>
              }
            >
              <svg id="chart-dist" viewBox="0 0 400 180" className="w-full h-44">
                {data.distribution.map((d, idx) => {
                  const maxC = Math.max(1, ...data.distribution.map((x) => x.count));
                  const barH = Math.round((d.count / maxC) * 110);
                  const x = 25 + idx * 74;
                  const y = 140 - barH;
                  return (
                    <g key={d.label}>
                      <rect x={x} y={y} width={44} height={barH} rx={4} fill="#0061F2" />
                      <text x={x + 22} y={y - 6} textAnchor="middle" fontSize="11" fontWeight="bold" fill="#14233C">{d.count}</text>
                      <text x={x + 22} y={162} textAnchor="middle" fontSize="10" fill="#64748b">{d.label}</text>
                    </g>
                  );
                })}
              </svg>
            </Card>

            {/* 2. Pass / Fail Ratio */}
            <Card
              title="Pass / Fail Ratio"
              topAccent="green"
              action={
                <button type="button" onClick={() => downloadCsv('pass-fail.csv', ['Status', 'Count'], [['Pass', data.passFail.passCount], ['Fail', data.passFail.failCount]])} className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">CSV</button>
              }
            >
              <div className="flex flex-wrap items-center justify-around gap-4 py-4">
                <svg id="chart-passfail" viewBox="0 0 140 140" className="h-36 w-36">
                  <circle cx="70" cy="70" r="52" fill="none" stroke="#F64E60" strokeWidth="18" />
                  <circle
                    cx="70"
                    cy="70"
                    r="52"
                    fill="none"
                    stroke="#1BC5BD"
                    strokeWidth="18"
                    strokeDasharray={`${(data.passFail.passRatePct / 100) * 326.7} 326.7`}
                    transform="rotate(-90 70 70)"
                  />
                  <text x="70" y="75" textAnchor="middle" fontSize="16" fontWeight="bold" fill="#14233C">
                    {data.passFail.passRatePct}%
                  </text>
                </svg>
                <div className="space-y-2 text-xs">
                  <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-[#1BC5BD]" /> Passed: <strong>{data.passFail.passCount}</strong></p>
                  <p className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-[#F64E60]" /> Failed: <strong>{data.passFail.failCount}</strong></p>
                </div>
              </div>
            </Card>

            {/* 3. Subject-Wise Comparison */}
            <Card
              title="Subject-Wise Comparison (Marks % vs Attendance %)"
              topAccent="cyan"
              action={
                <button type="button" onClick={() => downloadCsv('subject-comparison.csv', ['Code', 'Name', 'AvgMarksPct', 'AvgAttendancePct'], data.subjectComparison.map((s) => [s.subjectCode, s.subjectName, s.avgMarksPct, s.avgAttendancePct]))} className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">CSV</button>
              }
            >
              <div className="space-y-3 text-xs">
                {data.subjectComparison.map((s) => (
                  <div key={s.subjectCode} className="space-y-1">
                    <div className="flex flex-wrap justify-between gap-1 font-semibold">
                      <span>{s.subjectCode} — {s.subjectName}</span>
                      <span className="font-mono">Marks {s.avgMarksPct}% · Att {s.avgAttendancePct}%</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-[#0061F2]" style={{ width: `${s.avgMarksPct}%` }} /></div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-[#0BB7AF]" style={{ width: `${s.avgAttendancePct}%` }} /></div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* 4. Attendance vs Marks Correlation */}
            <Card
              title="Attendance vs. Marks Correlation"
              topAccent="amber"
              action={
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => downloadSvgElement('chart-corr', 'attendance-marks-correlation.svg')} className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">SVG</button>
                  <button type="button" onClick={() => downloadCsv('correlation.csv', ['RollNo', 'Name', 'AttendancePct', 'MarksPct'], data.correlation.map((c) => [c.rollNumber, c.name, c.attendancePct, c.marksPct]))} className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">CSV</button>
                </div>
              }
            >
              <svg id="chart-corr" viewBox="0 0 380 170" className="w-full h-44 bg-slate-50/50 rounded-lg border border-slate-100">
                <line x1="40" y1="140" x2="360" y2="140" stroke="#cbd5e1" />
                <line x1="40" y1="15" x2="40" y2="140" stroke="#cbd5e1" />
                {data.correlation.map((pt) => {
                  const x = 40 + (pt.attendancePct / 100) * 300;
                  const y = 140 - (pt.marksPct / 100) * 115;
                  return (
                    <g key={pt.rollNumber}>
                      <circle cx={x} cy={y} r={5} fill="#0061F2" />
                      <text x={x} y={y - 8} textAnchor="middle" fontSize="9" fill="#334155">{pt.rollNumber}</text>
                    </g>
                  );
                })}
                <text x="200" y="160" textAnchor="middle" fontSize="10" fill="#64748b">Attendance %</text>
              </svg>
            </Card>

            {/* 5. Attendance Trend */}
            <Card
              title="Attendance Session Trend"
              topAccent="blue"
              action={
                <button type="button" onClick={() => downloadCsv('attendance-trend.csv', ['Date', 'Subject', 'PresentPct'], data.attendanceTrend.map((t) => [t.date, t.subjectCode, t.presentPct]))} className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">CSV</button>
              }
            >
              {data.attendanceTrend.length === 0 ? (
                <EmptyState title="No session trend data" description="Recorded sessions appear here." />
              ) : (
                <div className="space-y-2 text-xs">
                  {data.attendanceTrend.map((t, i) => (
                    <div key={`${t.date}-${i}`} className="flex items-center gap-3">
                      <span className="w-24 font-mono text-slate-600">{t.date}</span>
                      <span className="w-16 font-semibold">{t.subjectCode}</span>
                      <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full bg-[#1BC5BD]" style={{ width: `${t.presentPct}%` }} />
                      </div>
                      <span className="w-12 text-right font-mono font-bold">{t.presentPct}%</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* 6. Assessment-Wise Average Trend */}
            <Card
              title="Assessment-Wise Average Trend"
              topAccent="green"
              action={
                <button type="button" onClick={() => downloadCsv('assessment-trend.csv', ['Title', 'Date', 'Subject', 'AveragePct'], data.assessmentTrend.map((t) => [t.title, t.date, t.subjectCode, t.averagePct]))} className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold">CSV</button>
              }
            >
              {data.assessmentTrend.length === 0 ? (
                <EmptyState title="No assessment averages yet" description="Enter assessment marks to plot average trends." />
              ) : (
                <div className="space-y-2 text-xs">
                  {data.assessmentTrend.map((t, i) => (
                    <div key={`${t.title}-${i}`} className="flex items-center gap-3">
                      <span className="w-40 truncate font-medium">{t.title}</span>
                      <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full bg-[#FFA800]" style={{ width: `${t.averagePct}%` }} />
                      </div>
                      <span className="w-12 text-right font-mono font-bold">{t.averagePct}%</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Insight Tables: At-Risk, Toppers, Read-Only Eligibility */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card title="At-Risk Students" topAccent="coral">
              {data.atRiskStudents.length === 0 ? (
                <EmptyState title="No at-risk students" description="All students are above attendance and marks thresholds." />
              ) : (
                <div className="space-y-2 text-xs">
                  {data.atRiskStudents.map((s) => (
                    <div key={s.studentId} className="rounded-lg border border-rose-200 bg-rose-50/50 p-2.5 flex flex-wrap justify-between gap-2 items-center">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{s.rollNumber} — {s.name}</p>
                        <p className="text-[11px] text-rose-700 font-mono">Att {s.attendancePct}% · Marks {s.avgMarksPct}%</p>
                      </div>
                      <Badge tone="red">At Risk</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Top Performers" topAccent="green">
              {data.toppers.length === 0 ? (
                <EmptyState title="No performance records yet" description="Top performers appear once assessment or exam marks are entered." />
              ) : (
                <div className="space-y-2 text-xs">
                  {data.toppers.map((s, idx) => (
                    <div key={s.studentId} className="rounded-lg border border-slate-200 p-2.5 flex flex-wrap justify-between gap-2 items-center">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">#{idx + 1} {s.rollNumber} — {s.name}</p>
                        <p className="text-[11px] text-slate-500 font-mono">Att {s.attendancePct}%</p>
                      </div>
                      <Badge tone="green">{s.avgMarksPct}%</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Attendance Eligibility (Read-Only)" topAccent="amber">
              {data.ineligibleStudents.length === 0 ? (
                <EmptyState title="All students eligible" description="No attendance shortage blocks detected." />
              ) : (
                <div className="space-y-2 text-xs">
                  {data.ineligibleStudents.map((s) => (
                    <div key={s.studentId} className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5">
                      <p className="font-semibold text-slate-900">{s.rollNumber} — {s.name}</p>
                      <p className="text-[11px] text-amber-800 mt-0.5">{s.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
