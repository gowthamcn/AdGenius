import {
  FilePlus2,
  FolderKanban,
  FolderOpen,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../services/api';
import type { DateFormatPreference, MeetingListItem } from '../types/meeting';
import { formatDisplayDate } from '../utils/formatters';
import { ConfirmModal } from './ConfirmModal';
import { Button, Card, EmptyState, SkeletonBlock, Tooltip } from './ui/DesignSystem';
import { useToast } from './ui/ToastProvider';

interface AllMeetingsPageProps {
  globalSearchQuery: string;
  dateFormat: DateFormatPreference;
  onOpenMeeting: (meetingId: number) => void;
  onNewMeeting: () => void;
  onDataChanged: () => void;
}

export function AllMeetingsPage({
  globalSearchQuery,
  dateFormat,
  onOpenMeeting,
  onNewMeeting,
  onDataChanged,
}: AllMeetingsPageProps) {
  const { showToast } = useToast();
  const [meetings, setMeetings] = useState<MeetingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(globalSearchQuery);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [deletingMeeting, setDeletingMeeting] = useState<MeetingListItem | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSearch(globalSearchQuery);
  }, [globalSearchQuery]);

  const loadMeetings = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMeetings({
        search: search || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      });
      setMeetings(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load meetings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeetings();
  }, [search, dateFrom, dateTo]);

  const handleDelete = async () => {
    if (!deletingMeeting) return;
    setBusyId(deletingMeeting.id);
    try {
      const deletedTitle = deletingMeeting.title;
      await api.deleteMeeting(deletingMeeting.id);
      setDeletingMeeting(null);
      await loadMeetings();
      onDataChanged();
      showToast({
        variant: 'info',
        title: 'Meeting deleted',
        description: `"${deletedTitle}" and its linked records were removed.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete meeting.';
      setError(msg);
      showToast({ variant: 'error', title: 'Delete failed', description: msg });
    } finally {
      setBusyId(null);
    }
  };

  const handleReopenAnalysis = async (meetingId: number) => {
    setBusyId(meetingId);
    setError(null);
    try {
      await api.analyzeMeeting(meetingId);
      await loadMeetings();
      onDataChanged();
      showToast({ variant: 'success', title: 'Meeting analysis complete' });
      onOpenMeeting(meetingId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to re-analyze meeting.';
      setError(msg);
      await loadMeetings().catch(() => {});
      showToast({ variant: 'error', title: 'Analysis retry failed', description: msg });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Midnight Technical Header */}
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-md">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div className="relative p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">All Meetings</h2>
            <p className="mt-1 text-sm text-slate-300">
              Browse previously analyzed meetings, review clarifications, or reopen analysis.
            </p>
          </div>
          <Button type="button" variant="cyan" onClick={onNewMeeting}>
            <FilePlus2 className="h-4 w-4" />
            <span>New Meeting</span>
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card accent="indigo">
        <div className="p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="h-4 w-4 text-indigo-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search meeting title, type, or summary..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
            />
          </div>
          <div>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Filter from date"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Filter to date"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
            />
            {(dateFrom || dateTo || search) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setDateFrom('');
                  setDateTo('');
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </div>
      </Card>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-44" />
          ))}
        </div>
      ) : meetings.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No meetings found"
          description="Create a new meeting or adjust your search and date filters."
          action={
            <Button type="button" onClick={onNewMeeting}>
              <FilePlus2 className="h-4 w-4" />
              <span>Analyze New Meeting</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {meetings.map((m) => (
            <Card
              key={m.id}
              hoverable
              accent={
                m.analysis_status === 'completed'
                  ? 'indigo'
                  : m.analysis_status === 'failed'
                    ? 'rose'
                    : 'amber'
              }
              className="flex flex-col justify-between"
            >
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenMeeting(m.id)}
                      className="text-left font-display text-base font-semibold text-slate-900 hover:text-indigo-600 transition-colors"
                    >
                      {m.title}
                    </button>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium capitalize whitespace-nowrap shrink-0 ${
                        m.analysis_status === 'completed'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : m.analysis_status === 'failed'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {m.analysis_status}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-2">
                    <span className="font-mono tabular-nums">
                      {formatDisplayDate(m.meeting_date, dateFormat)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{m.meeting_type}</span>
                    {m.is_demo === 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-violet-700">Demo Data</span>
                      </>
                    )}
                  </p>

                  {m.summary ? (
                    <p className="mt-2.5 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {m.summary}
                    </p>
                  ) : m.analysis_status === 'failed' && m.analysis_error ? (
                    <p className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50/80 px-2.5 py-1.5 text-xs text-rose-800 line-clamp-2 leading-relaxed">
                      {m.analysis_error}
                    </p>
                  ) : null}
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 text-xs text-slate-600 font-mono tabular-nums">
                    <span className="text-sky-700 font-medium">{m.participant_count} people</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-indigo-700 font-medium">{m.action_item_count} tasks</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-violet-700 font-medium">{m.decision_count} decisions</span>
                    {m.unresolved_clarification_count > 0 && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="font-semibold text-orange-600">
                          {m.unresolved_clarification_count} questions
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button type="button" size="sm" onClick={() => onOpenMeeting(m.id)}>
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Open</span>
                    </Button>
                    <Tooltip label={m.analysis_status === 'failed' ? 'Retry Ollama analysis' : 'Re-run Ollama analysis'}>
                      <Button
                        type="button"
                        variant={m.analysis_status === 'failed' ? 'primary' : 'secondary'}
                        size="sm"
                        disabled={busyId === m.id}
                        onClick={() => handleReopenAnalysis(m.id)}
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${busyId === m.id ? 'animate-spin' : ''}`} />
                        <span>
                          {busyId === m.id
                            ? 'Retrying...'
                            : m.analysis_status === 'failed'
                              ? 'Retry Analysis'
                              : 'Re-analyze'}
                        </span>
                      </Button>
                    </Tooltip>
                    <Tooltip label="Delete meeting">
                      <button
                        type="button"
                        onClick={() => setDeletingMeeting(m)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                        aria-label={`Delete ${m.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deletingMeeting)}
        title="Delete Meeting"
        description={`Are you sure you want to delete "${deletingMeeting?.title}" along with all its decisions, action items, and clarifications?`}
        confirmLabel="Delete Meeting"
        busy={busyId === deletingMeeting?.id}
        onConfirm={handleDelete}
        onCancel={() => setDeletingMeeting(null)}
      />
    </div>
  );
}
