import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CheckSquare,
  Download,
  Edit3,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  LayoutGrid,
  Loader2,
  Quote,
  RefreshCw,
  ScrollText,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../services/api';
import type {
  ActionItem,
  DateFormatPreference,
  MeetingBundle,
  PriorityLevel,
  TaskStatus,
} from '../types/meeting';
import { formatDisplayDate, isTaskOverdue } from '../utils/formatters';
import { ClarificationCenter } from './ClarificationCenter';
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

export type MeetingDetailTab =
  | 'overview'
  | 'summary'
  | 'decisions'
  | 'action-items'
  | 'clarifications'
  | 'participants'
  | 'transcript';

interface MeetingDetailPageProps {
  meetingId: number;
  initialTab?: MeetingDetailTab;
  dateFormat: DateFormatPreference;
  onBack: () => void;
  onDataChanged: () => void;
}

export function MeetingDetailPage({
  meetingId,
  initialTab = 'overview',
  dateFormat,
  onBack,
  onDataChanged,
}: MeetingDetailPageProps) {
  const { showToast } = useToast();
  const [bundle, setBundle] = useState<MeetingBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorRetryable, setErrorRetryable] = useState(true);
  const [activeTab, setActiveTab] = useState<MeetingDetailTab>(initialTab);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalyzeDetail, setReanalyzeDetail] = useState<string | null>(null);
  const [isRetryingStage, setIsRetryingStage] = useState(false);

  const [taskSearch, setTaskSearch] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState('all');
  const [editingTask, setEditingTask] = useState<ActionItem | null>(null);
  const [deletingTask, setDeletingTask] = useState<ActionItem | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [transcriptSearch, setTranscriptSearch] = useState('');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, meetingId]);

  const loadMeeting = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getMeeting(meetingId);
      setBundle(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load meeting report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeeting();
  }, [meetingId]);

  const handleReanalyze = async () => {
    setReanalyzing(true);
    setError(null);
    setErrorRetryable(true);
    setIsRetryingStage(false);
    setReanalyzeDetail('Connecting to local Ollama (qwen3:2b)...');
    try {
      const updated = await api.analyzeMeetingStream(meetingId, (ev) => {
        if (ev.detail) {
          setReanalyzeDetail(ev.detail);
        }
        if (ev.isRetrying) {
          setIsRetryingStage(true);
        } else if (ev.stage === 'understanding' && ev.status === 'completed') {
          setIsRetryingStage(false);
        }
      });
      setBundle(updated);
      onDataChanged();
      showToast({
        variant: 'success',
        title: 'Meeting analysis complete',
        description: 'Updated summary, decisions, action items, and clarifications.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Re-analysis failed.';
      const retryable = err instanceof ApiError ? err.retryable : true;
      setError(msg);
      setErrorRetryable(retryable);
      await loadMeeting().catch(() => {});
      showToast({
        variant: 'error',
        title: retryable ? 'Ollama AI unavailable or busy' : 'Analysis failed',
        description: msg,
      });
    } finally {
      setReanalyzing(false);
      setReanalyzeDetail(null);
      setIsRetryingStage(false);
    }
  };

  const handleQuickStatusChange = async (task: ActionItem, nextStatus: TaskStatus) => {
    try {
      await api.updateActionItem(task.id, { status: nextStatus });
      await loadMeeting();
      onDataChanged();
      showToast({
        variant: 'success',
        title: 'Task status updated',
        description: `"${task.title}" marked as ${nextStatus}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update status.';
      showToast({ variant: 'error', title: 'Update failed', description: msg });
    }
  };

  const handleSaveTask = async () => {
    if (!editingTask) return;
    setSavingTask(true);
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
      await loadMeeting();
      onDataChanged();
      showToast({ variant: 'success', title: 'Action item updated' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update task.';
      setError(msg);
      showToast({ variant: 'error', title: 'Update failed', description: msg });
    } finally {
      setSavingTask(false);
    }
  };

  const handleDeleteTask = async () => {
    if (!deletingTask) return;
    setSavingTask(true);
    try {
      await api.deleteActionItem(deletingTask.id);
      setDeletingTask(null);
      await loadMeeting();
      onDataChanged();
      showToast({ variant: 'info', title: 'Action item deleted' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete task.';
      setError(msg);
      showToast({ variant: 'error', title: 'Delete failed', description: msg });
    } finally {
      setSavingTask(false);
    }
  };

  const filteredTasks = useMemo(() => {
    if (!bundle) return [];
    return bundle.action_items.filter((t) => {
      const matchesSearch =
        !taskSearch.trim() ||
        t.title.toLowerCase().includes(taskSearch.toLowerCase()) ||
        (t.assigned_to || '').toLowerCase().includes(taskSearch.toLowerCase());
      const matchesStatus = taskStatusFilter === 'all' || t.status === taskStatusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [bundle, taskSearch, taskStatusFilter]);

  if (loading && !bundle) {
    return (
      <div className="space-y-6">
        <SkeletonBlock className="h-28 w-full rounded-2xl" />
        <SkeletonBlock className="h-10 w-full" />
        <SkeletonBlock className="h-72 w-full" />
      </div>
    );
  }

  if (!bundle) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Meeting report unavailable"
        description={error || 'The requested meeting could not be found.'}
        action={
          <Button type="button" onClick={onBack}>
            Back to All Meetings
          </Button>
        }
      />
    );
  }

  const { meeting, summary, participants, decisions, action_items, clarifications } = bundle;
  const completedCount = action_items.filter((a) => a.status === 'Completed').length;
  const pendingCount = action_items.filter((a) => a.status === 'Pending' || a.status === 'In Progress').length;
  const unresolvedClarificationsCount = clarifications.filter((c) => c.status === 'Unresolved').length;

  const tabs: Array<{
    id: MeetingDetailTab;
    label: string;
    icon: typeof LayoutGrid;
    iconColor: string;
    count?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid, iconColor: 'text-indigo-600' },
    { id: 'summary', label: 'Summary', icon: FileText, iconColor: 'text-cyan-600' },
    { id: 'decisions', label: 'Decisions', icon: FileCheck2, iconColor: 'text-violet-600', count: decisions.length },
    { id: 'action-items', label: 'Action Items', icon: CheckSquare, iconColor: 'text-emerald-600', count: action_items.length },
    {
      id: 'clarifications',
      label: 'Clarifications',
      icon: HelpCircle,
      iconColor: 'text-orange-600',
      count: unresolvedClarificationsCount,
    },
    { id: 'participants', label: 'Participants', icon: Users, iconColor: 'text-sky-600', count: participants.length },
    { id: 'transcript', label: 'Transcript', icon: ScrollText, iconColor: 'text-slate-600' },
  ];

  const renderHighlightedTranscript = () => {
    const text = meeting.original_transcript;
    const query = transcriptSearch.trim();
    if (!query) {
      return <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 leading-relaxed">{text}</pre>;
    }
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = text.split(regex);
    return (
      <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 leading-relaxed">
        {parts.map((part, i) =>
          part.toLowerCase() === query.toLowerCase() ? (
            <mark key={i} className="bg-amber-200 text-slate-900 rounded px-0.5">
              {part}
            </mark>
          ) : (
            <span key={i}>{part}</span>
          )
        )}
      </pre>
    );
  };

  return (
    <div className="space-y-6">
      {/* Midnight Technical Report Header */}
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-md">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div
          className="absolute -right-20 -top-20 h-60 w-60 rounded-full bg-cyan-500/15 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-200 hover:text-white transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to All Meetings</span>
            </button>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white truncate">
              {meeting.title}
            </h2>
            <p className="text-xs text-slate-300 flex flex-wrap items-center gap-2">
              <span className="font-mono tabular-nums text-cyan-200">
                {formatDisplayDate(meeting.meeting_date, dateFormat)}
              </span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>{meeting.meeting_type}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="capitalize">Status: {meeting.analysis_status}</span>
              {meeting.is_demo === 1 && (
                <>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span className="font-medium text-violet-300">Demo Data</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={reanalyzing}
              onClick={handleReanalyze}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {reanalyzing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-cyan-300" />
              )}
              <span>{reanalyzing ? 'Analyzing...' : 'Re-analyze'}</span>
            </button>

            <a
              href={api.getExportUrl(meeting.id, 'pdf')}
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/35 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-100 hover:bg-rose-500/30 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-rose-300" />
              <span>PDF</span>
            </a>

            <a
              href={api.getExportUrl(meeting.id, 'docx')}
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/35 bg-indigo-500/25 px-3 py-1.5 text-xs font-medium text-indigo-100 hover:bg-indigo-500/35 transition-colors whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 text-indigo-200" />
              <span>DOCX</span>
            </a>

            <a
              href={api.getExportUrl(meeting.id, 'csv')}
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/20 px-3 py-1.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-300" />
              <span>CSV</span>
            </a>
          </div>
        </div>
      </div>

      {/* Live Re-analyze / Retry Progress Banner */}
      {reanalyzing && (
        <div
          className={`rounded-xl border px-4 py-3 flex items-center gap-3 text-sm ${
            isRetryingStage
              ? 'border-amber-200 bg-amber-50 text-amber-950'
              : 'border-indigo-200 bg-indigo-50 text-indigo-950'
          }`}
        >
          {isRetryingStage ? (
            <RefreshCw className="h-4 w-4 text-amber-600 animate-spin shrink-0" />
          ) : (
            <Loader2 className="h-4 w-4 text-indigo-600 animate-spin shrink-0" />
          )}
          <div>
            <span className="font-semibold">
              {isRetryingStage ? 'Retrying Ollama Analysis' : 'Analyzing Transcript (Qwen 3:2B)'}
            </span>
            {reanalyzeDetail && <span className="ml-2 text-xs opacity-85">{reanalyzeDetail}</span>}
          </div>
        </div>
      )}

      {/* Error Banner with Retry Analysis */}
      {!reanalyzing && (error || meeting.analysis_status === 'failed') && (
        <div
          className={`rounded-xl border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            errorRetryable ? 'border-amber-200 bg-amber-50/90' : 'border-rose-200 bg-rose-50'
          }`}
        >
          <div className="flex items-start gap-2.5 text-sm">
            <AlertCircle
              className={`h-4 w-4 shrink-0 mt-0.5 ${
                errorRetryable ? 'text-amber-600' : 'text-rose-600'
              }`}
            />
            <div className="space-y-0.5">
              <p className={`font-semibold ${errorRetryable ? 'text-amber-950' : 'text-rose-900'}`}>
                {errorRetryable ? 'Analysis Paused — Ready to Retry' : 'Meeting Analysis Failed'}
              </p>
              <p className={errorRetryable ? 'text-amber-900' : 'text-rose-800'}>
                {error || meeting.analysis_error || 'Meeting analysis did not complete.'}
              </p>
            </div>
          </div>
          <Button type="button" variant="primary" size="sm" disabled={reanalyzing} onClick={handleReanalyze}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry Analysis</span>
          </Button>
        </div>
      )}

      {/* Colorful Report Tabs */}
      <div className="rounded-xl border border-slate-200/90 bg-white px-2 py-1.5 shadow-2xs overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 text-xs sm:text-sm rounded-lg transition-all whitespace-nowrap flex items-center gap-2 ${
                  active
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-semibold shadow-xs'
                    : 'text-slate-600 font-medium hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <TabIcon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-cyan-200' : tab.iconColor}`} />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active
                        ? 'text-cyan-200'
                        : tab.id === 'clarifications' && tab.count > 0
                          ? 'text-orange-600 font-semibold'
                          : 'text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: Overview */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <Card accent="violet">
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Decisions</span>
                <div className="mt-1.5 font-display text-2xl font-bold text-violet-700 tabular-nums">
                  {decisions.length}
                </div>
              </div>
            </Card>
            <Card accent="indigo">
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Total Tasks</span>
                <div className="mt-1.5 font-display text-2xl font-bold text-indigo-700 tabular-nums">
                  {action_items.length}
                </div>
              </div>
            </Card>
            <Card accent="emerald">
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Completed</span>
                <div className="mt-1.5 font-display text-2xl font-bold text-emerald-700 tabular-nums">
                  {completedCount}
                </div>
              </div>
            </Card>
            <Card accent="cyan">
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Active / Pending</span>
                <div className="mt-1.5 font-display text-2xl font-bold text-cyan-700 tabular-nums">
                  {pendingCount}
                </div>
              </div>
            </Card>
            <Card accent="amber">
              <div className="p-4">
                <span className="text-xs font-medium text-slate-500">Unresolved Questions</span>
                <div className="mt-1.5 font-display text-2xl font-bold text-orange-600 tabular-nums">
                  {unresolvedClarificationsCount}
                </div>
              </div>
            </Card>
          </div>

          {unresolvedClarificationsCount > 0 && (
            <div className="rounded-xl border border-orange-200 bg-gradient-to-r from-orange-50 via-amber-50/70 to-white px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-amber-500 text-white shrink-0">
                  <HelpCircle className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {unresolvedClarificationsCount} action item{unresolvedClarificationsCount > 1 ? 's require' : ' requires'} your clarification
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Ambiguous assignments or missing deadlines were preserved for review rather than guessed.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                className="bg-gradient-to-r from-orange-600 to-amber-600 border-orange-600 hover:from-orange-500 hover:to-amber-500"
                onClick={() => setActiveTab('clarifications')}
              >
                Open Clarification Center
              </Button>
            </div>
          )}

          <Card accent="spectrum">
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-slate-900">Executive Summary</h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('summary')}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  View Full Breakdown
                </button>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">
                {summary?.overall_summary || 'No summary generated yet. Click Re-analyze to run Ollama (Qwen 3:2B) analysis.'}
              </p>
              {meeting.description && (
                <p className="text-xs text-slate-500 pt-3 border-t border-slate-100">
                  Meeting Description: {meeting.description}
                </p>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Tab 2: Summary */}
      {activeTab === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card accent="spectrum" className="lg:col-span-2">
            <div className="p-6 space-y-2.5">
              <h3 className="font-display text-base font-semibold text-slate-900">Executive Summary</h3>
              <p className="text-sm text-slate-700 leading-relaxed">
                {summary?.overall_summary || 'No summary available.'}
              </p>
              {summary && summary.main_topics.length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <p className="text-xs font-semibold text-indigo-700 mb-1">Main Topics</p>
                  <p className="text-sm text-slate-800">{summary.main_topics.join('  ·  ')}</p>
                </div>
              )}
            </div>
          </Card>

          <Card accent="cyan">
            <div className="p-6 space-y-3">
              <h4 className="font-display text-sm font-semibold text-slate-900">Key Discussion Points</h4>
              {summary && summary.key_discussion_points.length > 0 ? (
                <ul className="list-disc pl-5 space-y-2 text-sm text-slate-700">
                  {summary.key_discussion_points.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">No discussion points listed.</p>
              )}
            </div>
          </Card>

          <Card accent="emerald">
            <div className="p-6 space-y-4">
              <div>
                <h4 className="font-display text-sm font-semibold text-slate-900 mb-2">Important Conclusions</h4>
                {summary && summary.conclusions.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                    {summary.conclusions.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500">No conclusions listed.</p>
                )}
              </div>

              {summary && summary.next_steps.length > 0 && (
                <div className="pt-4 border-t border-slate-100">
                  <h4 className="font-display text-sm font-semibold text-violet-800 mb-2">Next Steps</h4>
                  <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                    {summary.next_steps.map((ns, idx) => (
                      <li key={idx}>{ns}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Tab 3: Decisions */}
      {activeTab === 'decisions' && (
        <div className="space-y-4">
          {decisions.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No confirmed decisions extracted"
              description="No explicit decisions were agreed upon in this transcript."
            />
          ) : (
            decisions.map((d, idx) => (
              <Card key={d.id} hoverable accent="violet">
                <div className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-violet-100 text-xs font-mono font-semibold text-violet-700 shrink-0 mt-0.5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <h4 className="font-display text-sm font-semibold text-slate-900">
                        {d.description}
                      </h4>
                    </div>
                    <span className="text-xs text-indigo-700 whitespace-nowrap shrink-0 capitalize font-mono tabular-nums">
                      {d.evidence_type} · {d.confidence !== null ? `${Math.round(d.confidence * 100)}%` : 'verified'}
                    </span>
                  </div>
                  {d.context && (
                    <p className="text-xs text-slate-600 leading-relaxed pl-8">{d.context}</p>
                  )}
                  {d.responsible_party && (
                    <div className="flex items-center gap-2 text-xs text-slate-700 pl-8">
                      <AvatarInitials name={d.responsible_party} size="xs" />
                      <span>
                        Responsible: <span className="font-medium text-slate-900">{d.responsible_party}</span>
                      </span>
                    </div>
                  )}
                  {d.evidence && (
                    <div className="ml-0 sm:ml-8 rounded-lg bg-indigo-50/50 border border-indigo-100 px-3.5 py-2.5 flex items-start gap-2 text-xs text-slate-700">
                      <Quote className="h-3.5 w-3.5 text-indigo-500 shrink-0 mt-0.5" />
                      <span className="italic">"{d.evidence}"</span>
                    </div>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Tab 4: Action Items */}
      {activeTab === 'action-items' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="h-4 w-4 text-indigo-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={taskSearch}
                onChange={(e) => setTaskSearch(e.target.value)}
                placeholder="Filter tasks or owners..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              />
            </div>
            <select
              value={taskStatusFilter}
              onChange={(e) => setTaskStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Completed">Completed</option>
              <option value="Needs Clarification">Needs Clarification</option>
              <option value="Blocked">Blocked</option>
            </select>
          </div>

          <Card accent="emerald">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Task</th>
                    <th className="py-3 px-4">Assigned To</th>
                    <th className="py-3 px-4">Due Date</th>
                    <th className="py-3 px-4">Priority</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredTasks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                        No action items match your filter.
                      </td>
                    </tr>
                  ) : (
                    filteredTasks.map((task) => {
                      const overdue = isTaskOverdue(task);
                      return (
                        <tr key={task.id} className="hover:bg-indigo-50/35 transition-colors">
                          <td className="py-3 px-4 max-w-md">
                            <p className="font-medium text-slate-900">{task.title}</p>
                            {task.description && (
                              <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{task.description}</p>
                            )}
                            {task.user_clarified === 1 && (
                              <p className="text-[11px] text-indigo-600 font-medium mt-0.5">
                                Confirmed via clarification
                              </p>
                            )}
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
                              <span className={overdue ? 'text-rose-700 font-semibold' : 'text-slate-700'}>
                                {formatDisplayDate(task.due_date, dateFormat)}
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
                                aria-label={`Update status for ${task.title}`}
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
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Tab 5: Clarifications */}
      {activeTab === 'clarifications' && (
        <ClarificationCenter
          clarifications={clarifications}
          participants={participants}
          dateFormat={dateFormat}
          onResolved={async () => {
            await loadMeeting();
            onDataChanged();
          }}
        />
      )}

      {/* Tab 6: Participants */}
      {activeTab === 'participants' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {participants.length === 0 ? (
            <div className="md:col-span-2">
              <EmptyState
                icon={CheckCircle2}
                title="No participants identified"
                description="No named speakers or participants were found in this transcript."
              />
            </div>
          ) : (
            participants.map((p) => {
              const assignedTasks = action_items.filter(
                (t) => t.assigned_to && t.assigned_to.toLowerCase() === p.name.toLowerCase()
              );
              return (
                <Card key={p.id} hoverable accent="cyan">
                  <div className="p-5 space-y-3">
                    <div className="flex items-center gap-3">
                      <AvatarInitials name={p.name} size="md" />
                      <div>
                        <h4 className="font-display text-sm font-semibold text-slate-900">{p.name}</h4>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {assignedTasks.length} assigned task{assignedTasks.length === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    {assignedTasks.length > 0 ? (
                      <ul className="space-y-2 pt-3 border-t border-slate-100">
                        {assignedTasks.map((t) => (
                          <li key={t.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-700 truncate">{t.title}</span>
                            <StatusIndicator status={t.status} overdue={isTaskOverdue(t)} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-400 pt-3 border-t border-slate-100">
                        No confirmed tasks assigned.
                      </p>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Tab 7: Transcript */}
      {activeTab === 'transcript' && (
        <Card accent="indigo">
          <div className="p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Original Transcript
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Preserved verbatim from input without AI modification.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="h-4 w-4 text-indigo-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={transcriptSearch}
                  onChange={(e) => setTranscriptSearch(e.target.value)}
                  placeholder="Search in transcript..."
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-[600px] overflow-y-auto rounded-xl bg-slate-50/90 border border-slate-200/90 p-5">
              {renderHighlightedTranscript()}
            </div>
          </div>
        </Card>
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
                      placeholder="Enter owner name"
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
                <Button type="button" size="sm" onClick={handleSaveTask} disabled={savingTask}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{savingTask ? 'Saving...' : 'Save Changes'}</span>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deletingTask)}
        title="Delete Action Item"
        description={`Are you sure you want to delete "${deletingTask?.title}"? This action cannot be undone.`}
        confirmLabel="Delete Task"
        busy={savingTask}
        onConfirm={handleDeleteTask}
        onCancel={() => setDeletingTask(null)}
      />
    </div>
  );
}
