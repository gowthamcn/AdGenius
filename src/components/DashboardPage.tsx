import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Clock,
  FilePlus2,
  FolderKanban,
  HelpCircle,
  ListChecks,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnalyticsData, AppPage, DateFormatPreference } from '../types/meeting';
import { formatDisplayDate } from '../utils/formatters';
import { StatusIndicator } from './StatusIndicator';
import { Button, Card, EmptyState, SkeletonBlock, type CardAccent } from './ui/DesignSystem';

interface DashboardPageProps {
  analytics: AnalyticsData | null;
  loading: boolean;
  dateFormat: DateFormatPreference;
  onNavigate: (page: AppPage, options?: { meetingId?: number; tab?: string }) => void;
}

const STATUS_COLORS: Record<string, string> = {
  Completed: '#10B981',
  'In Progress': '#4F46E5',
  Pending: '#F59E0B',
  'Needs Clarification': '#F97316',
  Blocked: '#F43F5E',
};

function TechChartTooltip({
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

export function DashboardPage({
  analytics,
  loading,
  dateFormat,
  onNavigate,
}: DashboardPageProps) {
  if (loading && !analytics) {
    return (
      <div className="space-y-6">
        <SkeletonBlock className="h-32 w-full rounded-2xl" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <SkeletonBlock key={idx} className="h-24" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SkeletonBlock className="h-72" />
          <SkeletonBlock className="h-72" />
        </div>
      </div>
    );
  }

  const stats = analytics ?? {
    total_meetings: 0,
    analyzed_meetings: 0,
    total_tasks: 0,
    completed_tasks: 0,
    pending_tasks: 0,
    in_progress_tasks: 0,
    blocked_tasks: 0,
    overdue_tasks: 0,
    clarification_tasks: 0,
    unresolved_clarifications: 0,
    completion_percentage: 0,
    tasks_by_priority: [],
    tasks_by_status: [],
    meeting_activity: [],
    upcoming_deadlines: [],
    recent_meetings: [],
  };

  const kpis: Array<{
    label: string;
    value: number;
    icon: typeof FolderKanban;
    iconGradient: string;
    topAccent: string;
    valueHover: string;
    onClick: () => void;
  }> = [
    {
      label: 'Total Meetings',
      value: stats.total_meetings,
      icon: FolderKanban,
      iconGradient: 'bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm shadow-indigo-500/25',
      topAccent: 'bg-gradient-to-r from-indigo-500 to-blue-500',
      valueHover: 'group-hover:text-indigo-700',
      onClick: () => onNavigate('meetings'),
    },
    {
      label: 'Total Tasks',
      value: stats.total_tasks,
      icon: ListChecks,
      iconGradient: 'bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm shadow-violet-500/25',
      topAccent: 'bg-gradient-to-r from-violet-500 to-purple-500',
      valueHover: 'group-hover:text-violet-700',
      onClick: () => onNavigate('action-items'),
    },
    {
      label: 'Completed Tasks',
      value: stats.completed_tasks,
      icon: CheckCircle2,
      iconGradient: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25',
      topAccent: 'bg-gradient-to-r from-emerald-500 to-teal-500',
      valueHover: 'group-hover:text-emerald-700',
      onClick: () => onNavigate('action-items'),
    },
    {
      label: 'Pending Tasks',
      value: stats.pending_tasks,
      icon: Clock,
      iconGradient: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25',
      topAccent: 'bg-gradient-to-r from-amber-500 to-orange-500',
      valueHover: 'group-hover:text-amber-700',
      onClick: () => onNavigate('action-items'),
    },
    {
      label: 'Overdue Tasks',
      value: stats.overdue_tasks,
      icon: AlertCircle,
      iconGradient: 'bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm shadow-rose-500/25',
      topAccent: 'bg-gradient-to-r from-rose-500 to-red-500',
      valueHover: 'group-hover:text-rose-700',
      onClick: () => onNavigate('action-items'),
    },
    {
      label: 'Needs Clarification',
      value: stats.clarification_tasks,
      icon: HelpCircle,
      iconGradient: 'bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-sm shadow-cyan-500/25',
      topAccent: 'bg-gradient-to-r from-cyan-500 to-sky-500',
      valueHover: 'group-hover:text-cyan-700',
      onClick: () => onNavigate('action-items'),
    },
  ];

  const nonZeroStatusData = stats.tasks_by_status.filter((s) => s.value > 0);
  const totalStatusValue = nonZeroStatusData.reduce((acc, s) => acc + s.value, 0);

  return (
    <div className="space-y-6">
      {/* Technical Command Hero Header */}
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-md">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div
          className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-cyan-500/15 blur-3xl pointer-events-none"
          aria-hidden="true"
        />
        <div
          className="absolute -left-16 -bottom-24 h-56 w-56 rounded-full bg-violet-500/20 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-white">
              Welcome to MeetMind AI
            </h2>
            <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
              Convert raw meeting transcripts into structured summaries, verified decisions, tracked deadlines, and explicit ambiguity checks.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-cyan-200/90">
              <span>{stats.analyzed_meetings} analyzed meetings</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>{stats.total_tasks} extracted tasks</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>{stats.completion_percentage}% completion rate</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('action-items')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
            >
              <CheckSquare className="h-3.5 w-3.5 text-emerald-300" />
              <span>Action Items</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap"
            >
              <CalendarDays className="h-3.5 w-3.5 text-amber-300" />
              <span>Calendar</span>
            </button>
            <Button type="button" variant="cyan" size="md" onClick={() => onNavigate('new-meeting')}>
              <FilePlus2 className="h-4 w-4" />
              <span>New Meeting</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Empty State when no meetings exist */}
      {stats.total_meetings === 0 && (
        <EmptyState
          icon={FilePlus2}
          title="No meetings analyzed yet"
          description="Upload a PDF, DOCX, TXT, or CSV transcript, paste your meeting notes, or load one of the built-in demo meetings to generate structured decisions, action items, and clarification prompts."
          action={
            <Button type="button" onClick={() => onNavigate('new-meeting')}>
              <FilePlus2 className="h-4 w-4" />
              <span>Analyze First Meeting</span>
            </Button>
          }
        />
      )}

      {/* 6 Color-Coded KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={kpi.onClick}
              className="relative overflow-hidden text-left rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:border-indigo-200 hover:shadow-[0_6px_18px_rgba(79,70,229,0.08)] transition-all duration-150 group"
            >
              <div className={`h-[3px] w-full ${kpi.topAccent}`} aria-hidden="true" />
              <div className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 truncate">{kpi.label}</span>
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-lg shrink-0 ${kpi.iconGradient}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div
                  className={`mt-2.5 font-display text-2xl font-bold text-slate-900 tabular-nums transition-colors ${kpi.valueHover}`}
                >
                  {kpi.value}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Charts Row: Technical Area Chart + Task Completion Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Meeting Activity Area Chart */}
        <Card accent="indigo" className="flex flex-col">
          <div className="p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Meeting Activity Stream
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Meetings processed and action items extracted by date
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap"
              >
                View Analytics
              </button>
            </div>

            {stats.meeting_activity.length === 0 ? (
              <div className="h-60 flex items-center justify-center rounded-lg bg-slate-50/80 border border-dashed border-slate-200 text-sm text-slate-500">
                Activity trends appear once meetings are saved.
              </div>
            ) : (
              <>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={stats.meeting_activity}
                      margin={{ top: 10, right: 14, left: -18, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="dashMeetingsFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="dashTasksFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <Tooltip content={<TechChartTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="meetings"
                        name="Meetings"
                        stroke="#4F46E5"
                        strokeWidth={2.5}
                        fill="url(#dashMeetingsFill)"
                        dot={{ r: 3.5, fill: '#4F46E5', strokeWidth: 2, stroke: '#fff' }}
                        activeDot={{ r: 5 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="action_items"
                        name="Action Items"
                        stroke="#06B6D4"
                        strokeWidth={2.5}
                        fill="url(#dashTasksFill)"
                        dot={{ r: 3.5, fill: '#06B6D4', strokeWidth: 2, stroke: '#fff' }}
                        activeDot={{ r: 5 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-3 flex items-center justify-center gap-6 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600" />
                    <span>Meetings</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-cyan-500" />
                    <span>Action Items</span>
                  </span>
                </div>
              </>
            )}
          </div>
        </Card>

        {/* Task Completion Donut Chart */}
        <Card accent="emerald" className="flex flex-col">
          <div className="p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Task Completion Distribution
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {stats.completion_percentage}% completed across {stats.total_tasks} total tasks
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('action-items')}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap"
              >
                Manage Tasks
              </button>
            </div>

            {nonZeroStatusData.length === 0 ? (
              <div className="h-60 flex items-center justify-center rounded-lg bg-slate-50/80 border border-dashed border-slate-200 text-sm text-slate-500">
                Analyze a meeting to see task status distribution.
              </div>
            ) : (
              <>
                <div className="relative h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={nonZeroStatusData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={56}
                        outerRadius={82}
                        paddingAngle={3}
                        strokeWidth={0}
                      >
                        {nonZeroStatusData.map((entry) => (
                          <Cell key={entry.name} fill={STATUS_COLORS[entry.name] || '#64748B'} />
                        ))}
                      </Pie>
                      <Tooltip content={<TechChartTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                      {stats.completion_percentage}%
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">Complete</span>
                  </div>
                </div>

                {/* Proportional Multi-Color Distribution Bar */}
                {totalStatusValue > 0 && (
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 flex">
                    {nonZeroStatusData.map((s) => (
                      <div
                        key={s.name}
                        style={{
                          width: `${(s.value / totalStatusValue) * 100}%`,
                          backgroundColor: STATUS_COLORS[s.name] || '#64748B',
                        }}
                        title={`${s.name}: ${s.value}`}
                      />
                    ))}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                  {nonZeroStatusData.map((s) => (
                    <div key={s.name} className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-xs shrink-0"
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
      </div>

      {/* Upcoming Deadlines + Recent Meetings Table */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Recent Meetings Table */}
        <Card accent="spectrum" className="xl:col-span-2">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">Recent Meetings</h3>
              <p className="text-xs text-slate-500 mt-0.5">Latest processed transcripts in your workspace</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('meetings')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 whitespace-nowrap"
            >
              <span>All meetings</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {stats.recent_meetings.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No meetings recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-5">Meeting</th>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4 text-right">Tasks</th>
                    <th className="py-2.5 px-4 text-right">Decisions</th>
                    <th className="py-2.5 px-5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {stats.recent_meetings.map((m) => (
                    <tr
                      key={m.id}
                      onClick={() => onNavigate('meeting-detail', { meetingId: m.id })}
                      className="hover:bg-indigo-50/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-5">
                        <p className="font-medium text-slate-900 truncate max-w-[260px]">
                          {m.title}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {m.meeting_type}
                          {m.is_demo === 1 ? ' · Demo Data' : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDisplayDate(m.meeting_date, dateFormat)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-semibold text-indigo-700">
                        {m.action_item_count}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-semibold text-violet-700">
                        {m.decision_count}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${
                            m.analysis_status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : m.analysis_status === 'failed'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {m.analysis_status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Upcoming Deadlines */}
        <Card accent={'cyan' as CardAccent}>
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">Upcoming Deadlines</h3>
              <p className="text-xs text-slate-500 mt-0.5">Confirmed due dates</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-700 hover:text-cyan-800 whitespace-nowrap"
            >
              <span>Calendar</span>
              <CalendarClock className="h-3.5 w-3.5" />
            </button>
          </div>
          {stats.upcoming_deadlines.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No confirmed deadlines scheduled yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {stats.upcoming_deadlines.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() =>
                    onNavigate('meeting-detail', { meetingId: task.meeting_id, tab: 'action-items' })
                  }
                  className="w-full text-left px-5 py-3.5 hover:bg-cyan-50/40 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{task.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500 flex items-center gap-2">
                      <span className="truncate">{task.assigned_to || 'Unassigned'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0 text-slate-600">
                        {formatDisplayDate(task.due_date, dateFormat)}
                      </span>
                    </p>
                  </div>
                  <StatusIndicator status={task.status} overdue={Boolean(task.is_overdue)} />
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
