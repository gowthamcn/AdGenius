import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  FileType,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { api, ApiError } from '../services/api';
import type { AnalysisStageEvent, AnalysisStageId, SampleMeeting } from '../types/meeting';
import { formatFileSize, toLocalIsoDate } from '../utils/formatters';
import { Button, Card } from './ui/DesignSystem';
import { useToast } from './ui/ToastProvider';

interface NewMeetingPageProps {
  onAnalysisComplete: (meetingId: number) => void;
}

const MEETING_TYPES = [
  'General',
  'Academic Project',
  'Engineering Standup',
  'Sprint Planning',
  'Strategy & Marketing',
  'Client Review',
  'Executive Sync',
];

const ALLOWED_EXT = ['.pdf', '.docx', '.txt', '.csv'];
const MAX_BYTES = 10 * 1024 * 1024;

interface StageItem {
  id: AnalysisStageId;
  label: string;
}

const ANALYSIS_STAGES: StageItem[] = [
  { id: 'reading', label: 'Reading transcript' },
  { id: 'understanding', label: 'Understanding discussions' },
  { id: 'decisions', label: 'Extracting decisions' },
  { id: 'action_items', label: 'Identifying action items' },
  { id: 'missing_info', label: 'Checking missing information' },
  { id: 'preparing', label: 'Preparing report' },
];

type StageState = 'pending' | 'in_progress' | 'completed';

export function NewMeetingPage({ onAnalysisComplete }: NewMeetingPageProps) {
  const { showToast } = useToast();

  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState(() => toLocalIsoDate());
  const [meetingType, setMeetingType] = useState('General');
  const [participantsText, setParticipantsText] = useState('');
  const [description, setDescription] = useState('');
  const [transcript, setTranscript] = useState('');
  const [isDemo, setIsDemo] = useState(false);

  const [samples, setSamples] = useState<SampleMeeting[]>([]);
  const [showSampleMenu, setShowSampleMenu] = useState(false);

  const [uploadedFileMeta, setUploadedFileMeta] = useState<{
    filename: string;
    extension: string;
    sizeBytes: number;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [stageMap, setStageMap] = useState<Record<AnalysisStageId, StageState>>({
    reading: 'pending',
    understanding: 'pending',
    decisions: 'pending',
    action_items: 'pending',
    missing_info: 'pending',
    preparing: 'pending',
  });
  const [stageDetailMap, setStageDetailMap] = useState<Partial<Record<AnalysisStageId, string>>>({});
  const [retryNotice, setRetryNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorMeta, setErrorMeta] = useState<{ retryable: boolean; code?: string } | null>(null);
  const [savedMeetingIdOnError, setSavedMeetingIdOnError] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const sampleMenuRef = useRef<HTMLDivElement>(null);
  const analysisAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    api
      .getSamples()
      .then((res) => setSamples(res.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (sampleMenuRef.current && !sampleMenuRef.current.contains(e.target as Node)) {
        setShowSampleMenu(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      analysisAbortRef.current?.abort();
    };
  }, []);

  const handleLoadSample = (sample: SampleMeeting) => {
    setTitle(sample.title);
    setMeetingDate(sample.meetingDate);
    setMeetingType(sample.meetingType);
    setParticipantsText(sample.participants.join(', '));
    setDescription(sample.description);
    setTranscript(sample.transcript);
    setIsDemo(true);
    setUploadedFileMeta(null);
    setShowSampleMenu(false);
    setError(null);
    setErrorMeta(null);
    setRetryNotice(null);
    setSavedMeetingIdOnError(null);
    showToast({
      variant: 'info',
      title: 'Sample meeting loaded',
      description: `${sample.label} is ready for Ollama (Qwen 3:2B) analysis.`,
    });
  };

  const processSelectedFile = async (file: File) => {
    setError(null);
    const lowerName = file.name.toLowerCase();
    const hasAllowedExt = ALLOWED_EXT.some((ext) => lowerName.endsWith(ext));
    if (!hasAllowedExt) {
      setError(`Unsupported file format for "${file.name}". Supported formats: PDF, DOCX, TXT, and CSV.`);
      return;
    }
    if (file.size === 0) {
      setError('The selected file is empty.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('File exceeds the 10 MB maximum upload limit.');
      return;
    }

    setExtracting(true);
    try {
      const res = await api.extractFile(file);
      setTranscript(res.text);
      setUploadedFileMeta({
        filename: res.filename,
        extension: res.extension,
        sizeBytes: res.sizeBytes,
      });
      setIsDemo(false);
      if (!title.trim()) {
        setTitle(res.filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
      }
      showToast({
        variant: 'success',
        title: 'Transcript extracted',
        description: `Loaded ${res.filename} (${formatFileSize(res.sizeBytes)}) into the editor.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to extract transcript from file.';
      setError(msg);
      showToast({ variant: 'error', title: 'File extraction failed', description: msg });
    } finally {
      setExtracting(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  const resetStages = () => {
    setStageMap({
      reading: 'pending',
      understanding: 'pending',
      decisions: 'pending',
      action_items: 'pending',
      missing_info: 'pending',
      preparing: 'pending',
    });
    setStageDetailMap({});
  };

  const handleStageUpdate = (ev: AnalysisStageEvent) => {
    setStageMap((prev) => ({
      ...prev,
      [ev.stage]: ev.status,
    }));
    if (ev.detail) {
      setStageDetailMap((prev) => ({
        ...prev,
        [ev.stage]: ev.detail,
      }));
    }
    if (ev.isRetrying && ev.detail) {
      setRetryNotice(ev.detail);
    } else if (ev.stage === 'understanding' && ev.status === 'completed') {
      setRetryNotice(null);
    }
  };

  const handleCancelAnalysis = () => {
    analysisAbortRef.current?.abort();
  };

  const handleAnalyzeSubmit = async () => {
    setError(null);
    setErrorMeta(null);
    setRetryNotice(null);

    if (!title.trim()) {
      setError('Please enter a Meeting Title before analyzing.');
      return;
    }
    if (!transcript.trim()) {
      setError('Please provide a meeting transcript or upload a supported file before analyzing.');
      return;
    }

    const parsedParticipants = participantsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    analysisAbortRef.current?.abort();
    const controller = new AbortController();
    analysisAbortRef.current = controller;

    resetStages();
    setAnalyzing(true);
    let targetMeetingId: number | null = savedMeetingIdOnError;

    try {
      setStageMap((prev) => ({ ...prev, reading: 'in_progress' }));

      if (targetMeetingId !== null) {
        // Reuse the existing saved meeting record so retrying never creates duplicate meetings or tasks
        setStageDetailMap({ reading: 'Resuming saved meeting for retry...' });
        await api.updateMeeting(
          targetMeetingId,
          {
            title: title.trim(),
            meeting_date: meetingDate || null,
            meeting_type: meetingType,
            participants: parsedParticipants,
            description: description.trim() || null,
            transcript: transcript.trim(),
          },
          controller.signal
        );
      } else {
        setStageDetailMap({ reading: 'Creating meeting record...' });
        const created = await api.createMeeting(
          {
            title: title.trim(),
            meeting_date: meetingDate || null,
            meeting_type: meetingType,
            participants: parsedParticipants,
            description: description.trim() || null,
            transcript: transcript.trim(),
            is_demo: isDemo,
          },
          controller.signal
        );
        targetMeetingId = created.meeting.id;
      }

      await api.analyzeMeetingStream(targetMeetingId, handleStageUpdate, controller.signal);

      setSavedMeetingIdOnError(null);
      showToast({
        variant: 'success',
        title: 'Meeting analysis complete',
        description: 'Structured summary, decisions, action items, and clarifications are ready.',
      });
      onAnalysisComplete(targetMeetingId);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        if (targetMeetingId !== null) {
          setSavedMeetingIdOnError(targetMeetingId);
        }
        setAnalyzing(false);
        setRetryNotice(null);
        showToast({
          variant: 'info',
          title: 'Analysis cancelled',
          description: 'Your transcript and meeting metadata remain safely in the editor.',
        });
        return;
      }

      const msg = err instanceof Error ? err.message : 'Analysis failed. Please try again.';
      const retryable = err instanceof ApiError ? err.retryable : true;
      const code = err instanceof ApiError ? err.code : undefined;

      setError(msg);
      setErrorMeta({ retryable, code });
      setRetryNotice(null);
      if (targetMeetingId !== null) {
        setSavedMeetingIdOnError(targetMeetingId);
      }
      showToast({
        variant: 'error',
        title: retryable ? 'Ollama AI unavailable or busy' : 'Analysis failed',
        description: msg,
      });
      setAnalyzing(false);
    } finally {
      if (analysisAbortRef.current === controller) {
        analysisAbortRef.current = null;
      }
    }
  };

  const wordCount = transcript.trim() ? transcript.trim().split(/\s+/).length : 0;
  const completedStages = Object.values(stageMap).filter((s) => s === 'completed').length;
  const progressPct = Math.round((completedStages / ANALYSIS_STAGES.length) * 100);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Technical Command Header */}
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-md">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div
          className="absolute -right-20 -top-24 h-60 w-60 rounded-full bg-violet-500/20 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              New Meeting Analysis
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              Upload a transcript file or paste meeting notes to extract verified decisions, tasks, and clarification prompts.
            </p>
          </div>

          <div className="relative shrink-0" ref={sampleMenuRef}>
            <button
              type="button"
              disabled={analyzing}
              onClick={() => setShowSampleMenu((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/35 bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <BookOpen className="h-4 w-4 text-cyan-300" />
              <span>Load Sample Transcript</span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-300" />
            </button>

            {showSampleMenu && (
              <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden z-30">
                <div className="h-[3px] w-full spectrum-bar" aria-hidden="true" />
                <div className="p-2">
                  <div className="px-3 py-1.5 text-xs font-semibold text-slate-500 border-b border-slate-100">
                    Built-in Demo Transcripts
                  </div>
                  <div className="mt-1 space-y-1">
                    {samples.map((s) => (
                      <button
                        key={s.slug}
                        type="button"
                        onClick={() => handleLoadSample(s)}
                        className="w-full text-left rounded-lg px-3 py-2.5 hover:bg-indigo-50/70 transition-colors"
                      >
                        <p className="text-xs font-semibold text-slate-900">{s.label}</p>
                        <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{s.title}</p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Multi-Stage Analysis Experience */}
      {analyzing && (
        <Card accent="spectrum">
          <div className="p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-sm shadow-indigo-500/25">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Analyzing Meeting with Qwen 3:2B (Ollama)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Live stage progress synchronized with backend extraction and validation
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono tabular-nums text-indigo-700 font-semibold">
                  {completedStages} / {ANALYSIS_STAGES.length} stages · {progressPct}%
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleCancelAnalysis}
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Cancel</span>
                </Button>
              </div>
            </div>

            {/* Real Progress Track */}
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full spectrum-bar transition-all duration-300"
                style={{ width: `${Math.max(8, progressPct)}%` }}
              />
            </div>

            {retryNotice && (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-amber-900">
                <RefreshCw className="h-4 w-4 text-amber-600 animate-spin shrink-0" />
                <div>
                  <span className="font-semibold">{retryNotice}</span>{' '}
                  <span className="text-amber-700">
                    Waiting briefly with exponential backoff before retrying automatically.
                  </span>
                </div>
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ANALYSIS_STAGES.map((stage, idx) => {
                const state = stageMap[stage.id];
                const detail = stageDetailMap[stage.id];
                const isRetryingStage = stage.id === 'understanding' && state === 'in_progress' && Boolean(retryNotice);
                return (
                  <div
                    key={stage.id}
                    className={`rounded-lg border px-3.5 py-3 flex items-start gap-3 transition-colors ${
                      state === 'completed'
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : isRetryingStage
                          ? 'border-amber-300 bg-amber-50/80 shadow-2xs'
                          : state === 'in_progress'
                            ? 'border-indigo-300 bg-indigo-50/80 shadow-2xs'
                            : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <div className="mt-0.5 shrink-0">
                      {state === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : isRetryingStage ? (
                        <RefreshCw className="h-4 w-4 text-amber-600 animate-spin" />
                      ) : state === 'in_progress' ? (
                        <Loader2 className="h-4 w-4 text-indigo-600 animate-spin" />
                      ) : (
                        <span className="flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 text-[10px] font-mono text-slate-500">
                          {idx + 1}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-semibold ${
                          state === 'pending'
                            ? 'text-slate-500'
                            : state === 'completed'
                              ? 'text-emerald-900'
                              : isRetryingStage
                                ? 'text-amber-950'
                                : 'text-indigo-950'
                        }`}
                      >
                        {stage.label}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                        {detail ||
                          (state === 'completed'
                            ? 'Done'
                            : state === 'in_progress'
                              ? 'Running...'
                              : 'Waiting')}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* Demo Data Notice */}
      {isDemo && !analyzing && (
        <div className="rounded-xl border border-violet-200 bg-gradient-to-r from-violet-50 to-indigo-50 px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-violet-950">
            Demo Data Loaded — Illustrates confirmed tasks, explicit deadlines, missing owners, missing deadlines, and ambiguous statements.
          </p>
          <button
            type="button"
            onClick={() => setIsDemo(false)}
            className="text-violet-700 hover:text-violet-900 p-1 rounded-md"
            aria-label="Dismiss demo notice"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Error Alert with Manual Retry */}
      {error && (
        <div
          className={`rounded-xl border px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            errorMeta?.retryable !== false
              ? 'border-amber-200 bg-amber-50/90'
              : 'border-rose-200 bg-rose-50'
          }`}
        >
          <div className="flex items-start gap-3 text-sm">
            <AlertCircle
              className={`h-5 w-5 shrink-0 mt-0.5 ${
                errorMeta?.retryable !== false ? 'text-amber-600' : 'text-rose-600'
              }`}
            />
            <div className="space-y-1">
              <p
                className={`font-semibold ${
                  errorMeta?.retryable !== false ? 'text-amber-950' : 'text-rose-950'
                }`}
              >
                {errorMeta?.code === 'OLLAMA_MODEL_NOT_FOUND'
                  ? 'Ollama Model "qwen3:2b" Not Found'
                  : errorMeta?.code === 'OLLAMA_UNAVAILABLE'
                    ? 'Ollama Is Not Running or Unreachable'
                    : errorMeta?.retryable !== false
                      ? 'Ollama Analysis Paused — Ready to Retry'
                      : 'Analysis Could Not Be Completed'}
              </p>
              <p className={errorMeta?.retryable !== false ? 'text-amber-900' : 'text-rose-800'}>
                {error}
              </p>
              {savedMeetingIdOnError !== null && (
                <p className="text-xs text-slate-600">
                  Your original transcript and meeting metadata are safely preserved—retrying will reuse this saved meeting without creating duplicates.
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {savedMeetingIdOnError !== null && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={analyzing || extracting}
                onClick={handleAnalyzeSubmit}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Analysis</span>
              </Button>
            )}
            {savedMeetingIdOnError !== null && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onAnalysisComplete(savedMeetingIdOnError)}
              >
                Open Saved Meeting
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Meeting Metadata Card */}
      <Card accent="indigo">
        <div className="p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-600 text-xs font-mono font-semibold text-white">
                01
              </span>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Meeting Metadata
              </h3>
            </div>
            <span className="text-xs text-slate-500">Title and transcript are required</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="meeting-title" className="block text-xs font-medium text-slate-700 mb-1.5">
                Meeting Title <span className="text-rose-600">*</span>
              </label>
              <input
                id="meeting-title"
                type="text"
                value={title}
                disabled={analyzing}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Q1 Architecture & Sprint Kickoff"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:bg-slate-50"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="meeting-date" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Meeting Date
                </label>
                <input
                  id="meeting-date"
                  type="date"
                  value={meetingDate}
                  disabled={analyzing}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label htmlFor="meeting-type" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Meeting Type
                </label>
                <select
                  id="meeting-type"
                  value={meetingType}
                  disabled={analyzing}
                  onChange={(e) => setMeetingType(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:bg-slate-50"
                >
                  {MEETING_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="meeting-participants" className="block text-xs font-medium text-slate-700 mb-1.5">
                Participants (comma-separated)
              </label>
              <input
                id="meeting-participants"
                type="text"
                value={participantsText}
                disabled={analyzing}
                onChange={(e) => setParticipantsText(e.target.value)}
                placeholder="e.g., Ananya Sharma, Rahul Verma, Priya Nair"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="meeting-description" className="block text-xs font-medium text-slate-700 mb-1.5">
                Meeting Description (Optional)
              </label>
              <input
                id="meeting-description"
                type="text"
                value={description}
                disabled={analyzing}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief agenda or objective..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:bg-slate-50"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Drag & Drop Upload + Large Transcript Editor */}
      <Card accent="cyan">
        <div className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-cyan-600 text-xs font-mono font-semibold text-white shrink-0 mt-0.5">
                02
              </span>
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Transcript Upload &amp; Editor <span className="text-rose-600">*</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Drop a document to extract text automatically, or paste your transcript directly below.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={extracting || analyzing}
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadCloud className="h-3.5 w-3.5 text-cyan-600" />
              <span>{extracting ? 'Extracting...' : 'Upload File'}</span>
            </Button>
          </div>

          {/* Large Drag-and-Drop Zone with Colorful Format Icons */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!analyzing) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            onClick={() => !extracting && !analyzing && fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !extracting && !analyzing) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`rounded-xl border-2 border-dashed p-6 sm:p-8 text-center transition-all cursor-pointer ${
              dragActive
                ? 'border-indigo-500 bg-indigo-50/70 shadow-inner'
                : 'border-indigo-200 bg-gradient-to-br from-slate-50 via-indigo-50/25 to-cyan-50/35 hover:border-indigo-400 hover:from-indigo-50/40 hover:to-cyan-50/50'
            } ${analyzing ? 'pointer-events-none opacity-60' : ''}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) processSelectedFile(file);
                e.target.value = '';
              }}
            />

            <div className="flex items-center justify-center gap-3.5 mb-3.5">
              <div className="flex flex-col items-center gap-1">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm shadow-rose-500/20">
                  <FileType className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-mono font-semibold text-rose-700">PDF</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm shadow-indigo-500/20">
                  <FileText className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-mono font-semibold text-indigo-700">DOCX</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-sm shadow-cyan-500/20">
                  <FileText className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-mono font-semibold text-cyan-700">TXT</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/20">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-mono font-semibold text-emerald-700">CSV</span>
              </div>
            </div>

            <p className="text-sm font-semibold text-slate-900">
              {extracting
                ? 'Extracting text from uploaded file...'
                : 'Drag & drop a transcript file here, or click to browse'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Supports PDF, DOCX, TXT, and CSV transcripts up to 10 MB
            </p>
          </div>

          {/* Uploaded File Metadata */}
          {uploadedFileMeta && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-indigo-950 min-w-0">
                <FileText className="h-4 w-4 text-indigo-600 shrink-0" />
                <span className="font-semibold truncate">{uploadedFileMeta.filename}</span>
                <span aria-hidden="true">·</span>
                <span>{uploadedFileMeta.extension}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatFileSize(uploadedFileMeta.sizeBytes)}</span>
              </div>
              <button
                type="button"
                onClick={() => setUploadedFileMeta(null)}
                className="text-indigo-700 hover:text-indigo-900 p-1 rounded"
                aria-label="Clear file indicator"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Large Transcript Editor */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="transcript-editor" className="text-xs font-medium text-slate-700">
                {uploadedFileMeta
                  ? 'Review & Edit Extracted Transcript'
                  : 'Meeting Transcript Editor'}
              </label>
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-indigo-700 font-medium">
                <span>{wordCount.toLocaleString()} words</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>{transcript.length.toLocaleString()} chars</span>
              </div>
            </div>
            <textarea
              id="transcript-editor"
              rows={13}
              value={transcript}
              disabled={analyzing}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Paste your meeting transcript here (e.g., Speaker Name: Discussion point...)..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 px-4 py-3 text-sm text-slate-900 leading-relaxed placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 disabled:bg-slate-50"
            />
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="secondary"
              disabled={analyzing || (!transcript && !uploadedFileMeta && !isDemo)}
              onClick={() => {
                setTranscript('');
                setUploadedFileMeta(null);
                setIsDemo(false);
                setError(null);
                setErrorMeta(null);
                setRetryNotice(null);
                setSavedMeetingIdOnError(null);
              }}
            >
              <Trash2 className="h-4 w-4 text-slate-500" />
              <span>Clear Transcript</span>
            </Button>

            <Button
              type="button"
              size="lg"
              disabled={analyzing || extracting}
              onClick={handleAnalyzeSubmit}
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{retryNotice ? 'Retrying Analysis...' : 'Analyzing Meeting...'}</span>
                </>
              ) : savedMeetingIdOnError !== null ? (
                <>
                  <RefreshCw className="h-4 w-4" />
                  <span>Retry Analysis</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Analyze Meeting</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
