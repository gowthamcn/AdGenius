import { ArrowDown, ArrowRight, ArrowUp, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { PriorityLevel } from '../../types/meeting';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'cyan';
  size?: 'sm' | 'md' | 'lg';
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const variantClasses = {
    primary:
      'bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:from-indigo-500 hover:to-violet-500 active:from-indigo-700 active:to-violet-700 shadow-sm shadow-indigo-600/20 border border-indigo-600/80',
    cyan:
      'bg-gradient-to-r from-cyan-600 to-sky-600 text-white hover:from-cyan-500 hover:to-sky-500 shadow-sm shadow-cyan-600/20 border border-cyan-600/80',
    secondary:
      'bg-white text-slate-700 hover:bg-slate-50 hover:border-indigo-200 hover:text-indigo-700 active:bg-slate-100 border border-slate-200/90 shadow-2xs',
    ghost:
      'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent',
    danger:
      'bg-gradient-to-r from-rose-600 to-red-600 text-white hover:from-rose-500 hover:to-red-500 shadow-sm shadow-rose-600/20 border border-rose-600/80',
  }[variant];

  const sizeClasses = {
    sm: 'px-3 py-1.5 text-xs gap-1.5 rounded-lg',
    md: 'px-4 py-2 text-sm gap-2 rounded-lg',
    lg: 'px-5 py-2.5 text-sm gap-2 rounded-xl',
  }[size];

  return (
    <button
      className={`inline-flex items-center justify-center font-medium transition-all duration-150 whitespace-nowrap shrink-0 disabled:opacity-50 disabled:pointer-events-none ${variantClasses} ${sizeClasses} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export type CardAccent =
  | 'none'
  | 'spectrum'
  | 'indigo'
  | 'violet'
  | 'cyan'
  | 'emerald'
  | 'amber'
  | 'rose';

const ACCENT_TOP_CLASSES: Record<CardAccent, string> = {
  none: '',
  spectrum: 'bg-gradient-to-r from-indigo-500 via-violet-500 via-55% to-cyan-500',
  indigo: 'bg-gradient-to-r from-indigo-500 to-blue-500',
  violet: 'bg-gradient-to-r from-violet-500 to-fuchsia-500',
  cyan: 'bg-gradient-to-r from-cyan-500 to-sky-500',
  emerald: 'bg-gradient-to-r from-emerald-500 to-teal-500',
  amber: 'bg-gradient-to-r from-amber-500 to-orange-500',
  rose: 'bg-gradient-to-r from-rose-500 to-red-500',
};

interface CardProps {
  children: ReactNode;
  className?: string;
  hoverable?: boolean;
  accent?: CardAccent;
}

export function Card({
  children,
  className = '',
  hoverable = false,
  accent = 'none',
}: CardProps) {
  return (
    <div
      className={`relative rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)] ${
        accent !== 'none' ? 'overflow-hidden' : ''
      } ${
        hoverable
          ? 'transition-all duration-150 hover:border-indigo-200 hover:shadow-[0_6px_18px_rgba(79,70,229,0.08)]'
          : ''
      } ${className}`}
    >
      {accent !== 'none' && (
        <div
          aria-hidden="true"
          className={`h-[3px] w-full ${ACCENT_TOP_CLASSES[accent]}`}
        />
      )}
      {children}
    </div>
  );
}

export function PriorityBadge({ priority }: { priority: PriorityLevel }) {
  const config =
    priority === 'High'
      ? {
          icon: ArrowUp,
          classes: 'bg-rose-50 text-rose-700 border-rose-200/90',
        }
      : priority === 'Low'
        ? {
            icon: ArrowDown,
            classes: 'bg-cyan-50/70 text-cyan-800 border-cyan-200/80',
          }
        : {
            icon: ArrowRight,
            classes: 'bg-indigo-50 text-indigo-700 border-indigo-200/90',
          };

  const Icon = config.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${config.classes}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span>{priority}</span>
    </span>
  );
}

const AVATAR_PALETTES = [
  'bg-gradient-to-br from-indigo-500 to-blue-600 text-white border-indigo-400/40',
  'bg-gradient-to-br from-violet-500 to-purple-600 text-white border-violet-400/40',
  'bg-gradient-to-br from-cyan-500 to-sky-600 text-white border-cyan-400/40',
  'bg-gradient-to-br from-emerald-500 to-teal-600 text-white border-emerald-400/40',
  'bg-gradient-to-br from-amber-500 to-orange-600 text-white border-amber-400/40',
  'bg-gradient-to-br from-rose-500 to-pink-600 text-white border-rose-400/40',
];

export function AvatarInitials({
  name,
  size = 'sm',
}: {
  name: string;
  size?: 'xs' | 'sm' | 'md';
}) {
  const clean = name.trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase() || '?';

  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) % AVATAR_PALETTES.length;
  }
  const palette = AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];

  const sizeClasses =
    size === 'xs'
      ? 'h-6 w-6 text-[10px]'
      : size === 'md'
        ? 'h-9 w-9 text-xs'
        : 'h-7 w-7 text-[11px]';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border font-semibold shrink-0 shadow-2xs ${palette} ${sizeClasses}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}

export function Tooltip({
  label,
  children,
  side = 'top',
}: {
  label: string;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom';
}) {
  const posClasses =
    side === 'right'
      ? 'left-full top-1/2 -translate-y-1/2 ml-2'
      : side === 'bottom'
        ? 'top-full left-1/2 -translate-x-1/2 mt-1.5'
        : 'bottom-full left-1/2 -translate-x-1/2 mb-1.5';

  return (
    <span className="relative inline-flex group/tooltip">
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none absolute z-50 hidden group-hover/tooltip:block group-focus-within/tooltip:block rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white shadow-md border border-slate-700/80 whitespace-nowrap ${posClasses}`}
      >
        {label}
      </span>
    </span>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card accent="spectrum" className="p-10 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/20">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="mt-4 font-display text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-1.5 max-w-md mx-auto text-sm text-slate-600 leading-relaxed">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </Card>
  );
}

export function PageTransition({
  pageKey,
  children,
}: {
  pageKey: string | number;
  children: ReactNode;
}) {
  return (
    <motion.div
      key={pageKey}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`rounded-lg bg-slate-200/70 animate-pulse ${className}`} />;
}
