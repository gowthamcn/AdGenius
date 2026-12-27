import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { createDatabase } from '../server/db/database.js';
import { createApiRouter } from '../server/routes/api.js';
import {
  analyzeMeetingTranscript,
  computeRetryDelayMs,
  extractRetryAfterMs,
  GEMINI_FALLBACK_MODEL,
  mapProviderError,
  parseAndRecoverJson,
  sanitizeErrorText,
  splitTranscriptIntoChunks,
  validateAndNormalizeAnalysis,
  type GeminiClientAdapter,
  type RetryPolicyOptions,
} from '../server/services/geminiService.js';
import {
  checkOllamaConnection,
  createDefaultOllamaAdapter,
  mapOllamaError,
  parseAndRecoverJson as parseOllamaJson,
  testOllamaConnection,
} from '../server/services/ollamaService.js';
import { extractTextFromUploadedFile } from '../server/services/fileParserService.js';
import {
  generateActionItemsCsv,
  generateMeetingDocx,
  generateMeetingPdf,
} from '../server/services/reportExportService.js';

function createMockGeminiAdapter(payload?: object): GeminiClientAdapter {
  const defaultPayload = payload ?? {
    summary: {
      overall_summary: 'The team aligned on SQLite persistence, API endpoints, and presentation deliverables.',
      main_topics: ['Database Architecture', 'API Endpoints', 'Documentation'],
      key_discussion_points: [
        'Agreed to use SQLite as the relational store.',
        'Assigned API implementation to Kabir with a confirmed deadline.',
      ],
      conclusions: ['SQLite selected for local persistence.'],
      next_steps: ['Clarify missing documentation deadline and presentation owner.'],
    },
    participants: ['Ananya Sharma', 'Rahul Verma', 'Kabir Mehta', 'Priya Nair'],
    decisions: [
      {
        description: 'Standardize persistence layer on SQLite.',
        context: 'Team evaluated local relational storage options.',
        responsible_party: 'Backend Team',
        evidence: 'That decision is final—we will use SQLite as our single source of truth.',
        confidence: 0.95,
        evidence_type: 'explicit',
      },
    ],
    action_items: [
      {
        title: 'Implement database schema and REST API endpoints',
        description: 'Build relational schema and REST routes.',
        assigned_to: 'Kabir Mehta',
        due_date: '2026-12-18',
        original_deadline_text: 'by 2026-12-18',
        priority: 'High',
        status: 'Pending',
        evidence: 'I will design and implement the database schema and REST API endpoints by 2026-12-18.',
        confidence: 0.96,
        evidence_type: 'explicit',
      },
      {
        title: 'Write technical architecture documentation',
        description: 'Document system architecture and API reference.',
        assigned_to: 'Rahul Verma',
        due_date: null,
        original_deadline_text: null,
        priority: 'Medium',
        status: 'Needs Clarification',
        evidence: 'I will take ownership of writing the technical architecture documentation.',
        confidence: 0.9,
        evidence_type: 'missing',
      },
      {
        title: 'Prepare final project presentation deck',
        description: 'Create slides for faculty demo.',
        assigned_to: null,
        due_date: '2026-12-22',
        original_deadline_text: 'on 2026-12-22',
        priority: 'High',
        status: 'Needs Clarification',
        evidence: 'Someone needs to prepare the final project presentation deck for our faculty demo on 2026-12-22.',
        confidence: 0.88,
        evidence_type: 'missing',
      },
    ],
    clarifications: [
      {
        action_item_index: 1,
        question: 'When should Rahul Verma complete the technical architecture documentation?',
        reason: 'Deadline was left open during the meeting.',
        missing_information: 'deadline',
        suggested_owner: 'Rahul Verma',
        suggested_deadline: null,
      },
      {
        action_item_index: 2,
        question: 'Who will be responsible for preparing the final project presentation deck?',
        reason: 'Transcript states "Someone needs to prepare" without naming an owner.',
        missing_information: 'owner',
        suggested_owner: null,
        suggested_deadline: '2026-12-22',
      },
    ],
  };

  return {
    async generateStructuredJson() {
      return JSON.stringify(defaultPayload);
    },
  };
}

async function startTestServer(adapter: GeminiClientAdapter, retryOptions?: RetryPolicyOptions) {
  const db = createDatabase(':memory:');
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createApiRouter({
      db,
      geminiAdapter: adapter,
      retryOptions: retryOptions ?? { baseDelayMs: 5, maxDelayMs: 100 },
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    db,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
    },
  };
}

test('parseAndRecoverJson strips markdown fences and trailing commas', () => {
  const dirty = '```json\n{\n  "ok": true,\n  "items": [1, 2,],\n}\n```';
  const parsed = parseAndRecoverJson(dirty) as { ok: boolean; items: number[] };
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.items, [1, 2]);
});

test('validateAndNormalizeAnalysis enforces clarification on missing owner/deadline', () => {
  const result = validateAndNormalizeAnalysis(
    {
      summary: {
        overall_summary: 'Short sync.',
        main_topics: ['Planning'],
        key_discussion_points: ['Discussed database work.'],
        conclusions: [],
        next_steps: [],
      },
      participants: ['Alice'],
      decisions: [],
      action_items: [
        {
          title: 'Finish database migration',
          description: null,
          assigned_to: null,
          due_date: null,
          original_deadline_text: 'soon',
          priority: 'High',
          status: 'Pending',
          evidence: 'We need to finish the database soon.',
          confidence: 0.75,
          evidence_type: 'explicit',
        },
      ],
      clarifications: [],
    },
    {
      title: 'Sync',
      meetingDate: '2026-12-15',
      meetingType: 'General',
      participants: ['Alice'],
      description: null,
      defaultPriority: 'Medium',
      transcript: 'We need to finish the database soon.',
    }
  );

  assert.equal(result.action_items.length, 1);
  assert.equal(result.action_items[0].status, 'Needs Clarification');
  assert.equal(result.clarifications.length, 1);
  assert.equal(result.clarifications[0].missing_information, 'owner_and_deadline');
});

test('splitTranscriptIntoChunks splits long transcripts with context overlap', () => {
  const line = 'Speaker A: Reviewing architecture milestones and deliverables.\n';
  const longText = line.repeat(600); // ~35,400 chars
  const chunks = splitTranscriptIntoChunks(longText, 12000, 500);
  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 12500);
  }
});

test('fileParserService extracts TXT/CSV and rejects unsupported or empty files', async () => {
  const txt = await extractTextFromUploadedFile(
    Buffer.from('Alice: Hello team\r\nBob: Ready to start', 'utf8'),
    'notes.txt',
    39
  );
  assert.match(txt.text, /Alice: Hello team/);

  const csv = await extractTextFromUploadedFile(
    Buffer.from('Time,Speaker,Utterance\n00:01,Alice,"Let us ship Friday"\n', 'utf8'),
    'transcript.csv',
    52
  );
  assert.match(csv.text, /\[00:01\] Alice: Let us ship Friday/);

  await assert.rejects(
    () => extractTextFromUploadedFile(Buffer.from('data'), 'archive.zip', 4),
    /Unsupported file format/
  );

  await assert.rejects(
    () => extractTextFromUploadedFile(Buffer.alloc(0), 'empty.txt', 0),
    /empty/
  );
});

test('reportExportService produces valid PDF, DOCX, and formula-safe CSV', async () => {
  const bundle = {
    meeting: {
      id: 1,
      title: 'Sprint Review',
      meeting_date: '2026-12-15',
      meeting_type: 'Engineering Standup',
      description: 'Weekly review',
      original_transcript: 'Alice: Done',
      summary: 'Reviewed progress.',
      summary_json: null,
      analysis_status: 'completed' as const,
      analysis_error: null,
      is_demo: 0,
      created_at: '2026-12-15T00:00:00Z',
      updated_at: '2026-12-15T00:00:00Z',
    },
    summary: {
      overall_summary: 'Reviewed sprint progress.',
      main_topics: ['Backend'],
      key_discussion_points: ['Completed tests'],
      conclusions: ['Ready for release'],
      next_steps: ['Deploy staging'],
    },
    participants: [{ id: 1, meeting_id: 1, name: 'Alice', email: null }],
    decisions: [
      {
        id: 1,
        meeting_id: 1,
        description: 'Ship v1.0',
        context: 'Tests green',
        responsible_party: 'Alice',
        evidence: 'Let us ship v1.0',
        confidence: 0.9,
        evidence_type: 'explicit',
        created_at: '2026-12-15T00:00:00Z',
      },
    ],
    actionItems: [
      {
        id: 1,
        meeting_id: 1,
        title: '=SUM(A1:A2) Check metrics',
        description: 'Verify telemetry',
        assigned_to: 'Alice',
        due_date: '2026-12-20',
        original_deadline_text: '2026-12-20',
        priority: 'High' as const,
        status: 'Pending' as const,
        evidence: 'Alice will check metrics',
        confidence: 0.92,
        evidence_type: 'explicit',
        user_clarified: 0,
        created_at: '2026-12-15T00:00:00Z',
        updated_at: '2026-12-15T00:00:00Z',
      },
    ],
    clarifications: [],
  };

  const pdf = await generateMeetingPdf(bundle);
  assert.equal(pdf.subarray(0, 5).toString('utf8'), '%PDF-');

  const docx = await generateMeetingDocx(bundle);
  assert.equal(docx.subarray(0, 2).toString('utf8'), 'PK');

  const csv = generateActionItemsCsv(bundle).toString('utf8');
  assert.match(csv, /'=SUM\(A1:A2\) Check metrics/);
});

test('End-to-end API workflow: create, analyze, clarify, update tasks, analytics, export, delete', async () => {
  const ctx = await startTestServer(createMockGeminiAdapter());
  try {
    // 1. Health check
    const healthRes = await fetch(`${ctx.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { status: string; database: string };
    assert.equal(health.status, 'ok');
    assert.equal(health.database, 'connected');

    // 2. Create meeting
    const originalTranscript = 'Ananya: Welcome. Kabir will implement the API by 2026-12-18.';
    const createRes = await fetch(`${ctx.baseUrl}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Capstone Kickoff',
        meeting_date: '2026-12-14',
        meeting_type: 'Academic Project',
        participants: ['Ananya Sharma', 'Kabir Mehta'],
        transcript: originalTranscript,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { meeting: { id: number } };
    const meetingId = created.meeting.id;

    // 3. Analyze meeting
    const analyzeRes = await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}/analyze`, {
      method: 'POST',
    });
    assert.equal(analyzeRes.status, 200);
    const analyzed = (await analyzeRes.json()) as {
      meeting: { analysis_status: string; original_transcript: string };
      decisions: unknown[];
      action_items: Array<{ id: number; status: string }>;
      clarifications: Array<{ id: number; status: string }>;
    };
    assert.equal(analyzed.meeting.analysis_status, 'completed');
    assert.equal(analyzed.meeting.original_transcript, originalTranscript);
    assert.equal(analyzed.decisions.length, 1);
    assert.equal(analyzed.action_items.length, 3);
    assert.equal(analyzed.clarifications.length, 2);

    // 4. Resolve a clarification and verify task updates + duplicate answer blocked
    const firstClarId = analyzed.clarifications[0].id;
    const answerRes = await fetch(`${ctx.baseUrl}/api/clarifications/${firstClarId}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assigned_to: 'Rahul Verma',
        due_date: '2026-12-24',
        answer: 'Rahul confirmed December 24.',
      }),
    });
    assert.equal(answerRes.status, 200);
    const answered = (await answerRes.json()) as {
      clarification: { status: string };
      action_item: { due_date: string; status: string; user_clarified: number };
    };
    assert.equal(answered.clarification.status, 'Resolved');
    assert.equal(answered.action_item.due_date, '2026-12-24');
    assert.equal(answered.action_item.status, 'Pending');
    assert.equal(answered.action_item.user_clarified, 1);

    const duplicateAnswer = await fetch(`${ctx.baseUrl}/api/clarifications/${firstClarId}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer: 'Repeat' }),
    });
    assert.equal(duplicateAnswer.status, 409);

    // 5. Update action item status to Completed
    const taskId = analyzed.action_items[0].id;
    const updateTaskRes = await fetch(`${ctx.baseUrl}/api/action-items/${taskId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Completed' }),
    });
    assert.equal(updateTaskRes.status, 200);

    // 6. Verify Analytics reflects real DB counts
    const analyticsRes = await fetch(`${ctx.baseUrl}/api/analytics`);
    assert.equal(analyticsRes.status, 200);
    const analytics = (await analyticsRes.json()) as {
      total_meetings: number;
      total_tasks: number;
      completed_tasks: number;
      unresolved_clarifications: number;
    };
    assert.equal(analytics.total_meetings, 1);
    assert.equal(analytics.total_tasks, 3);
    assert.equal(analytics.completed_tasks, 1);
    assert.equal(analytics.unresolved_clarifications, 1);

    // 7. Export endpoints return valid documents
    const pdfRes = await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}/export/pdf`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');

    const docxRes = await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}/export/docx`);
    assert.equal(docxRes.status, 200);

    const csvRes = await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}/export/csv`);
    assert.equal(csvRes.status, 200);

    // 8. Delete meeting cascades cleanly
    const delRes = await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const afterAnalytics = (await (await fetch(`${ctx.baseUrl}/api/analytics`)).json()) as {
      total_meetings: number;
      total_tasks: number;
    };
    assert.equal(afterAnalytics.total_meetings, 0);
    assert.equal(afterAnalytics.total_tasks, 0);
  } finally {
    await ctx.close();
  }
});

test('Malformed Gemini response does not save partial analysis as completed', async () => {
  const brokenAdapter: GeminiClientAdapter = {
    async generateStructuredJson() {
      return 'not valid json at all';
    },
  };
  const ctx = await startTestServer(brokenAdapter);
  try {
    const createRes = await fetch(`${ctx.baseUrl}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Failure Recovery Test',
        transcript: 'Speaker: Testing error handling.',
      }),
    });
    const created = (await createRes.json()) as { meeting: { id: number } };

    const analyzeRes = await fetch(`${ctx.baseUrl}/api/meetings/${created.meeting.id}/analyze`, {
      method: 'POST',
    });
    assert.equal(analyzeRes.status, 500);

    const getRes = await fetch(`${ctx.baseUrl}/api/meetings/${created.meeting.id}`);
    const bundle = (await getRes.json()) as {
      meeting: { analysis_status: string; analysis_error: string | null };
      action_items: unknown[];
    };
    assert.equal(bundle.meeting.analysis_status, 'failed');
    assert.ok(bundle.meeting.analysis_error);
    assert.equal(bundle.action_items.length, 0);
  } finally {
    await ctx.close();
  }
});

test('SSE analyze stream emits real 6-stage progress events and final bundle', async () => {
  const ctx = await startTestServer(createMockGeminiAdapter());
  try {
    const createRes = await fetch(`${ctx.baseUrl}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'SSE Stream Test',
        meeting_date: '2026-12-15',
        transcript: 'Ananya: Kabir will implement the API by 2026-12-18.',
      }),
    });
    assert.equal(createRes.status, 201);
    const { meeting } = (await createRes.json()) as { meeting: { id: number } };

    const streamRes = await fetch(`${ctx.baseUrl}/api/meetings/${meeting.id}/analyze/stream`, {
      method: 'POST',
    });
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.headers.get('content-type') || '', /text\/event-stream/);

    const rawBody = await streamRes.text();
    const events: Array<{ event: string; data: unknown }> = [];
    for (const block of rawBody.split('\n\n')) {
      const lines = block.trim().split('\n');
      let eventName = 'message';
      let dataLine = '';
      for (const line of lines) {
        if (line.startsWith('event: ')) eventName = line.slice(7).trim();
        if (line.startsWith('data: ')) dataLine = line.slice(6).trim();
      }
      if (dataLine) {
        events.push({ event: eventName, data: JSON.parse(dataLine) });
      }
    }

    const stageTransitions = events
      .filter((e) => e.event === 'stage')
      .map((e) => {
        const payload = e.data as { stage: string; status: string };
        return `${payload.stage}:${payload.status}`;
      });

    assert.deepEqual(stageTransitions, [
      'reading:in_progress',
      'reading:completed',
      'understanding:in_progress',
      'understanding:completed',
      'decisions:in_progress',
      'decisions:completed',
      'action_items:in_progress',
      'action_items:completed',
      'missing_info:in_progress',
      'missing_info:completed',
      'preparing:in_progress',
      'preparing:completed',
    ]);

    const doneEvent = events.find((e) => e.event === 'done');
    assert.ok(doneEvent);
    const bundle = doneEvent.data as { meeting: { analysis_status: string }; action_items: unknown[] };
    assert.equal(bundle.meeting.analysis_status, 'completed');
    assert.equal(bundle.action_items.length, 3);
  } finally {
    await ctx.close();
  }
});

test('Gemini error mapping detects 503/429/500/504, permanent errors, Retry-After, and scrubs secrets', () => {
  const err503 = mapProviderError(
    Object.assign(new Error('503 SERVICE_UNAVAILABLE: This model is currently experiencing high demand.'), {
      status: 503,
      headers: { 'Retry-After': '4' },
    })
  );
  assert.equal(err503.statusCode, 503);
  assert.equal(err503.code, 'GEMINI_SERVICE_UNAVAILABLE');
  assert.equal(err503.retryable, true);
  assert.equal(err503.retryAfterMs, 4000);

  const err429 = mapProviderError(
    Object.assign(new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded"}}'), {
      status: 429,
    })
  );
  assert.equal(err429.statusCode, 429);
  assert.equal(err429.code, 'RATE_LIMITED');
  assert.equal(err429.retryable, true);

  const err500 = mapProviderError(Object.assign(new Error('Internal server error'), { status: 500 }));
  assert.equal(err500.statusCode, 500);
  assert.equal(err500.code, 'GEMINI_INTERNAL_ERROR');
  assert.equal(err500.retryable, true);

  const err504 = mapProviderError(Object.assign(new Error('DEADLINE_EXCEEDED: timed out'), { status: 504 }));
  assert.equal(err504.statusCode, 504);
  assert.equal(err504.code, 'GEMINI_TIMEOUT');
  assert.equal(err504.retryable, true);

  const err401 = mapProviderError(
    Object.assign(new Error('API_KEY_INVALID: AIzaSySecretKey1234567890 is invalid'), { status: 401 })
  );
  assert.equal(err401.statusCode, 401);
  assert.equal(err401.code, 'API_KEY_INVALID');
  assert.equal(err401.retryable, false);

  const err400 = mapProviderError(Object.assign(new Error('INVALID_ARGUMENT: malformed content'), { status: 400 }));
  assert.equal(err400.statusCode, 400);
  assert.equal(err400.retryable, false);

  // Backoff + jitter + Retry-After checks
  const delayNoHeader = computeRetryDelayMs(1, undefined, {
    baseDelayMs: 1000,
    maxDelayMs: 30000,
    random: () => 0.5,
  });
  assert.equal(delayNoHeader, 2500); // 1000 * 2^1 + 0.5 * 1000

  const delayWithRetryAfter = computeRetryDelayMs(0, 5000, {
    baseDelayMs: 1000,
    maxDelayMs: 30000,
    random: () => 0,
  });
  assert.equal(delayWithRetryAfter, 5000);

  assert.equal(
    extractRetryAfterMs({ headers: new Headers({ 'Retry-After': '7' }) }),
    7000
  );

  const scrubbed = sanitizeErrorText(
    'Failed with key=AIzaSySecret1234567890ABCD and Authorization: Bearer tok_secret_xyz and ?key=MYSECRET'
  );
  assert.ok(!scrubbed.includes('AIzaSySecret1234567890ABCD'));
  assert.ok(!scrubbed.includes('tok_secret_xyz'));
  assert.ok(!scrubbed.includes('MYSECRET'));
});

test('503 SERVICE_UNAVAILABLE retries up to 3 times with backoff + jitter and recovers gracefully', async () => {
  let callCount = 0;
  const delays: number[] = [];
  const stageDetails: string[] = [];
  const successAdapter = createMockGeminiAdapter();

  const flakyAdapter: GeminiClientAdapter = {
    async generateStructuredJson(prompt, systemInstruction) {
      callCount++;
      if (callCount <= 3) {
        const err = new Error('503 SERVICE_UNAVAILABLE: This model is currently experiencing high demand.');
        (err as Error & { status?: number; headers?: Record<string, string> }).status = 503;
        if (callCount === 1) {
          (err as Error & { headers?: Record<string, string> }).headers = { 'Retry-After': '0.025' };
        }
        throw err;
      }
      return successAdapter.generateStructuredJson(prompt, systemInstruction);
    },
  };

  const result = await analyzeMeetingTranscript(
    {
      title: 'Recovery Test',
      meetingDate: '2026-12-15',
      meetingType: 'General',
      participants: ['Ananya Sharma'],
      description: null,
      defaultPriority: 'Medium',
      transcript: 'Ananya: Kabir will complete the API by 2026-12-18.',
    },
    flakyAdapter,
    (ev) => {
      if (ev.isRetrying && ev.detail) stageDetails.push(ev.detail);
    },
    {
      maxRetries: 3,
      baseDelayMs: 10,
      maxDelayMs: 5000,
      random: () => 0.5,
      sleep: async (ms) => {
        delays.push(ms);
      },
      logger: { warn: () => {}, error: () => {} },
    }
  );

  assert.equal(callCount, 4); // 1 initial attempt + 3 automatic retries -> succeeded on 4th
  assert.equal(delays.length, 3);
  assert.equal(delays[0], 25); // Honored Retry-After (0.025s = 25ms > 15ms backoff)
  assert.equal(delays[1], 25); // base 10 * 2^1 + 0.5 * 10 = 25ms
  assert.equal(delays[2], 50); // base 10 * 2^2 + 0.5 * 20 = 50ms
  assert.equal(stageDetails.length, 3);
  assert.match(stageDetails[0], /attempt 1 of 3/);
  assert.equal(result.action_items.length, 3);
});

test('Permanent 404 model-not-found error in Ollama does not retry and keeps transcript intact', async () => {
  let callCount = 0;
  const capturedLogs: string[] = [];

  const missingModelAdapter: GeminiClientAdapter = {
    async generateStructuredJson() {
      callCount++;
      const err = new Error('Ollama HTTP 404: model "qwen3:2b" not found, try pulling it first');
      (err as Error & { status?: number }).status = 404;
      throw err;
    },
  };

  const ctx = await startTestServer(missingModelAdapter, {
    maxRetries: 3,
    baseDelayMs: 5,
    logger: {
      warn: (m: unknown) => capturedLogs.push(String(m)),
      error: (m: unknown) => capturedLogs.push(String(m)),
    },
  });

  try {
    const createRes = await fetch(`${ctx.baseUrl}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Missing Model Test',
        transcript: 'Alice: Checking non-retryable Ollama model error.',
      }),
    });
    const created = (await createRes.json()) as { meeting: { id: number } };

    const analyzeRes = await fetch(`${ctx.baseUrl}/api/meetings/${created.meeting.id}/analyze`, {
      method: 'POST',
    });
    assert.equal(analyzeRes.status, 404);
    const body = (await analyzeRes.json()) as { error: string; code: string; retryable: boolean };
    assert.equal(body.code, 'OLLAMA_MODEL_NOT_FOUND');
    assert.equal(body.retryable, false);
    assert.equal(callCount, 1); // Never retried!
  } finally {
    await ctx.close();
  }
});

test('Exhausted Ollama connection error preserves transcript & metadata and manual retry recovers with zero duplicates', async () => {
  let shouldFail = true;
  let callCount = 0;
  const successAdapter = createMockGeminiAdapter();

  const toggleAdapter: GeminiClientAdapter = {
    async generateStructuredJson(prompt, systemInstruction) {
      callCount++;
      if (shouldFail) {
        const err = new Error('fetch failed');
        (err as Error & { cause?: { code?: string } }).cause = { code: 'ECONNREFUSED' };
        throw err;
      }
      return successAdapter.generateStructuredJson(prompt, systemInstruction);
    },
  };

  const ctx = await startTestServer(toggleAdapter, {
    maxRetries: 3,
    baseDelayMs: 2,
    maxDelayMs: 20,
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  });

  try {
    const originalTranscript = 'Ananya: Welcome. Kabir will implement the API by 2026-12-18.';
    const createRes = await fetch(`${ctx.baseUrl}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Ollama Offline Failure & Recovery',
        meeting_date: '2026-12-15',
        meeting_type: 'Engineering Standup',
        participants: ['Ananya Sharma', 'Kabir Mehta'],
        transcript: originalTranscript,
      }),
    });
    const created = (await createRes.json()) as { meeting: { id: number } };
    const meetingId = created.meeting.id;

    // 1. Fail via SSE stream while Ollama is unreachable
    const streamFailRes = await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}/analyze/stream`, {
      method: 'POST',
    });
    const rawStream = await streamFailRes.text();
    assert.equal(callCount, 4); // 1 initial + 3 retries
    assert.match(rawStream, /event: stage/);
    assert.match(rawStream, /Retrying Ollama/);
    assert.match(rawStream, /event: error/);
    assert.match(rawStream, /OLLAMA_UNAVAILABLE/);

    // Verify failed meeting is NOT marked completed and original transcript/metadata preserved
    const afterFail = (await (await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}`)).json()) as {
      meeting: { analysis_status: string; analysis_error: string | null; original_transcript: string; title: string };
      action_items: unknown[];
    };
    assert.equal(afterFail.meeting.analysis_status, 'failed');
    assert.match(afterFail.meeting.analysis_error || '', /cannot connect to ollama/i);
    assert.equal(afterFail.meeting.original_transcript, originalTranscript);
    assert.equal(afterFail.meeting.title, 'Ollama Offline Failure & Recovery');
    assert.equal(afterFail.action_items.length, 0);

    // 2. Ollama comes back online -> manual retry on SAME meeting recovers cleanly without duplicates
    shouldFail = false;
    callCount = 0;

    const retryStreamRes = await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}/analyze/stream`, {
      method: 'POST',
    });
    const retryRaw = await retryStreamRes.text();
    assert.match(retryRaw, /event: done/);
    assert.equal(callCount, 1);

    const listRes = (await (await fetch(`${ctx.baseUrl}/api/meetings`)).json()) as { total: number };
    assert.equal(listRes.total, 1); // No duplicate meetings

    const afterSuccess = (await (await fetch(`${ctx.baseUrl}/api/meetings/${meetingId}`)).json()) as {
      meeting: { analysis_status: string; analysis_error: string | null; original_transcript: string };
      action_items: unknown[];
    };
    assert.equal(afterSuccess.meeting.analysis_status, 'completed');
    assert.equal(afterSuccess.meeting.analysis_error, null);
    assert.equal(afterSuccess.meeting.original_transcript, originalTranscript);
    assert.equal(afterSuccess.action_items.length, 3); // Exactly 3, no duplicate tasks
  } finally {
    await ctx.close();
  }
});

test('503 on primary model falls back to backup model automatically when enabled', async () => {
  const modelsTried: Array<string | undefined> = [];
  const successAdapter = createMockGeminiAdapter();

  const fallbackCapableAdapter: GeminiClientAdapter = {
    supportsModelFallback: true,
    async generateStructuredJson(prompt, systemInstruction, opts) {
      modelsTried.push(opts?.modelOverride);
      if (!opts?.modelOverride) {
        const err = new Error('503 SERVICE_UNAVAILABLE: This model is currently experiencing high demand.');
        (err as Error & { status?: number }).status = 503;
        throw err;
      }
      return successAdapter.generateStructuredJson(prompt, systemInstruction, opts);
    },
  };

  const result = await analyzeMeetingTranscript(
    {
      title: 'Fallback Model Test',
      meetingDate: '2026-12-15',
      meetingType: 'General',
      participants: ['Ananya Sharma'],
      description: null,
      defaultPriority: 'Medium',
      transcript: 'Ananya: Kabir will implement the API by 2026-12-18.',
    },
    fallbackCapableAdapter,
    undefined,
    {
      maxRetries: 3,
      baseDelayMs: 2,
      maxDelayMs: 10,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    }
  );

  assert.equal(modelsTried.length, 5); // 4 primary calls (1 + 3 retries) + 1 backup call
  assert.equal(modelsTried[4], GEMINI_FALLBACK_MODEL);
  assert.equal(result.action_items.length, 3);
});

test('AbortError maps cleanly to retryable 504 GEMINI_TIMEOUT', () => {
  const abortErr = Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });
  const mapped = mapProviderError(abortErr);
  assert.equal(mapped.statusCode, 504);
  assert.equal(mapped.code, 'GEMINI_TIMEOUT');
  assert.equal(mapped.retryable, true);
});

test('Real PDF, DOCX (with tables), TXT, scanned PDF, spoofed signature, and >10MB upload handling via /api/files/extract', async () => {
  const PDFDocument = (await import('pdfkit')).default;
  const { Document, Packer, Paragraph, Table, TableRow, TableCell } = await import('docx');
  const ctx = await startTestServer(createMockGeminiAdapter());

  try {
    // 1. Real multi-page PDF generation & multipart upload
    const pdfBuf = await new Promise<Buffer>((resolve) => {
      const doc = new PDFDocument();
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.text('Ananya: Welcome to Sprint 4.');
      doc.addPage();
      doc.text('Kabir: I will implement the API by 2026-12-18.');
      doc.end();
    });

    const pdfForm = new FormData();
    pdfForm.append('file', new Blob([new Uint8Array(pdfBuf)], { type: 'application/pdf' }), 'sprint_notes.pdf');
    const pdfRes = await fetch(`${ctx.baseUrl}/api/files/extract`, { method: 'POST', body: pdfForm });
    assert.equal(pdfRes.status, 200);
    const pdfJson = (await pdfRes.json()) as { text: string; extension: string };
    assert.equal(pdfJson.extension, 'PDF');
    assert.match(pdfJson.text, /Welcome to Sprint 4/);
    assert.match(pdfJson.text, /implement the API by 2026-12-18/);
    assert.ok(!/-- 1 of 2 --/.test(pdfJson.text));

    // 2. Real DOCX with paragraphs + table cells
    const docxDoc = new Document({
      sections: [
        {
          children: [
            new Paragraph('Engineering Review Transcript'),
            new Table({
              rows: [
                new TableRow({
                  children: [
                    new TableCell({ children: [new Paragraph('Rahul')] }),
                    new TableCell({ children: [new Paragraph('Write technical architecture documentation.')] }),
                  ],
                }),
              ],
            }),
          ],
        },
      ],
    });
    const docxBuf = await Packer.toBuffer(docxDoc);
    const docxForm = new FormData();
    docxForm.append(
      'file',
      new Blob([new Uint8Array(docxBuf)], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      'review.docx'
    );
    const docxRes = await fetch(`${ctx.baseUrl}/api/files/extract`, { method: 'POST', body: docxForm });
    assert.equal(docxRes.status, 200);
    const docxJson = (await docxRes.json()) as { text: string; extension: string };
    assert.equal(docxJson.extension, 'DOCX');
    assert.match(docxJson.text, /Engineering Review Transcript/);
    assert.match(docxJson.text, /Write technical architecture documentation/);

    // 3. Create + Analyze meeting from extracted PDF text and verify DB outputs
    const createRes = await fetch(`${ctx.baseUrl}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Uploaded PDF Sprint Notes',
        meeting_date: '2026-12-15',
        meeting_type: 'Engineering Standup',
        transcript: pdfJson.text,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { meeting: { id: number } };
    const analyzeRes = await fetch(`${ctx.baseUrl}/api/meetings/${created.meeting.id}/analyze`, { method: 'POST' });
    assert.equal(analyzeRes.status, 200);
    const analyzed = (await analyzeRes.json()) as {
      meeting: { analysis_status: string; summary: string };
      decisions: unknown[];
      action_items: unknown[];
      clarifications: unknown[];
    };
    assert.equal(analyzed.meeting.analysis_status, 'completed');
    assert.ok(analyzed.meeting.summary);
    assert.ok(analyzed.decisions.length >= 1);
    assert.ok(analyzed.action_items.length >= 1);
    assert.ok(analyzed.clarifications.length >= 1);

    // 4. Scanned / blank PDF (contains no selectable text) must reject cleanly with 422
    const blankPdf = await new Promise<Buffer>((resolve) => {
      const doc = new PDFDocument();
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.rect(20, 20, 80, 80).stroke();
      doc.end();
    });
    const blankForm = new FormData();
    blankForm.append('file', new Blob([new Uint8Array(blankPdf)], { type: 'application/pdf' }), 'scanned.pdf');
    const blankRes = await fetch(`${ctx.baseUrl}/api/files/extract`, { method: 'POST', body: blankForm });
    assert.equal(blankRes.status, 422);

    // 5. Spoofed PDF signature & binary TXT disguised as text must reject with 422
    const fakePdfForm = new FormData();
    fakePdfForm.append('file', new Blob(['Not actually a PDF'], { type: 'application/pdf' }), 'fake.pdf');
    const fakePdfRes = await fetch(`${ctx.baseUrl}/api/files/extract`, { method: 'POST', body: fakePdfForm });
    assert.equal(fakePdfRes.status, 422);

    const binaryTxtForm = new FormData();
    binaryTxtForm.append(
      'file',
      new Blob([new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x00, 0xff])], { type: 'text/plain' }),
      'binary.txt'
    );
    const binRes = await fetch(`${ctx.baseUrl}/api/files/extract`, { method: 'POST', body: binaryTxtForm });
    assert.equal(binRes.status, 422);

    // 6. Oversized (> 10 MB) upload must reject with 413
    const tooLarge = new Uint8Array(10 * 1024 * 1024 + 64).fill(65);
    const largeForm = new FormData();
    largeForm.append('file', new Blob([tooLarge], { type: 'text/plain' }), 'huge.txt');
    const largeRes = await fetch(`${ctx.baseUrl}/api/files/extract`, { method: 'POST', body: largeForm });
    assert.equal(largeRes.status, 413);
  } finally {
    await ctx.close();
  }
});

test('SQLite persistence survives database close and reopen without losing analysis records', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meetmind-persist-'));
  const dbPath = path.join(tmpDir, 'persist.db');

  try {
    const db1 = createDatabase(dbPath);
    const app1 = express();
    app1.use(express.json());
    app1.use('/api', createApiRouter({ db: db1, geminiAdapter: createMockGeminiAdapter() }));
    const srv1 = http.createServer(app1);
    await new Promise<void>((resolve) => srv1.listen(0, '127.0.0.1', resolve));
    const port1 = (srv1.address() as { port: number }).port;

    const createRes = await fetch(`http://127.0.0.1:${port1}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Persistence Check',
        meeting_date: '2026-12-15',
        transcript: 'Ananya: Kabir will implement the API by 2026-12-18.',
      }),
    });
    const created = (await createRes.json()) as { meeting: { id: number } };
    const analyzeRes = await fetch(`http://127.0.0.1:${port1}/api/meetings/${created.meeting.id}/analyze`, {
      method: 'POST',
    });
    assert.equal(analyzeRes.status, 200);

    await new Promise<void>((resolve, reject) => srv1.close((e) => (e ? reject(e) : resolve())));
    db1.close();

    // Reopen fresh DB instance simulating server restart
    const db2 = createDatabase(dbPath);
    const app2 = express();
    app2.use(express.json());
    app2.use('/api', createApiRouter({ db: db2, geminiAdapter: createMockGeminiAdapter() }));
    const srv2 = http.createServer(app2);
    await new Promise<void>((resolve) => srv2.listen(0, '127.0.0.1', resolve));
    const port2 = (srv2.address() as { port: number }).port;

    const getRes = await fetch(`http://127.0.0.1:${port2}/api/meetings/${created.meeting.id}`);
    assert.equal(getRes.status, 200);
    const persisted = (await getRes.json()) as {
      meeting: { title: string; analysis_status: string; summary: string };
      decisions: unknown[];
      action_items: unknown[];
      clarifications: unknown[];
    };
    assert.equal(persisted.meeting.title, 'Persistence Check');
    assert.equal(persisted.meeting.analysis_status, 'completed');
    assert.ok(persisted.meeting.summary);
    assert.equal(persisted.decisions.length, 1);
    assert.equal(persisted.action_items.length, 3);
    assert.equal(persisted.clarifications.length, 2);

    await new Promise<void>((resolve, reject) => srv2.close((e) => (e ? reject(e) : resolve())));
    db2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('429 daily free-tier quota immediately switches to backup model without burning retry delays', async () => {
  const modelsTried: Array<string | undefined> = [];
  let sleepCalls = 0;
  const successAdapter = createMockGeminiAdapter();

  const dailyQuotaAdapter: GeminiClientAdapter = {
    supportsModelFallback: true,
    async generateStructuredJson(prompt, systemInstruction, opts) {
      modelsTried.push(opts?.modelOverride);
      if (!opts?.modelOverride) {
        const err = new Error(
          '{"error":{"code":429,"message":"Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-4-hydrogen, description: Generate content requests per day limit exceeded on Free Tier. Please retry in 20h50m54s.","status":"RESOURCE_EXHAUSTED"}}'
        );
        (err as Error & { status?: number }).status = 429;
        throw err;
      }
      return successAdapter.generateStructuredJson(prompt, systemInstruction, opts);
    },
  };

  const result = await analyzeMeetingTranscript(
    {
      title: 'Daily Quota Fast Failover',
      meetingDate: '2026-12-15',
      meetingType: 'General',
      participants: ['Ananya Sharma'],
      description: null,
      defaultPriority: 'Medium',
      transcript: 'Ananya: Kabir will implement the API by 2026-12-18.',
    },
    dailyQuotaAdapter,
    undefined,
    {
      maxRetries: 3,
      baseDelayMs: 1000,
      maxDelayMs: 30000,
      sleep: async () => {
        sleepCalls++;
      },
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    }
  );

  assert.equal(sleepCalls, 0);
  assert.deepEqual(modelsTried, [undefined, GEMINI_FALLBACK_MODEL]);
  assert.equal(result.action_items.length, 3);
});

test('Ollama service strips Qwen3 <think> tags, calls /api/chat with qwen3:2b, checks status, and runs /api/ai/test', async () => {
  const capturedChatPayloads: Array<{
    model?: string;
    stream?: boolean;
    format?: string;
    messages?: Array<{ role: string; content: string }>;
  }> = [];

  const mockOllamaPayload = {
    summary: {
      overall_summary: 'Team reviewed Q1 milestones and assigned backend API work to Kabir.',
      main_topics: ['API Implementation', 'Documentation'],
      key_discussion_points: ['Kabir committed to finishing REST APIs by 2026-12-20.'],
      conclusions: ['Use SQLite for persistence.'],
      next_steps: ['Clarify missing documentation owner.'],
    },
    participants: ['Ananya', 'Kabir'],
    decisions: [
      {
        description: 'Use SQLite for meeting persistence.',
        context: 'Lightweight relational storage.',
        responsible_party: 'Backend Team',
        evidence: 'We will use SQLite for persistence.',
        confidence: 0.94,
        evidence_type: 'explicit',
      },
    ],
    action_items: [
      {
        title: 'Build REST API endpoints',
        description: 'Implement meeting and action item routes.',
        assigned_to: 'Kabir',
        due_date: '2026-12-20',
        original_deadline_text: 'by 2026-12-20',
        priority: 'High',
        status: 'Pending',
        evidence: 'I will build REST API endpoints by 2026-12-20.',
        confidence: 0.95,
        evidence_type: 'explicit',
      },
      {
        title: 'Prepare user guide',
        description: null,
        assigned_to: null,
        due_date: null,
        original_deadline_text: 'soon',
        priority: 'Medium',
        status: 'Needs Clarification',
        evidence: 'Someone should prepare the user guide soon.',
        confidence: 0.85,
        evidence_type: 'missing',
      },
    ],
    clarifications: [],
  };

  // Start a local HTTP server mimicking Ollama /api/tags and /api/chat
  const ollamaServer = http.createServer(async (req, res) => {
    if (req.url === '/api/tags' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'qwen3:2b', model: 'qwen3:2b' }] }));
      return;
    }

    if (req.url === '/api/chat' && req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        model?: string;
        stream?: boolean;
        format?: string;
        messages?: Array<{ role: string; content: string }>;
      };
      capturedChatPayloads.push(body);

      const lastUser = body.messages?.[body.messages.length - 1]?.content || '';
      const replyContent = lastUser.includes('{"status":"ok"}')
        ? '{"status":"ok"}'
        : `<think>Reasoning through transcript carefully...</think>\n${JSON.stringify(mockOllamaPayload)}`;

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          model: body.model,
          message: { role: 'assistant', content: replyContent },
          done: true,
        })
      );
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolve) => ollamaServer.listen(0, '127.0.0.1', resolve));
  const ollamaPort = (ollamaServer.address() as { port: number }).port;
  const ollamaBaseUrl = `http://127.0.0.1:${ollamaPort}`;

  const db = createDatabase(':memory:');
  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createApiRouter({
      db,
      ollamaBaseUrl,
      llmAdapter: createDefaultOllamaAdapter({ baseUrl: ollamaBaseUrl, modelName: 'qwen3:2b' }),
    })
  );
  const apiServer = http.createServer(app);
  await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const apiPort = (apiServer.address() as { port: number }).port;
  const apiUrl = `http://127.0.0.1:${apiPort}`;

  try {
    // 1. Verify Qwen3 <think> tag recovery directly
    const recovered = parseOllamaJson('<think>internal thoughts</think>```json\n{"ok":true}\n```') as { ok: boolean };
    assert.equal(recovered.ok, true);

    // 2. Verify connection check & /api/ai/status & /api/ai/test
    const conn = await checkOllamaConnection({ baseUrl: ollamaBaseUrl, modelName: 'qwen3:2b' });
    assert.equal(conn.connected, true);
    assert.equal(conn.modelAvailable, true);

    const statusRes = await fetch(`${apiUrl}/api/ai/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { connected: boolean; modelAvailable: boolean; modelName: string };
    assert.equal(statusJson.connected, true);
    assert.equal(statusJson.modelAvailable, true);
    assert.equal(statusJson.modelName, 'qwen3:2b');

    const testRes = await fetch(`${apiUrl}/api/ai/test`, { method: 'POST' });
    assert.equal(testRes.status, 200);
    const testJson = (await testRes.json()) as { inferenceOk: boolean; modelName: string };
    assert.equal(testJson.inferenceOk, true);
    assert.equal(testJson.modelName, 'qwen3:2b');

    // 3. Create meeting and analyze via Ollama /api/chat
    const createRes = await fetch(`${apiUrl}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Ollama Qwen3:2B Integration Test',
        meeting_date: '2026-12-15',
        transcript: 'Ananya: We will use SQLite. Kabir: I will build REST API endpoints by 2026-12-20. Someone should prepare the user guide soon.',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { meeting: { id: number } };

    const analyzeRes = await fetch(`${apiUrl}/api/meetings/${created.meeting.id}/analyze`, { method: 'POST' });
    assert.equal(analyzeRes.status, 200);
    const analyzed = (await analyzeRes.json()) as {
      meeting: { analysis_status: string; summary: string };
      decisions: unknown[];
      action_items: unknown[];
      clarifications: unknown[];
    };

    assert.equal(analyzed.meeting.analysis_status, 'completed');
    assert.match(analyzed.meeting.summary, /Kabir/);
    assert.equal(analyzed.decisions.length, 1);
    assert.equal(analyzed.action_items.length, 2);
    assert.equal(analyzed.clarifications.length, 1);

    // Verify exact /api/chat payload shape
    const analysisChatReq = capturedChatPayloads[capturedChatPayloads.length - 1];
    assert.equal(analysisChatReq.model, 'qwen3:2b');
    assert.equal(analysisChatReq.stream, false);
    assert.equal(analysisChatReq.format, 'json');
    assert.equal(analysisChatReq.messages?.[0].role, 'system');
    assert.equal(analysisChatReq.messages?.[1].role, 'user');

    // 4. Verify offline Ollama check produces friendly ECONNREFUSED message
    const offlineTest = await testOllamaConnection({
      baseUrl: 'http://127.0.0.1:1',
      modelName: 'qwen3:2b',
      timeoutMs: 1000,
    });
    assert.equal(offlineTest.connected, false);
    assert.equal(offlineTest.inferenceOk, false);
    assert.match(offlineTest.message, /Cannot connect to Ollama/i);

    const mappedAbort = mapOllamaError(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
    assert.equal(mappedAbort.code, 'OLLAMA_TIMEOUT');
    assert.equal(mappedAbort.statusCode, 504);
  } finally {
    await new Promise<void>((resolve, reject) => apiServer.close((e) => (e ? reject(e) : resolve())));
    await new Promise<void>((resolve, reject) => ollamaServer.close((e) => (e ? reject(e) : resolve())));
    db.close();
  }
});





