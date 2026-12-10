'use client';

import React from 'react';
import { Printer } from 'lucide-react';
import { computeGradePoint, computeWeightedSgpa, formatCurrency } from '@/lib/cmsUtils';
import { CmsState, Examination, HallTicket, Receipt, Student } from '@/types/cms';

export function HallTicketView({
  state,
  student,
  exam,
  ticket,
}: {
  state: CmsState;
  student: Student;
  exam: Examination;
  ticket: HallTicket;
}) {
  const course = state.courses.find((c) => c.id === student.courseId)?.name ?? '';
  const branch = state.branches.find((b) => b.id === student.branchId)?.name ?? '';
  const sem = state.semesters.find((s) => s.id === exam.semesterId)?.label ?? '';
  const reg = state.examRegistrations.find((r) => r.examId === exam.id && r.studentId === student.id);
  const subIds = reg?.subjectIds ?? exam.subjectIds;

  return (
    <div className="space-y-4">
      <div className="flex justify-end no-print">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
        >
          <Printer className="h-3.5 w-3.5" /> Print Hall Ticket
        </button>
      </div>
      <div className="rounded-xl border-2 border-slate-800 p-4 sm:p-5 space-y-4 bg-white">
        <div className="border-b border-slate-300 pb-3 text-center">
          <p className="text-base font-bold uppercase tracking-wide text-slate-900">
            {state.settings.institutionName}
          </p>
          <p className="text-xs font-semibold text-[#0052CC] mt-0.5">
            EXAMINATION HALL TICKET — {exam.type.toUpperCase()}
          </p>
          <p className="text-xs text-slate-600 mt-0.5">{exam.name}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 text-xs">
          <div><span className="text-slate-500">Hall Ticket No:</span> <strong className="font-mono">{ticket.ticketNumber}</strong> <span className="text-[10px] text-slate-500">(v{ticket.version ?? 1})</span></div>
          <div><span className="text-slate-500">Roll Number:</span> <strong className="font-mono">{student.rollNumber}</strong></div>
          <div><span className="text-slate-500">Student Name:</span> <strong>{student.name}</strong></div>
          <div><span className="text-slate-500">Reg. Number:</span> <strong className="font-mono">{student.registrationNumber}</strong></div>
          <div><span className="text-slate-500">Program / Branch:</span> <strong>{course} — {branch}</strong></div>
          <div><span className="text-slate-500">Semester:</span> <strong>{sem}</strong></div>
        </div>
        {ticket.status === 'Revoked' && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 font-semibold">
            REVOKED HALL TICKET — Reason: {ticket.revokeReason ?? 'Administrative hold / eligibility change'}
          </div>
        )}

        <div className="overflow-x-auto border border-slate-300 rounded-lg">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-100">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Subject</th>
                <th className="px-3 py-2 text-left font-semibold">Date</th>
                <th className="px-3 py-2 text-left font-semibold">Shift</th>
                <th className="px-3 py-2 text-left font-semibold">Room & Seat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {subIds.map((sid) => {
                const sub = state.subjects.find((s) => s.id === sid);
                const slot = state.timetableSlots.find((t) => t.examId === exam.id && t.subjectId === sid && t.approved);
                const seat = slot
                  ? state.seatingAllocations.find((a) => a.examId === exam.id && a.slotId === slot.id && a.studentId === student.id && a.approved)
                  : undefined;
                const room = seat ? state.examRooms.find((r) => r.id === seat.roomId) : undefined;
                return (
                  <tr key={sid}>
                    <td className="px-3 py-2 font-medium">{sub ? `${sub.code} — ${sub.name}` : sid}</td>
                    <td className="px-3 py-2">{slot?.date ?? 'TBA'}</td>
                    <td className="px-3 py-2">{slot?.shift ?? 'TBA'}</td>
                    <td className="px-3 py-2 font-mono">{room && seat ? `${room.roomNumber} (${room.building}) / ${seat.seatNumber}` : 'TBA'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-4 text-xs text-slate-500 border-t border-slate-200">
          <span>Issued: {ticket.generatedAt}</span>
          <span>Controller of Examinations (Verified Digital Copy)</span>
        </div>
      </div>
    </div>
  );
}

export function MarksMemoView({
  state,
  student,
  exam,
}: {
  state: CmsState;
  student: Student;
  exam: Examination;
}) {
  const marks = state.marksRecords.filter(
    (m) => m.examId === exam.id && m.studentId === student.id && m.status === 'Published'
  );
  const totalObtained = marks.reduce((acc, m) => acc + m.marksObtained, 0);
  const totalMax = marks.reduce((acc, m) => acc + m.maxMarks, 0);
  const sgpaSummary = computeWeightedSgpa(
    marks.map((m) => {
      const sub = state.subjects.find((s) => s.id === m.subjectId);
      const rc = m.resultCase ?? 'Present';
      const passed = rc === 'Exempted' || (rc === 'Present' && m.grade !== 'F');
      return {
        credits: sub?.credits ?? 3,
        grade: m.grade,
        gradePoints: computeGradePoint(m.grade),
        passed,
      };
    })
  );
  const allPassed = sgpaSummary.overallPass;
  const memoVersion = Math.max(1, ...marks.map((m) => m.memoVersion ?? 1));
  const course = state.courses.find((c) => c.id === student.courseId)?.name ?? '';
  const branch = state.branches.find((b) => b.id === student.branchId)?.name ?? '';
  const sem = state.semesters.find((s) => s.id === exam.semesterId)?.label ?? '';

  return (
    <div className="space-y-4">
      <div className="flex justify-end no-print">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
        >
          <Printer className="h-3.5 w-3.5" /> Print Marks Memo
        </button>
      </div>
      <div className="rounded-xl border-2 border-slate-800 p-4 sm:p-5 space-y-4 bg-white">
        <div className="border-b border-slate-300 pb-3 text-center">
          <p className="text-base font-bold uppercase tracking-wide text-slate-900">
            {state.settings.institutionName}
          </p>
          <p className="text-xs font-semibold text-[#0052CC] mt-0.5">OFFICIAL STATEMENT OF MARKS</p>
          <p className="text-xs text-slate-600 mt-0.5">{exam.name}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 text-xs">
          <div><span className="text-slate-500">Student Name:</span> <strong>{student.name}</strong></div>
          <div><span className="text-slate-500">Roll Number:</span> <strong className="font-mono">{student.rollNumber}</strong></div>
          <div><span className="text-slate-500">Program / Branch:</span> <strong>{course} — {branch}</strong></div>
          <div><span className="text-slate-500">Semester:</span> <strong>{sem}</strong></div>
          <div><span className="text-slate-500">SGPA:</span> <strong className="text-[#0052CC]">{sgpaSummary.sgpa.toFixed(2)}</strong></div>
          <div><span className="text-slate-500">Credits Earned:</span> <strong>{sgpaSummary.earnedCredits} / {sgpaSummary.totalCredits}</strong></div>
        </div>

        <div className="overflow-x-auto border border-slate-300 rounded-lg">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-100">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Subject</th>
                <th className="px-3 py-2 text-right font-semibold">Max</th>
                <th className="px-3 py-2 text-right font-semibold">Obtained</th>
                <th className="px-3 py-2 text-center font-semibold">Cr</th>
                <th className="px-3 py-2 text-center font-semibold">Grade</th>
                <th className="px-3 py-2 text-center font-semibold">GP</th>
                <th className="px-3 py-2 text-center font-semibold">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {marks.map((m) => {
                const sub = state.subjects.find((s) => s.id === m.subjectId);
                const rc = m.resultCase ?? 'Present';
                const passed = rc === 'Exempted' || (rc === 'Present' && m.grade !== 'F');
                const credits = sub?.credits ?? 3;
                const gp = computeGradePoint(m.grade);
                const resultLabel =
                  rc === 'Absent'
                    ? 'ABSENT'
                    : rc === 'Withheld'
                    ? 'WITHHELD'
                    : rc === 'Exempted'
                    ? 'EXEMPTED'
                    : passed
                    ? 'PASS'
                    : 'FAIL';
                return (
                  <tr key={m.id}>
                    <td className="px-3 py-2 font-medium">
                      {sub ? `${sub.code} — ${sub.name}` : m.subjectId}
                      {m.correctionReason && <span className="ml-1.5 text-[10px] text-amber-700 font-semibold">(Revised)</span>}
                    </td>
                    <td className="px-3 py-2 text-right">{m.maxMarks}</td>
                    <td className="px-3 py-2 text-right font-semibold">{rc === 'Present' ? m.marksObtained : '-'}</td>
                    <td className="px-3 py-2 text-center">{credits}</td>
                    <td className="px-3 py-2 text-center font-semibold">{m.grade}</td>
                    <td className="px-3 py-2 text-center">{gp}</td>
                    <td className={`px-3 py-2 text-center font-semibold ${passed ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {resultLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-slate-50 font-semibold">
              <tr>
                <td className="px-3 py-2">Total / Overall Result</td>
                <td className="px-3 py-2 text-right">{totalMax}</td>
                <td className="px-3 py-2 text-right">{totalObtained}</td>
                <td className="px-3 py-2 text-center">{sgpaSummary.earnedCredits}/{sgpaSummary.totalCredits}</td>
                <td className="px-3 py-2 text-center">{totalMax > 0 ? `${Math.round((totalObtained / totalMax) * 100)}%` : '-'}</td>
                <td className="px-3 py-2 text-center text-[#0052CC]">SGPA {sgpaSummary.sgpa.toFixed(2)}</td>
                <td className={`px-3 py-2 text-center ${allPassed ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {allPassed ? 'PASSED' : `BACKLOG (${sgpaSummary.backlogCount})`}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-xs text-slate-500 border-t border-slate-200">
          <span>Published Date: {exam.examEnd} · Memo v{memoVersion}</span>
          <span>Examination Branch — Official Digital Memo</span>
        </div>
      </div>
    </div>
  );
}

export function ReceiptView({
  state,
  student,
  receipt,
}: {
  state: CmsState;
  student: Student;
  receipt: Receipt;
}) {
  const tx = state.transactions.find((t) => t.id === receipt.transactionId);
  const course = state.courses.find((c) => c.id === student.courseId)?.name ?? '';
  const branch = state.branches.find((b) => b.id === student.branchId)?.name ?? '';

  return (
    <div className="space-y-4">
      <div className="flex justify-end no-print">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#0061F2] px-4 py-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
        >
          <Printer className="h-3.5 w-3.5" /> Print Receipt
        </button>
      </div>
      <div className="rounded-xl border-2 border-slate-800 p-4 sm:p-5 space-y-4 bg-white">
        <div className="border-b border-slate-300 pb-3 text-center">
          <p className="text-base font-bold uppercase tracking-wide text-slate-900">
            {state.settings.institutionName}
          </p>
          <p className="text-xs font-semibold text-emerald-700 mt-0.5">OFFICIAL FEE PAYMENT RECEIPT</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 text-xs">
          <div><span className="text-slate-500">Receipt No:</span> <strong className="font-mono">{receipt.receiptNumber}</strong></div>
          <div><span className="text-slate-500">Issued Date:</span> <strong>{receipt.issuedAt}</strong></div>
          <div><span className="text-slate-500">Student Name:</span> <strong>{student.name}</strong></div>
          <div><span className="text-slate-500">Roll Number:</span> <strong className="font-mono">{student.rollNumber}</strong></div>
          <div><span className="text-slate-500">Course / Branch:</span> <strong>{course} — {branch}</strong></div>
          <div><span className="text-slate-500">Gateway Ref:</span> <strong className="font-mono">{tx?.gatewayTxId ?? 'VERIFIED'}</strong></div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="min-w-0">
            <p className="font-semibold text-slate-900">{receipt.feeName}</p>
            <p className="text-xs text-slate-500">Category: {receipt.category}</p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-lg font-bold text-emerald-700">{formatCurrency(receipt.amount)}</p>
            <p className="text-[11px] font-medium text-emerald-600 uppercase">Paid & Verified</p>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 text-center pt-2 border-t border-slate-200">
          System-generated verified receipt from Accounts Department.
        </p>
      </div>
    </div>
  );
}
