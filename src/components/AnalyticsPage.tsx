import { BarChart3, FilePlus2 } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnalyticsData, AppPage } from '../types/meeting';
import { Button, Card, EmptyState, SkeletonBlock } from './ui/DesignSystem';

interface AnalyticsPageProps {
  analytics: AnalyticsData | null;
  loading: boolean;
  onNavigate: (page: AppPage) => void;
}

const PRIORITY_COLORS: Record<string, string> = {
  High: '#F43F5E',
  Medium: '#4F46E5',
  Low: '#06B6D4',
};

const STATUS_COLORS: Record<string, string> = {
  Completed: '#10B981',
  'In Progress': '#4F46E5',
  Pending: '#F59E0B',
  'Needs Clarification': '#F97316',
  Blocked: '#F43F5E',
};

function AnalyticsTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg bg-slate-900/95 border border-slate-700 px-3 py-2 text-xs text-white shadow-xl">
      {label && <p className="font-mono text-[11px] text-slate-300 mb-1">{label}</p>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-200">
              <span
                className="h-2 w-2 rounded-xs shrink-0"
                style={{ backgroundColor: entry.color || '#6366F1' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono font-semibold tabular-nums text-white">{entry.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsPage({ analytics, loading, onNavigate }: AnalyticsPageProps) {
  if (loading && !analytics) {
    return (
      <div className="space-y-6">
        <SkeletonBlock className="h-28 w-full rounded-2xl" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SkeletonBlock className="h-72" />
          <SkeletonBlock className="h-72" />
        </div>
      </div>
    );
  }

  const data = analytics;
  const isEmpty = !data || (data.total_meetings === 0 && data.total_tasks === 0);

  if (isEmpty) {
    return (
      <div className="space-y-6">
        <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 p-6">
          <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
          <div className="relative">
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">Analytics</h2>
            <p className="mt-1 text-sm text-slate-300">
              Meeting velocity, task completion rates, and priority distribution powered by your SQLite database.
            </p>
          </div>
        </div>

        <EmptyState
          icon={BarChart3}
          title="No analytics data available yet"
          description="Analyze at least one meeting transcript to unlock completion rates, priority breakdowns, and activity trend charts."
          action={
            <Button type="button" onClick={() => onNavigate('new-meeting')}>
              <FilePlus2 className="h-4 w-4" />
              <span>Analyze a Meeting</span>
            </Button>
          }
        />
      </div>
    );
  }

  const nonZeroStatus = data.tasks_by_status.filter((s) => s.value > 0);
  const totalStatusValue = nonZeroStatus.reduce((sum, s) => sum + s.value, 0);

  const kpiCards = [
    { label: 'Analyzed Meetings', value: data.analyzed_meetings, accent: 'indigo' as const, color: 'text-indigo-700' },
    { label: 'Total Tasks', value: data.total_tasks, accent: 'violet' as const, color: 'text-violet-700' },
    { label: 'Completed Tasks', value: data.completed_tasks, accent: 'emerald' as const, color: 'text-emerald-700' },
    { label: 'Pending Tasks', value: data.pending_tasks, accent: 'amber' as const, color: 'text-amber-700' },
    { label: 'Overdue Tasks', value: data.overdue_tasks, accent: 'rose' as const, color: 'text-rose-700' },
    { label: 'Need Clarification', value: data.clarification_tasks, accent: 'amber' as const, color: 'text-orange-700' },
    { label: 'Completion Rate', value: `${data.completion_percentage}%`, accent: 'cyan' as const, color: 'text-cyan-700' },
  ];

  return (
    <div className="space-y-6">
      {/* Technical Header */}
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-md">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div
          className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-fuchsia-500/15 blur-3xl pointer-events-none"
          aria-hidden="true"
        />
        <div className="relative p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              Workspace Analytics
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              Real-time metrics computed directly from saved meetings, extracted decisions, and tracked action items.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-cyan-200 shrink-0">
            <span>{data.analyzed_meetings} meetings</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span>{data.total_tasks} tasks</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="text-emerald-300 font-semibold">{data.completion_percentage}% complete</span>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-4">
        {kpiCards.map((item) => (
          <Card key={item.label} accent={item.accent}>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500">{item.label}</span>
              <div className={`mt-1.5 font-display text-2xl font-bold tabular-nums ${item.color}`}>
                {item.value}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Task Completion Donut + Priority Distribution Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card accent="emerald">
          <div className="p-6">
            <h3 className="font-display text-base font-semibold text-slate-900 mb-4">
              Task Completion Overview
            </h3>
            {nonZeroStatus.length === 0 ? (
              <div className="h-64 flex items-center justify-center text-sm text-slate-500">
                No tasks recorded yet.
              </div>
            ) : (
              <>
                <div className="relative h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={nonZeroStatus}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={58}
                        outerRadius={86}
                        paddingAngle={3}
                        strokeWidth={0}
                      >
                        {nonZeroStatus.map((entry) => (
                          <Cell key={entry.name} fill={STATUS_COLORS[entry.name] || '#64748B'} />
                        ))}
                      </Pie>
                      <Tooltip content={<AnalyticsTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                      {data.completion_percentage}%
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">Completed</span>
                  </div>
                </div>

                {totalStatusValue > 0 && (
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 flex">
                    {nonZeroStatus.map((s) => (
                      <div
                        key={s.name}
                        style={{
                          width: `${(s.value / totalStatusValue) * 100}%`,
                          backgroundColor: STATUS_COLORS[s.name] || '#64748B',
                        }}
                      />
                    ))}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                  {nonZeroStatus.map((s) => (
                    <div key={s.name} className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-xs"
                        style={{ backgroundColor: STATUS_COLORS[s.name] || '#64748B' }}
                      />
                      <span>{s.name}:</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">{s.value}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </Card>

        <Card accent="rose">
          <div className="p-6">
            <h3 className="font-display text-base font-semibold text-slate-900 mb-4">
              Priority Distribution
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.tasks_by_priority} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip content={<AnalyticsTooltip />} />
                  <Bar dataKey="value" name="Tasks" radius={[8, 8, 0, 0]} maxBarSize={56}>
                    {data.tasks_by_priority.map((entry) => (
                      <Cell key={entry.name} fill={PRIORITY_COLORS[entry.name] || '#4F46E5'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Card>
      </div>

      {/* Task Status Distribution Bar + Meeting Activity Area Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card accent="violet">
          <div className="p-6">
            <h3 className="font-display text-base font-semibold text-slate-900 mb-4">
              Task Status Distribution
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.tasks_by_status} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip content={<AnalyticsTooltip />} />
                  <Bar dataKey="value" name="Tasks" radius={[8, 8, 0, 0]} maxBarSize={48}>
                    {data.tasks_by_status.map((entry) => (
                      <Cell key={entry.name} fill={STATUS_COLORS[entry.name] || '#4F46E5'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Card>

        <Card accent="cyan">
          <div className="p-6">
            <h3 className="font-display text-base font-semibold text-slate-900 mb-4">
              Meeting Activity Over Time
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.meeting_activity} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="analyticsMeetingsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="analyticsTasksFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip content={<AnalyticsTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="meetings"
                    name="Meetings"
                    stroke="#4F46E5"
                    strokeWidth={2.5}
                    fill="url(#analyticsMeetingsFill)"
                    dot={{ r: 3.5, fill: '#4F46E5', strokeWidth: 2, stroke: '#fff' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="action_items"
                    name="Action Items"
                    stroke="#06B6D4"
                    strokeWidth={2.5}
                    fill="url(#analyticsTasksFill)"
                    dot={{ r: 3.5, fill: '#06B6D4', strokeWidth: 2, stroke: '#fff' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
