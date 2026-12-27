import {
  Activity,
  AlertCircle,
  Building2,
  Camera,
  CheckCircle2,
  Cpu,
  GraduationCap,
  Info,
  Loader2,
  RotateCcw,
  Trash2,
  User,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import type {
  AppSettings,
  DateFormatPreference,
  OllamaConnectionStatus,
  PriorityLevel,
} from '../types/meeting';
import { ConfirmModal } from './ConfirmModal';
import { Button, Card } from './ui/DesignSystem';
import { useToast } from './ui/ToastProvider';

interface SettingsPageProps {
  settings: AppSettings | null;
  avatarUrl: string;
  isCustomAvatar: boolean;
  onUploadAvatarFile: (file: File) => Promise<void>;
  onResetAvatar: () => void;
  onSettingsUpdated: (next: AppSettings) => void;
  onDataCleared: () => void;
}

export function SettingsPage({
  settings,
  avatarUrl,
  isCustomAvatar,
  onUploadAvatarFile,
  onResetAvatar,
  onSettingsUpdated,
  onDataCleared,
}: SettingsPageProps) {
  const { showToast } = useToast();
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [defaultPriority, setDefaultPriority] = useState<PriorityLevel>(
    settings?.default_priority ?? 'Medium'
  );
  const [dateFormat, setDateFormat] = useState<DateFormatPreference>(
    settings?.date_format ?? 'YYYY-MM-DD'
  );
  const [saving, setSaving] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testingConnection, setTestingConnection] = useState(false);
  const [aiStatus, setAiStatus] = useState<OllamaConnectionStatus | null>(null);

  useEffect(() => {
    if (settings) {
      setDefaultPriority(settings.default_priority);
      setDateFormat(settings.date_format);
    }
  }, [settings]);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setError(null);
    try {
      const result = await api.testAiConnection();
      setAiStatus(result);
      showToast({
        variant: result.inferenceOk ? 'success' : 'error',
        title: result.inferenceOk ? 'Ollama connection verified' : 'Ollama connection check failed',
        description: result.message,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to test Ollama connection.';
      showToast({ variant: 'error', title: 'Connection test failed', description: msg });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSavePreferences = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateSettings({
        default_priority: defaultPriority,
        date_format: dateFormat,
      });
      onSettingsUpdated(updated);
      showToast({
        variant: 'success',
        title: 'Preferences saved',
        description: 'Default priority and date format updated in SQLite.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save settings.';
      setError(msg);
      showToast({ variant: 'error', title: 'Save failed', description: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleClearData = async () => {
    setClearing(true);
    setError(null);
    try {
      await api.clearAllData();
      setClearModalOpen(false);
      showToast({
        variant: 'info',
        title: 'Workspace cleared',
        description: 'All saved meetings, tasks, and clarifications were removed.',
      });
      onDataCleared();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to clear meeting data.';
      setError(msg);
      showToast({ variant: 'error', title: 'Clear failed', description: msg });
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-md">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div className="relative p-6">
          <h2 className="font-display text-2xl font-bold tracking-tight text-white">Settings</h2>
          <p className="mt-1 text-sm text-slate-300">
            Verify local Ollama (Qwen 3:2B) connectivity, customize workspace preferences, and manage stored SQLite data.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Local Ollama AI Configuration Status */}
      {(() => {
        const isConnected = aiStatus ? aiStatus.connected : Boolean(settings?.ollamaConnected);
        const isModelReady = aiStatus ? aiStatus.modelAvailable : Boolean(settings?.modelAvailable);
        const baseUrl = aiStatus?.baseUrl || settings?.ollamaBaseUrl || 'http://localhost:11434';
        const modelName = aiStatus?.modelName || settings?.modelName || 'qwen3:2b';
        const availableModels = aiStatus?.availableModels ?? settings?.availableModels ?? [];
        const statusMsg = aiStatus?.message || settings?.statusMessage;

        const badgeClass =
          isConnected && isModelReady
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : isConnected
              ? 'bg-amber-50 text-amber-700 border-amber-200'
              : 'bg-rose-50 text-rose-700 border-rose-200';

        const badgeLabel =
          isConnected && isModelReady
            ? aiStatus?.inferenceOk
              ? `Verified (${aiStatus.latencyMs} ms)`
              : 'Connected · Model Ready'
            : isConnected
              ? 'Connected · Model Missing'
              : 'Ollama Offline';

        return (
          <Card accent="indigo">
            <div className="p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
                    <Cpu className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Local AI Integration Status (Ollama)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Model:{' '}
                      <span className="font-mono font-semibold text-indigo-700">{modelName}</span>
                      {' · '}Endpoint:{' '}
                      <span className="font-mono text-slate-700">{baseUrl}/api/chat</span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${badgeClass}`}
                  >
                    {isConnected && isModelReady ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    <span>{badgeLabel}</span>
                  </span>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={testingConnection}
                    onClick={handleTestConnection}
                  >
                    {testingConnection ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                    ) : (
                      <Activity className="h-3.5 w-3.5 text-indigo-600" />
                    )}
                    <span>{testingConnection ? 'Testing...' : 'Test AI Connection'}</span>
                  </Button>
                </div>
              </div>

              {statusMsg && (
                <div
                  className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                    isConnected && isModelReady
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                      : 'border-amber-200 bg-amber-50/80 text-amber-950'
                  }`}
                >
                  <p className="font-medium">{statusMsg}</p>
                  {availableModels.length > 0 && (
                    <p className="mt-1 text-[11px] opacity-85">
                      Installed models detected: <span className="font-mono">{availableModels.join(', ')}</span>
                    </p>
                  )}
                </div>
              )}

              <div className="rounded-xl bg-indigo-50/40 border border-indigo-100 p-4 text-xs text-slate-700 space-y-2 leading-relaxed">
                <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Info className="h-4 w-4 text-indigo-600" />
                  <span>Local Ollama Configuration Notes</span>
                </p>
                <p>
                  All transcript analysis runs server-side through the backend to your configured Ollama endpoint (never directly from browser JavaScript).
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    Configured via <span className="font-mono text-indigo-700">OLLAMA_BASE_URL</span> (default{' '}
                    <span className="font-mono">http://localhost:11434</span>) and{' '}
                    <span className="font-mono text-indigo-700">OLLAMA_MODEL</span> (default{' '}
                    <span className="font-mono">qwen3:2b</span>).
                  </li>
                  <li>
                    Ensure Ollama is running (<span className="font-mono">ollama serve</span>) on the same machine as the backend or at a reachable URL configured in <span className="font-mono">.env</span>.
                  </li>
                </ul>
              </div>
            </div>
          </Card>
        );
      })()}

      {/* Workspace Preferences */}
      <Card accent="cyan">
        <div className="p-6 space-y-5">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Workspace Preferences
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="default-priority" className="block text-xs font-medium text-slate-700 mb-1.5">
                Default Task Priority
              </label>
              <select
                id="default-priority"
                value={defaultPriority}
                onChange={(e) => setDefaultPriority(e.target.value as PriorityLevel)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            <div>
              <label htmlFor="date-format" className="block text-xs font-medium text-slate-700 mb-1.5">
                Date Format Preference
              </label>
              <select
                id="date-format"
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value as DateFormatPreference)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="YYYY-MM-DD">ISO (2026-12-15)</option>
                <option value="MMM D, YYYY">Readable (Dec 15, 2026)</option>
                <option value="DD/MM/YYYY">Day-First (15/12/2026)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-100">
            <Button type="button" size="sm" onClick={handleSavePreferences} disabled={saving}>
              {saving ? 'Saving...' : 'Save Preferences'}
            </Button>
          </div>
        </div>
      </Card>

      {/* Developer & Academic Profile */}
      <Card accent="spectrum">
        <div className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                <img
                  src={avatarUrl}
                  alt="Gowtham C N"
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 sm:h-20 sm:w-20 rounded-full object-cover object-top ring-2 ring-indigo-500/30 shadow-md"
                />
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => photoInputRef.current?.click()}
                  className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-indigo-600 text-white shadow-sm hover:bg-indigo-500 transition-colors disabled:opacity-50"
                  aria-label="Upload new profile photograph"
                  title="Change profile photograph"
                >
                  <Camera className="h-3.5 w-3.5" />
                </button>
              </div>

              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Gowtham C N
                </h3>
                <p className="text-xs font-medium text-indigo-700 mt-0.5">
                  Student Project Developer · MeetMind AI
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {isCustomAvatar
                    ? 'Custom profile photograph saved in your browser.'
                    : 'Placeholder portrait displayed — upload a personal photograph anytime.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setUploadingPhoto(true);
                    try {
                      await onUploadAvatarFile(file);
                    } finally {
                      setUploadingPhoto(false);
                    }
                  }
                  e.target.value = '';
                }}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={uploadingPhoto}
                onClick={() => photoInputRef.current?.click()}
              >
                <Camera className="h-3.5 w-3.5 text-indigo-600" />
                <span>{uploadingPhoto ? 'Uploading...' : 'Change Photo'}</span>
              </Button>
              {isCustomAvatar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={onResetAvatar}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </Button>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50/80 px-2.5 py-1 text-xs font-medium text-indigo-800">
                <GraduationCap className="h-3.5 w-3.5 text-indigo-600" />
                <span>3rd Year · B.E.</span>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-1">
              <p className="font-medium text-slate-500 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-cyan-600" />
                <span>Institution</span>
              </p>
              <p className="font-semibold text-slate-900">
                CMR Institute of Technology, Bengaluru
              </p>
            </div>

            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-1">
              <p className="font-medium text-slate-500 flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-violet-600" />
                <span>Degree &amp; Department</span>
              </p>
              <p className="font-semibold text-slate-900">
                B.E. — Artificial Intelligence and Machine Learning
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-gradient-to-br from-slate-50/80 to-indigo-50/30 p-4 space-y-1.5">
            <p className="text-xs font-semibold text-slate-800">Developer Bio</p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Third-year Artificial Intelligence and Machine Learning engineering student interested in AI-powered application development and intelligent automation. Developing MeetMind AI, an intelligent meeting assistant that transforms meeting transcripts into structured summaries, decisions, assigned tasks and follow-up actions.
            </p>
          </div>
        </div>
      </Card>

      {/* Application Info */}
      <Card accent="violet">
        <div className="p-6 space-y-2">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Application Information
          </h3>
          <div className="text-xs text-slate-600 space-y-1">
            <p>
              Application:{' '}
              <span className="font-medium text-slate-900">
                MeetMind AI – Intelligent Meeting-to-Action Assistant
              </span>
            </p>
            <p>
              Project Reference: <span className="font-medium text-slate-900">M1-P2 Academic Project · CMRIT Bengaluru</span>
            </p>
            <p>
              Storage Engine: <span className="font-medium text-slate-900">Relational SQLite Database</span>
            </p>
          </div>
        </div>
      </Card>

      {/* Data Management */}
      <Card accent="rose" className="border-rose-200">
        <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Data Management
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Permanently remove all meetings, decisions, action items, participants, and clarifications from SQLite.
            </p>
          </div>
          <Button type="button" variant="danger" size="sm" onClick={() => setClearModalOpen(true)}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear All Meeting Data</span>
          </Button>
        </div>
      </Card>

      <ConfirmModal
        open={clearModalOpen}
        title="Clear All Meeting Data"
        description="This will permanently delete every meeting, decision, action item, and clarification stored in your SQLite database."
        confirmLabel="Clear All Data"
        requireTypedText="CLEAR_ALL_DATA"
        busy={clearing}
        onConfirm={handleClearData}
        onCancel={() => setClearModalOpen(false)}
      />
    </div>
  );
}
