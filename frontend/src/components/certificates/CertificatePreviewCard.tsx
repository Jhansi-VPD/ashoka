'use client';

import React from 'react';
import { Award, FileCheck2, ShieldCheck, Upload } from 'lucide-react';

export interface CertificatePreviewCardProps {
  certificateNo?: string;
  title: string;
  certificateType?: string;
  issuedDate?: string;
  studentName?: string;
  rollNumber?: string;
  registrationNumber?: string;
  courseName?: string;
  branchName?: string;
  academicYearLabel?: string;
  semesterLabel?: string;
  studentStatus?: string;
  authorizedBy?: string;
  remarks?: string;
  mode?: 'Template' | 'Uploaded';
  uploadedFileName?: string;
  uploadedFileSizeBytes?: number | null;
  compact?: boolean;
}

export function CertificatePreviewCard({
  certificateNo,
  title,
  certificateType = 'Bonafide',
  issuedDate,
  studentName = 'Select a student',
  rollNumber = '-',
  registrationNumber = '-',
  courseName = '-',
  branchName = '-',
  academicYearLabel = '-',
  semesterLabel = '-',
  studentStatus = 'Active',
  authorizedBy = 'Academic Administrator',
  remarks,
  mode = 'Template',
  uploadedFileName,
  uploadedFileSizeBytes,
  compact = false,
}: CertificatePreviewCardProps) {
  const displayCertNo = certificateNo || `ASH-CERT-${new Date().getFullYear()}-XXXX`;
  const displayDate = issuedDate ? issuedDate.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const displayTitle = title.trim() || 'Official Institutional Certificate';

  if (mode === 'Uploaded') {
    const sizeLabel =
      uploadedFileSizeBytes && uploadedFileSizeBytes > 0
        ? uploadedFileSizeBytes >= 1024 * 1024
          ? `${(uploadedFileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
          : `${Math.max(1, Math.round(uploadedFileSizeBytes / 1024))} KB`
        : null;

    return (
      <div className="rounded-xl border-2 border-[#0E326B] bg-white p-1.5 shadow-sm">
        <div className="rounded-lg border border-amber-500/70 bg-gradient-to-b from-slate-50/90 to-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0E326B] text-white">
                <Upload className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#0E326B]">
                  Uploaded Official Certificate Package
                </p>
                <p className="text-[11px] text-slate-500">
                  Signed file linked directly to the student&apos;s digital vault
                </p>
              </div>
            </div>
            <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#0052CC]">
              {certificateType}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Recipient Student
              </p>
              <p className="mt-1 font-semibold text-slate-900">{studentName}</p>
              <p className="font-mono text-[11px] text-slate-600">
                {rollNumber} · {branchName}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Certificate Record Title
              </p>
              <p className="mt-1 font-semibold text-slate-900">{displayTitle}</p>
              <p className="font-mono text-[11px] text-slate-500">
                Ref: {displayCertNo}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileCheck2 className={`h-5 w-5 shrink-0 ${uploadedFileName ? 'text-emerald-600' : 'text-slate-400'}`} />
              <div className="min-w-0">
                <p className={`truncate font-semibold ${uploadedFileName ? 'text-slate-900' : 'text-slate-500'}`}>
                  {uploadedFileName || 'No file selected yet'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {uploadedFileName
                    ? `Ready for secure storage${sizeLabel ? ` · ${sizeLabel}` : ''}`
                    : 'Accepted formats: PDF, PNG, JPG, JPEG (up to 5 MB)'}
                </p>
              </div>
            </div>
            <span className="shrink-0 font-mono text-[11px] text-slate-500">{displayDate}</span>
          </div>
        </div>
      </div>
    );
  }

  const statusClause =
    studentStatus === 'Passed Out'
      ? `(${academicYearLabel} · ${semesterLabel}), has successfully completed all academic requirements of the program.`
      : studentStatus === 'Active'
        ? `(${academicYearLabel} · ${semesterLabel}), is a bona fide student in good academic standing.`
        : `(${academicYearLabel} · ${semesterLabel}), holds institutional record status: ${studentStatus}.`;

  return (
    <div className="rounded-xl border-2 border-[#0E326B] bg-white p-1.5 shadow-sm">
      <div className="relative rounded-lg border border-amber-500/80 bg-white overflow-hidden">
        {/* Top Masthead */}
        <div className="border-b border-amber-500/60 bg-gradient-to-r from-[#F3F7FC] via-[#EDF4FC] to-[#F3F7FC] px-4 py-3 text-center">
          <p className="text-xs sm:text-sm font-bold tracking-wider uppercase text-[#0E326B]">
            Ashoka Institute of Technology &amp; Management
          </p>
          <p className="text-[10px] font-semibold tracking-widest uppercase text-slate-600 mt-0.5">
            Office of the Registrar &amp; Controller of Examinations
          </p>
        </div>

        <div className={compact ? 'p-4 space-y-3' : 'p-5 sm:p-6 space-y-4'}>
          {/* Meta strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-mono font-semibold text-[#0E326B]">
              Certificate No: {displayCertNo}
            </span>
            <span className="font-medium text-slate-600">
              Issued Date: <strong className="text-slate-800">{displayDate}</strong>
            </span>
          </div>

          {/* Type Pill & Title */}
          <div className="text-center space-y-1.5 pt-1">
            <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50/90 px-3 py-0.5 text-[10px] font-bold uppercase tracking-widest text-[#0E326B]">
              <Award className="h-3 w-3 text-amber-600" />
              {certificateType} Certificate
            </span>
            <h3 className={`${compact ? 'text-base' : 'text-lg sm:text-xl'} font-bold uppercase tracking-wide text-slate-900`}>
              {displayTitle}
            </h3>
            <div className="mx-auto h-0.5 w-32 bg-amber-500/80 rounded-full" />
          </div>

          {/* Citation body */}
          <div className="mx-auto max-w-2xl text-center space-y-1.5 text-xs text-slate-700 leading-relaxed">
            <p className="text-slate-500">This is to certify that</p>
            <p className="text-base font-bold text-[#0E326B]">{studentName}</p>
            <p>
              bearing Roll Number <span className="font-mono font-semibold text-slate-900">{rollNumber}</span>, enrolled in{' '}
              <strong className="text-slate-900">{courseName} — {branchName}</strong> {statusClause}
            </p>
            {remarks?.trim() && (
              <p className="pt-1 text-[11px] italic text-slate-600">
                Note / Purpose: {remarks.trim()}
              </p>
            )}
          </div>

          {/* Structured Student Metadata Box */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-[11px]">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Roll Number</p>
              <p className="font-mono font-semibold text-slate-800 truncate">{rollNumber}</p>
            </div>
            <div>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Registration No</p>
              <p className="font-mono font-semibold text-slate-800 truncate">{registrationNumber}</p>
            </div>
            <div>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Course / Branch</p>
              <p className="font-semibold text-slate-800 truncate">{courseName} · {branchName}</p>
            </div>
            <div>
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Year / Semester</p>
              <p className="font-semibold text-slate-800 truncate">{academicYearLabel} · {semesterLabel}</p>
            </div>
          </div>

          {/* Signatories & Seal */}
          <div className="grid grid-cols-3 items-end gap-3 pt-3">
            <div className="text-left">
              <div className="h-px w-full max-w-[160px] bg-slate-400 mb-1" />
              <p className="text-[11px] font-semibold text-slate-800 truncate">{authorizedBy}</p>
              <p className="text-[10px] text-slate-500">Authorized Signatory</p>
            </div>

            <div className="flex justify-center">
              <div className="flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-[#0E326B] ring-1 ring-inset ring-amber-500/80 bg-blue-50/40 text-center">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0E326B]" />
                <span className="text-[7px] font-bold tracking-wider uppercase text-[#0E326B] leading-tight">
                  Verified
                </span>
                <span className="text-[6px] font-semibold uppercase text-amber-700 leading-tight">
                  Official
                </span>
              </div>
            </div>

            <div className="text-right">
              <div className="ml-auto h-px w-full max-w-[160px] bg-slate-400 mb-1" />
              <p className="text-[11px] font-semibold text-slate-800">Controller of Examinations</p>
              <p className="text-[10px] text-slate-500">Registrar &amp; Examination Cell</p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-1.5 text-center text-[10px] text-slate-500">
          System-Verified Institutional Certificate · Ref: <span className="font-mono">{displayCertNo}</span>
        </div>
      </div>
    </div>
  );
}
