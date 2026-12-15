'use client';

import React from 'react';
import { FileCheck2, ShieldCheck, Upload } from 'lucide-react';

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
  institutionName?: string;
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
  institutionName = 'Ashoka Institute of Technology & Management',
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

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs">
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

  const purposeText = remarks?.trim() || 'Scholarship Application';

  return (
    <div className="rounded-lg border-[4px] border-[#5B2324] bg-[#FFFEFA] p-1.5 shadow-lg">
      <div className="relative rounded border-2 border-[#C59B27] bg-[#FFFEFA] overflow-hidden">
        {/* Ornamental Corner Accents */}
        <span className="pointer-events-none absolute top-2 left-2 h-4 w-4 border-t-2 border-l-2 border-[#5B2324]/70" />
        <span className="pointer-events-none absolute top-2 right-2 h-4 w-4 border-t-2 border-r-2 border-[#5B2324]/70" />
        <span className="pointer-events-none absolute bottom-2 left-2 h-4 w-4 border-b-2 border-l-2 border-[#5B2324]/70" />
        <span className="pointer-events-none absolute bottom-2 right-2 h-4 w-4 border-b-2 border-r-2 border-[#5B2324]/70" />

        {/* Subtle Centered Watermark */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.045] select-none">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ashoka-logo.png" alt="" className="w-72 max-w-[70%] object-contain grayscale" />
        </div>

        {/* Top Institutional Masthead */}
        <div className="relative border-b-2 border-[#C59B27]/70 bg-gradient-to-b from-[#FAF4ED] via-[#FFFDF9] to-[#FAF4ED] px-6 py-4 text-center">
          <div className="flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/ashoka-logo.png"
              alt={institutionName}
              className={compact ? 'h-12 w-auto object-contain' : 'h-16 w-auto object-contain'}
            />
          </div>
          <p className="mt-2 text-[10px] font-bold tracking-[0.14em] sm:tracking-[0.26em] uppercase text-[#5B2324]">
            Office of the Principal &amp; Registrar · Autonomous Institution
          </p>
        </div>

        <div className={`relative ${compact ? 'p-4 sm:p-5 space-y-4' : 'p-4 sm:p-9 space-y-5 sm:space-y-6'}`}>
          {/* Meta strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#5B2324]/15 pb-2.5 text-[11px]">
            <span className="font-mono font-semibold text-[#5B2324]">
              Certificate No: <span className="text-slate-900">{displayCertNo}</span>
            </span>
            <span className="font-medium text-slate-600">
              Date of Issue: <strong className="text-slate-900">{displayDate}</strong>
            </span>
          </div>

          {/* Title Block */}
          <div className="text-center space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] sm:tracking-[0.24em] text-[#9A7414]">
              {certificateType} Certificate
            </p>
            <h3 className={`${compact ? 'text-base sm:text-lg' : 'text-lg sm:text-2xl'} font-serif font-bold uppercase tracking-[0.05em] sm:tracking-[0.08em] text-[#5B2324]`}>
              {displayTitle}
            </h3>
            <div className="mx-auto flex items-center justify-center gap-2 pt-0.5">
              <span className="h-[1.5px] w-16 bg-gradient-to-r from-transparent to-[#C59B27]" />
              <span className="h-2 w-2 rotate-45 border border-[#C59B27] bg-[#5B2324]" />
              <span className="h-[1.5px] w-16 bg-gradient-to-l from-transparent to-[#C59B27]" />
            </div>
          </div>

          {/* Formal Citation Body */}
          <div className="mx-auto max-w-2xl text-center space-y-3 text-[13px] text-slate-800 leading-7">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
              To Whomsoever It May Concern
            </p>
            {certificateType === 'Course Completion' ? (
              <>
                <p>
                  This is to certify that{' '}
                  <span className="inline-block border-b border-[#C59B27] px-1.5 font-serif text-base sm:text-lg font-bold text-[#5B2324]">
                    Mr./Ms. {studentName}
                  </span>
                  , bearing Roll Number <span className="font-mono font-bold text-slate-900">{rollNumber}</span> and Admission Number{' '}
                  <span className="font-mono font-bold text-slate-900">{registrationNumber}</span>, has successfully completed the prescribed
                  academic curriculum for <strong className="text-slate-900">{courseName} – {branchName}</strong> ({semesterLabel}) during
                  the academic year <strong className="text-slate-900">{academicYearLabel}</strong>.
                </p>
                <p>
                  He/She has fulfilled all institutional and academic requirements of the program.
                </p>
              </>
            ) : certificateType === 'Study & Conduct' ? (
              <>
                <p>
                  This is to certify that{' '}
                  <span className="inline-block border-b border-[#C59B27] px-1.5 font-serif text-base sm:text-lg font-bold text-[#5B2324]">
                    Mr./Ms. {studentName}
                  </span>
                  , bearing Roll Number <span className="font-mono font-bold text-slate-900">{rollNumber}</span> and Admission Number{' '}
                  <span className="font-mono font-bold text-slate-900">{registrationNumber}</span>, is a student of{' '}
                  <strong className="text-slate-900">{courseName} – {branchName}</strong>,{' '}
                  <strong className="text-slate-900">{semesterLabel}</strong>, during the academic year{' '}
                  <strong className="text-slate-900">{academicYearLabel}</strong>.
                </p>
                <p>
                  During his/her period of study at our institution, his/her character and conduct have been found to be{' '}
                  <strong className="text-[#5B2324]">Good</strong>.
                </p>
              </>
            ) : certificateType === 'Transfer & Conduct' ? (
              <>
                <p>
                  This is to certify that{' '}
                  <span className="inline-block border-b border-[#C59B27] px-1.5 font-serif text-base sm:text-lg font-bold text-[#5B2324]">
                    Mr./Ms. {studentName}
                  </span>
                  , bearing Roll Number <span className="font-mono font-bold text-slate-900">{rollNumber}</span> and Admission Number{' '}
                  <span className="font-mono font-bold text-slate-900">{registrationNumber}</span>, was enrolled in{' '}
                  <strong className="text-slate-900">{courseName} – {branchName}</strong> ({semesterLabel}, {academicYearLabel}).
                </p>
                <p>
                  His/Her conduct and character during the tenure of study were <strong className="text-[#5B2324]">Good</strong>, and this
                  certificate is issued for institutional transfer and higher-education purposes.
                </p>
              </>
            ) : certificateType === 'Merit' ? (
              <>
                <p>
                  This is to certify that{' '}
                  <span className="inline-block border-b border-[#C59B27] px-1.5 font-serif text-base sm:text-lg font-bold text-[#5B2324]">
                    Mr./Ms. {studentName}
                  </span>
                  , bearing Roll Number <span className="font-mono font-bold text-slate-900">{rollNumber}</span> and Admission Number{' '}
                  <span className="font-mono font-bold text-slate-900">{registrationNumber}</span>, of{' '}
                  <strong className="text-slate-900">{courseName} – {branchName}</strong> ({semesterLabel}, {academicYearLabel}), is
                  awarded this Certificate of Academic Merit in recognition of commendable academic performance.
                </p>
              </>
            ) : certificateType === 'Official' ? (
              <>
                <p>
                  This is to certify that{' '}
                  <span className="inline-block border-b border-[#C59B27] px-1.5 font-serif text-base sm:text-lg font-bold text-[#5B2324]">
                    Mr./Ms. {studentName}
                  </span>
                  , bearing Roll Number <span className="font-mono font-bold text-slate-900">{rollNumber}</span> and Admission Number{' '}
                  <span className="font-mono font-bold text-slate-900">{registrationNumber}</span>, is a registered student in{' '}
                  <strong className="text-slate-900">{courseName} – {branchName}</strong> ({semesterLabel}, {academicYearLabel}).
                </p>
                {remarks?.trim() && (
                  <p>
                    Purpose / Remarks: <strong className="text-[#5B2324]">{remarks.trim()}</strong>.
                  </p>
                )}
              </>
            ) : (
              <>
                <p>
                  This is to certify that{' '}
                  <span className="inline-block border-b border-[#C59B27] px-1.5 font-serif text-base sm:text-lg font-bold text-[#5B2324]">
                    Mr./Ms. {studentName}
                  </span>
                  , bearing Roll Number <span className="font-mono font-bold text-slate-900">{rollNumber}</span> and Admission Number{' '}
                  <span className="font-mono font-bold text-slate-900">{registrationNumber}</span>, is a bonafide student of our institution.
                </p>
                <p>
                  {studentStatus === 'Passed Out' ? (
                    <>
                      He/She has completed <strong className="text-slate-900">{courseName} – {branchName}</strong>,{' '}
                      <strong className="text-slate-900">{semesterLabel}</strong>, during the academic year{' '}
                      <strong className="text-slate-900">{academicYearLabel}</strong>.
                    </>
                  ) : (
                    <>
                      He/She is currently pursuing <strong className="text-slate-900">{courseName} – {branchName}</strong>,{' '}
                      <strong className="text-slate-900">{semesterLabel}</strong>, during the academic year{' '}
                      <strong className="text-slate-900">{academicYearLabel}</strong>.
                    </>
                  )}
                </p>
                <p>
                  This certificate is issued upon the student&apos;s request for the purpose of{' '}
                  <strong className="text-[#5B2324]">{purposeText}</strong>.
                </p>
              </>
            )}
          </div>

          {/* Official Registrar Metadata Table */}
          <div className="overflow-hidden rounded border border-[#5B2324]/25 bg-[#FAF5F0]/50">
            <div className="grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#5B2324]/15 text-[11px]">
              <div className="px-3.5 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#5B2324]/70">Roll Number</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 break-words">{rollNumber}</p>
              </div>
              <div className="px-3.5 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#5B2324]/70">Registration No</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 break-words">{registrationNumber}</p>
              </div>
              <div className="px-3.5 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#5B2324]/70">Course / Branch</p>
                <p className="mt-0.5 font-semibold text-slate-900 break-words">{courseName} · {branchName}</p>
              </div>
              <div className="px-3.5 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#5B2324]/70">Academic Period</p>
                <p className="mt-0.5 font-semibold text-slate-900 break-words">{academicYearLabel} · {semesterLabel}</p>
              </div>
            </div>
          </div>

          {/* Signatories & Official Seal */}
          <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 items-center sm:items-end gap-5 sm:gap-4 pt-5">
            <div className="text-center sm:text-left">
              <div className="mx-auto sm:mx-0 h-px w-full max-w-[175px] bg-[#5B2324]/50 mb-1.5" />
              <p className="text-xs font-semibold text-slate-900 truncate">{authorizedBy}</p>
              <p className="text-[10px] text-slate-500">Authorized Signatory</p>
            </div>

            <div className="flex justify-center">
              <div className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 border-[#5B2324] ring-2 ring-inset ring-[#C59B27] bg-[#FAF5F0] text-center shadow-sm">
                <ShieldCheck className="h-4 w-4 text-[#8B1E22]" />
                <span className="text-[7px] font-bold tracking-wider uppercase text-[#5B2324] leading-tight">
                  Verified
                </span>
                <span className="text-[6px] font-semibold uppercase text-[#9A7414] leading-tight">
                  Official
                </span>
              </div>
            </div>

            <div className="text-center sm:text-right">
              <div className="mx-auto sm:ml-auto sm:mr-0 h-px w-full max-w-[175px] bg-[#5B2324]/50 mb-1.5" />
              <p className="text-xs font-semibold text-slate-900">Principal / Registrar</p>
              <p className="text-[10px] text-slate-500">{institutionName}</p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="relative border-t border-[#C59B27]/50 bg-[#FAF4ED] px-4 py-2 text-center text-[10px] text-[#5B2324]/85">
          Digitally Verified Institutional Record · Reference ID: <span className="font-mono font-semibold">{displayCertNo}</span>
        </div>
      </div>
    </div>
  );
}
