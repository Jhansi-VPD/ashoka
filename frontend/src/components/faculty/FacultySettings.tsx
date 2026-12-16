'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Monitor, Moon, Save, Sun, Trash2 } from 'lucide-react';
import { Card, ConfirmDialog, EmptyState, SectionHeader, TableWrap, Select } from '@/components/ui/SharedUI';
import { useCms } from '@/context/CmsContext';
import { apiRequest } from '@/lib/apiClient';

interface ActiveSessionRow {
  id: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  expiresAt: string;
}

export function FacultySettings({ onToast }: { onToast: (msg: string) => void }) {
  const { currentUser, theme, setTheme, clearMustResetPassword } = useCms();
  const emailHint = currentUser?.email;

  const [inApp, setInApp] = useState(true);
  const [emailNotif, setEmailNotif] = useState(false);
  const [defaultLanding, setDefaultLanding] = useState('overview');
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [revokeTarget, setRevokeTarget] = useState<ActiveSessionRow | null>(null);

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const [pref, sess] = await Promise.all([
        apiRequest<{ inAppNotifications: boolean; emailNotifications: boolean; defaultLandingView: string; theme: 'light' | 'dark' }>('/faculty/preferences', { emailHint }),
        apiRequest<ActiveSessionRow[]>('/auth/sessions', { emailHint }),
      ]);
      setInApp(pref.inAppNotifications);
      setEmailNotif(pref.emailNotifications);
      setDefaultLanding(pref.defaultLandingView);
      setTheme(pref.theme);
      setSessions(sess);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load workspace settings');
    } finally {
      setLoading(false);
    }
  }, [emailHint, setTheme, onToast]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadSettings();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadSettings]);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/faculty/preferences', {
        method: 'PUT',
        emailHint,
        body: JSON.stringify({
          inAppNotifications: inApp,
          emailNotifications: emailNotif,
          defaultLandingView: defaultLanding,
          theme,
        }),
      });
      onToast('Preferences saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save preferences');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPw !== confirmPw) {
      onToast('New password and confirmation do not match.');
      return;
    }
    if (newPw.trim().length < 6) {
      onToast('New password must be at least 6 characters.');
      return;
    }
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        emailHint,
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw.trim() }),
      });
      clearMustResetPassword();
      onToast('Password updated across all sessions.');
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
      void loadSettings();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update password.');
    }
  };

  const handleRevokeSession = async () => {
    if (!revokeTarget) return;
    try {
      await apiRequest(`/auth/sessions/${revokeTarget.id}`, { method: 'DELETE', emailHint });
      onToast('Session revoked.');
      setRevokeTarget(null);
      void loadSettings();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Revoke failed');
      setRevokeTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Workspace Settings & Security"
        description="Manage notification preferences, default landing module, light/dark workspace theme, password, and active sessions."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Notification & Workspace Preferences" topAccent="blue">
          <form onSubmit={handleSavePrefs} className="space-y-4 text-xs">
            <div className="space-y-2">
              <label className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                <span className="font-semibold text-slate-800">In-App Portal Notifications</span>
                <input type="checkbox" checked={inApp} onChange={(e) => setInApp(e.target.checked)} className="h-4 w-4" />
              </label>
              <label className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                <span className="font-semibold text-slate-800">Email Alert Digests</span>
                <input type="checkbox" checked={emailNotif} onChange={(e) => setEmailNotif(e.target.checked)} className="h-4 w-4" />
              </label>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 mb-1">Default Landing View</label>
              <Select value={defaultLanding} onChange={(e) => setDefaultLanding(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="overview">Overview</option>
                <option value="schedule">My Teaching Timetable</option>
                <option value="subjects">Subjects & Syllabus</option>
                <option value="attendance">Attendance</option>
                <option value="assessments">Assessments</option>
                <option value="marks">Marks & Examiner Submission</option>
                <option value="duties">Exam Duties & Seating</option>
                <option value="analytics">Analytics & Reports</option>
                <option value="notifications">Notifications</option>
              </Select>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 mb-1.5">Workspace Theme</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-semibold ${
                    theme === 'light' ? 'border-[#0061F2] bg-blue-50 text-[#0061F2]' : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" /> Light Mode
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 font-semibold ${
                    theme === 'dark' ? 'border-[#0061F2] bg-[#14233C] text-white' : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" /> Dark Mode
                </button>
              </div>
            </div>

            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2]">
              <Save className="h-3.5 w-3.5" /> Save Preferences
            </button>
          </form>
        </Card>

        <Card title="Change Account Password" topAccent="amber">
          <form onSubmit={handleChangePassword} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Current Password</label>
              <input type="password" required value={curPw} onChange={(e) => setCurPw(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">New Password</label>
              <input type="password" required minLength={6} value={newPw} onChange={(e) => setNewPw(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Confirm New Password</label>
              <input type="password" required minLength={6} value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#14233C] px-4 py-2 font-semibold text-white hover:bg-[#0061F2]">
              <KeyRound className="h-3.5 w-3.5" /> Update Password
            </button>
          </form>
        </Card>
      </div>

      <Card title={`Active Authenticated Sessions (${sessions.length})`} topAccent="cyan">
        {loading ? (
          <div className="py-6 text-center text-xs text-slate-500">Loading active sessions...</div>
        ) : sessions.length === 0 ? (
          <EmptyState title="No active sessions" description="Authenticated browser sessions will appear here." />
        ) : (
        <TableWrap>
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Device / Client</th>
              <th className="px-4 py-2.5">IP Address</th>
              <th className="px-4 py-2.5">Issued</th>
              <th className="px-4 py-2.5">Expires</th>
              <th className="px-4 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            {sessions.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-2.5 font-medium">
                  <Monitor className="inline h-3.5 w-3.5 mr-1.5 text-[#0061F2]" />
                  {(s.userAgent || 'Browser Session').slice(0, 60)}
                </td>
                <td className="px-4 py-2.5 font-mono">{s.ipAddress || '127.0.0.1'}</td>
                <td className="px-4 py-2.5 font-mono text-slate-500">{s.createdAt.slice(0, 16).replace('T', ' ')}</td>
                <td className="px-4 py-2.5 font-mono text-slate-500">{s.expiresAt.slice(0, 10)}</td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => setRevokeTarget(s)}
                    className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3 w-3" /> Revoke
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
        )}
      </Card>

      <ConfirmDialog
        open={!!revokeTarget}
        title="Revoke Active Session"
        message="Revoking this refresh token session will require re-authentication on that browser/device. Proceed?"
        confirmLabel="Revoke Session"
        danger
        onConfirm={() => void handleRevokeSession()}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
}
