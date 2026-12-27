import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  MEETMIND_SYSTEM_INSTRUCTION,
  buildConsolidationPrompt,
  buildMeetingAnalysisPrompt,
} from '../prompts/meetingPrompts.js';

export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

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

export interface GeminiClientAdapter {
  generateStructuredJson(
    prompt: string,
    systemInstruction: string,
    options?: { modelOverride?: string }
  ): Promise<string>;
  supportsModelFallback?: boolean;
}

const ANALYSIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.OBJECT,
      properties: {
        overall_summary: { type: Type.STRING },
        main_topics: { type: Type.ARRAY, items: { type: Type.STRING } },
        key_discussion_points: { type: Type.ARRAY, items: { type: Type.STRING } },
        conclusions: { type: Type.ARRAY, items: { type: Type.STRING } },
        next_steps: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['overall_summary', 'main_topics', 'key_discussion_points', 'conclusions', 'next_steps'],
    },
    participants: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    decisions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING },
          context: { type: Type.STRING, nullable: true },
          responsible_party: { type: Type.STRING, nullable: true },
          evidence: { type: Type.STRING, nullable: true },
          confidence: { type: Type.NUMBER },
          evidence_type: { type: Type.STRING },
        },
        required: ['description', 'evidence_type', 'confidence'],
      },
    },
    action_items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING, nullable: true },
          assigned_to: { type: Type.STRING, nullable: true },
          due_date: { type: Type.STRING, nullable: true },
          original_deadline_text: { type: Type.STRING, nullable: true },
          priority: { type: Type.STRING },
          status: { type: Type.STRING },
          evidence: { type: Type.STRING, nullable: true },
          confidence: { type: Type.NUMBER },
          evidence_type: { type: Type.STRING },
        },
        required: ['title', 'priority', 'status', 'confidence', 'evidence_type'],
      },
    },
    clarifications: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          action_item_index: { type: Type.INTEGER, nullable: true },
          question: { type: Type.STRING },
          reason: { type: Type.STRING },
          missing_information: { type: Type.STRING },
          suggested_owner: { type: Type.STRING, nullable: true },
          suggested_deadline: { type: Type.STRING, nullable: true },
        },
        required: ['question', 'reason', 'missing_information'],
      },
    },
  },
  required: ['summary', 'participants', 'decisions', 'action_items', 'clarifications'],
};

export class GeminiAnalysisError extends Error {
  statusCode: number;
  code: string;
  retryable: boolean;
  retryAfterMs?: number;
  upstreamStatus?: number;
  quotaExhaustedDaily?: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code = 'GEMINI_ERROR',
    options?: {
      retryable?: boolean;
      retryAfterMs?: number;
      upstreamStatus?: number;
      quotaExhaustedDaily?: boolean;
    }
  ) {
    super(message);
    this.name = 'GeminiAnalysisError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryable = options?.retryable ?? statusCode >= 500;
    this.retryAfterMs = options?.retryAfterMs;
    this.upstreamStatus = options?.upstreamStatus;
    this.quotaExhaustedDaily = options?.quotaExhaustedDaily;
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

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 1000;
const DEFAULT_MAX_DELAY_MS = 30000;

/**
 * Strips any API keys, bearer tokens, or credential fragments before logging or persisting errors.
 */
export function sanitizeErrorText(raw: string): string {
  if (!raw) return '';
  let scrubbed = raw;
  const configuredKey = process.env.GEMINI_API_KEY?.trim();
  if (configuredKey && configuredKey.length > 4) {
    scrubbed = scrubbed.split(configuredKey).join('[REDACTED_KEY]');
  }
  scrubbed = scrubbed
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED_TOKEN]')
    .replace(/([?&](?:key|api_key|apikey)=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(x-goog-api-key["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[REDACTED]');
  return scrubbed.slice(0, 800);
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY' && key !== 'your_gemini_api_key');
}

export function createDefaultGeminiAdapter(): GeminiClientAdapter {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!isGeminiConfigured() || !apiKey) {
    throw new GeminiAnalysisError(
      'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets (or .env for local development).',
      503,
      'API_KEY_MISSING',
      { retryable: false }
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  return {
    supportsModelFallback: true,
    async generateStructuredJson(
      prompt: string,
      systemInstruction: string,
      callOptions?: { modelOverride?: string }
    ): Promise<string> {
      const timeoutMs = 55000;
      const model = callOptions?.modelOverride ?? GEMINI_MODEL;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const config: Record<string, unknown> = {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: ANALYSIS_RESPONSE_SCHEMA,
          abortSignal: controller.signal,
        };
        if (model === GEMINI_MODEL) {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config,
        });
        return (response.text ?? '').trim();
      } catch (err) {
        if (controller.signal.aborted) {
          throw new GeminiAnalysisError(
            'Gemini AI took too long to respond. Your meeting and transcript are saved—please click Retry Analysis to try again.',
            504,
            'GEMINI_TIMEOUT',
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
 * Attempts safe JSON extraction and recovery if the model returned markdown fences or surrounding text.
 */
export function parseAndRecoverJson(raw: string): unknown {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Empty response from Gemini');
  }
  let cleaned = raw.trim();

  // Strip markdown code fences if present
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Attempt recovery by extracting the outermost JSON object
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = cleaned.slice(firstBrace, lastBrace + 1);
      // Remove trailing commas before } or ]
      const repaired = slice.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(repaired);
    }
    throw new Error('Malformed JSON response from Gemini');
  }
}

function cleanString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'n/a') {
    return null;
  }
  return trimmed;
}

function normalizeIsoDate(val: unknown): string | null {
  const s = cleanString(val);
  if (!s) return null;
  const match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const parsed = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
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
 * Validates and normalizes parsed JSON into a strict MeetingAnalysisResult.
 * Enforces ambiguity invariants (never silently leaving missing owner/deadline tasks unflagged).
 */
export function validateAndNormalizeAnalysis(
  rawObj: unknown,
  input: AnalyzeMeetingInput
): MeetingAnalysisResult {
  if (!rawObj || typeof rawObj !== 'object') {
    throw new Error('Analysis payload must be a JSON object');
  }
  const obj = rawObj as Record<string, unknown>;
  const rawSummary = (obj.summary && typeof obj.summary === 'object' ? obj.summary : {}) as Record<
    string,
    unknown
  >;

  const overallSummary = cleanString(rawSummary.overall_summary);
  if (!overallSummary) {
    throw new Error('Analysis payload is missing required summary.overall_summary');
  }

  const summary: AnalyzedSummary = {
    overall_summary: overallSummary,
    main_topics: toStringArray(rawSummary.main_topics),
    key_discussion_points: toStringArray(rawSummary.key_discussion_points),
    conclusions: toStringArray(rawSummary.conclusions),
    next_steps: toStringArray(rawSummary.next_steps),
  };

  // Deduplicate participants while merging known participants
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

    // Deduplicate identical tasks
    const dedupKey = `${title.toLowerCase()}::${(assignedTo || '').toLowerCase()}`;
    if (seenTaskKeys.has(dedupKey)) return;
    seenTaskKeys.add(dedupKey);

    let status = normalizeStatus(a.status);
    let evidenceType = normalizeEvidenceType(a.evidence_type);

    // Enforce anti-hallucination rule: missing owner or missing/unresolved deadline requires clarification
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

  // Guarantee every action item with missing owner/deadline/Needs Clarification has a clarification entry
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

/**
 * Splits very long transcripts into context-preserving chunks at line/speaker boundaries.
 */
export function splitTranscriptIntoChunks(transcript: string, maxChunkChars = 18000, overlapChars = 1000): string[] {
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
      const chunkText = currentLines.join('\n');
      chunks.push(chunkText);

      // Keep trailing lines up to overlapChars for boundary continuity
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

    // Handle single ultra-long line without newlines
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

function extractHeaderCaseInsensitive(headers: unknown, name: string): string | null {
  if (!headers || typeof headers !== 'object') return null;
  const target = name.toLowerCase();

  if (typeof (headers as { get?: unknown }).get === 'function') {
    const val = (headers as { get: (n: string) => string | null | undefined }).get(name);
    if (typeof val === 'string' && val.trim()) return val.trim();
  }

  if (headers instanceof Map) {
    for (const [k, v] of headers.entries()) {
      if (String(k).toLowerCase() === target && v != null) {
        const str = String(v).trim();
        if (str) return str;
      }
    }
  }

  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() === target && v != null) {
      if (Array.isArray(v) && v.length > 0) {
        return String(v[0]).trim();
      }
      const str = String(v).trim();
      if (str) return str;
    }
  }
  return null;
}

export function parseRetryAfterValue(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw * 1000);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.round(numeric * 1000);
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, parsedDate - Date.now());
  }
  return null;
}

export function extractRetryAfterMs(err: unknown): number | null {
  if (!err || typeof err !== 'object') {
    if (typeof err === 'string') {
      const m = err.match(/retry[-_\s]?after\s*[:=]\s*([^\s,;]+)/i);
      if (m) return parseRetryAfterValue(m[1]);
    }
    return null;
  }

  const rec = err as Record<string, unknown>;
  if (typeof rec.retryAfterMs === 'number' && Number.isFinite(rec.retryAfterMs) && rec.retryAfterMs >= 0) {
    return Math.round(rec.retryAfterMs);
  }
  if (rec.retryAfter !== undefined) {
    const parsed = parseRetryAfterValue(rec.retryAfter);
    if (parsed !== null) return parsed;
  }

  const headerSources = [
    rec.headers,
    (rec.response as Record<string, unknown> | undefined)?.headers,
    (rec.cause as Record<string, unknown> | undefined)?.headers,
    ((rec.cause as Record<string, unknown> | undefined)?.response as Record<string, unknown> | undefined)?.headers,
  ];

  for (const src of headerSources) {
    const headerVal = extractHeaderCaseInsensitive(src, 'retry-after');
    if (headerVal) {
      const parsed = parseRetryAfterValue(headerVal);
      if (parsed !== null) return parsed;
    }
  }

  const msg = typeof rec.message === 'string' ? rec.message : '';
  if (msg) {
    const headerMatch = msg.match(/retry[-_\s]?after\s*[:=]\s*([^\s,;]+)/i);
    if (headerMatch) {
      const parsed = parseRetryAfterValue(headerMatch[1]);
      if (parsed !== null) return parsed;
    }
    const retryDelayMatch = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
    if (retryDelayMatch) {
      return Math.round(Number(retryDelayMatch[1]) * 1000);
    }
  }

  return null;
}

function extractErrorMetadata(err: unknown): {
  httpStatus: number | null;
  rpcStatus: string | null;
  rawMessage: string;
  retryAfterMs: number | null;
} {
  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '');
  let httpStatus: number | null = null;
  let rpcStatus: string | null = null;

  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const statusCandidates = [
      rec.upstreamStatus,
      rec.status,
      rec.statusCode,
      typeof rec.code === 'number' ? rec.code : null,
      (rec.response as Record<string, unknown> | undefined)?.status,
      (rec.cause as Record<string, unknown> | undefined)?.status,
      (rec.cause as Record<string, unknown> | undefined)?.statusCode,
    ];
    for (const candidate of statusCandidates) {
      if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 100 && candidate <= 599) {
        httpStatus = candidate;
        break;
      }
    }
    if (typeof rec.status === 'string') {
      rpcStatus = rec.status.toUpperCase();
    } else if (typeof rec.code === 'string') {
      rpcStatus = rec.code.toUpperCase();
    }
  }

  // Inspect embedded JSON payload if @google/genai serialized an API error body into message
  const firstBrace = rawMessage.indexOf('{');
  const lastBrace = rawMessage.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(rawMessage.slice(firstBrace, lastBrace + 1)) as {
        error?: { code?: unknown; status?: unknown; message?: unknown };
      };
      if (parsed?.error) {
        if (httpStatus === null && typeof parsed.error.code === 'number') {
          httpStatus = parsed.error.code;
        }
        if (!rpcStatus && typeof parsed.error.status === 'string') {
          rpcStatus = parsed.error.status.toUpperCase();
        }
      }
    } catch {
      // Ignore non-JSON braces in message text
    }
  }

  if (httpStatus === null) {
    const statusMatch = rawMessage.match(/(?:status[:\s]+|^|\b)(400|401|403|404|429|500|502|503|504)\b/);
    if (statusMatch) {
      httpStatus = Number(statusMatch[1]);
    }
  }

  return {
    httpStatus,
    rpcStatus,
    rawMessage,
    retryAfterMs: extractRetryAfterMs(err),
  };
}

export function mapProviderError(err: unknown): GeminiAnalysisError {
  if (err instanceof GeminiAnalysisError) {
    return err;
  }

  const { httpStatus, rpcStatus, rawMessage, retryAfterMs } = extractErrorMetadata(err);
  const safeRaw = sanitizeErrorText(rawMessage);
  const lower = `${rpcStatus ?? ''} ${safeRaw}`.toLowerCase();

  // Permanent auth & key failures (never retry)
  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    rpcStatus === 'UNAUTHENTICATED' ||
    rpcStatus === 'PERMISSION_DENIED' ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('invalid api key')
  ) {
    return new GeminiAnalysisError(
      'Invalid or unauthorized Gemini API key. Please check GEMINI_API_KEY configuration in Settings > Secrets.',
      401,
      'API_KEY_INVALID',
      { retryable: false, upstreamStatus: httpStatus ?? 401 }
    );
  }

  // Permanent bad request / invalid input / model missing (never retry)
  if (
    httpStatus === 404 ||
    rpcStatus === 'NOT_FOUND' ||
    (lower.includes('not_found') && lower.includes('model'))
  ) {
    return new GeminiAnalysisError(
      `Configured Gemini model (${GEMINI_MODEL}) was not found or is unavailable.`,
      502,
      'MODEL_NOT_FOUND',
      { retryable: false, upstreamStatus: httpStatus ?? 404 }
    );
  }

  if (
    httpStatus === 400 ||
    rpcStatus === 'INVALID_ARGUMENT' ||
    rpcStatus === 'FAILED_PRECONDITION' ||
    lower.includes('invalid_argument') ||
    lower.includes('failed_precondition')
  ) {
    return new GeminiAnalysisError(
      'The meeting request could not be processed due to an invalid input format or payload size.',
      400,
      'INVALID_REQUEST',
      { retryable: false, upstreamStatus: 400 }
    );
  }

  // Temporary 503 Service Unavailable / high demand / overloaded (retryable)
  if (
    httpStatus === 503 ||
    rpcStatus === 'UNAVAILABLE' ||
    rpcStatus === 'SERVICE_UNAVAILABLE' ||
    lower.includes('service_unavailable') ||
    lower.includes('currently experiencing high demand') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily unavailable')
  ) {
    return new GeminiAnalysisError(
      'Gemini AI is currently experiencing high demand and is temporarily unavailable. Your meeting and transcript are saved—please click Retry Analysis in a moment.',
      503,
      'GEMINI_SERVICE_UNAVAILABLE',
      { retryable: true, retryAfterMs: retryAfterMs ?? undefined, upstreamStatus: httpStatus ?? 503 }
    );
  }

  // Temporary 429 Rate Limit vs Daily/Plan Quota Exhaustion
  if (
    httpStatus === 429 ||
    rpcStatus === 'RESOURCE_EXHAUSTED' ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota')
  ) {
    const isDailyQuota =
      lower.includes('per day') ||
      lower.includes('free_tier_requests') ||
      lower.includes('generate_content_free_tier_requests') ||
      lower.includes('plan and billing') ||
      (retryAfterMs !== null && retryAfterMs > 60_000);

    if (isDailyQuota) {
      return new GeminiAnalysisError(
        'Daily free-tier Gemini API request quota was reached for the primary model. Your meeting and transcript are saved—please try again after quota reset or check your API plan in Google AI Studio.',
        429,
        'DAILY_QUOTA_EXCEEDED',
        {
          retryable: false,
          quotaExhaustedDaily: true,
          retryAfterMs: retryAfterMs ?? undefined,
          upstreamStatus: httpStatus ?? 429,
        }
      );
    }

    return new GeminiAnalysisError(
      'Gemini AI rate limit was temporarily reached. Your meeting and transcript are saved—please wait briefly and click Retry Analysis.',
      429,
      'RATE_LIMITED',
      { retryable: true, retryAfterMs: retryAfterMs ?? undefined, upstreamStatus: httpStatus ?? 429 }
    );
  }

  // Temporary 504 Gateway / Request Timeout / Aborted request (retryable)
  const errName =
    err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name).toLowerCase() : '';
  if (
    httpStatus === 504 ||
    rpcStatus === 'DEADLINE_EXCEEDED' ||
    rpcStatus === 'ETIMEDOUT' ||
    errName === 'aborterror' ||
    errName === 'timeouterror' ||
    lower.includes('deadline_exceeded') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('operation was aborted')
  ) {
    return new GeminiAnalysisError(
      'Gemini AI took too long to respond. Your meeting and transcript are saved—please click Retry Analysis to try again.',
      504,
      'GEMINI_TIMEOUT',
      { retryable: true, retryAfterMs: retryAfterMs ?? undefined, upstreamStatus: httpStatus ?? 504 }
    );
  }

  // Temporary 500 Internal Server Error / 502 Bad Gateway (retryable)
  if (
    httpStatus === 500 ||
    httpStatus === 502 ||
    rpcStatus === 'INTERNAL' ||
    lower.includes('"status":"internal"') ||
    lower.includes('internal server error')
  ) {
    return new GeminiAnalysisError(
      'Gemini AI encountered a temporary server error. Your meeting and transcript are saved—please click Retry Analysis shortly.',
      500,
      'GEMINI_INTERNAL_ERROR',
      { retryable: true, retryAfterMs: retryAfterMs ?? undefined, upstreamStatus: httpStatus ?? 500 }
    );
  }

  // Transient network connectivity failures (retryable)
  if (
    rpcStatus === 'ECONNRESET' ||
    rpcStatus === 'ECONNREFUSED' ||
    rpcStatus === 'ENOTFOUND' ||
    rpcStatus === 'EAI_AGAIN' ||
    lower.includes('fetch failed') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('socket hang up') ||
    lower.includes('network')
  ) {
    return new GeminiAnalysisError(
      'Unable to reach Gemini AI right now. Your meeting and transcript are saved—please check connectivity and click Retry Analysis.',
      503,
      'GEMINI_UNAVAILABLE',
      { retryable: true, retryAfterMs: retryAfterMs ?? undefined, upstreamStatus: 503 }
    );
  }

  // Empty or malformed JSON output from AI (retryable)
  if (
    lower.includes('empty response from gemini') ||
    lower.includes('malformed json response from gemini')
  ) {
    return new GeminiAnalysisError(
      'Gemini AI returned an incomplete response. Your meeting and transcript are saved—please click Retry Analysis to try again.',
      500,
      'INVALID_AI_RESPONSE',
      { retryable: true }
    );
  }

  // Non-retryable other 4xx errors
  if (httpStatus !== null && httpStatus >= 400 && httpStatus < 500) {
    return new GeminiAnalysisError(
      safeRaw || 'The request to Gemini AI was rejected due to an invalid configuration or input.',
      httpStatus,
      'INVALID_REQUEST',
      { retryable: false, upstreamStatus: httpStatus }
    );
  }

  return new GeminiAnalysisError(
    'Meeting analysis failed due to an unexpected Gemini service issue. Your transcript is saved—please click Retry Analysis to try again.',
    500,
    'ANALYSIS_FAILED',
    { retryable: true, retryAfterMs: retryAfterMs ?? undefined, upstreamStatus: httpStatus ?? undefined }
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

function buildRetryStatusDetail(mapped: GeminiAnalysisError, nextAttempt: number, maxRetries: number): string {
  const statusTag = mapped.upstreamStatus ?? mapped.statusCode;
  if (mapped.code === 'RATE_LIMITED') {
    return `Gemini AI rate limit reached (${statusTag}). Retrying automatically (attempt ${nextAttempt} of ${maxRetries})...`;
  }
  if (mapped.code === 'GEMINI_TIMEOUT') {
    return `Gemini AI timed out (${statusTag}). Retrying automatically (attempt ${nextAttempt} of ${maxRetries})...`;
  }
  return `Gemini AI temporarily unavailable (${statusTag}). Retrying automatically (attempt ${nextAttempt} of ${maxRetries})...`;
}

async function callWithRetries(
  adapter: GeminiClientAdapter,
  prompt: string,
  options?: {
    retryPolicy?: RetryPolicyOptions;
    onProgress?: AnalysisProgressCallback;
  }
): Promise<unknown> {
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

  let lastMappedError: GeminiAnalysisError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const rawText = await adapter.generateStructuredJson(prompt, MEETMIND_SYSTEM_INSTRUCTION);
      return parseAndRecoverJson(rawText);
    } catch (err) {
      const mapped = mapProviderError(err);
      lastMappedError = mapped;
      const rawDetail = sanitizeErrorText(err instanceof Error ? err.message : String(err));

      // Never retry invalid API keys or permanent client errors
      if (!mapped.retryable) {
        if (mapped.quotaExhaustedDaily && adapter.supportsModelFallback) {
          logOperational(
            `[MeetMind][Gemini Quota] Primary model ${GEMINI_MODEL} daily quota reached (status=${mapped.upstreamStatus ?? mapped.statusCode}); switching immediately to ${GEMINI_FALLBACK_MODEL}.`
          );
          break;
        }
        logger.error(
          `[MeetMind][Gemini Error] Non-retryable failure code=${mapped.code} status=${mapped.upstreamStatus ?? mapped.statusCode} detail=${rawDetail}`
        );
        throw mapped;
      }

      if (attempt < maxRetries) {
        const delayMs = computeRetryDelayMs(attempt, mapped.retryAfterMs, options?.retryPolicy);
        const nextAttempt = attempt + 1;
        logOperational(
          `[MeetMind][Gemini Retry] attempt=${nextAttempt}/${maxRetries} code=${mapped.code} status=${mapped.upstreamStatus ?? mapped.statusCode} delayMs=${delayMs} retryAfterMs=${mapped.retryAfterMs ?? 'none'}`
        );
        options?.onProgress?.({
          stage: 'understanding',
          status: 'in_progress',
          detail: buildRetryStatusDetail(mapped, nextAttempt, maxRetries),
          retryAttempt: nextAttempt,
          maxRetries,
          isRetrying: true,
        });
        await sleep(delayMs);
      } else {
        logOperational(
          `[MeetMind][Gemini Retry Exhausted] retries=${maxRetries} code=${mapped.code} status=${mapped.upstreamStatus ?? mapped.statusCode}`
        );
      }
    }
  }

  // If primary model stayed temporarily unavailable/rate-limited/timed-out or hit daily quota, try backup free-tier model
  if (adapter.supportsModelFallback && (lastMappedError?.retryable || lastMappedError?.quotaExhaustedDaily)) {
    const statusTag = lastMappedError.upstreamStatus ?? lastMappedError.statusCode;
    logOperational(
      `[MeetMind][Gemini Fallback] Switching from ${GEMINI_MODEL} to ${GEMINI_FALLBACK_MODEL} after status=${statusTag} code=${lastMappedError.code}`
    );
    options?.onProgress?.({
      stage: 'understanding',
      status: 'in_progress',
      detail: lastMappedError.quotaExhaustedDaily
        ? `Primary Gemini model daily quota reached (${statusTag}). Switching automatically to backup model...`
        : `Primary Gemini model busy (${statusTag}). Switching automatically to backup model...`,
      isRetrying: true,
    });
    const fallbackMaxAttempts = 2;
    for (let fbAttempt = 0; fbAttempt < fallbackMaxAttempts; fbAttempt++) {
      try {
        const fallbackText = await adapter.generateStructuredJson(prompt, MEETMIND_SYSTEM_INSTRUCTION, {
          modelOverride: GEMINI_FALLBACK_MODEL,
        });
        return parseAndRecoverJson(fallbackText);
      } catch (fallbackErr) {
        const fallbackMapped = mapProviderError(fallbackErr);
        logOperational(
          `[MeetMind][Gemini Fallback ${fbAttempt + 1}/${fallbackMaxAttempts} Failed] model=${GEMINI_FALLBACK_MODEL} code=${fallbackMapped.code} status=${fallbackMapped.upstreamStatus ?? fallbackMapped.statusCode}`
        );
        if (!fallbackMapped.retryable || fbAttempt + 1 >= fallbackMaxAttempts) {
          throw fallbackMapped.quotaExhaustedDaily ? fallbackMapped : lastMappedError;
        }
        const delayMs = computeRetryDelayMs(0, fallbackMapped.retryAfterMs, options?.retryPolicy);
        await sleep(delayMs);
      }
    }
  }

  throw lastMappedError ?? new GeminiAnalysisError('Failed to analyze transcript with Gemini.', 500, 'ANALYSIS_FAILED');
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

export async function analyzeMeetingTranscript(
  input: AnalyzeMeetingInput,
  adapter?: GeminiClientAdapter,
  onProgress?: AnalysisProgressCallback,
  retryOptions?: RetryPolicyOptions
): Promise<MeetingAnalysisResult> {
  onProgress?.({ stage: 'reading', status: 'in_progress', detail: 'Validating and indexing transcript' });
  const transcript = input.transcript?.trim();
  if (!transcript) {
    throw new GeminiAnalysisError('Meeting transcript cannot be empty.', 400, 'EMPTY_TRANSCRIPT', {
      retryable: false,
    });
  }

  const client = adapter ?? createDefaultGeminiAdapter();
  const chunks = splitTranscriptIntoChunks(transcript);
  onProgress?.({
    stage: 'reading',
    status: 'completed',
    detail: chunks.length > 1 ? `Prepared ${chunks.length} transcript sections` : 'Transcript loaded',
  });

  onProgress?.({
    stage: 'understanding',
    status: 'in_progress',
    detail: chunks.length > 1 ? `Analyzing section 1 of ${chunks.length}` : 'Analyzing conversation with Gemini AI',
  });

  let rawResult: unknown;
  if (chunks.length === 1) {
    const prompt = buildMeetingAnalysisPrompt({
      ...input,
      transcript: chunks[0],
    });
    rawResult = await callWithRetries(client, prompt, { retryPolicy: retryOptions, onProgress });
  } else {
    const partialResults: unknown[] = [];
    for (let i = 0; i < chunks.length; i++) {
      onProgress?.({
        stage: 'understanding',
        status: 'in_progress',
        detail: `Analyzing section ${i + 1} of ${chunks.length}`,
      });
      const chunkPrompt = buildMeetingAnalysisPrompt({
        ...input,
        transcript: chunks[i],
        chunkInfo: { index: i, total: chunks.length },
      });
      const parsedChunk = await callWithRetries(client, chunkPrompt, {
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
    rawResult = await callWithRetries(client, consolidationPrompt, {
      retryPolicy: retryOptions,
      onProgress,
    });
  }

  onProgress?.({ stage: 'understanding', status: 'completed' });

  onProgress?.({ stage: 'decisions', status: 'in_progress', detail: 'Validating extracted decisions' });
  const validated = validateAndNormalizeAnalysis(rawResult, input);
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
