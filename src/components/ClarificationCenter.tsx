import { AlertTriangle, CheckCircle2, HelpCircle, Quote, UserPlus, XCircle } from 'lucide-react';
import { useState } from 'react';
import { api } from '../services/api';
import type { Clarification, DateFormatPreference, Participant, PriorityLevel } from '../types/meeting';
import { formatDisplayDate } from '../utils/formatters';
import { Button, Card } from './ui/DesignSystem';
import { useToast } from './ui/ToastProvider';

interface ClarificationCenterProps {
  clarifications: Clarification[];
  participants: Participant[];
  dateFormat: DateFormatPreference;
  onResolved: () => Promise<void> | void;
}

interface DraftState {
  ownerMode: 'existing' | 'new';
  selectedOwner: string;
  newOwner: string;
  dueDate: string;
  priority: PriorityLevel;
  answer: string;
}

export function ClarificationCenter({
  clarifications,
  participants,
  dateFormat,
  onResolved,
}: ClarificationCenterProps) {
  const { showToast } = useToast();
  const [drafts, setDrafts] = useState<Record<number, DraftState>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [errorById, setErrorById] = useState<Record<number, string>>({});

  const unresolved = clarifications.filter((c) => c.status === 'Unresolved');
  const resolved = clarifications.filter((c) => c.status !== 'Unresolved');

  const getDraft = (c: Clarification): DraftState => {
    if (drafts[c.id]) return drafts[c.id];
    const initialOwner = c.task_assigned_to || c.suggested_owner || '';
    const matchesExisting = participants.some(
      (p) => p.name.toLowerCase() === initialOwner.toLowerCase()
    );
    return {
      ownerMode: initialOwner && !matchesExisting ? 'new' : 'existing',
      selectedOwner: matchesExisting ? initialOwner : '',
      newOwner: !matchesExisting ? initialOwner : '',
      dueDate: c.task_due_date || '',
      priority: c.task_priority || 'Medium',
      answer: '',
    };
  };

  const updateDraft = (c: Clarification, patch: Partial<DraftState>) => {
    const current = getDraft(c);
    setDrafts((prev) => ({
      ...prev,
      [c.id]: { ...current, ...patch },
    }));
  };

  const handleResolve = async (c: Clarification, confirmAssignment: boolean) => {
    const draft = getDraft(c);
    const owner =
      draft.ownerMode === 'new' ? draft.newOwner.trim() : draft.selectedOwner.trim();

    setSavingId(c.id);
    setErrorById((prev) => ({ ...prev, [c.id]: '' }));

    try {
      await api.answerClarification(c.id, {
        assigned_to: confirmAssignment ? owner || null : null,
        due_date: draft.dueDate || null,
        priority: draft.priority,
        answer: draft.answer.trim() || undefined,
        confirm_assignment: confirmAssignment,
      });
      await onResolved();
      showToast({
        variant: 'success',
        title: confirmAssignment ? 'Clarification saved' : 'Suggested assignment rejected',
        description: 'Linked action item has been updated in the database.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save clarification.';
      setErrorById((prev) => ({ ...prev, [c.id]: msg }));
      showToast({ variant: 'error', title: 'Could not save clarification', description: msg });
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Prominent Clarification Center Banner */}
      <div className="tech-hero-surface rounded-2xl border border-indigo-500/25 shadow-sm">
        <div className="tech-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
        <div className="relative p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm shrink-0">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-white">
                Clarification Center
              </h3>
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed max-w-2xl">
                MeetMind AI flags tasks with missing owners, unclear deadlines, or tentative phrasing instead of guessing. Resolve each question below to finalize your action items.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
            <span className="font-semibold text-amber-300">{unresolved.length} Unresolved</span>
            <span aria-hidden="true" className="text-slate-500">|</span>
            <span className="font-semibold text-emerald-300">{resolved.length} Resolved</span>
          </div>
        </div>
      </div>

      {/* Unresolved Questions */}
      <section className="space-y-4">
        <h4 className="font-display text-sm font-semibold text-slate-900">
          Unresolved Questions ({unresolved.length})
        </h4>

        {unresolved.length === 0 ? (
          <Card accent="emerald">
            <div className="p-8 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
              <p className="mt-2.5 text-sm font-semibold text-slate-900">
                All clarification questions have been resolved
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Every extracted action item has been reviewed and verified.
              </p>
            </div>
          </Card>
        ) : (
          <div className="space-y-4">
            {unresolved.map((c) => {
              const draft = getDraft(c);
              const errMsg = errorById[c.id];
              const isBusy = savingId === c.id;

              return (
                <Card key={c.id} accent="amber" className="border-orange-200/90">
                  <div className="p-6 space-y-5">
                    {/* Question & Missing Type */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-xs shrink-0 mt-0.5">
                          <AlertTriangle className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-orange-700">
                            AI Clarification Question
                          </p>
                          <p className="mt-0.5 font-display text-base font-semibold text-slate-900">
                            {c.question}
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex items-center rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-800 whitespace-nowrap shrink-0 capitalize">
                        Missing: {c.missing_information.replace(/_/g, ' ')}
                      </span>
                    </div>

                    {/* Unclear Task, Reason & Original Transcript Evidence */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 rounded-xl bg-indigo-50/40 border border-indigo-100/80 p-4 text-xs">
                      <div>
                        <span className="font-semibold text-indigo-800">Unclear Task</span>
                        <p className="mt-1 font-medium text-slate-900">
                          {c.task_title || 'Unlinked action item'}
                        </p>
                      </div>
                      <div>
                        <span className="font-semibold text-indigo-800">Why Clarification Is Needed</span>
                        <p className="mt-1 text-slate-700 leading-relaxed">
                          {c.reason || 'Information was missing or tentative in the transcript.'}
                        </p>
                      </div>
                      <div>
                        <span className="font-semibold text-indigo-800">Original Transcript Evidence</span>
                        <p className="mt-1 text-slate-700 italic flex items-start gap-1.5">
                          <Quote className="h-3.5 w-3.5 text-indigo-500 shrink-0 mt-0.5" />
                          <span>
                            {c.task_evidence
                              ? `"${c.task_evidence}"`
                              : c.task_original_deadline_text
                                ? `Deadline mentioned: "${c.task_original_deadline_text}"`
                                : 'No verbatim quote recorded.'}
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Resolution Form */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-medium text-slate-700">
                            Assign Owner
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft(c, {
                                ownerMode: draft.ownerMode === 'existing' ? 'new' : 'existing',
                              })
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-700"
                          >
                            <UserPlus className="h-3 w-3" />
                            <span>{draft.ownerMode === 'existing' ? 'Add new participant' : 'Select existing'}</span>
                          </button>
                        </div>

                        {draft.ownerMode === 'existing' ? (
                          <select
                            value={draft.selectedOwner}
                            onChange={(e) => updateDraft(c, { selectedOwner: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                          >
                            <option value="">Select participant...</option>
                            {participants.map((p) => (
                              <option key={p.id} value={p.name}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={draft.newOwner}
                            onChange={(e) => updateDraft(c, { newOwner: e.target.value })}
                            placeholder="Enter participant name"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          Confirmed Deadline
                        </label>
                        <input
                          type="date"
                          value={draft.dueDate}
                          onChange={(e) => updateDraft(c, { dueDate: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1.5">
                          Priority
                        </label>
                        <select
                          value={draft.priority}
                          onChange={(e) =>
                            updateDraft(c, { priority: e.target.value as PriorityLevel })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                        >
                          <option value="High">High</option>
                          <option value="Medium">Medium</option>
                          <option value="Low">Low</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Clarification Answer / Notes
                      </label>
                      <input
                        type="text"
                        value={draft.answer}
                        onChange={(e) => updateDraft(c, { answer: e.target.value })}
                        placeholder="Enter your clarification or confirmation note..."
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                      />
                    </div>

                    {errMsg && <p className="text-xs font-medium text-rose-600">{errMsg}</p>}

                    <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                      {(c.missing_information === 'confirmation' || c.suggested_owner) && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => handleResolve(c, false)}
                          disabled={isBusy}
                        >
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                          <span>Reject Suggested Assignment</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleResolve(c, true)}
                        disabled={isBusy}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{isBusy ? 'Submitting...' : 'Submit Answer'}</span>
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Resolved Clarifications */}
      {resolved.length > 0 && (
        <section className="space-y-3">
          <h4 className="font-display text-sm font-semibold text-slate-900">
            Resolved Clarifications ({resolved.length})
          </h4>
          <Card accent="emerald">
            <div className="divide-y divide-slate-100">
              {resolved.map((c) => (
                <div
                  key={c.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-50/25"
                >
                  <div className="min-w-0 space-y-1">
                    {c.task_title && (
                      <p className="text-xs font-semibold text-slate-500">Task: {c.task_title}</p>
                    )}
                    <p className="text-sm font-medium text-slate-900">{c.question}</p>
                    <p className="text-xs text-slate-700">
                      User Answer: <span className="font-semibold text-slate-900">{c.answer}</span>
                    </p>
                    {c.resolved_at && (
                      <p className="text-[11px] font-mono tabular-nums text-slate-400">
                        Resolved {formatDisplayDate(c.resolved_at.slice(0, 10), dateFormat)}
                      </p>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                      c.status === 'Rejected'
                        ? 'bg-slate-50 text-slate-700 border-slate-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{c.status}</span>
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </section>
      )}
    </div>
  );
}
