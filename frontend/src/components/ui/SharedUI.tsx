'use client';

import React from 'react';
import { ArrowRight, X } from 'lucide-react';
import { Select } from './ResponsiveSelect';

export { Select };

export type BadgeTone = 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'indigo' | 'purple' | 'cyan';

const TONE_MAP: Record<BadgeTone, string> = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
  blue: 'bg-blue-50 text-[#0052CC] border-blue-200',
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  purple: 'bg-purple-50 text-purple-700 border-purple-200',
  cyan: 'bg-cyan-50 text-cyan-700 border-cyan-200',
};

export function statusTone(status: string): BadgeTone {
  const s = status.toLowerCase();
  if (
    [
      'active',
      'approved',
      'paid',
      'eligible',
      'confirmed',
      'published',
      'successful',
      'reconciled',
      'present',
      'completed',
      'approved & paid',
      'approved override',
      'results published',
      'sufficient',
    ].includes(s)
  ) {
    return 'green';
  }
  if (
    [
      'pending',
      'draft',
      'submitted',
      'initiated',
      'gateway processing',
      'pending payment',
      'requested',
      'in review',
      'reviewed',
      'registration open',
      'generated',
      'partial',
    ].includes(s)
  ) {
    return 'amber';
  }
  if (
    [
      'rejected',
      'failed',
      'ineligible',
      'unpaid',
      'absent',
      'revoked',
      'discontinued',
      'inactive',
      'reconciliation required',
      'shortage',
    ].includes(s)
  ) {
    return 'red';
  }
  if (['passed out', 'eligibility evaluated', 'timetable & seating approved', 'registration closed'].includes(s)) {
    return 'blue';
  }
  return 'slate';
}

export function Badge({ children, tone }: { children: React.ReactNode; tone?: BadgeTone }) {
  const resolved = tone ?? statusTone(String(children));
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md border px-2.5 py-0.5 text-xs font-semibold ${TONE_MAP[resolved]}`}
    >
      {children}
    </span>
  );
}

export type KpiColor = 'blue' | 'amber' | 'coral' | 'cyan' | 'green';

const KPI_STYLE: Record<
  KpiColor,
  { pill: string; bar: string; iconBg: string; borderHover: string }
> = {
  blue: {
    pill: 'bg-[#0061F2] text-white',
    bar: 'bg-[#0061F2]',
    iconBg: 'bg-blue-50 text-[#0061F2]',
    borderHover: 'hover:border-[#0061F2]/50',
  },
  amber: {
    pill: 'bg-[#FFA800] text-white',
    bar: 'bg-[#FFA800]',
    iconBg: 'bg-amber-50 text-[#FFA800]',
    borderHover: 'hover:border-[#FFA800]/50',
  },
  coral: {
    pill: 'bg-[#F64E60] text-white',
    bar: 'bg-[#F64E60]',
    iconBg: 'bg-rose-50 text-[#F64E60]',
    borderHover: 'hover:border-[#F64E60]/50',
  },
  cyan: {
    pill: 'bg-[#0BB7AF] text-white',
    bar: 'bg-[#0BB7AF]',
    iconBg: 'bg-cyan-50 text-[#0BB7AF]',
    borderHover: 'hover:border-[#0BB7AF]/50',
  },
  green: {
    pill: 'bg-[#1BC5BD] text-white',
    bar: 'bg-[#1BC5BD]',
    iconBg: 'bg-emerald-50 text-emerald-600',
    borderHover: 'hover:border-emerald-400',
  },
};

export function StatCard({
  label,
  tag,
  value,
  subtext,
  progress,
  icon,
  accent = 'blue',
  onClick,
  loading,
}: {
  label: string;
  tag?: string;
  value: string | number;
  subtext?: string;
  progress?: number;
  icon?: React.ReactNode;
  accent?: KpiColor | 'indigo' | 'rose';
  onClick?: () => void;
  /** Shows a skeleton instead of 0/empty while data loads from the database. */
  loading?: boolean;
}) {
  const mapped: KpiColor =
    accent === 'indigo' ? 'blue' : accent === 'rose' ? 'coral' : accent;
  const st = KPI_STYLE[mapped];
  const pct = progress !== undefined ? Math.max(0, Math.min(100, progress)) : undefined;

  if (loading) {
    return (
      <div
        aria-busy="true"
        aria-label={`Loading ${label}`}
        className="w-full rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="h-5 w-16 animate-pulse rounded-md bg-slate-200" />
          <div className="h-9 w-9 animate-pulse rounded-lg bg-slate-100" />
        </div>
        <div className="h-8 w-20 animate-pulse rounded bg-slate-200" />
        <div className="mt-2 h-3 w-28 animate-pulse rounded bg-slate-100" />
        <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5">
          <div className="h-3 w-36 animate-pulse rounded bg-slate-100" />
          <div className="h-1.5 w-full animate-pulse rounded-full bg-slate-100" />
        </div>
      </div>
    );
  }

  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`w-full text-left rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs transition-all ${
        st.borderHover
      } ${onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md' : ''}`}
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className={`inline-flex items-center rounded-md px-2.5 py-1 text-[11px] font-semibold tracking-wide ${st.pill}`}>
          {tag ?? label}
        </span>
        {icon && <div className={`shrink-0 rounded-lg p-2 ${st.iconBg}`}>{icon}</div>}
      </div>

      <p className="text-2xl font-bold tracking-tight text-slate-900">{value}</p>
      <p className="mt-0.5 text-xs font-medium text-slate-500 truncate">{label}</p>

      {(pct !== undefined || subtext) && (
        <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 truncate">{subtext}</span>
            {pct !== undefined && <span className="font-bold text-slate-800 shrink-0">{pct}%</span>}
          </div>
          {pct !== undefined && (
            <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full rounded-full transition-all ${st.bar}`} style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
      )}
    </Wrapper>
  );
}

export function WelcomeBanner({
  name,
  subtitle,
  meta,
  ctaLabel,
  onCtaClick,
}: {
  name: string;
  subtitle: string;
  meta?: string;
  ctaLabel?: string;
  onCtaClick?: () => void;
}) {
  return (
    <div className="relative overflow-hidden rounded-xl bg-gradient-to-r from-[#0052CC] via-[#0B74DE] to-[#1DA1F2] px-4 sm:px-6 py-5 text-white shadow-sm">
      <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-2xl min-w-0">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight">Welcome, {name}!</h2>
          <p className="mt-1 text-xs sm:text-sm text-blue-100">{subtitle}</p>
          {meta && <p className="mt-1.5 font-mono text-[11px] text-blue-100/90">{meta}</p>}
        </div>
        {ctaLabel && onCtaClick && (
          <button
            type="button"
            onClick={onCtaClick}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-bold text-[#0052CC] shadow-xs hover:bg-blue-50 transition-colors shrink-0"
          >
            {ctaLabel} <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {/* Decorative soft clouds/arcs matching EduAdmin banner */}
      <div className="pointer-events-none absolute -right-6 -bottom-10 h-36 w-36 rounded-full bg-white/15" />
      <div className="pointer-events-none absolute right-20 -top-8 h-24 w-24 rounded-full bg-white/10" />
      <div className="pointer-events-none absolute right-10 bottom-2 h-16 w-28 rounded-full bg-white/20 blur-xs" />
    </div>
  );
}

export function SectionHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200/80 border-l-4 border-l-[#0061F2] bg-white px-4 sm:px-5 py-3.5 sm:py-4 shadow-xs">
      <div className="min-w-0">
        <h2 className="text-base sm:text-lg font-bold text-slate-900">{title}</h2>
        {description && <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full w-full sm:w-auto">{actions}</div>}
    </div>
  );
}

export function Card({
  title,
  subtitle,
  action,
  topAccent,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  topAccent?: 'blue' | 'amber' | 'coral' | 'cyan' | 'green';
  children: React.ReactNode;
  className?: string;
}) {
  const accentBorder = topAccent
    ? {
        blue: 'border-t-4 border-t-[#0061F2]',
        amber: 'border-t-4 border-t-[#FFA800]',
        coral: 'border-t-4 border-t-[#F64E60]',
        cyan: 'border-t-4 border-t-[#0BB7AF]',
        green: 'border-t-4 border-t-[#1BC5BD]',
      }[topAccent]
    : '';

  return (
    <div className={`min-w-0 max-w-full rounded-xl border border-slate-200/80 bg-white shadow-xs ${accentBorder} ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 sm:px-5 py-3.5 min-w-0">
          <div className="min-w-0">
            {title && <h3 className="text-sm font-bold text-slate-900">{title}</h3>}
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="min-w-0 max-w-full">{action}</div>}
        </div>
      )}
      <div className="p-4 sm:p-5 min-w-0">{children}</div>
    </div>
  );
}

export function ActionTile({
  icon,
  tone = 'blue',
  title,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  tone?: KpiColor;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  const bg = {
    blue: 'bg-[#0061F2] text-white',
    amber: 'bg-[#FFA800] text-white',
    coral: 'bg-[#F64E60] text-white',
    cyan: 'bg-[#0BB7AF] text-white',
    green: 'bg-[#1BC5BD] text-white',
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-3.5 text-left shadow-xs hover:border-[#0061F2]/40 hover:shadow-sm transition-all"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${bg}`}>
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-900 truncate">{title}</p>
          <p className="text-[11px] text-slate-500 truncate mt-0.5">{subtitle}</p>
        </div>
      </div>
      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
    </button>
  );
}

export function TableWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-left text-sm [&_tbody_tr]:hover:bg-blue-50/40 [&_tbody_tr]:transition-colors">
        {children}
      </table>
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center">
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">{description}</p>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-[1px]">
      <div className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-xl bg-white shadow-xl border border-slate-200`}>
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 sm:px-5 py-3 sm:py-3.5 no-print">
          <h3 className="text-base font-bold text-slate-900 min-w-0 truncate">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 shrink-0 items-center justify-center rounded-lg p-2 sm:p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4 sm:p-5">{children}</div>
      </div>
    </div>
  );
}

export function Toast({ message, onClear }: { message: string | null; onClear: () => void }) {
  if (!message) return null;
  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 z-50 flex items-center gap-3 rounded-lg bg-[#14233C] px-4 py-3 text-sm text-white shadow-lg no-print sm:w-full sm:max-w-md border border-slate-700">
      <span className="flex-1 min-w-0 break-words">{message}</span>
      <button type="button" onClick={onClear} className="inline-flex min-h-[44px] sm:min-h-0 items-center px-2 text-blue-300 hover:text-white text-xs font-semibold shrink-0">
        Dismiss
      </button>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <p className="text-xs text-slate-600 leading-relaxed">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`rounded-lg px-4 py-2 text-xs font-semibold text-white ${
            danger ? 'bg-[#F64E60] hover:bg-rose-600' : 'bg-[#14233C] hover:bg-[#0061F2]'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function SubTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: string; label: string; badge?: number | string }>;
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-xs">
      {tabs.map((t) => {
        const isActive = t.id === active;
        const badgeNum = Number(t.badge ?? 0);
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              isActive
                ? 'bg-[#14233C] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span>{t.label}</span>
            {t.badge !== undefined && badgeNum > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  isActive ? 'bg-[#0061F2] text-white' : 'bg-[#FFA800] text-slate-950'
                }`}
              >
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function NotificationTimeline({
  items,
  userId,
  onMarkRead,
  onViewAll,
  className = '',
}: {
  items: { id: string; title: string; createdBy: string; createdAt: string; readBy: string[] }[];
  userId: string;
  onMarkRead: (id: string) => void;
  onViewAll?: () => void;
  className?: string;
}) {
  return (
    <Card
      title="Recent Notifications"
      className={className}
      action={
        onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="text-xs font-semibold text-[#0061F2] hover:underline"
          >
            View All
          </button>
        )
      }
    >
      {items.length === 0 ? (
        <p className="text-xs text-slate-500">No recent notifications.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {items.slice(0, 5).map((n) => {
            const unread = !(n.readBy ?? []).includes(userId);
            const createdRaw = n.createdAt ?? '';
            const [datePart, timePart] = createdRaw.includes(' ')
              ? createdRaw.split(' ')
              : createdRaw.includes('T')
                ? createdRaw.slice(0, 16).split('T')
                : ['', createdRaw];
            const compactDate = datePart.length >= 10 ? datePart.slice(5) : datePart;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onMarkRead(n.id)}
                className={`w-full py-2.5 first:pt-0 last:pb-0 flex items-start gap-2.5 text-left rounded-md px-1.5 hover:bg-slate-50 transition-colors ${
                  unread ? 'bg-blue-50/30' : ''
                }`}
              >
                <div className="w-[74px] shrink-0 font-mono text-[10px] leading-tight text-slate-500 pt-0.5">
                  {compactDate && <div className="font-semibold text-slate-600">{compactDate}</div>}
                  <div>{timePart}</div>
                </div>
                <div className="min-w-0 flex-1 border-l-2 border-[#0061F2]/30 pl-2.5">
                  <p className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug">{n.title}</p>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">by {n.createdBy}</p>
                </div>
                {unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#0061F2]" />}
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/**
 * Shared client-side pagination bar matching Student & Faculty directory footers.
 */
export function PaginationBar({
  page,
  pageSize,
  total,
  itemLabel = 'record(s)',
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  itemLabel?: string;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = total === 0 ? 0 : (safePage - 1) * pageSize;
  const shownCount = Math.min(pageSize, Math.max(0, total - startIdx));

  if (total === 0) return null;

  return (
    <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-slate-200 pt-3 text-xs">
      <div className="flex flex-wrap items-center gap-3 text-slate-500">
        <span>
          Showing {startIdx + 1}–{startIdx + shownCount} of {total} {itemLabel}
        </span>
        <label className="inline-flex items-center gap-1.5">
          <span className="whitespace-nowrap">Rows per page:</span>
          <Select
            data-compact-select="true"
            aria-label={`${itemLabel} rows per page`}
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="w-auto shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
          </Select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          className="min-h-[44px] sm:min-h-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2 sm:px-3 sm:py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          Previous
        </button>
        <span className="text-slate-600 font-medium">
          Page {safePage} of {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          className="min-h-[44px] sm:min-h-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2 sm:px-3 sm:py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}

/** Lazily mounts a tab panel on first activation and preserves its state when switching away. */
export function KeepAliveTab({
  active,
  children,
  className = 'space-y-6',
}: {
  active: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = React.useState(active);
  if (active && !mounted) {
    setMounted(true);
  }
  if (!mounted) return null;
  return <div className={active ? className : 'hidden print:hidden'}>{children}</div>;
}

/** Lightweight skeleton shown once while a dynamically imported tab chunk finishes loading. */
export function TabPanelFallback() {
  return (
    <div className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-6 shadow-xs" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
      </div>
      <div className="h-36 animate-pulse rounded-lg bg-slate-100" />
    </div>
  );
}

/** Full-dashboard skeleton: statistic cards, banner and content blocks. */
export function DashboardSkeleton({ cardCount = 4 }: { cardCount?: number }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: cardCount }).map((_, i) => (
          <div key={i} className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <div className="flex items-start justify-between">
              <div className="h-5 w-16 animate-pulse rounded-md bg-slate-200" />
              <div className="h-9 w-9 animate-pulse rounded-lg bg-slate-100" />
            </div>
            <div className="mt-3 h-8 w-20 animate-pulse rounded bg-slate-200" />
            <div className="mt-2 h-3 w-28 animate-pulse rounded bg-slate-100" />
            <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5">
              <div className="h-3 w-36 animate-pulse rounded bg-slate-100" />
              <div className="h-1.5 w-full animate-pulse rounded-full bg-slate-100" />
            </div>
          </div>
        ))}
      </div>
      <div className="h-28 animate-pulse rounded-xl bg-slate-100" />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="h-56 animate-pulse rounded-xl bg-slate-100 lg:col-span-2" />
        <div className="h-56 animate-pulse rounded-xl bg-slate-100" />
      </div>
    </div>
  );
}
