import {
  AlertCircle,
  Check,
  CheckCircle2,
  CheckSquare,
  Edit3,
  Eye,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../services/api';
import type {
  ActionItem,
  DateFormatPreference,
  MeetingListItem,
  PriorityLevel,
  TaskStatus,
} from '../types/meeting';
import { formatDisplayDate, isTaskOverdue } from '../utils/formatters';
import { ConfirmModal } from './ConfirmModal';
import { StatusIndicator } from './StatusIndicator';
import {
  AvatarInitials,
  Button,
  Card,
  EmptyState,
  PriorityBadge,
  SkeletonBlock,
  Tooltip,
} from './ui/DesignSystem';
import { useToast } from './ui/ToastProvider';

interface ActionItemsPageProps {
  globalSearchQuery: string;
  dateFormat: DateFormatPreference;
  onOpenMeeting: (meetingId: number, tab?: string) => void;
  onDataChanged: () => void;
}

export function ActionItemsPage({
  globalSearchQuery,
  dateFormat,
  onOpenMeeting,
  onDataChanged,
}: ActionItemsPageProps) {
  const { showToast } = useToast();
  const [items, setItems] = useState<ActionItem[]>([]);
  const [owners, setOwners] = useState<string[]>([]);
  const [meetings, setMeetings] = useState<MeetingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState(globalSearchQuery);
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [meetingFilter, setMeetingFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deadlineFilter, setDeadlineFilter] = useState('all');
  const [sortBy, setSortBy] = useState('due_date_asc');

  const [viewingTask, setViewingTask] = useState<ActionItem | null>(null);
  const [editingTask, setEditingTask] = useState<ActionItem | null>(null);
  const [deletingTask, setDeletingTask] = useState<ActionItem | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSearch(globalSearchQuery);
  }, [globalSearchQuery]);

  useEffect(() => {
    api
      .getMeetings()
      .then((res) => setMeetings(res.items))
      .catch(() => {});
  }, []);

  const loadTasks = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getActionItems({
        search: search || undefined,
        assigned_to: ownerFilter !== 'all' ? ownerFilter : undefined,
        meeting_id: meetingFilter !== 'all' ? Number(meetingFilter) : undefined,
        priority: priorityFilter !== 'all' ? priorityFilter : undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        deadline: deadlineFilter !== 'all' ? deadlineFilter : undefined,
        sort: sortBy,
      });
      setItems(res.items);
      setOwners(res.owners);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load action items.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTasks();
  }, [search, ownerFilter, meetingFilter, priorityFilter, statusFilter, deadlineFilter, sortBy]);

  const handleQuickStatusChange = async (task: ActionItem, nextStatus: TaskStatus) => {
    try {
      await api.updateActionItem(task.id, { status: nextStatus });
      await loadTasks();
      onDataChanged();
      showToast({
        variant: 'success',
        title: nextStatus === 'Completed' ? 'Task completed' : 'Task status updated',
        description: `"${task.title}" marked as ${nextStatus}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update task status.';
      setError(msg);
      showToast({ variant: 'error', title: 'Update failed', description: msg });
    }
  };

  const handleSaveEdit = async () => {
    if (!editingTask) return;
    setBusy(true);
    try {
      await api.updateActionItem(editingTask.id, {
        title: editingTask.title,
        description: editingTask.description,
        assigned_to: editingTask.assigned_to,
        due_date: editingTask.due_date,
        priority: editingTask.priority,
        status: editingTask.status,
      });
      setEditingTask(null);
      await loadTasks();
      onDataChanged();
      showToast({ variant: 'success', title: 'Action item saved' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save task.';
      setError(msg);
      showToast({ variant: 'error', title: 'Save failed', description: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTask) return;
    setBusy(true);
    try {
      await api.deleteActionItem(deletingTask.id);
      setDeletingTask(null);
      await loadTasks();
      onDataChanged();
      showToast({ variant: 'info', title: 'Action item deleted' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete task.';
      setError(msg);
      showToast({ variant: 'error', title: 'Delete failed', description: msg });
    } finally {
      setBusy(false);
    }
  };

  const completedCount = items.filter((i) => i.status === 'Completed').length;
  const overdueCount = items.filter((i) => isTaskOverdue(i)).length;
  const clarificationCount = items.filter((i) => i.status === 'Needs Clarification').length;

  return (
    <div className="space-y-6">
      {/* Midnight Technical Header */}
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-md">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div className="relative p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">Action Items</h2>
            <p className="mt-1 text-sm text-slate-300">
              Manage, filter, and complete tasks across all analyzed meetings. Overdue deadlines are flagged automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums shrink-0">
            <span className="text-emerald-300 font-semibold">{completedCount} completed</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="text-rose-300 font-semibold">{overdueCount} overdue</span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="text-amber-300 font-semibold">{clarificationCount} need clarification</span>
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <Card accent="indigo">
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="md:col-span-2 relative">
              <Search className="h-4 w-4 text-indigo-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tasks, owners, meetings..."
                className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              />
            </div>

            <select
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              aria-label="Filter by assigned person"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Owners</option>
              <option value="unassigned">Unassigned</option>
              {owners.map((owner) => (
                <option key={owner} value={owner}>
                  {owner}
                </option>
              ))}
            </select>

            <select
              value={meetingFilter}
              onChange={(e) => setMeetingFilter(e.target.value)}
              aria-label="Filter by meeting"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Meetings</option>
              {meetings.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.title}
                </option>
              ))}
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              aria-label="Filter by priority"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Priorities</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Completed">Completed</option>
              <option value="Overdue">Overdue</option>
              <option value="Needs Clarification">Needs Clarification</option>
              <option value="Blocked">Blocked</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={deadlineFilter}
                onChange={(e) => setDeadlineFilter(e.target.value)}
                aria-label="Filter by deadline"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="all">All Deadlines</option>
                <option value="overdue">Overdue Only</option>
                <option value="upcoming">Upcoming Deadlines</option>
                <option value="has_deadline">Has Confirmed Date</option>
                <option value="unscheduled">Unscheduled / Missing Date</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort action items"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="due_date_asc">Sort: Due Date (Soonest)</option>
                <option value="due_date_desc">Sort: Due Date (Latest)</option>
                <option value="priority">Sort: Priority (High to Low)</option>
                <option value="created_desc">Sort: Recently Added</option>
              </select>
            </div>

            <span className="text-xs font-mono tabular-nums text-indigo-700 font-medium">
              Showing {items.length} task{items.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </Card>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Task Table */}
      {loading ? (
        <Card className="p-4 space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-10 w-full" />
          ))}
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={CheckSquare}
          title="No action items match your filters"
          description="Try clearing your filters or analyze a new meeting transcript to extract tasks."
        />
      ) : (
        <Card accent="emerald">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                  <th className="py-3 pl-4 pr-2 w-10">Done</th>
                  <th className="py-3 px-4">Task</th>
                  <th className="py-3 px-4">Meeting</th>
                  <th className="py-3 px-4">Assignee</th>
                  <th className="py-3 px-4">Deadline</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {items.map((task) => {
                  const overdue = isTaskOverdue(task);
                  const isCompleted = task.status === 'Completed';
                  return (
                    <tr
                      key={task.id}
                      className={`transition-colors ${
                        overdue ? 'bg-rose-50/35 hover:bg-rose-50/60' : 'hover:bg-indigo-50/35'
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2">
                        <Tooltip label={isCompleted ? 'Reopen task' : 'Mark completed'}>
                          <button
                            type="button"
                            onClick={() =>
                              handleQuickStatusChange(task, isCompleted ? 'Pending' : 'Completed')
                            }
                            aria-label={isCompleted ? `Mark ${task.title} pending` : `Mark ${task.title} completed`}
                            className={`flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
                              isCompleted
                                ? 'bg-gradient-to-br from-emerald-500 to-teal-600 border-emerald-600 text-white shadow-2xs'
                                : 'border-slate-300 bg-white hover:border-indigo-500 text-transparent'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <button
                          type="button"
                          onClick={() => setViewingTask(task)}
                          className={`text-left font-medium transition-colors ${
                            isCompleted
                              ? 'text-slate-500 line-through hover:text-slate-700'
                              : 'text-slate-900 hover:text-indigo-600'
                          }`}
                        >
                          {task.title}
                        </button>
                      </td>
                      <td className="py-3 px-4 max-w-[180px]">
                        <button
                          type="button"
                          onClick={() => onOpenMeeting(task.meeting_id, 'action-items')}
                          className="text-xs text-indigo-600 hover:text-indigo-700 font-medium truncate block max-w-full"
                        >
                          {task.meeting_title || `Meeting #${task.meeting_id}`}
                        </button>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {task.assigned_to ? (
                          <div className="inline-flex items-center gap-2 text-slate-700">
                            <AvatarInitials name={task.assigned_to} size="xs" />
                            <span className="text-sm">{task.assigned_to}</span>
                          </div>
                        ) : (
                          <span className="text-xs text-orange-700 italic">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-xs tabular-nums">
                        {task.due_date ? (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              overdue ? 'text-rose-700 font-semibold' : 'text-slate-700'
                            }`}
                          >
                            {overdue && <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                            <span>{formatDisplayDate(task.due_date, dateFormat)}</span>
                          </span>
                        ) : task.original_deadline_text ? (
                          <span className="text-orange-700 font-sans">"{task.original_deadline_text}"</span>
                        ) : (
                          <span className="text-slate-400 font-sans">Unscheduled</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <PriorityBadge priority={task.priority} />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <StatusIndicator status={task.status} overdue={overdue} />
                          <select
                            value={task.status}
                            onChange={(e) => handleQuickStatusChange(task, e.target.value as TaskStatus)}
                            aria-label={`Change status for ${task.title}`}
                            className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-xs text-slate-600"
                          >
                            <option value="Pending">Pending</option>
                            <option value="In Progress">In Progress</option>
                            <option value="Completed">Completed</option>
                            <option value="Needs Clarification">Needs Clarification</option>
                            <option value="Blocked">Blocked</option>
                          </select>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1">
                          <Tooltip label="View details">
                            <button
                              type="button"
                              onClick={() => setViewingTask(task)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              aria-label="View task details"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                          </Tooltip>
                          <Tooltip label="Edit task">
                            <button
                              type="button"
                              onClick={() => setEditingTask({ ...task })}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
                              aria-label="Edit task"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                          </Tooltip>
                          <Tooltip label="Delete task">
                            <button
                              type="button"
                              onClick={() => setDeletingTask(task)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                              aria-label="Delete task"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </Tooltip>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* View Task Details Modal */}
      {viewingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="h-[3px] w-full spectrum-bar" aria-hidden="true" />
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {viewingTask.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    From: {viewingTask.meeting_title || `Meeting #${viewingTask.meeting_id}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingTask(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {viewingTask.description && (
                <p className="text-sm text-slate-700 leading-relaxed">{viewingTask.description}</p>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-indigo-50/40 border border-indigo-100 p-4 text-xs">
                <div>
                  <span className="text-slate-500">Assigned To</span>
                  <div className="mt-1 flex items-center gap-2 font-medium text-slate-900">
                    {viewingTask.assigned_to ? (
                      <>
                        <AvatarInitials name={viewingTask.assigned_to} size="xs" />
                        <span>{viewingTask.assigned_to}</span>
                      </>
                    ) : (
                      <span className="text-orange-700 italic">Unassigned</span>
                    )}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Due Date</span>
                  <p className="font-mono font-medium text-slate-900 mt-1">
                    {formatDisplayDate(viewingTask.due_date, dateFormat)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Priority</span>
                  <div className="mt-1">
                    <PriorityBadge priority={viewingTask.priority} />
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Status</span>
                  <div className="mt-1">
                    <StatusIndicator status={viewingTask.status} overdue={isTaskOverdue(viewingTask)} />
                  </div>
                </div>
              </div>

              {viewingTask.evidence && (
                <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-600">
                  <span className="font-semibold text-slate-700">Transcript Excerpt:</span>{' '}
                  <span className="italic">"{viewingTask.evidence}"</span>
                </div>
              )}

              <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    const mId = viewingTask.meeting_id;
                    setViewingTask(null);
                    onOpenMeeting(mId, viewingTask.status === 'Needs Clarification' ? 'clarifications' : 'action-items');
                  }}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  Open Parent Meeting
                </button>
                <Button type="button" size="sm" onClick={() => setViewingTask(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Task Modal */}
      {editingTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="h-[3px] w-full spectrum-bar" aria-hidden="true" />
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-slate-900">Edit Action Item</h3>
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Task Title</label>
                  <input
                    type="text"
                    value={editingTask.title}
                    onChange={(e) => setEditingTask({ ...editingTask, title: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={editingTask.description || ''}
                    onChange={(e) => setEditingTask({ ...editingTask, description: e.target.value || null })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Assigned To</label>
                    <input
                      type="text"
                      value={editingTask.assigned_to || ''}
                      onChange={(e) => setEditingTask({ ...editingTask, assigned_to: e.target.value || null })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                    <input
                      type="date"
                      value={editingTask.due_date || ''}
                      onChange={(e) => setEditingTask({ ...editingTask, due_date: e.target.value || null })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                    <select
                      value={editingTask.priority}
                      onChange={(e) => setEditingTask({ ...editingTask, priority: e.target.value as PriorityLevel })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="High">High</option>
                      <option value="Medium">Medium</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                    <select
                      value={editingTask.status}
                      onChange={(e) => setEditingTask({ ...editingTask, status: e.target.value as TaskStatus })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="Pending">Pending</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Completed">Completed</option>
                      <option value="Needs Clarification">Needs Clarification</option>
                      <option value="Blocked">Blocked</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setEditingTask(null)}>
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={handleSaveEdit} disabled={busy}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{busy ? 'Saving...' : 'Save Changes'}</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deletingTask)}
        title="Delete Action Item"
        description={`Delete "${deletingTask?.title}" permanently?`}
        confirmLabel="Delete Task"
        busy={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingTask(null)}
      />
    </div>
  );
}
