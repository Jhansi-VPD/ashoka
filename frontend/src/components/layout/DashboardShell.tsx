'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Bell,
  ChevronDown,
  GraduationCap,
  KeyRound,
  LogOut,
  Menu,
  Search,
  User as UserIcon,
  X,
} from 'lucide-react';
import { roleDashboardPath, useCms } from '@/context/CmsContext';
import {
  authChangePasswordApi,
  fetchBackendNotificationsApi,
  markBackendNotificationReadApi,
} from '@/lib/apiClient';
import {
  DEFAULT_INITIAL_PASSWORD,
  getUserAvatarPath,
  isNotificationVisibleToUser,
} from '@/lib/cmsUtils';
import { NotificationItem, Role } from '@/types/cms';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: string | number;
  group?: string;
}

const ROLE_LABELS: Record<Role, string> = {
  student: 'Student Portal',
  faculty: 'Faculty Workspace',
  exam: 'Examination & Results',
  accounts: 'Accounts & Finance',
  admin: 'Admin Control Center',
};

export function DashboardShell({
  role,
  navItems,
  activeTab,
  onSelectTab,
  institutionName,
  academicYear,
  children,
}: {
  role: Role;
  navItems: NavItem[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  institutionName?: string;
  academicYear?: string;
  children: React.ReactNode;
}) {
  const { state, currentUser, theme, apiToken, hydrated, logout, changePassword, clearMustResetPassword, markNotificationRead, setFocusedCalendarId } = useCms();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifLoading, setNotifLoading] = useState(false);
  const [backendNotifs, setBackendNotifs] = useState<Array<{
    id: string;
    title: string;
    message: string;
    type: string;
    targetCalendarId?: string | null;
    targetExamId?: string | null;
    createdBy: string;
    createdAt: string;
    read: boolean;
  }>>([]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwFeedback, setPwFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [navSearch, setNavSearch] = useState('');
  const navSearchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const lastNotifFetchRef = useRef<{ userId: string; at: number } | null>(null);

  useEffect(() => {
    if (!notifOpen && !profileOpen && !navSearch) return;
    const onPointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileOpen && profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
      if (navSearch && navSearchRef.current && !navSearchRef.current.contains(target)) {
        setNavSearch('');
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
        setNavSearch('');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [notifOpen, profileOpen, navSearch]);

  useEffect(() => {
    if (!hydrated) return;
    if (!currentUser) {
      router.replace('/');
      return;
    }
    if (currentUser.role !== role) {
      router.replace(roleDashboardPath(currentUser.role));
    }
  }, [hydrated, currentUser, role, router]);

  const currentUserId = currentUser?.id ?? null;

  useEffect(() => {
    if (!hydrated || !apiToken || !currentUserId) return;
    const prev = lastNotifFetchRef.current;
    const sameUser = prev?.userId === currentUserId;
    const recentlyFetched = Boolean(sameUser && prev && Date.now() - prev.at < 15_000);
    if (sameUser && (!notifOpen || recentlyFetched)) return;

    let cancelled = false;
    setNotifLoading(true);
    fetchBackendNotificationsApi()
      .then((items) => {
        if (!cancelled) {
          lastNotifFetchRef.current = { userId: currentUserId, at: Date.now() };
          setBackendNotifs(items);
        }
      })
      .catch(() => {
        // Ignore transient network errors
      })
      .finally(() => {
        if (!cancelled) setNotifLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hydrated, apiToken, currentUserId, notifOpen]);

  if (!hydrated || !currentUser || currentUser.role !== role) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F3F6FB] text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  // Cached records can have a blank email or name. Compare safe strings so the
  // dashboard never crashes while it looks for the linked profile.
  const normText = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
  const myEmail = normText(currentUser.email);
  const myName = normText(currentUser.name);
  const linkedStudent =
    role === 'student'
      ? state.students.find(
          (s) =>
            s.id === currentUser.refId ||
            (myEmail !== '' && normText(s.institutionalEmail) === myEmail) ||
            (myName !== '' && normText(s.name) === myName),
        )
      : undefined;
  const linkedFaculty =
    role === 'faculty'
      ? state.faculty.find(
          (f) =>
            f.id === currentUser.refId ||
            (myEmail !== '' && normText(f.institutionalEmail) === myEmail) ||
            (myName !== '' && normText(f.name) === myName),
        )
      : undefined;
  // PRD §4: circulars are scoped to respective students/faculty (semester, branch, course, admission date).
  const localNotifs = state.notifications.filter((n) =>
    isNotificationVisibleToUser(n, {
      role,
      currentUserRefId: currentUser.refId,
      student: linkedStudent,
      faculty: linkedFaculty,
      facultyAllocations: state.facultyAllocations,
      branches: state.branches,
    }),
  );
  const calendarTargetTabByRole: Record<Role, string> = {
    admin: 'calendar',
    exam: 'planning',
    faculty: 'exam_schedule',
    student: 'exams',
    accounts: 'calendar',
  };

  const resolveNotificationTargetTab = (
    r: Role,
    notif: { type?: string; title?: string; message?: string },
  ): string => {
    const text = `${notif.title ?? ''} ${notif.message ?? ''}`.toLowerCase();
    const type = (notif.type ?? '').toLowerCase();

    if (r === 'admin') {
      if (text.includes('calendar')) return 'calendar';
      if (text.includes('timetable')) return 'timetables';
      if (text.includes('result') || text.includes('marks')) return 'results';
      if (text.includes('attendance')) return 'attendance';
      if (text.includes('assignment')) return 'assignments';
      if (text.includes('request') || text.includes('elective') || text.includes('extension')) return 'requests';
      if (type === 'fee' || text.includes('fee') || text.includes('payment')) return 'fees';
      if (type === 'exam' || text.includes('exam')) return 'calendar';
      if (type === 'document' || text.includes('certificate') || text.includes('student')) return 'students';
      return 'overview';
    }
    if (r === 'exam') {
      if (text.includes('calendar')) return 'calendar';
      if (text.includes('result')) return 'results';
      if (text.includes('timetable') || text.includes('schedule')) return 'timetable';
      if (text.includes('hall ticket')) return 'halltickets';
      if (text.includes('seating') || text.includes('room')) return 'seating';
      if (text.includes('revaluation')) return 'revaluation';
      if (text.includes('eligibility')) return 'eligibility';
      if (text.includes('registration')) return 'registrations';
      if (type === 'exam' || text.includes('exam')) return 'planning';
      return 'notifications';
    }
    if (r === 'accounts') {
      if (text.includes('calendar')) return 'calendar';
      if (text.includes('reconcil')) return 'reconciliation';
      if (text.includes('receipt')) return 'receipts';
      if (text.includes('transaction')) return 'transactions';
      if (type === 'fee' || text.includes('fee') || text.includes('payment') || text.includes('due')) return 'studentfees';
      return 'overview';
    }
    if (r === 'faculty') {
      if (type === 'attendance' || text.includes('attendance')) return 'attendance';
      if (text.includes('timetable') || text.includes('schedule')) return 'schedule';
      if (text.includes('syllabus') || text.includes('subject')) return 'subjects';
      if (type === 'document' || text.includes('assignment') || text.includes('document')) return 'assessments';
      if (text.includes('marks') || text.includes('result') || text.includes('evaluat')) return 'marks';
      if (type === 'exam' || text.includes('duty') || text.includes('invigil') || text.includes('exam')) return 'duties';
      return 'notifications';
    }
    // student
    if (type === 'attendance' || text.includes('attendance')) return 'attendance';
    if (type === 'fee' || text.includes('fee') || text.includes('payment')) return 'fees';
    if (text.includes('result') || text.includes('marks') || text.includes('grade')) return 'results';
    if (text.includes('assignment')) return 'assignments';
    if (text.includes('certificate') || text.includes('bonafide')) return 'certificates';
    if (type === 'document' || text.includes('document')) return 'documents';
    if (text.includes('timetable')) return 'timetable';
    if (type === 'exam' || text.includes('exam') || text.includes('hall ticket') || text.includes('seating')) return 'exams';
    return 'circulars';
  };

  const mapBackendNotifType = (rawType?: string): NotificationItem['type'] => {
    const up = (rawType ?? '').toUpperCase();
    if (up === 'EXAM') return 'Exam';
    if (up === 'FEE') return 'Fee';
    if (up === 'ATTENDANCE') return 'Attendance';
    if (up === 'DOCUMENT') return 'Document';
    return 'General';
  };

  const backendMapped: Array<NotificationItem & { targetCalendarId?: string | null }> = backendNotifs.map((b) => ({
    id: `be-${b.id}`,
    title: b.title,
    message: b.message,
    type: mapBackendNotifType(b.type),
    targetRoles: [role],
    targetCalendarId: b.targetCalendarId ?? undefined,
    createdBy: b.createdBy,
    createdAt: b.createdAt.slice(0, 16).replace('T', ' '),
    readBy: b.read ? [currentUser.id] : [],
  }));
  // Admin and Faculty notifications originate from PostgreSQL /notifications; avoid mixing legacy portal JSON blob items.
  const myNotifs = (role === 'admin' || role === 'faculty') && apiToken ? backendMapped : [...backendMapped, ...localNotifs];
  const unreadCount = myNotifs.filter((n) => !(n.readBy ?? []).includes(currentUser.id)).length;
  const activeNav = navItems.find((i) => i.id === activeTab);
  const avatarSrc = getUserAvatarPath(currentUser, linkedStudent?.gender);
  const hasProfileTab = navItems.some((item) => item.id === 'profile');

  const filteredNav = navSearch.trim()
    ? navItems.filter((n) => n.label.toLowerCase().includes(navSearch.toLowerCase()))
    : [];

  const handleLogout = () => {
    logout();
    router.replace('/');
  };

  return (
    <div className={`min-h-screen flex overflow-x-clip ${theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-[#F3F6FB] text-slate-900'}`}>
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Dark Navy Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-72 lg:w-64 shrink-0 flex flex-col bg-[#14233C] text-slate-300 transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:self-start lg:translate-x-0 no-print ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-white/10 px-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0061F2] text-white shadow-sm">
              <GraduationCap className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white tracking-tight truncate">Ashoka CMS</p>
              <p className="text-[11px] font-medium text-blue-300 truncate">{ROLE_LABELS[role]}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 pt-3 pb-0.5 shrink-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Dashboard & Modules
          </p>
        </div>

        <nav
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar px-3 pt-4 pb-6 space-y-1"
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
          {navItems.map((item) => {
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  setSidebarOpen(false);
                  if (typeof window !== 'undefined' && window.scrollY > 0) {
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className={`group sidebar-tab flex min-h-[44px] lg:min-h-0 items-center justify-between gap-2.5 px-3.5 py-2.5 lg:py-2 text-left text-sm lg:text-[13px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70 focus-visible:ring-inset ${
                  active ? 'sidebar-tab-active' : ''
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`shrink-0 transition-colors duration-200 ${
                      active ? 'text-white' : 'text-slate-400 group-hover:text-white'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && Number(item.badge) > 0 && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold transition-colors duration-200 ${
                      active ? 'bg-white/20 text-white' : 'bg-[#FFA800] text-slate-950'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-4 sm:px-6 shadow-2xs no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="hidden sm:flex items-center gap-1.5">
              {navItems.slice(0, 3).map((quick) => (
                <button
                  key={quick.id}
                  type="button"
                  onClick={() => onSelectTab(quick.id)}
                  title={quick.label}
                  className={`rounded-lg p-2 border text-xs transition-colors ${
                    activeTab === quick.id
                      ? 'border-[#0061F2]/30 bg-blue-50 text-[#0061F2]'
                      : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {quick.icon}
                </button>
              ))}
            </div>
            <div className="min-w-0 sm:ml-1">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {activeNav?.label ?? ROLE_LABELS[role]}
              </h1>
              <p className="text-[11px] text-slate-500 hidden md:block truncate">
                {institutionName ?? state.settings.institutionName} · AY {academicYear ?? state.settings.academicYear}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Interactive Module Search */}
            <div ref={navSearchRef} className="relative hidden md:block w-56 lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                id="module-jump-search"
                name="moduleSearch"
                aria-label="Jump to module"
                value={navSearch}
                onChange={(e) => setNavSearch(e.target.value)}
                placeholder="Jump to module..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#0061F2] focus:bg-white focus:outline-none"
              />
              {filteredNav.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg py-1 z-30">
                  {filteredNav.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(item.id);
                        setNavSearch('');
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-[#0061F2]"
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                className="relative inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-600 hover:bg-slate-100"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F64E60] px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="fixed left-4 right-4 top-[4.25rem] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-lg z-30">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-bold text-slate-900">
                      Recent Notifications ({unreadCount} unread)
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="inline-flex min-h-[44px] sm:min-h-0 items-center px-2 text-xs text-slate-400 hover:text-slate-700"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifLoading && myNotifs.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 text-center">Loading notifications...</p>
                    ) : myNotifs.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 text-center">No notifications yet.</p>
                    ) : (
                      myNotifs.slice(0, 10).map((n) => {
                        const unread = !(n.readBy ?? []).includes(currentUser.id);
                        const calTargetId = (n as NotificationItem & { targetCalendarId?: string | null }).targetCalendarId;
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (n.id.startsWith('be-')) {
                                const rawId = n.id.slice(3);
                                const wasRead = n.readBy?.includes(currentUser.id) ?? false;
                                setBackendNotifs((prev) =>
                                  prev.map((x) => (x.id === rawId ? { ...x, read: true } : x)),
                                );
                                markBackendNotificationReadApi(rawId).catch(() => {
                                  if (!wasRead) {
                                    setBackendNotifs((prev) =>
                                      prev.map((x) => (x.id === rawId ? { ...x, read: false } : x)),
                                    );
                                  }
                                });
                              } else {
                                markNotificationRead(n.id);
                              }
                              if (calTargetId) {
                                setFocusedCalendarId(calTargetId);
                                onSelectTab(calendarTargetTabByRole[role]);
                              } else {
                                onSelectTab(resolveNotificationTargetTab(role, n));
                              }
                              setNotifOpen(false);
                            }}
                            className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                              unread ? 'bg-blue-50/40' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 truncate">{n.title}</span>
                              {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-[#0061F2]" />}
                            </div>
                            <p className="mt-1 text-xs text-slate-600 line-clamp-2">{n.message}</p>
                            <div className="mt-1 flex items-center justify-between gap-2">
                              <p className="text-[10px] text-slate-400">{n.createdAt}</p>
                              {calTargetId && (
                                <span className="text-[10px] font-semibold text-[#0061F2]">
                                  Open Academic Calendar →
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                aria-label="User Profile"
                className="flex min-h-[44px] sm:min-h-0 items-center gap-2 rounded-full border border-slate-200 bg-slate-50 pl-1.5 pr-2.5 py-1 hover:bg-slate-100 transition-colors"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={avatarSrc}
                  alt={currentUser.name}
                  className="h-7 w-7 rounded-full border border-slate-200 bg-blue-50 object-cover"
                />
                <div className="hidden sm:block text-left leading-tight">
                  <p className="text-xs font-semibold text-slate-800">{currentUser.name}</p>
                  <p className="text-[10px] text-slate-500">{ROLE_LABELS[role]}</p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {profileOpen && (
                <div className="fixed left-4 right-4 top-[4.25rem] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72 rounded-xl border border-slate-200 bg-white shadow-lg p-4 z-30">
                  <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={avatarSrc}
                      alt={currentUser.name}
                      className="h-12 w-12 shrink-0 rounded-full border border-slate-200 bg-blue-50 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{currentUser.name}</p>
                      <p className="text-xs text-slate-500 truncate">{currentUser.email}</p>
                      <span className="mt-1 inline-block rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-[#0061F2]">
                        {ROLE_LABELS[role]}
                      </span>
                    </div>
                  </div>
                  <div className="py-2.5 space-y-1.5 text-xs text-slate-600">
                    <div className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-slate-500">Profile Ref ID</span>
                      <span className="font-mono text-[11px] font-semibold text-slate-800 break-all text-right">
                        {currentUser.refId}
                      </span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPwOpen((v) => !v);
                        setPwFeedback(null);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-[#0052CC] hover:bg-blue-100/70"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {pwOpen ? 'Hide Password Reset' : 'Reset Password'}
                    </button>

                    {pwOpen && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (newPw !== confirmPw) {
                            setPwFeedback({ ok: false, text: 'New password and confirmation do not match.' });
                            return;
                          }
                          if (apiToken) {
                            try {
                              const backendRes = await authChangePasswordApi(curPw, newPw);
                              clearMustResetPassword();
                              setPwFeedback({ ok: true, text: backendRes.message || 'Password updated successfully.' });
                              setCurPw('');
                              setNewPw('');
                              setConfirmPw('');
                            } catch (err) {
                              setPwFeedback({
                                ok: false,
                                text: err instanceof Error ? err.message : 'Failed to update password.',
                              });
                            }
                            return;
                          }
                          const res = changePassword(curPw, newPw);
                          setPwFeedback({ ok: res.ok, text: res.message });
                          if (res.ok) {
                            setCurPw('');
                            setNewPw('');
                            setConfirmPw('');
                          }
                        }}
                        className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                      >
                        <input
                          type="password"
                          required
                          value={curPw}
                          onChange={(e) => setCurPw(e.target.value)}
                          placeholder="Current / Initial Password"
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={newPw}
                          onChange={(e) => setNewPw(e.target.value)}
                          placeholder="New Password (min 6 chars)"
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={confirmPw}
                          onChange={(e) => setConfirmPw(e.target.value)}
                          placeholder="Confirm New Password"
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                        {pwFeedback && (
                          <p className={`text-[11px] font-medium ${pwFeedback.ok ? 'text-emerald-700' : 'text-rose-600'}`}>
                            {pwFeedback.text}
                          </p>
                        )}
                        <button
                          type="submit"
                          className="w-full rounded bg-[#0061F2] px-3 py-1.5 font-semibold text-white hover:bg-[#0052CC]"
                        >
                          Update Password
                        </button>
                      </form>
                    )}

                    {hasProfileTab && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTab('profile');
                          setProfileOpen(false);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0061F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC]"
                      >
                        <UserIcon className="h-3.5 w-3.5" />
                        My Profile
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <span className="hidden sm:block h-5 w-px bg-slate-200" aria-hidden="true" />

            <button
              type="button"
              onClick={handleLogout}
              title="Sign Out"
              aria-label="Sign Out"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 text-xs font-semibold text-slate-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {currentUser.mustResetPassword && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 no-print">
            <span>
              <strong>First-Time Login Security:</strong> Your account uses a temporary password (newly provisioned accounts default to{' '}
              <span className="font-mono">{DEFAULT_INITIAL_PASSWORD}</span>). Please reset your password now.
            </span>
            <button
              type="button"
              onClick={() => {
                setProfileOpen(true);
                setPwOpen(true);
                setCurPw('');
                setPwFeedback(null);
              }}
              className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700"
            >
              Reset Password Now
            </button>
          </div>
        )}

        <main className="flex-1 min-w-0 p-3 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
