import {
  AlertCircle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import type { ActionItem, DateFormatPreference } from '../types/meeting';
import { formatDisplayDate, isTaskOverdue, toLocalIsoDate } from '../utils/formatters';
import { StatusIndicator } from './StatusIndicator';
import { AvatarInitials, Button, Card, PriorityBadge, SkeletonBlock } from './ui/DesignSystem';

interface CalendarPageProps {
  dateFormat: DateFormatPreference;
  onOpenMeeting: (meetingId: number) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_LABELS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function CalendarPage({ dateFormat, onOpenMeeting }: CalendarPageProps) {
  const [tasks, setTasks] = useState<ActionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'monthly' | 'weekly'>('monthly');
  const [showCompleted, setShowCompleted] = useState(true);
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [selectedTask, setSelectedTask] = useState<ActionItem | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .getActionItems({ deadline: 'has_deadline', sort: 'due_date_asc' })
      .then((res) => setTasks(res.items))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const visibleTasks = useMemo(
    () => (showCompleted ? tasks : tasks.filter((t) => t.status !== 'Completed')),
    [tasks, showCompleted]
  );

  const tasksByDate = useMemo(() => {
    const map = new Map<string, ActionItem[]>();
    for (const t of visibleTasks) {
      if (!t.due_date) continue;
      const list = map.get(t.due_date) || [];
      list.push(t);
      map.set(t.due_date, list);
    }
    return map;
  }, [visibleTasks]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const todayIso = toLocalIsoDate();

  const monthCells = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ iso: string; dayNum: number; inMonth: boolean }> = [];

    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthDays - i);
      cells.push({
        iso: toLocalIsoDate(d),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      cells.push({
        iso: toLocalIsoDate(d),
        dayNum: day,
        inMonth: true,
      });
    }

    let nextDay = 1;
    while (cells.length % 7 !== 0) {
      const d = new Date(year, month + 1, nextDay++);
      cells.push({
        iso: toLocalIsoDate(d),
        dayNum: d.getDate(),
        inMonth: false,
      });
    }

    return cells;
  }, [year, month]);

  const weekDays = useMemo(() => {
    const start = new Date(currentDate);
    start.setDate(currentDate.getDate() - currentDate.getDay());
    return Array.from({ length: 7 }).map((_, idx) => {
      const d = new Date(start);
      d.setDate(start.getDate() + idx);
      return {
        iso: toLocalIsoDate(d),
        label: `${WEEKDAYS[d.getDay()]} · ${d.getDate()} ${MONTH_LABELS[d.getMonth()].slice(0, 3)}`,
      };
    });
  }, [currentDate]);

  const overdueList = visibleTasks.filter((t) => isTaskOverdue(t));
  const upcomingList = visibleTasks.filter((t) => !isTaskOverdue(t) && t.status !== 'Completed');
  const completedList = visibleTasks.filter((t) => t.status === 'Completed');

  const stepPeriod = (dir: -1 | 1) => {
    const next = new Date(currentDate);
    if (viewMode === 'monthly') {
      next.setMonth(next.getMonth() + dir);
    } else {
      next.setDate(next.getDate() + dir * 7);
    }
    setCurrentDate(next);
  };

  return (
    <div className="space-y-6">
      {/* Midnight Technical Header */}
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-md">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div className="relative p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              Deadline Calendar
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              Displays only explicitly stated or user-confirmed task deadlines.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={showCompleted}
                onChange={(e) => setShowCompleted(e.target.checked)}
                className="rounded border-slate-400 text-cyan-500 focus:ring-cyan-400"
              />
              <span>Show Completed</span>
            </label>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-900/70 border border-slate-700/80">
              <button
                type="button"
                onClick={() => setViewMode('monthly')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'monthly'
                    ? 'bg-gradient-to-r from-indigo-500 to-cyan-500 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Monthly View
              </button>
              <button
                type="button"
                onClick={() => setViewMode('weekly')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'weekly'
                    ? 'bg-gradient-to-r from-indigo-500 to-cyan-500 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Weekly List
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <Card accent="spectrum" className="xl:col-span-2">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80">
            <div className="flex items-center gap-2">
              <CalendarIcon className="h-4 w-4 text-indigo-600" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                {MONTH_LABELS[month]} {year}
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <Button type="button" variant="secondary" size="sm" onClick={() => setCurrentDate(new Date())}>
                Today
              </Button>
              <button
                type="button"
                onClick={() => stepPeriod(-1)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                aria-label="Previous period"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => stepPeriod(1)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                aria-label="Next period"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-6">
              <SkeletonBlock className="h-96 w-full" />
            </div>
          ) : viewMode === 'monthly' ? (
            <div>
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/90">
                {WEEKDAYS.map((wd) => (
                  <div
                    key={wd}
                    className="py-2 text-center text-xs font-semibold text-slate-600"
                  >
                    {wd}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
                {monthCells.map((cell) => {
                  const dayTasks = tasksByDate.get(cell.iso) || [];
                  const isToday = cell.iso === todayIso;
                  return (
                    <div
                      key={cell.iso}
                      className={`min-h-24 p-2 ${
                        isToday
                          ? 'bg-indigo-50/45'
                          : cell.inMonth
                            ? 'bg-white'
                            : 'bg-slate-50/75'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded ${
                            isToday
                              ? 'bg-gradient-to-r from-indigo-600 to-cyan-600 text-white font-semibold shadow-2xs'
                              : cell.inMonth
                                ? 'text-slate-700'
                                : 'text-slate-400'
                          }`}
                        >
                          {cell.dayNum}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {dayTasks.slice(0, 3).map((t) => {
                          const overdue = isTaskOverdue(t);
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setSelectedTask(t)}
                              className={`w-full text-left rounded px-1.5 py-1 text-[11px] font-medium truncate border transition-colors ${
                                t.status === 'Completed'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : overdue
                                    ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                              }`}
                            >
                              {t.title}
                            </button>
                          );
                        })}
                        {dayTasks.length > 3 && (
                          <p className="text-[10px] font-mono text-indigo-600 pl-1 tabular-nums">
                            +{dayTasks.length - 3} more
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {weekDays.map((wd) => {
                const dayTasks = tasksByDate.get(wd.iso) || [];
                const isToday = wd.iso === todayIso;
                return (
                  <div key={wd.iso} className="p-4 flex flex-col sm:flex-row sm:items-start gap-4">
                    <div className="w-40 shrink-0">
                      <span
                        className={`text-xs font-mono font-semibold ${
                          isToday ? 'text-indigo-600' : 'text-slate-700'
                        }`}
                      >
                        {wd.label}
                      </span>
                    </div>
                    <div className="flex-1 space-y-2">
                      {dayTasks.length === 0 ? (
                        <p className="text-xs text-slate-400">No confirmed deadlines</p>
                      ) : (
                        dayTasks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSelectedTask(t)}
                            className="w-full text-left rounded-lg border border-slate-200 px-3 py-2 hover:bg-indigo-50/40 flex items-center justify-between gap-3 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 truncate">{t.title}</p>
                              <p className="text-xs text-slate-500">
                                {t.assigned_to || 'Unassigned'} · {t.meeting_title}
                              </p>
                            </div>
                            <StatusIndicator status={t.status} overdue={isTaskOverdue(t)} />
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card accent="rose">
            <div className="p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-rose-700 flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4" />
                <span>Overdue Tasks ({overdueList.length})</span>
              </h3>
              {overdueList.length === 0 ? (
                <p className="text-xs text-slate-500">No overdue tasks.</p>
              ) : (
                <div className="space-y-2">
                  {overdueList.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTask(t)}
                      className="w-full text-left rounded-lg border border-rose-200 bg-rose-50/60 p-2.5 hover:bg-rose-50 transition-colors"
                    >
                      <p className="text-xs font-semibold text-slate-900 truncate">{t.title}</p>
                      <p className="text-[11px] text-rose-700 font-mono tabular-nums mt-0.5">
                        Due {formatDisplayDate(t.due_date, dateFormat)} · {t.assigned_to || 'Unassigned'}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card accent="cyan">
            <div className="p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Upcoming Deadlines ({upcomingList.length})
              </h3>
              {upcomingList.length === 0 ? (
                <p className="text-xs text-slate-500">No upcoming deadlines scheduled.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {upcomingList.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTask(t)}
                      className="w-full text-left rounded-lg border border-slate-200 p-2.5 hover:border-cyan-300 hover:bg-cyan-50/40 transition-colors"
                    >
                      <p className="text-xs font-semibold text-slate-900 truncate">{t.title}</p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {formatDisplayDate(t.due_date, dateFormat)} · {t.assigned_to || 'Unassigned'}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {showCompleted && (
            <Card accent="emerald">
              <div className="p-5 space-y-2">
                <h3 className="font-display text-sm font-semibold text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Completed Tasks ({completedList.length})</span>
                </h3>
                {completedList.length === 0 ? (
                  <p className="text-xs text-slate-500">No completed tasks with deadlines.</p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {completedList.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedTask(t)}
                        className="w-full text-left text-xs text-slate-600 hover:text-emerald-700 py-1 truncate block"
                      >
                        ✓ {t.title} ({formatDisplayDate(t.due_date, dateFormat)})
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>

      {selectedTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="h-[3px] w-full spectrum-bar" aria-hidden="true" />
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {selectedTask.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedTask.meeting_title || `Meeting #${selectedTask.meeting_id}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTask(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {selectedTask.description && (
                <p className="text-sm text-slate-600">{selectedTask.description}</p>
              )}
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-indigo-50/40 border border-indigo-100 p-3.5 text-xs">
                <div>
                  <span className="text-slate-500">Assignee</span>
                  <div className="mt-1 flex items-center gap-1.5 font-medium text-slate-900">
                    {selectedTask.assigned_to ? (
                      <>
                        <AvatarInitials name={selectedTask.assigned_to} size="xs" />
                        <span>{selectedTask.assigned_to}</span>
                      </>
                    ) : (
                      <span>Unassigned</span>
                    )}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Deadline</span>
                  <p className="font-mono font-medium text-slate-900 mt-1">
                    {formatDisplayDate(selectedTask.due_date, dateFormat)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Priority</span>
                  <div className="mt-1">
                    <PriorityBadge priority={selectedTask.priority} />
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Status</span>
                  <div className="mt-1">
                    <StatusIndicator status={selectedTask.status} overdue={isTaskOverdue(selectedTask)} />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button type="button" variant="secondary" size="sm" onClick={() => setSelectedTask(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const id = selectedTask.meeting_id;
                    setSelectedTask(null);
                    onOpenMeeting(id);
                  }}
                >
                  Open Meeting Report
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
