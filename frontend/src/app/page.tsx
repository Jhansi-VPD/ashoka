'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { roleDashboardPath, useCms } from '@/context/CmsContext';

const SHOW_DEMO_CREDENTIALS =
  process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_ENABLE_DEMO_LOGIN !== 'false';

const ROLE_CARDS = [
  { role: 'Student', email: 'student@ashoka.edu', pass: 'Student@123', desc: 'Attendance, exam registration, hall tickets, results & fees' },
  { role: 'Faculty', email: 'faculty@ashoka.edu', pass: 'Faculty@123', desc: 'Assigned subjects, syllabus, attendance, assessments, marks & exam duties' },
  { role: 'Examination & Results', email: 'exam@ashoka.edu', pass: 'Exam@123', desc: 'Exam setup, eligibility, seating, hall tickets & results' },
  { role: 'Accounts', email: 'accounts@ashoka.edu', pass: 'Accounts@123', desc: 'Fee structures, transactions, reconciliation & receipts' },
  { role: 'Admin', email: 'admin@ashoka.edu', pass: 'Admin@123', desc: 'Academic config, allocations, approvals, users & settings' },
];

export default function LoginPage() {
  const { hydrated, loginWithBackend, state } = useCms();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [showCreds, setShowCreds] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter both your institutional email and password.');
      return;
    }
    setSigningIn(true);
    try {
      const res = await loginWithBackend(email, password);
      if (!res.ok || !res.user) {
        setError(res.error ?? 'Invalid credentials.');
        return;
      }
      router.replace(roleDashboardPath(res.user.role));
    } finally {
      setSigningIn(false);
    }
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading portal...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-center bg-[#F3F6FB] px-4 py-10">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#14233C] text-white shadow-sm border-b-4 border-[#0061F2]">
            <GraduationCap className="h-6 w-6 text-blue-300" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#14233C]">
            {state.settings.institutionName}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            College Management System · Role-Based Sign In
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 border-t-4 border-t-[#0061F2] bg-white p-6 sm:p-8 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                Institutional Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="role@ashoka.edu"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0061F2] focus:outline-none focus:ring-2 focus:ring-[#0061F2]/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0061F2] focus:outline-none focus:ring-2 focus:ring-[#0061F2]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded p-1.5 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={signingIn}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg bg-[#0061F2] px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-[#0052CC] disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-blue-500/40 transition-colors"
            >
              <ShieldCheck className="h-4 w-4" />
              {signingIn ? 'Signing In...' : 'Sign In to Dashboard'}
            </button>
          </form>

          {SHOW_DEMO_CREDENTIALS && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setShowCreds((v) => !v)}
                className="w-full min-h-[44px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-[#0061F2] hover:text-[#0052CC]"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {showCreds ? 'Hide Role Credentials' : 'Show Assigned Role Credentials'}
              </button>

              {showCreds && (
                <div className="mt-3 space-y-2">
                  {ROLE_CARDS.map((c) => (
                    <button
                      key={c.email}
                      type="button"
                      onClick={() => {
                        setEmail(c.email);
                        setPassword(c.pass);
                        setError(null);
                      }}
                      className="w-full text-left rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 hover:border-[#0061F2]/40 hover:bg-blue-50/50 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                        <span className="text-xs font-semibold text-slate-900">{c.role}</span>
                        <span className="font-mono text-[11px] text-[#0052CC] break-all">
                          {c.email} / {c.pass}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">{c.desc}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <p className="mt-5 text-center text-xs text-slate-500">
          Five unified role-based portals sharing centralized state · AY {state.settings.academicYear}
        </p>
      </div>
    </div>
  );
}
