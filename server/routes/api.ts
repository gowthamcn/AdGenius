import express, { type Request, type Response, type Router } from 'express';
import multer from 'multer';
import type { DatabaseSync } from 'node:sqlite';
import {
  getDb,
  withTransaction,
  type ActionItemRecord,
  type ClarificationRecord,
  type DecisionRecord,
  type MeetingRecord,
  type ParticipantRecord,
} from '../db/database.js';
import {
  analyzeMeetingTranscriptWithOllama,
  checkOllamaConnection,
  getOllamaBaseUrl,
  getOllamaModel,
  mapOllamaError,
  OllamaAnalysisError,
  sanitizeOllamaErrorText,
  testOllamaConnection,
  type AnalysisProgressCallback,
  type LlmClientAdapter,
  type RetryPolicyOptions,
} from '../services/ollamaService.js';
import {
  extractTextFromUploadedFile,
  FileExtractionError,
  MAX_UPLOAD_BYTES,
} from '../services/fileParserService.js';
import {
  generateActionItemsCsv,
  generateMeetingDocx,
  generateMeetingPdf,
  parseSummaryJson,
} from '../services/reportExportService.js';
import { SAMPLE_MEETINGS } from '../services/sampleDataService.js';

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'meeting_report';
}

function isValidIsoDate(val: string | null | undefined): boolean {
  if (!val) return true;
  const match = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function parsePositiveInt(val: unknown): number | null {
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function fetchMeetingBundle(db: DatabaseSync, meetingId: number) {
  const meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(meetingId) as MeetingRecord | undefined;
  if (!meeting) return null;

  const participants = db
    .prepare('SELECT * FROM participants WHERE meeting_id = ? ORDER BY id ASC')
    .all(meetingId) as unknown as ParticipantRecord[];

  const decisions = db
    .prepare('SELECT * FROM decisions WHERE meeting_id = ? ORDER BY id ASC')
    .all(meetingId) as unknown as DecisionRecord[];

  const actionItems = db
    .prepare('SELECT * FROM action_items WHERE meeting_id = ? ORDER BY id ASC')
    .all(meetingId) as unknown as ActionItemRecord[];

  const clarifications = db
    .prepare('SELECT * FROM clarifications WHERE meeting_id = ? ORDER BY id ASC')
    .all(meetingId) as unknown as ClarificationRecord[];

  const today = getTodayIso();
  const enrichedActions = actionItems.map((item) => ({
    ...item,
    is_overdue: Boolean(item.due_date && item.due_date < today && item.status !== 'Completed'),
  }));

  return {
    meeting,
    summary: parseSummaryJson(meeting),
    participants,
    decisions,
    action_items: enrichedActions,
    clarifications,
  };
}

function getAppSettings(db: DatabaseSync): {
  default_priority: 'High' | 'Medium' | 'Low';
  date_format: 'YYYY-MM-DD' | 'MMM D, YYYY' | 'DD/MM/YYYY';
} {
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const dp = map.get('default_priority');
  const df = map.get('date_format');
  return {
    default_priority: dp === 'High' || dp === 'Low' ? dp : 'Medium',
    date_format: df === 'MMM D, YYYY' || df === 'DD/MM/YYYY' ? df : 'YYYY-MM-DD',
  };
}

export interface ApiRouterOptions {
  db?: DatabaseSync;
  llmAdapter?: LlmClientAdapter;
  geminiAdapter?: LlmClientAdapter;
  retryOptions?: RetryPolicyOptions;
  ollamaBaseUrl?: string;
}

export function createApiRouter(options: ApiRouterOptions = {}): Router {
  const router = express.Router();
  const resolveDb = () => options.db ?? getDb();
  const activeAnalyses = new Set<number>();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES },
  });

  // Health check
  router.get('/health', async (_req: Request, res: Response) => {
    try {
      const db = resolveDb();
      db.prepare('SELECT 1 AS ok').get();
      const aiStatus = await checkOllamaConnection({
        baseUrl: options.ollamaBaseUrl,
        timeoutMs: 1500,
      });
      res.json({
        status: 'ok',
        database: 'connected',
        aiProvider: 'ollama',
        ollamaConfigured: true,
        ollamaConnected: aiStatus.connected,
        modelAvailable: aiStatus.modelAvailable,
        ollamaBaseUrl: aiStatus.baseUrl,
        model: aiStatus.modelName,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        status: 'error',
        database: 'disconnected',
        error: err instanceof Error ? err.message : 'Database health check failed',
      });
    }
  });

  // Ollama connection status check
  router.get('/ai/status', async (_req: Request, res: Response) => {
    const status = await checkOllamaConnection({ baseUrl: options.ollamaBaseUrl });
    return res.json(status);
  });

  // Live test of Ollama + qwen3:2b chat inference
  router.post('/ai/test', async (_req: Request, res: Response) => {
    const result = await testOllamaConnection({ baseUrl: options.ollamaBaseUrl });
    return res.status(result.inferenceOk ? 200 : 503).json(result);
  });

  // Sample demo transcripts
  router.get('/samples', (_req: Request, res: Response) => {
    res.json({ items: SAMPLE_MEETINGS });
  });

  // Extract transcript from uploaded PDF, DOCX, TXT, CSV
  router.post('/files/extract', (req: Request, res: Response) => {
    upload.single('file')(req, res, async (multerErr: unknown) => {
      if (multerErr) {
        if (multerErr instanceof multer.MulterError && multerErr.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ error: 'File exceeds the 10 MB maximum upload size.' });
        }
        return res.status(400).json({
          error: multerErr instanceof Error ? multerErr.message : 'File upload failed.',
        });
      }

      if (!req.file) {
        return res.status(400).json({ error: 'No file was uploaded.' });
      }

      try {
        const result = await extractTextFromUploadedFile(
          req.file.buffer,
          req.file.originalname,
          req.file.size
        );
        return res.json(result);
      } catch (err) {
        if (err instanceof FileExtractionError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to extract text from file.',
        });
      }
    });
  });

  // Create meeting
  router.post('/meetings', (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const body = req.body ?? {};
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
      const meetingDate =
        typeof body.meeting_date === 'string' && body.meeting_date.trim() ? body.meeting_date.trim() : null;
      const meetingType =
        typeof body.meeting_type === 'string' && body.meeting_type.trim() ? body.meeting_type.trim() : 'General';
      const description =
        typeof body.description === 'string' && body.description.trim() ? body.description.trim() : null;
      const isDemo = body.is_demo ? 1 : 0;

      if (!title) {
        return res.status(400).json({ error: 'Meeting title is required.' });
      }
      if (!transcript) {
        return res.status(400).json({ error: 'Meeting transcript is required.' });
      }
      if (!isValidIsoDate(meetingDate)) {
        return res.status(400).json({ error: 'Meeting date must be in YYYY-MM-DD format.' });
      }

      const rawParticipants: string[] = Array.isArray(body.participants)
        ? body.participants
        : typeof body.participants === 'string'
          ? body.participants.split(',')
          : [];
      const participants = Array.from(
        new Set(rawParticipants.map((p) => String(p).trim()).filter(Boolean))
      );

      const meetingId = withTransaction(db, () => {
        const info = db
          .prepare(
            `INSERT INTO meetings (title, meeting_date, meeting_type, description, original_transcript, analysis_status, is_demo)
             VALUES (?, ?, ?, ?, ?, 'pending', ?)`
          )
          .run(title, meetingDate, meetingType, description, transcript, isDemo);

        const id = Number(info.lastInsertRowid);
        const insertParticipant = db.prepare('INSERT INTO participants (meeting_id, name) VALUES (?, ?)');
        for (const name of participants) {
          insertParticipant.run(id, name);
        }
        return id;
      });

      const bundle = fetchMeetingBundle(db, meetingId);
      return res.status(201).json(bundle);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create meeting.',
      });
    }
  });

  // List meetings with search, date filtering, pagination
  router.get('/meetings', (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const dateFrom = typeof req.query.date_from === 'string' ? req.query.date_from.trim() : '';
      const dateTo = typeof req.query.date_to === 'string' ? req.query.date_to.trim() : '';
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const offset = Math.max(Number(req.query.offset) || 0, 0);

      const where: string[] = [];
      const params: Array<string | number> = [];

      if (search) {
        where.push('(m.title LIKE ? OR m.description LIKE ? OR m.meeting_type LIKE ? OR m.summary LIKE ?)');
        const q = `%${search}%`;
        params.push(q, q, q, q);
      }
      if (dateFrom) {
        where.push('m.meeting_date >= ?');
        params.push(dateFrom);
      }
      if (dateTo) {
        where.push('m.meeting_date <= ?');
        params.push(dateTo);
      }
      if (statusFilter && statusFilter !== 'all') {
        where.push('m.analysis_status = ?');
        params.push(statusFilter);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

      const totalRow = db
        .prepare(`SELECT COUNT(*) AS count FROM meetings m ${whereSql}`)
        .get(...params) as { count: number };

      const items = db
        .prepare(
          `SELECT
             m.id, m.title, m.meeting_date, m.meeting_type, m.description, m.summary,
             m.analysis_status, m.analysis_error, m.is_demo, m.created_at, m.updated_at,
             (SELECT COUNT(*) FROM participants p WHERE p.meeting_id = m.id) AS participant_count,
             (SELECT COUNT(*) FROM decisions d WHERE d.meeting_id = m.id) AS decision_count,
             (SELECT COUNT(*) FROM action_items a WHERE a.meeting_id = m.id) AS action_item_count,
             (SELECT COUNT(*) FROM action_items a WHERE a.meeting_id = m.id AND a.status = 'Completed') AS completed_task_count,
             (SELECT COUNT(*) FROM clarifications c WHERE c.meeting_id = m.id AND c.status = 'Unresolved') AS unresolved_clarification_count
           FROM meetings m
           ${whereSql}
           ORDER BY COALESCE(m.meeting_date, substr(m.created_at, 1, 10)) DESC, m.id DESC
           LIMIT ? OFFSET ?`
        )
        .all(...params, limit, offset);

      return res.json({ items, total: totalRow.count, limit, offset });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list meetings.',
      });
    }
  });

  // Get full meeting report
  router.get('/meetings/:id', (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid meeting ID.' });

      const db = resolveDb();
      const bundle = fetchMeetingBundle(db, id);
      if (!bundle) return res.status(404).json({ error: 'Meeting not found.' });

      return res.json(bundle);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load meeting.',
      });
    }
  });

  // Update existing meeting metadata/transcript (supports editing and retrying without creating duplicates)
  router.put('/meetings/:id', (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid meeting ID.' });

      const db = resolveDb();
      const existing = db.prepare('SELECT * FROM meetings WHERE id = ?').get(id) as MeetingRecord | undefined;
      if (!existing) return res.status(404).json({ error: 'Meeting not found.' });

      const body = req.body ?? {};
      const title = typeof body.title === 'string' ? body.title.trim() : existing.title;
      const transcript =
        typeof body.transcript === 'string' ? body.transcript.trim() : existing.original_transcript;
      const meetingDate =
        body.meeting_date !== undefined
          ? (typeof body.meeting_date === 'string' && body.meeting_date.trim() ? body.meeting_date.trim() : null)
          : existing.meeting_date;
      const meetingType =
        typeof body.meeting_type === 'string' && body.meeting_type.trim()
          ? body.meeting_type.trim()
          : existing.meeting_type;
      const description =
        body.description !== undefined
          ? (typeof body.description === 'string' && body.description.trim() ? body.description.trim() : null)
          : existing.description;

      if (!title) {
        return res.status(400).json({ error: 'Meeting title is required.' });
      }
      if (!transcript) {
        return res.status(400).json({ error: 'Meeting transcript is required.' });
      }
      if (!isValidIsoDate(meetingDate)) {
        return res.status(400).json({ error: 'Meeting date must be in YYYY-MM-DD format.' });
      }

      const rawParticipants: string[] | null = Array.isArray(body.participants)
        ? body.participants
        : typeof body.participants === 'string'
          ? body.participants.split(',')
          : null;

      withTransaction(db, () => {
        db.prepare(
          `UPDATE meetings
           SET title = ?, meeting_date = ?, meeting_type = ?, description = ?, original_transcript = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(title, meetingDate, meetingType, description, transcript, id);

        if (rawParticipants !== null) {
          const participants = Array.from(
            new Set(rawParticipants.map((p) => String(p).trim()).filter(Boolean))
          );
          db.prepare('DELETE FROM participants WHERE meeting_id = ?').run(id);
          const insertParticipant = db.prepare('INSERT INTO participants (meeting_id, name) VALUES (?, ?)');
          for (const name of participants) {
            insertParticipant.run(id, name);
          }
        }
      });

      const bundle = fetchMeetingBundle(db, id);
      return res.json(bundle);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update meeting.',
      });
    }
  });

  // Delete meeting
  router.delete('/meetings/:id', (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid meeting ID.' });

      const db = resolveDb();
      const info = db.prepare('DELETE FROM meetings WHERE id = ?').run(id);
      if (info.changes === 0) {
        return res.status(404).json({ error: 'Meeting not found.' });
      }
      return res.json({ deleted: true, id });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete meeting.',
      });
    }
  });

  async function executeAndPersistAnalysis(
    db: DatabaseSync,
    id: number,
    onProgress?: AnalysisProgressCallback
  ) {
    if (activeAnalyses.has(id)) {
      throw new OllamaAnalysisError(
        'Analysis is already running for this meeting. Please wait for it to finish.',
        409,
        'ANALYSIS_IN_PROGRESS',
        { retryable: false }
      );
    }

    const meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(id) as MeetingRecord | undefined;
    if (!meeting) {
      throw new OllamaAnalysisError('Meeting not found.', 404, 'NOT_FOUND', { retryable: false });
    }

    const existingParticipants = (
      db.prepare('SELECT name FROM participants WHERE meeting_id = ?').all(id) as Array<{ name: string }>
    ).map((p) => p.name);

    const settings = getAppSettings(db);
    activeAnalyses.add(id);

    db.prepare(
      `UPDATE meetings SET analysis_status = 'analyzing', analysis_error = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(id);

    try {
      const activeAdapter = options.llmAdapter ?? options.geminiAdapter;
      const result = await analyzeMeetingTranscriptWithOllama(
        {
          title: meeting.title,
          meetingDate: meeting.meeting_date,
          meetingType: meeting.meeting_type,
          participants: existingParticipants,
          description: meeting.description,
          defaultPriority: settings.default_priority,
          transcript: meeting.original_transcript,
        },
        activeAdapter,
        onProgress,
        options.retryOptions
      );

      withTransaction(db, () => {
        db.prepare('DELETE FROM clarifications WHERE meeting_id = ?').run(id);
        db.prepare('DELETE FROM action_items WHERE meeting_id = ?').run(id);
        db.prepare('DELETE FROM decisions WHERE meeting_id = ?').run(id);
        db.prepare('DELETE FROM participants WHERE meeting_id = ?').run(id);

        db.prepare(
          `UPDATE meetings
           SET summary = ?, summary_json = ?, analysis_status = 'completed', analysis_error = NULL, updated_at = datetime('now')
           WHERE id = ?`
        ).run(result.summary.overall_summary, JSON.stringify(result.summary), id);

        const insertParticipant = db.prepare('INSERT INTO participants (meeting_id, name) VALUES (?, ?)');
        for (const pName of result.participants) {
          insertParticipant.run(id, pName);
        }

        const insertDecision = db.prepare(
          `INSERT INTO decisions (meeting_id, description, context, responsible_party, evidence, confidence, evidence_type)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        for (const d of result.decisions) {
          insertDecision.run(
            id,
            d.description,
            d.context,
            d.responsible_party,
            d.evidence,
            d.confidence,
            d.evidence_type
          );
        }

        const insertAction = db.prepare(
          `INSERT INTO action_items (
             meeting_id, title, description, assigned_to, due_date, original_deadline_text,
             priority, status, evidence, confidence, evidence_type, user_clarified
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        );
        const insertedActionIds: number[] = [];
        for (const a of result.action_items) {
          const info = insertAction.run(
            id,
            a.title,
            a.description,
            a.assigned_to,
            a.due_date,
            a.original_deadline_text,
            a.priority,
            a.status,
            a.evidence,
            a.confidence,
            a.evidence_type
          );
          insertedActionIds.push(Number(info.lastInsertRowid));
        }

        const insertClarification = db.prepare(
          `INSERT INTO clarifications (
             meeting_id, action_item_id, question, reason, missing_information,
             suggested_owner, suggested_deadline, status
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Unresolved')`
        );
        for (const c of result.clarifications) {
          const linkedActionId =
            c.action_item_index !== null && insertedActionIds[c.action_item_index] !== undefined
              ? insertedActionIds[c.action_item_index]
              : null;
          insertClarification.run(
            id,
            linkedActionId,
            c.question,
            c.reason,
            c.missing_information,
            c.suggested_owner,
            c.suggested_deadline
          );
        }
      });

      onProgress?.({ stage: 'preparing', status: 'completed', detail: 'Report ready' });
      return fetchMeetingBundle(db, id);
    } catch (err) {
      const mapped = err instanceof OllamaAnalysisError ? err : mapOllamaError(err);
      const safeMessage = sanitizeOllamaErrorText(mapped.message || 'Meeting analysis failed.');
      const logger = options.retryOptions?.logger ?? console;
      const logLine = `[MeetMind][Analysis Paused] meetingId=${id} code=${mapped.code} status=${mapped.statusCode} retryable=${mapped.retryable} message=${safeMessage}`;
      if (mapped.retryable && typeof logger.info === 'function') {
        logger.info(logLine);
      } else if (mapped.retryable) {
        logger.warn(logLine);
      } else {
        logger.error(logLine);
      }

      db.prepare(
        `UPDATE meetings SET analysis_status = 'failed', analysis_error = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(safeMessage, id);
      throw mapped;
    } finally {
      activeAnalyses.delete(id);
    }
  }

  function formatAnalysisErrorPayload(err: unknown) {
    const mapped = err instanceof OllamaAnalysisError ? err : mapOllamaError(err);
    const retryAfterSeconds =
      typeof mapped.retryAfterMs === 'number' && mapped.retryAfterMs > 0
        ? Math.max(1, Math.ceil(mapped.retryAfterMs / 1000))
        : undefined;
    return {
      statusCode: mapped.statusCode,
      retryAfterSeconds,
      body: {
        error: sanitizeOllamaErrorText(mapped.message),
        code: mapped.code,
        retryable: mapped.retryable,
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      },
    };
  }

  // Analyze meeting transcript with local Ollama (qwen3:2b)
  router.post('/meetings/:id/analyze', async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid meeting ID.' });

    const db = resolveDb();
    try {
      const updatedBundle = await executeAndPersistAnalysis(db, id);
      return res.json(updatedBundle);
    } catch (err) {
      const formatted = formatAnalysisErrorPayload(err);
      if (formatted.retryAfterSeconds !== undefined) {
        res.setHeader('Retry-After', String(formatted.retryAfterSeconds));
      }
      return res.status(formatted.statusCode).json(formatted.body);
    }
  });

  // Analyze meeting transcript with real-time SSE stage updates
  router.post('/meetings/:id/analyze/stream', async (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid meeting ID.' });

    const db = resolveDb();
    const exists = db.prepare('SELECT id FROM meetings WHERE id = ?').get(id);
    if (!exists) return res.status(404).json({ error: 'Meeting not found.' });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clientClosed = false;
    res.on('close', () => {
      clientClosed = true;
    });

    const writeEvent = (event: string, data: unknown) => {
      if (clientClosed || res.writableEnded || res.destroyed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const updatedBundle = await executeAndPersistAnalysis(db, id, (progress) => {
        writeEvent('stage', progress);
      });
      writeEvent('done', updatedBundle);
      if (!res.writableEnded) {
        res.end();
      }
    } catch (err) {
      const formatted = formatAnalysisErrorPayload(err);
      writeEvent('error', formatted.body);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Meeting decisions
  router.get('/meetings/:id/decisions', (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid meeting ID.' });
    const db = resolveDb();
    const meeting = db.prepare('SELECT id FROM meetings WHERE id = ?').get(id);
    if (!meeting) return res.status(404).json({ error: 'Meeting not found.' });
    const items = db.prepare('SELECT * FROM decisions WHERE meeting_id = ? ORDER BY id ASC').all(id);
    return res.json({ items });
  });

  // Meeting participants
  router.get('/meetings/:id/participants', (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid meeting ID.' });
    const db = resolveDb();
    const meeting = db.prepare('SELECT id FROM meetings WHERE id = ?').get(id);
    if (!meeting) return res.status(404).json({ error: 'Meeting not found.' });
    const items = db.prepare('SELECT * FROM participants WHERE meeting_id = ? ORDER BY id ASC').all(id);
    return res.json({ items });
  });

  // Action items across all meetings
  router.get('/action-items', (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const assignedTo = typeof req.query.assigned_to === 'string' ? req.query.assigned_to.trim() : '';
      const meetingId = parsePositiveInt(req.query.meeting_id);
      const priority = typeof req.query.priority === 'string' ? req.query.priority.trim() : '';
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const deadline = typeof req.query.deadline === 'string' ? req.query.deadline.trim() : '';
      const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'due_date_asc';
      const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
      const offset = Math.max(Number(req.query.offset) || 0, 0);

      const today = getTodayIso();
      const where: string[] = [];
      const params: Array<string | number> = [];

      if (search) {
        where.push('(a.title LIKE ? OR a.description LIKE ? OR a.assigned_to LIKE ? OR m.title LIKE ?)');
        const q = `%${search}%`;
        params.push(q, q, q, q);
      }
      if (assignedTo && assignedTo !== 'all') {
        if (assignedTo === 'unassigned') {
          where.push("(a.assigned_to IS NULL OR TRIM(a.assigned_to) = '')");
        } else {
          where.push('LOWER(a.assigned_to) = LOWER(?)');
          params.push(assignedTo);
        }
      }
      if (meetingId) {
        where.push('a.meeting_id = ?');
        params.push(meetingId);
      }
      if (priority && priority !== 'all') {
        where.push('a.priority = ?');
        params.push(priority);
      }
      if (status && status !== 'all') {
        if (status === 'Overdue') {
          where.push("a.due_date IS NOT NULL AND a.due_date < ? AND a.status != 'Completed'");
          params.push(today);
        } else {
          where.push('a.status = ?');
          params.push(status);
        }
      }
      if (deadline && deadline !== 'all') {
        if (deadline === 'overdue') {
          where.push("a.due_date IS NOT NULL AND a.due_date < ? AND a.status != 'Completed'");
          params.push(today);
        } else if (deadline === 'upcoming') {
          where.push("a.due_date IS NOT NULL AND a.due_date >= ? AND a.status != 'Completed'");
          params.push(today);
        } else if (deadline === 'unscheduled') {
          where.push('a.due_date IS NULL');
        } else if (deadline === 'has_deadline') {
          where.push('a.due_date IS NOT NULL');
        }
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      let orderSql = 'ORDER BY CASE WHEN a.due_date IS NULL THEN 1 ELSE 0 END, a.due_date ASC, a.id DESC';
      if (sort === 'due_date_desc') {
        orderSql = 'ORDER BY CASE WHEN a.due_date IS NULL THEN 1 ELSE 0 END, a.due_date DESC, a.id DESC';
      } else if (sort === 'priority') {
        orderSql =
          "ORDER BY CASE a.priority WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END, CASE WHEN a.due_date IS NULL THEN 1 ELSE 0 END, a.due_date ASC";
      } else if (sort === 'created_desc') {
        orderSql = 'ORDER BY a.id DESC';
      }

      const totalRow = db
        .prepare(
          `SELECT COUNT(*) AS count
           FROM action_items a
           JOIN meetings m ON m.id = a.meeting_id
           ${whereSql}`
        )
        .get(...params) as { count: number };

      const rows = db
        .prepare(
          `SELECT a.*, m.title AS meeting_title, m.meeting_date AS meeting_date
           FROM action_items a
           JOIN meetings m ON m.id = a.meeting_id
           ${whereSql}
           ${orderSql}
           LIMIT ? OFFSET ?`
        )
        .all(...params, limit, offset) as unknown as Array<
        ActionItemRecord & { meeting_title: string; meeting_date: string | null }
      >;

      const items = rows.map((row) => ({
        ...row,
        is_overdue: Boolean(row.due_date && row.due_date < today && row.status !== 'Completed'),
      }));

      const owners = (
        db
          .prepare(
            "SELECT DISTINCT assigned_to FROM action_items WHERE assigned_to IS NOT NULL AND TRIM(assigned_to) != '' ORDER BY assigned_to ASC"
          )
          .all() as Array<{ assigned_to: string }>
      ).map((r) => r.assigned_to);

      return res.json({ items, total: totalRow.count, owners });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch action items.',
      });
    }
  });

  // Get single action item
  router.get('/action-items/:id', (req: Request, res: Response) => {
    const id = parsePositiveInt(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid action item ID.' });
    const db = resolveDb();
    const row = db
      .prepare(
        `SELECT a.*, m.title AS meeting_title, m.meeting_date AS meeting_date
         FROM action_items a
         JOIN meetings m ON m.id = a.meeting_id
         WHERE a.id = ?`
      )
      .get(id) as (ActionItemRecord & { meeting_title: string; meeting_date: string | null }) | undefined;

    if (!row) return res.status(404).json({ error: 'Action item not found.' });
    const today = getTodayIso();
    return res.json({
      ...row,
      is_overdue: Boolean(row.due_date && row.due_date < today && row.status !== 'Completed'),
    });
  });

  // Update action item
  router.put('/action-items/:id', (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid action item ID.' });

      const db = resolveDb();
      const existing = db.prepare('SELECT * FROM action_items WHERE id = ?').get(id) as ActionItemRecord | undefined;
      if (!existing) return res.status(404).json({ error: 'Action item not found.' });

      const body = req.body ?? {};
      const title =
        body.title !== undefined
          ? String(body.title).trim()
          : existing.title;
      if (!title) {
        return res.status(400).json({ error: 'Task title cannot be empty.' });
      }

      const description =
        body.description !== undefined
          ? (body.description ? String(body.description).trim() : null)
          : existing.description;

      const assignedTo =
        body.assigned_to !== undefined
          ? (body.assigned_to ? String(body.assigned_to).trim() : null)
          : existing.assigned_to;

      const dueDate =
        body.due_date !== undefined
          ? (body.due_date ? String(body.due_date).trim() : null)
          : existing.due_date;

      if (!isValidIsoDate(dueDate)) {
        return res.status(400).json({ error: 'Due date must be in YYYY-MM-DD format.' });
      }

      const validPriorities = new Set(['High', 'Medium', 'Low']);
      const priority =
        body.priority !== undefined && validPriorities.has(body.priority)
          ? body.priority
          : existing.priority;

      const validStatuses = new Set(['Pending', 'In Progress', 'Completed', 'Blocked', 'Needs Clarification']);
      const status =
        body.status !== undefined && validStatuses.has(body.status)
          ? body.status
          : existing.status;

      const clarifiedFlag =
        body.assigned_to !== undefined || body.due_date !== undefined ? 1 : existing.user_clarified;

      withTransaction(db, () => {
        db.prepare(
          `UPDATE action_items
           SET title = ?, description = ?, assigned_to = ?, due_date = ?, priority = ?, status = ?, user_clarified = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(title, description, assignedTo, dueDate, priority, status, clarifiedFlag, id);

        if (assignedTo) {
          const existsParticipant = db
            .prepare('SELECT id FROM participants WHERE meeting_id = ? AND LOWER(name) = LOWER(?)')
            .get(existing.meeting_id, assignedTo);
          if (!existsParticipant) {
            db.prepare('INSERT INTO participants (meeting_id, name) VALUES (?, ?)').run(
              existing.meeting_id,
              assignedTo
            );
          }
        }
      });

      const updated = db
        .prepare(
          `SELECT a.*, m.title AS meeting_title, m.meeting_date AS meeting_date
           FROM action_items a
           JOIN meetings m ON m.id = a.meeting_id
           WHERE a.id = ?`
        )
        .get(id) as unknown as ActionItemRecord & { meeting_title: string; meeting_date: string | null };

      const today = getTodayIso();
      return res.json({
        ...updated,
        is_overdue: Boolean(updated.due_date && updated.due_date < today && updated.status !== 'Completed'),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update action item.',
      });
    }
  });

  // Delete action item
  router.delete('/action-items/:id', (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid action item ID.' });

      const db = resolveDb();
      const info = db.prepare('DELETE FROM action_items WHERE id = ?').run(id);
      if (info.changes === 0) return res.status(404).json({ error: 'Action item not found.' });
      return res.json({ deleted: true, id });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete action item.',
      });
    }
  });

  // List clarifications
  router.get('/clarifications', (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const meetingId = parsePositiveInt(req.query.meeting_id);
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

      const where: string[] = [];
      const params: Array<string | number> = [];

      if (meetingId) {
        where.push('c.meeting_id = ?');
        params.push(meetingId);
      }
      if (status && status !== 'all') {
        where.push('c.status = ?');
        params.push(status);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const items = db
        .prepare(
          `SELECT
             c.*,
             m.title AS meeting_title,
             m.meeting_date AS meeting_date,
             a.title AS task_title,
             a.description AS task_description,
             a.assigned_to AS task_assigned_to,
             a.due_date AS task_due_date,
             a.original_deadline_text AS task_original_deadline_text,
             a.priority AS task_priority,
             a.status AS task_status,
             a.evidence AS task_evidence
           FROM clarifications c
           JOIN meetings m ON m.id = c.meeting_id
           LEFT JOIN action_items a ON a.id = c.action_item_id
           ${whereSql}
           ORDER BY CASE c.status WHEN 'Unresolved' THEN 0 ELSE 1 END, c.id ASC`
        )
        .all(...params);

      return res.json({ items });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch clarifications.',
      });
    }
  });

  // Answer / resolve clarification
  router.post('/clarifications/:id/answer', (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid clarification ID.' });

      const db = resolveDb();
      const clarification = db
        .prepare('SELECT * FROM clarifications WHERE id = ?')
        .get(id) as ClarificationRecord | undefined;

      if (!clarification) {
        return res.status(404).json({ error: 'Clarification question not found.' });
      }
      if (clarification.status !== 'Unresolved') {
        return res.status(409).json({
          error: 'This clarification has already been resolved and will not be asked again.',
        });
      }

      const body = req.body ?? {};
      const confirmAssignment = body.confirm_assignment !== false;
      const assignedToRaw =
        typeof body.assigned_to === 'string' ? body.assigned_to.trim() : null;
      const dueDateRaw =
        typeof body.due_date === 'string' && body.due_date.trim() ? body.due_date.trim() : null;
      const answerTextRaw = typeof body.answer === 'string' ? body.answer.trim() : '';

      if (!isValidIsoDate(dueDateRaw)) {
        return res.status(400).json({ error: 'Due date must be in YYYY-MM-DD format.' });
      }

      if (confirmAssignment && !answerTextRaw && !assignedToRaw && !dueDateRaw) {
        return res.status(400).json({
          error: 'Please provide an answer, task owner, or deadline to resolve this clarification.',
        });
      }

      const result = withTransaction(db, () => {
        const finalStatus: 'Resolved' | 'Rejected' = confirmAssignment ? 'Resolved' : 'Rejected';
        const compiledAnswer =
          answerTextRaw ||
          (confirmAssignment
            ? [
                assignedToRaw ? `Owner: ${assignedToRaw}` : null,
                dueDateRaw ? `Deadline: ${dueDateRaw}` : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Confirmed by user'
            : 'Suggested assignment rejected by user');

        db.prepare(
          `UPDATE clarifications
           SET answer = ?, status = ?, resolved_at = datetime('now')
           WHERE id = ?`
        ).run(compiledAnswer, finalStatus, id);

        let updatedTask: ActionItemRecord | undefined;
        if (clarification.action_item_id) {
          const existingTask = db
            .prepare('SELECT * FROM action_items WHERE id = ?')
            .get(clarification.action_item_id) as ActionItemRecord | undefined;

          if (existingTask) {
            if (!confirmAssignment) {
              // User rejected tentative assignment: clear tentative owner unless another owner is given
              const nextOwner = assignedToRaw || null;
              const nextStatus = body.cancel_task ? 'Blocked' : 'Needs Clarification';
              db.prepare(
                `UPDATE action_items
                 SET assigned_to = ?, status = ?, user_clarified = 1, updated_at = datetime('now')
                 WHERE id = ?`
              ).run(nextOwner, nextStatus, existingTask.id);
            } else {
              const nextOwner = assignedToRaw || existingTask.assigned_to;
              const nextDueDate = dueDateRaw || existingTask.due_date;
              const nextPriority =
                body.priority === 'High' || body.priority === 'Medium' || body.priority === 'Low'
                  ? body.priority
                  : existingTask.priority;

              // Determine if task now moves from Needs Clarification to Pending
              const nextStatus =
                existingTask.status === 'Completed' || existingTask.status === 'In Progress'
                  ? existingTask.status
                  : nextOwner
                    ? 'Pending'
                    : 'Needs Clarification';

              db.prepare(
                `UPDATE action_items
                 SET assigned_to = ?, due_date = ?, priority = ?, status = ?, user_clarified = 1, updated_at = datetime('now')
                 WHERE id = ?`
              ).run(nextOwner, nextDueDate, nextPriority, nextStatus, existingTask.id);

              if (nextOwner) {
                const existsParticipant = db
                  .prepare('SELECT id FROM participants WHERE meeting_id = ? AND LOWER(name) = LOWER(?)')
                  .get(clarification.meeting_id, nextOwner);
                if (!existsParticipant) {
                  db.prepare('INSERT INTO participants (meeting_id, name) VALUES (?, ?)').run(
                    clarification.meeting_id,
                    nextOwner
                  );
                }
              }
            }
            updatedTask = db
              .prepare('SELECT * FROM action_items WHERE id = ?')
              .get(clarification.action_item_id) as ActionItemRecord | undefined;
          }
        }

        const updatedClarification = db
          .prepare('SELECT * FROM clarifications WHERE id = ?')
          .get(id) as unknown as ClarificationRecord;

        return { clarification: updatedClarification, action_item: updatedTask ?? null };
      });

      return res.json(result);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save clarification.',
      });
    }
  });

  // Analytics & Dashboard statistics (100% real SQLite aggregates)
  router.get('/analytics', (_req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const today = getTodayIso();

      const meetingStats = db
        .prepare(
          `SELECT
             COUNT(*) AS total_meetings,
             SUM(CASE WHEN analysis_status = 'completed' THEN 1 ELSE 0 END) AS analyzed_meetings
           FROM meetings`
        )
        .get() as { total_meetings: number; analyzed_meetings: number | null };

      const taskStats = db
        .prepare(
          `SELECT
             COUNT(*) AS total_tasks,
             SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks,
             SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending_tasks,
             SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_tasks,
             SUM(CASE WHEN status = 'Blocked' THEN 1 ELSE 0 END) AS blocked_tasks,
             SUM(CASE WHEN status = 'Needs Clarification' THEN 1 ELSE 0 END) AS clarification_tasks,
             SUM(CASE WHEN due_date IS NOT NULL AND due_date < ? AND status != 'Completed' THEN 1 ELSE 0 END) AS overdue_tasks
           FROM action_items`
        )
        .get(today) as {
        total_tasks: number;
        completed_tasks: number | null;
        pending_tasks: number | null;
        in_progress_tasks: number | null;
        blocked_tasks: number | null;
        clarification_tasks: number | null;
        overdue_tasks: number | null;
      };

      const clarStats = db
        .prepare(
          `SELECT COUNT(*) AS unresolved_clarifications FROM clarifications WHERE status = 'Unresolved'`
        )
        .get() as { unresolved_clarifications: number };

      const totalTasks = Number(taskStats.total_tasks || 0);
      const completedTasks = Number(taskStats.completed_tasks || 0);
      const pendingTasks = Number(taskStats.pending_tasks || 0);
      const inProgressTasks = Number(taskStats.in_progress_tasks || 0);
      const blockedTasks = Number(taskStats.blocked_tasks || 0);
      const clarificationTasks = Number(taskStats.clarification_tasks || 0);
      const overdueTasks = Number(taskStats.overdue_tasks || 0);

      const completionPercentage = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

      const priorityRows = db
        .prepare('SELECT priority AS name, COUNT(*) AS value FROM action_items GROUP BY priority')
        .all() as Array<{ name: string; value: number }>;

      const priorityMap = new Map(priorityRows.map((r) => [r.name, r.value]));
      const tasks_by_priority = [
        { name: 'High', value: priorityMap.get('High') || 0 },
        { name: 'Medium', value: priorityMap.get('Medium') || 0 },
        { name: 'Low', value: priorityMap.get('Low') || 0 },
      ];

      const tasks_by_status = [
        { name: 'Completed', value: completedTasks },
        { name: 'In Progress', value: inProgressTasks },
        { name: 'Pending', value: pendingTasks },
        { name: 'Needs Clarification', value: clarificationTasks },
        { name: 'Blocked', value: blockedTasks },
      ];

      const activityRows = db
        .prepare(
          `SELECT
             COALESCE(m.meeting_date, substr(m.created_at, 1, 10)) AS date,
             COUNT(DISTINCT m.id) AS meetings,
             COUNT(a.id) AS action_items
           FROM meetings m
           LEFT JOIN action_items a ON a.meeting_id = m.id
           GROUP BY COALESCE(m.meeting_date, substr(m.created_at, 1, 10))
           ORDER BY date ASC
           LIMIT 30`
        )
        .all() as Array<{ date: string; meetings: number; action_items: number }>;

      const upcoming_deadlines = db
        .prepare(
          `SELECT a.*, m.title AS meeting_title
           FROM action_items a
           JOIN meetings m ON m.id = a.meeting_id
           WHERE a.due_date IS NOT NULL AND a.status != 'Completed'
           ORDER BY a.due_date ASC, a.id ASC
           LIMIT 8`
        )
        .all()
        .map((row) => {
          const r = row as unknown as ActionItemRecord & { meeting_title: string };
          return {
            ...r,
            is_overdue: Boolean(r.due_date && r.due_date < today),
          };
        });

      const recent_meetings = db
        .prepare(
          `SELECT
             m.id, m.title, m.meeting_date, m.meeting_type, m.analysis_status, m.is_demo, m.created_at,
             (SELECT COUNT(*) FROM participants p WHERE p.meeting_id = m.id) AS participant_count,
             (SELECT COUNT(*) FROM action_items a WHERE a.meeting_id = m.id) AS action_item_count,
             (SELECT COUNT(*) FROM decisions d WHERE d.meeting_id = m.id) AS decision_count,
             (SELECT COUNT(*) FROM clarifications c WHERE c.meeting_id = m.id AND c.status = 'Unresolved') AS unresolved_clarification_count
           FROM meetings m
           ORDER BY m.id DESC
           LIMIT 5`
        )
        .all();

      return res.json({
        total_meetings: Number(meetingStats.total_meetings || 0),
        analyzed_meetings: Number(meetingStats.analyzed_meetings || 0),
        total_tasks: totalTasks,
        completed_tasks: completedTasks,
        pending_tasks: pendingTasks,
        in_progress_tasks: inProgressTasks,
        blocked_tasks: blockedTasks,
        overdue_tasks: overdueTasks,
        clarification_tasks: clarificationTasks,
        unresolved_clarifications: Number(clarStats.unresolved_clarifications || 0),
        completion_percentage: completionPercentage,
        tasks_by_priority,
        tasks_by_status,
        meeting_activity: activityRows,
        upcoming_deadlines,
        recent_meetings,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to compute analytics.',
      });
    }
  });

  // Settings (checks live Ollama connection status without exposing secrets)
  router.get('/settings', async (_req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const settings = getAppSettings(db);
      const aiStatus = await checkOllamaConnection({
        baseUrl: options.ollamaBaseUrl,
        timeoutMs: 2500,
      });
      return res.json({
        aiProvider: 'ollama',
        ollamaBaseUrl: aiStatus.baseUrl,
        ollamaConnected: aiStatus.connected,
        modelAvailable: aiStatus.modelAvailable,
        availableModels: aiStatus.availableModels,
        statusMessage: aiStatus.message,
        modelName: aiStatus.modelName || getOllamaModel(),
        applicationName: 'MeetMind AI',
        applicationVersion: '1.0.0',
        default_priority: settings.default_priority,
        date_format: settings.date_format,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load settings.',
      });
    }
  });

  router.put('/settings', async (req: Request, res: Response) => {
    try {
      const db = resolveDb();
      const body = req.body ?? {};
      const validPriorities = new Set(['High', 'Medium', 'Low']);
      const validFormats = new Set(['YYYY-MM-DD', 'MMM D, YYYY', 'DD/MM/YYYY']);

      withTransaction(db, () => {
        if (validPriorities.has(body.default_priority)) {
          db.prepare(
            `INSERT INTO app_settings (key, value, updated_at) VALUES ('default_priority', ?, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
          ).run(body.default_priority);
        }
        if (validFormats.has(body.date_format)) {
          db.prepare(
            `INSERT INTO app_settings (key, value, updated_at) VALUES ('date_format', ?, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
          ).run(body.date_format);
        }
      });

      const updated = getAppSettings(db);
      const aiStatus = await checkOllamaConnection({
        baseUrl: options.ollamaBaseUrl,
        timeoutMs: 2500,
      });
      return res.json({
        aiProvider: 'ollama',
        ollamaBaseUrl: aiStatus.baseUrl || getOllamaBaseUrl(),
        ollamaConnected: aiStatus.connected,
        modelAvailable: aiStatus.modelAvailable,
        availableModels: aiStatus.availableModels,
        statusMessage: aiStatus.message,
        modelName: aiStatus.modelName || getOllamaModel(),
        applicationName: 'MeetMind AI',
        applicationVersion: '1.0.0',
        ...updated,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save settings.',
      });
    }
  });

  // Clear all meeting data with confirmation
  router.delete('/data/clear', (req: Request, res: Response) => {
    try {
      const confirm = req.body?.confirm;
      if (confirm !== 'CLEAR_ALL_DATA') {
        return res.status(400).json({ error: 'Explicit confirmation token required to clear all data.' });
      }
      const db = resolveDb();
      withTransaction(db, () => {
        db.exec('DELETE FROM clarifications; DELETE FROM action_items; DELETE FROM decisions; DELETE FROM participants; DELETE FROM meetings;');
      });
      return res.json({ cleared: true });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to clear data.',
      });
    }
  });

  // Report exports: PDF, DOCX, CSV
  router.get('/meetings/:id/export/:format', async (req: Request, res: Response) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (!id) return res.status(400).json({ error: 'Invalid meeting ID.' });

      const format = String(req.params.format || '').toLowerCase();
      if (!['pdf', 'docx', 'csv'].includes(format)) {
        return res.status(400).json({ error: 'Unsupported export format. Supported: pdf, docx, csv.' });
      }

      const db = resolveDb();
      const bundle = fetchMeetingBundle(db, id);
      if (!bundle) return res.status(404).json({ error: 'Meeting not found.' });

      const exportBundle = {
        meeting: bundle.meeting,
        summary: bundle.summary,
        participants: bundle.participants,
        decisions: bundle.decisions,
        actionItems: bundle.action_items,
        clarifications: bundle.clarifications,
      };
      const baseName = sanitizeFilename(bundle.meeting.title);

      if (format === 'csv') {
        const buf = generateActionItemsCsv(exportBundle);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}_action_items.csv"`);
        return res.send(buf);
      }

      if (format === 'pdf') {
        const buf = await generateMeetingPdf(exportBundle);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}_report.pdf"`);
        return res.send(buf);
      }

      const buf = await generateMeetingDocx(exportBundle);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}_report.docx"`);
      return res.send(buf);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export meeting report.',
      });
    }
  });

  return router;
}
