import {
  MEETMIND_SYSTEM_INSTRUCTION,
  buildConsolidationPrompt,
  buildMeetingAnalysisPrompt,
} from '../prompts/meetingPrompts.js';

export const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';
export const DEFAULT_OLLAMA_MODEL = 'qwen3:2b';
export const DEFAULT_OLLAMA_TIMEOUT_MS = 90000;

export function getOllamaBaseUrl(): string {
  const raw = process.env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL;
  return raw.replace(/\/+$/, '');
}

export function getOllamaModel(): string {
  return process.env.OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL;
}

export function getOllamaTimeoutMs(): number {
  const parsed = Number(process.env.OLLAMA_TIMEOUT_MS);
  if (Number.isFinite(parsed) && parsed >= 5000) {
    return Math.round(parsed);
  }
  return DEFAULT_OLLAMA_TIMEOUT_MS;
}

export interface AnalyzedSummary {
  overall_summary: string;
  main_topics: string[];
  key_discussion_points: string[];
  conclusions: string[];
  next_steps: string[];
}

export interface AnalyzedDecision {
  description: string;
  context: string | null;
  responsible_party: string | null;
  evidence: string | null;
  confidence: number;
  evidence_type: 'explicit' | 'inferred' | 'ambiguous';
}

export interface AnalyzedActionItem {
  title: string;
  description: string | null;
  assigned_to: string | null;
  due_date: string | null;
  original_deadline_text: string | null;
  priority: 'High' | 'Medium' | 'Low';
  status: 'Pending' | 'In Progress' | 'Completed' | 'Blocked' | 'Needs Clarification';
  evidence: string | null;
  confidence: number;
  evidence_type: 'explicit' | 'inferred' | 'ambiguous' | 'missing';
}

export interface AnalyzedClarification {
  action_item_index: number | null;
  question: string;
  reason: string;
  missing_information: 'owner' | 'deadline' | 'owner_and_deadline' | 'confirmation' | 'scope';
  suggested_owner: string | null;
  suggested_deadline: string | null;
}

export interface MeetingAnalysisResult {
  summary: AnalyzedSummary;
  participants: string[];
  decisions: AnalyzedDecision[];
  action_items: AnalyzedActionItem[];
  clarifications: AnalyzedClarification[];
}

export interface AnalyzeMeetingInput {
  title: string;
  meetingDate: string | null;
  meetingType: string;
  participants: string[];
  description: string | null;
  defaultPriority: 'High' | 'Medium' | 'Low';
  transcript: string;
}

export interface LlmClientAdapter {
  generateStructuredJson(
    prompt: string,
    systemInstruction: string,
    options?: { modelOverride?: string }
  ): Promise<string>;
}

export class OllamaAnalysisError extends Error {
  statusCode: number;
  code: string;
  retryable: boolean;
  retryAfterMs?: number;
  upstreamStatus?: number;

  constructor(
    message: string,
    statusCode = 500,
    code = 'OLLAMA_ERROR',
    options?: {
      retryable?: boolean;
      retryAfterMs?: number;
      upstreamStatus?: number;
    }
  ) {
    super(message);
    this.name = 'OllamaAnalysisError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryable = options?.retryable ?? statusCode >= 500;
    this.retryAfterMs = options?.retryAfterMs;
    this.upstreamStatus = options?.upstreamStatus;
  }
}

export interface RetryPolicyOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  logger?: {
    info?: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
  };
}

export interface OllamaConnectionStatus {
  connected: boolean;
  baseUrl: string;
  modelName: string;
  modelAvailable: boolean;
  availableModels: string[];
  message: string;
  latencyMs: number;
}

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 800;
const DEFAULT_MAX_DELAY_MS = 8000;

export function sanitizeOllamaErrorText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED_TOKEN]')
    .slice(0, 600);
}

function modelMatchesConfigured(installedName: string, targetModel: string): boolean {
  const a = installedName.trim().toLowerCase();
  const b = targetModel.trim().toLowerCase();
  if (a === b) return true;
  if (!b.includes(':') && a === `${b}:latest`) return true;
  if (!a.includes(':') && `${a}:latest` === b) return true;
  return false;
}

/**
 * Checks connectivity to the configured Ollama instance via GET /api/tags
 * and verifies whether the configured model (qwen3:2b) is available locally.
 */
export async function checkOllamaConnection(options?: {
  baseUrl?: string;
  modelName?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<OllamaConnectionStatus> {
  const baseUrl = (options?.baseUrl ?? getOllamaBaseUrl()).replace(/\/+$/, '');
  const modelName = options?.modelName ?? getOllamaModel();
  const timeoutMs = options?.timeoutMs ?? 5000;
  const fetchFn = options?.fetchImpl ?? fetch;
  const startedAt = Date.now();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      return {
        connected: false,
        baseUrl,
        modelName,
        modelAvailable: false,
        availableModels: [],
        message: `Ollama responded with HTTP ${response.status} at ${baseUrl}. Ensure the Ollama server is healthy.`,
        latencyMs,
      };
    }

    const data = (await response.json()) as { models?: Array<{ name?: string; model?: string }> };
    const availableModels = Array.isArray(data?.models)
      ? data.models
          .map((m) => (typeof m.name === 'string' ? m.name : typeof m.model === 'string' ? m.model : ''))
          .filter(Boolean)
      : [];

    const modelAvailable = availableModels.some((m) => modelMatchesConfigured(m, modelName));

    if (!modelAvailable) {
      return {
        connected: true,
        baseUrl,
        modelName,
        modelAvailable: false,
        availableModels,
        message: `Ollama is running at ${baseUrl}, but "${modelName}" was not found in installed models (${availableModels.join(', ') || 'none'}).`,
        latencyMs,
      };
    }

    return {
      connected: true,
      baseUrl,
      modelName,
      modelAvailable: true,
      availableModels,
      message: `Connected to Ollama at ${baseUrl}. Model "${modelName}" is installed and ready.`,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const mapped = mapOllamaError(err, baseUrl, modelName);
    return {
      connected: false,
      baseUrl,
      modelName,
      modelAvailable: false,
      availableModels: [],
      message: mapped.message,
      latencyMs,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Runs a full live connectivity + minimal inference test against Ollama /api/chat.
 */
export async function testOllamaConnection(options?: {
  baseUrl?: string;
  modelName?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<OllamaConnectionStatus & { inferenceOk: boolean }> {
  const status = await checkOllamaConnection(options);
  if (!status.connected || !status.modelAvailable) {
    return { ...status, inferenceOk: false };
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 20000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const res = await fetchFn(`${status.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: status.modelName,
        messages: [
          { role: 'system', content: 'Respond strictly with valid JSON.' },
          { role: 'user', content: 'Return {"status":"ok"}' },
        ],
        stream: false,
        format: 'json',
        think: false,
        options: { temperature: 0 },
      }),
      signal: controller.signal,
    });

    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ...status,
        inferenceOk: false,
        latencyMs,
        message: `Ollama /api/chat failed (${res.status}): ${sanitizeOllamaErrorText(text) || 'Unable to run inference.'}`,
      };
    }

    const body = (await res.json()) as { message?: { content?: string }; response?: string };
    const content = (body?.message?.content ?? body?.response ?? '').trim();
    if (!content) {
      return {
        ...status,
        inferenceOk: false,
        latencyMs,
        message: `Ollama "${status.modelName}" returned an empty response during the connection test.`,
      };
    }

    return {
      ...status,
      inferenceOk: true,
      latencyMs,
      message: `Verified "${status.modelName}" via ${status.baseUrl}/api/chat in ${latencyMs} ms.`,
    };
  } catch (err) {
    const mapped = mapOllamaError(err, status.baseUrl, status.modelName);
    return {
      ...status,
      connected: mapped.code !== 'OLLAMA_UNAVAILABLE' && status.connected,
      inferenceOk: false,
      latencyMs: Date.now() - startedAt,
      message: mapped.message,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function createDefaultOllamaAdapter(options?: {
  baseUrl?: string;
  modelName?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): LlmClientAdapter {
  const baseUrl = (options?.baseUrl ?? getOllamaBaseUrl()).replace(/\/+$/, '');
  const defaultModel = options?.modelName ?? getOllamaModel();
  const timeoutMs = options?.timeoutMs ?? getOllamaTimeoutMs();
  const fetchFn = options?.fetchImpl ?? fetch;

  return {
    async generateStructuredJson(
      prompt: string,
      systemInstruction: string,
      callOptions?: { modelOverride?: string }
    ): Promise<string> {
      const model = callOptions?.modelOverride ?? defaultModel;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetchFn(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: prompt },
            ],
            stream: false,
            format: 'json',
            think: false,
            options: {
              temperature: 0.1,
            },
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const errorBody = await response.text().catch(() => '');
          const err = new Error(
            `Ollama HTTP ${response.status}: ${sanitizeOllamaErrorText(errorBody) || response.statusText}`
          ) as Error & { status?: number };
          err.status = response.status;
          throw err;
        }

        const payload = (await response.json()) as {
          error?: string;
          message?: { content?: string };
          response?: string;
        };

        if (payload.error) {
          throw new Error(`Ollama API error: ${payload.error}`);
        }

        const content = (payload?.message?.content ?? payload?.response ?? '').trim();
        if (!content) {
          throw new Error('Empty response from Ollama');
        }
        return content;
      } catch (err) {
        if (controller.signal.aborted) {
          throw new OllamaAnalysisError(
            `Local Ollama model (${model}) took too long to respond (${Math.round(timeoutMs / 1000)}s timeout). Your meeting and transcript are saved—please click Retry Analysis.`,
            504,
            'OLLAMA_TIMEOUT',
            { retryable: true, upstreamStatus: 504 }
          );
        }
        throw err;
      } finally {
        clearTimeout(timeoutId);
      }
    },
  };
}

/**
 * Strips Qwen3 <think> blocks, markdown code fences, and repairs minor JSON formatting issues.
 */
export function parseAndRecoverJson(raw: string): unknown {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Empty response from Ollama');
  }

  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    throw new Error('Empty response from Ollama');
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = cleaned.slice(firstBrace, lastBrace + 1);
      const repaired = slice.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(repaired);
    }
    throw new Error('Malformed JSON response from Ollama');
  }
}

function cleanString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === 'null' ||
    trimmed.toLowerCase() === 'n/a' ||
    trimmed.toLowerCase() === 'none' ||
    trimmed.toLowerCase() === 'unknown' ||
    trimmed.toLowerCase() === 'unassigned'
  ) {
    return null;
  }
  return trimmed;
}

function normalizeIsoDate(val: unknown): string | null {
  const s = cleanString(val);
  if (!s) return null;
  const match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function normalizePriority(val: unknown, fallback: 'High' | 'Medium' | 'Low'): 'High' | 'Medium' | 'Low' {
  if (typeof val !== 'string') return fallback;
  const lower = val.trim().toLowerCase();
  if (lower === 'high') return 'High';
  if (lower === 'low') return 'Low';
  if (lower === 'medium') return 'Medium';
  return fallback;
}

function normalizeStatus(
  val: unknown
): 'Pending' | 'In Progress' | 'Completed' | 'Blocked' | 'Needs Clarification' {
  if (typeof val !== 'string') return 'Pending';
  const lower = val.trim().toLowerCase();
  if (lower === 'in progress' || lower === 'in_progress') return 'In Progress';
  if (lower === 'completed' || lower === 'done') return 'Completed';
  if (lower === 'blocked') return 'Blocked';
  if (lower === 'needs clarification' || lower === 'needs_clarification') return 'Needs Clarification';
  return 'Pending';
}

function normalizeEvidenceType(val: unknown): 'explicit' | 'inferred' | 'ambiguous' | 'missing' {
  if (typeof val !== 'string') return 'explicit';
  const lower = val.trim().toLowerCase();
  if (lower === 'inferred') return 'inferred';
  if (lower === 'ambiguous') return 'ambiguous';
  if (lower === 'missing') return 'missing';
  return 'explicit';
}

function normalizeDecisionEvidenceType(val: unknown): 'explicit' | 'inferred' | 'ambiguous' {
  const norm = normalizeEvidenceType(val);
  return norm === 'missing' ? 'ambiguous' : norm;
}

function normalizeMissingInfo(
  val: unknown
): 'owner' | 'deadline' | 'owner_and_deadline' | 'confirmation' | 'scope' {
  if (typeof val !== 'string') return 'scope';
  const lower = val.trim().toLowerCase();
  if (lower === 'owner') return 'owner';
  if (lower === 'deadline') return 'deadline';
  if (lower === 'owner_and_deadline') return 'owner_and_deadline';
  if (lower === 'confirmation') return 'confirmation';
  return 'scope';
}

function clampConfidence(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (Number.isNaN(num)) return 0.7;
  return Math.max(0, Math.min(1, Number(num.toFixed(2))));
}

function toStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);
}

/**
 * Validates and normalizes parsed JSON from Qwen 3:2B into a strict MeetingAnalysisResult.
 * Rejects incomplete payloads missing a valid summary and enforces clarification invariants.
 */
export function validateAndNormalizeAnalysis(
  rawObj: unknown,
  input: AnalyzeMeetingInput
): MeetingAnalysisResult {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    throw new Error('Malformed JSON response from Ollama: analysis payload must be a JSON object');
  }
  const obj = rawObj as Record<string, unknown>;
  const rawSummary = (obj.summary && typeof obj.summary === 'object' ? obj.summary : {}) as Record<
    string,
    unknown
  >;

  const overallSummary = cleanString(rawSummary.overall_summary);
  if (!overallSummary) {
    throw new Error('Malformed JSON response from Ollama: missing summary.overall_summary');
  }

  const summary: AnalyzedSummary = {
    overall_summary: overallSummary,
    main_topics: toStringArray(rawSummary.main_topics),
    key_discussion_points: toStringArray(rawSummary.key_discussion_points),
    conclusions: toStringArray(rawSummary.conclusions),
    next_steps: toStringArray(rawSummary.next_steps),
  };

  const participantSet = new Map<string, string>();
  for (const name of [...input.participants, ...toStringArray(obj.participants)]) {
    const key = name.toLowerCase();
    if (!participantSet.has(key)) {
      participantSet.set(key, name);
    }
  }

  const decisionsRaw = Array.isArray(obj.decisions) ? obj.decisions : [];
  const decisions: AnalyzedDecision[] = decisionsRaw
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const d = item as Record<string, unknown>;
      const description = cleanString(d.description);
      if (!description) return null;
      return {
        description,
        context: cleanString(d.context),
        responsible_party: cleanString(d.responsible_party),
        evidence: cleanString(d.evidence),
        confidence: clampConfidence(d.confidence),
        evidence_type: normalizeDecisionEvidenceType(d.evidence_type),
      };
    })
    .filter((d): d is AnalyzedDecision => d !== null);

  const actionItemsRaw = Array.isArray(obj.action_items) ? obj.action_items : [];
  const seenTaskKeys = new Set<string>();
  const indexRemap = new Map<number, number>();
  const action_items: AnalyzedActionItem[] = [];

  actionItemsRaw.forEach((item, originalIdx) => {
    if (!item || typeof item !== 'object') return;
    const a = item as Record<string, unknown>;
    const title = cleanString(a.title);
    if (!title) return;

    const assignedTo = cleanString(a.assigned_to);
    const dueDate = normalizeIsoDate(a.due_date);
    const originalDeadlineText = cleanString(a.original_deadline_text);

    const dedupKey = `${title.toLowerCase()}::${(assignedTo || '').toLowerCase()}`;
    if (seenTaskKeys.has(dedupKey)) return;
    seenTaskKeys.add(dedupKey);

    let status = normalizeStatus(a.status);
    let evidenceType = normalizeEvidenceType(a.evidence_type);

    if (!assignedTo || (!dueDate && !originalDeadlineText) || (!dueDate && !input.meetingDate)) {
      if (status !== 'Completed') {
        status = 'Needs Clarification';
      }
      if (evidenceType === 'explicit' && (!assignedTo || !dueDate)) {
        evidenceType = 'missing';
      }
    }

    const newIndex = action_items.length;
    indexRemap.set(originalIdx, newIndex);
    action_items.push({
      title,
      description: cleanString(a.description),
      assigned_to: assignedTo,
      due_date: dueDate,
      original_deadline_text: originalDeadlineText,
      priority: normalizePriority(a.priority, input.defaultPriority),
      status,
      evidence: cleanString(a.evidence),
      confidence: clampConfidence(a.confidence),
      evidence_type: evidenceType,
    });
  });

  const clarificationsRaw = Array.isArray(obj.clarifications) ? obj.clarifications : [];
  const clarifications: AnalyzedClarification[] = [];
  const coveredActionIndices = new Set<number>();

  for (const item of clarificationsRaw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const question = cleanString(c.question);
    if (!question) continue;

    let mappedIndex: number | null = null;
    if (typeof c.action_item_index === 'number' && indexRemap.has(c.action_item_index)) {
      mappedIndex = indexRemap.get(c.action_item_index)!;
      coveredActionIndices.add(mappedIndex);
    }

    clarifications.push({
      action_item_index: mappedIndex,
      question,
      reason: cleanString(c.reason) || 'Incomplete or ambiguous details in the meeting transcript.',
      missing_information: normalizeMissingInfo(c.missing_information),
      suggested_owner: cleanString(c.suggested_owner),
      suggested_deadline: cleanString(c.suggested_deadline),
    });
  }

  action_items.forEach((task, idx) => {
    if (coveredActionIndices.has(idx)) return;
    const missingOwner = !task.assigned_to;
    const missingDeadline = !task.due_date;
    if (task.status === 'Needs Clarification' || missingOwner || missingDeadline) {
      let missingInfo: AnalyzedClarification['missing_information'] = 'scope';
      let question = `Please clarify the details for "${task.title}".`;
      let reason = 'Details were not explicitly confirmed in the transcript.';

      if (missingOwner && missingDeadline) {
        missingInfo = 'owner_and_deadline';
        question = `Who is responsible for "${task.title}", and what is the target due date?`;
        reason = task.original_deadline_text
          ? `No owner was assigned and the deadline ("${task.original_deadline_text}") needs a confirmed calendar date.`
          : 'Neither a responsible owner nor a deadline was explicitly stated.';
      } else if (missingOwner) {
        missingInfo = 'owner';
        question = `Who will be responsible for "${task.title}"?`;
        reason = 'No responsible person was explicitly assigned in the transcript.';
      } else if (missingDeadline) {
        missingInfo = 'deadline';
        question = `When should ${task.assigned_to} complete "${task.title}"?`;
        reason = task.original_deadline_text
          ? `The transcript mentioned "${task.original_deadline_text}" without a confirmed calendar date.`
          : 'No deadline was mentioned for this task.';
      }

      task.status = 'Needs Clarification';
      clarifications.push({
        action_item_index: idx,
        question,
        reason,
        missing_information: missingInfo,
        suggested_owner: null,
        suggested_deadline: task.original_deadline_text,
      });
    }
  });

  return {
    summary,
    participants: Array.from(participantSet.values()),
    decisions,
    action_items,
    clarifications,
  };
}

export function splitTranscriptIntoChunks(transcript: string, maxChunkChars = 12000, overlapChars = 800): string[] {
  const normalized = transcript.trim();
  if (normalized.length <= maxChunkChars) {
    return [normalized];
  }

  const lines = normalized.split('\n');
  const chunks: string[] = [];
  let currentLines: string[] = [];
  let currentLength = 0;

  for (const line of lines) {
    const lineLen = line.length + 1;
    if (currentLength + lineLen > maxChunkChars && currentLines.length > 0) {
      chunks.push(currentLines.join('\n'));

      const overlapLines: string[] = [];
      let overlapLen = 0;
      for (let i = currentLines.length - 1; i >= 0; i--) {
        const l = currentLines[i];
        if (overlapLen + l.length + 1 > overlapChars) break;
        overlapLines.unshift(l);
        overlapLen += l.length + 1;
      }
      currentLines = overlapLines;
      currentLength = overlapLen;
    }

    if (lineLen > maxChunkChars) {
      if (currentLines.length > 0) {
        chunks.push(currentLines.join('\n'));
        currentLines = [];
        currentLength = 0;
      }
      for (let start = 0; start < line.length; start += maxChunkChars - overlapChars) {
        chunks.push(line.slice(start, start + maxChunkChars));
      }
      continue;
    }

    currentLines.push(line);
    currentLength += lineLen;
  }

  if (currentLines.length > 0) {
    chunks.push(currentLines.join('\n'));
  }

  return chunks;
}

export function mapOllamaError(
  err: unknown,
  baseUrl: string = getOllamaBaseUrl(),
  modelName: string = getOllamaModel()
): OllamaAnalysisError {
  if (err instanceof OllamaAnalysisError) {
    return err;
  }

  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '');
  const rec = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const cause = rec?.cause && typeof rec.cause === 'object' ? (rec.cause as Record<string, unknown>) : null;

  const httpStatus =
    typeof rec?.status === 'number'
      ? rec.status
      : typeof rec?.statusCode === 'number'
        ? rec.statusCode
        : null;
  const sysCode =
    typeof cause?.code === 'string'
      ? cause.code.toUpperCase()
      : typeof rec?.code === 'string'
        ? rec.code.toUpperCase()
        : null;
  const errName = typeof rec?.name === 'string' ? rec.name.toLowerCase() : '';
  const lower = `${sysCode ?? ''} ${rawMessage}`.toLowerCase();

  // Ollama server not running / connection refused / unreachable
  if (
    sysCode === 'ECONNREFUSED' ||
    sysCode === 'ENOTFOUND' ||
    sysCode === 'ECONNRESET' ||
    sysCode === 'EHOSTUNREACH' ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('fetch failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('unable to connect')
  ) {
    return new OllamaAnalysisError(
      `Cannot connect to Ollama at ${baseUrl}. Make sure Ollama is running locally (run "ollama serve") and reachable by the backend, then click Retry Analysis.`,
      503,
      'OLLAMA_UNAVAILABLE',
      { retryable: true, upstreamStatus: 503 }
    );
  }

  // Model not pulled/installed in Ollama
  if (httpStatus === 404 || (lower.includes('model') && lower.includes('not found'))) {
    return new OllamaAnalysisError(
      `Ollama is running, but the configured model "${modelName}" was not found. Verify it is installed with "ollama list".`,
      404,
      'OLLAMA_MODEL_NOT_FOUND',
      { retryable: false, upstreamStatus: 404 }
    );
  }

  // Timeout / Abort
  if (
    httpStatus === 504 ||
    errName === 'aborterror' ||
    errName === 'timeouterror' ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('operation was aborted')
  ) {
    return new OllamaAnalysisError(
      `Ollama (${modelName}) took too long to respond. Your meeting and transcript are saved—please click Retry Analysis.`,
      504,
      'OLLAMA_TIMEOUT',
      { retryable: true, upstreamStatus: 504 }
    );
  }

  // Empty or malformed JSON from model
  if (
    lower.includes('empty response from ollama') ||
    lower.includes('malformed json response from ollama') ||
    lower.includes('unexpected token') ||
    lower.includes('json')
  ) {
    return new OllamaAnalysisError(
      `Ollama (${modelName}) returned an incomplete or malformed JSON response. Your meeting and transcript are saved—please click Retry Analysis.`,
      500,
      'INVALID_AI_RESPONSE',
      { retryable: true }
    );
  }

  if (httpStatus !== null && httpStatus >= 400 && httpStatus < 500) {
    return new OllamaAnalysisError(
      sanitizeOllamaErrorText(rawMessage) || 'Ollama rejected the request due to invalid parameters.',
      httpStatus,
      'INVALID_REQUEST',
      { retryable: false, upstreamStatus: httpStatus }
    );
  }

  return new OllamaAnalysisError(
    sanitizeOllamaErrorText(rawMessage) || `Ollama (${modelName}) encountered an unexpected error. Your transcript is saved—please try again.`,
    500,
    'OLLAMA_ERROR',
    { retryable: true, upstreamStatus: httpStatus ?? undefined }
  );
}

export function computeRetryDelayMs(
  attempt: number,
  retryAfterMs?: number,
  options?: Pick<RetryPolicyOptions, 'baseDelayMs' | 'maxDelayMs' | 'random'>
): number {
  const baseDelayMs = Math.max(1, options?.baseDelayMs ?? DEFAULT_BASE_DELAY_MS);
  const maxDelayMs = Math.max(baseDelayMs, options?.maxDelayMs ?? DEFAULT_MAX_DELAY_MS);
  const randomFn = options?.random ?? Math.random;

  const exponentialDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
  const jitter = Math.round(Math.max(0, Math.min(1, randomFn())) * (exponentialDelay * 0.5));
  const backoffDelay = Math.min(maxDelayMs, exponentialDelay + jitter);

  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(maxDelayMs, Math.max(backoffDelay, retryAfterMs));
  }
  return backoffDelay;
}

export type AnalysisStageId =
  | 'reading'
  | 'understanding'
  | 'decisions'
  | 'action_items'
  | 'missing_info'
  | 'preparing';

export interface AnalysisStageEvent {
  stage: AnalysisStageId;
  status: 'in_progress' | 'completed';
  detail?: string;
  retryAttempt?: number;
  maxRetries?: number;
  isRetrying?: boolean;
}

export type AnalysisProgressCallback = (event: AnalysisStageEvent) => void;

async function callWithRetries(
  adapter: LlmClientAdapter,
  prompt: string,
  input: AnalyzeMeetingInput,
  options?: {
    retryPolicy?: RetryPolicyOptions;
    onProgress?: AnalysisProgressCallback;
  }
): Promise<MeetingAnalysisResult> {
  const maxRetries = Math.max(0, options?.retryPolicy?.maxRetries ?? DEFAULT_MAX_RETRIES);
  const sleep =
    options?.retryPolicy?.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const logger = options?.retryPolicy?.logger ?? console;
  const logOperational = (...args: unknown[]) => {
    if (typeof logger.info === 'function') {
      logger.info(...args);
    } else {
      logger.warn(...args);
    }
  };

  let lastMappedError: OllamaAnalysisError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const rawText = await adapter.generateStructuredJson(prompt, MEETMIND_SYSTEM_INSTRUCTION);
      const parsed = parseAndRecoverJson(rawText);
      return validateAndNormalizeAnalysis(parsed, input);
    } catch (err) {
      const mapped = mapOllamaError(err);
      lastMappedError = mapped;

      if (!mapped.retryable) {
        logger.error(
          `[MeetMind][Ollama Error] Non-retryable code=${mapped.code} status=${mapped.upstreamStatus ?? mapped.statusCode} message=${mapped.message}`
        );
        throw mapped;
      }

      if (attempt < maxRetries) {
        const delayMs = computeRetryDelayMs(attempt, mapped.retryAfterMs, options?.retryPolicy);
        const nextAttempt = attempt + 1;
        logOperational(
          `[MeetMind][Ollama Retry] attempt=${nextAttempt}/${maxRetries} code=${mapped.code} status=${mapped.upstreamStatus ?? mapped.statusCode} delayMs=${delayMs}`
        );
        options?.onProgress?.({
          stage: 'understanding',
          status: 'in_progress',
          detail: `Retrying Ollama (${getOllamaModel()}) (attempt ${nextAttempt} of ${maxRetries})...`,
          retryAttempt: nextAttempt,
          maxRetries,
          isRetrying: true,
        });
        await sleep(delayMs);
      } else {
        logOperational(
          `[MeetMind][Ollama Retry Exhausted] retries=${maxRetries} code=${mapped.code} status=${mapped.upstreamStatus ?? mapped.statusCode}`
        );
      }
    }
  }

  throw lastMappedError ?? new OllamaAnalysisError('Failed to analyze transcript with Ollama.', 500, 'OLLAMA_ERROR');
}

export async function analyzeMeetingTranscriptWithOllama(
  input: AnalyzeMeetingInput,
  adapter?: LlmClientAdapter,
  onProgress?: AnalysisProgressCallback,
  retryOptions?: RetryPolicyOptions
): Promise<MeetingAnalysisResult> {
  onProgress?.({ stage: 'reading', status: 'in_progress', detail: 'Validating and indexing transcript' });
  const transcript = input.transcript?.trim();
  if (!transcript) {
    throw new OllamaAnalysisError('Meeting transcript cannot be empty.', 400, 'EMPTY_TRANSCRIPT', {
      retryable: false,
    });
  }

  const client = adapter ?? createDefaultOllamaAdapter();
  const chunks = splitTranscriptIntoChunks(transcript);
  onProgress?.({
    stage: 'reading',
    status: 'completed',
    detail: chunks.length > 1 ? `Prepared ${chunks.length} transcript sections` : 'Transcript loaded',
  });

  const modelLabel = getOllamaModel();
  onProgress?.({
    stage: 'understanding',
    status: 'in_progress',
    detail:
      chunks.length > 1
        ? `Analyzing section 1 of ${chunks.length} via Ollama (${modelLabel})`
        : `Analyzing conversation via Ollama (${modelLabel})`,
  });

  let validated: MeetingAnalysisResult;
  if (chunks.length === 1) {
    const prompt = buildMeetingAnalysisPrompt({
      ...input,
      transcript: chunks[0],
    });
    validated = await callWithRetries(client, prompt, input, { retryPolicy: retryOptions, onProgress });
  } else {
    const partialResults: MeetingAnalysisResult[] = [];
    for (let i = 0; i < chunks.length; i++) {
      onProgress?.({
        stage: 'understanding',
        status: 'in_progress',
        detail: `Analyzing section ${i + 1} of ${chunks.length} via Ollama (${modelLabel})`,
      });
      const chunkPrompt = buildMeetingAnalysisPrompt({
        ...input,
        transcript: chunks[i],
        chunkInfo: { index: i, total: chunks.length },
      });
      const parsedChunk = await callWithRetries(client, chunkPrompt, input, {
        retryPolicy: retryOptions,
        onProgress,
      });
      partialResults.push(parsedChunk);
    }

    const consolidationPrompt = buildConsolidationPrompt(
      {
        title: input.title,
        meetingDate: input.meetingDate,
        meetingType: input.meetingType,
        participants: input.participants,
        description: input.description,
        defaultPriority: input.defaultPriority,
      },
      partialResults
    );
    validated = await callWithRetries(client, consolidationPrompt, input, {
      retryPolicy: retryOptions,
      onProgress,
    });
  }

  onProgress?.({ stage: 'understanding', status: 'completed' });

  onProgress?.({ stage: 'decisions', status: 'in_progress', detail: 'Validating extracted decisions' });
  onProgress?.({
    stage: 'decisions',
    status: 'completed',
    detail: `${validated.decisions.length} decision${validated.decisions.length === 1 ? '' : 's'} verified`,
  });

  onProgress?.({ stage: 'action_items', status: 'in_progress', detail: 'Mapping owners and deadlines' });
  onProgress?.({
    stage: 'action_items',
    status: 'completed',
    detail: `${validated.action_items.length} task${validated.action_items.length === 1 ? '' : 's'} extracted`,
  });

  onProgress?.({ stage: 'missing_info', status: 'in_progress', detail: 'Auditing incomplete or tentative items' });
  onProgress?.({
    stage: 'missing_info',
    status: 'completed',
    detail: `${validated.clarifications.length} clarification${validated.clarifications.length === 1 ? '' : 's'} flagged`,
  });

  onProgress?.({ stage: 'preparing', status: 'in_progress', detail: 'Saving report to database' });
  return validated;
}
