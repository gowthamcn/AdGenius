import type {
  ActionItem,
  AnalysisStageEvent,
  AnalyticsData,
  AppSettings,
  Clarification,
  DateFormatPreference,
  MeetingBundle,
  MeetingListItem,
  OllamaConnectionStatus,
  PriorityLevel,
  SampleMeeting,
  TaskStatus,
} from '../types/meeting';

export class ApiError extends Error {
  statusCode: number;
  code?: string;
  retryable: boolean;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    options?: {
      statusCode?: number;
      code?: string;
      retryable?: boolean;
      retryAfterSeconds?: number;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = options?.statusCode ?? 500;
    this.code = options?.code;
    this.retryable = options?.retryable ?? this.statusCode >= 500;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed (${response.status})`;
    const retryAfterHeader = response.headers.get('retry-after');
    const retryAfterSeconds =
      data && typeof data.retryAfterSeconds === 'number'
        ? data.retryAfterSeconds
        : retryAfterHeader && Number.isFinite(Number(retryAfterHeader))
          ? Number(retryAfterHeader)
          : undefined;
    throw new ApiError(message, {
      statusCode: response.status,
      code: data && typeof data.code === 'string' ? data.code : undefined,
      retryable:
        data && typeof data.retryable === 'boolean'
          ? data.retryable
          : response.status >= 500 || response.status === 429,
      retryAfterSeconds,
    });
  }
  return data as T;
}

export const api = {
  getSamples(): Promise<{ items: SampleMeeting[] }> {
    return requestJson('/api/samples');
  },

  async extractFile(
    file: File,
    signal?: AbortSignal
  ): Promise<{ filename: string; extension: string; sizeBytes: number; text: string }> {
    const form = new FormData();
    form.append('file', file);
    return requestJson('/api/files/extract', {
      method: 'POST',
      body: form,
      signal,
    });
  },

  createMeeting(
    payload: {
      title: string;
      meeting_date: string | null;
      meeting_type: string;
      participants: string[];
      description: string | null;
      transcript: string;
      is_demo?: boolean;
    },
    signal?: AbortSignal
  ): Promise<MeetingBundle> {
    return requestJson('/api/meetings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  },

  updateMeeting(
    meetingId: number,
    payload: {
      title: string;
      meeting_date: string | null;
      meeting_type: string;
      participants: string[];
      description: string | null;
      transcript: string;
    },
    signal?: AbortSignal
  ): Promise<MeetingBundle> {
    return requestJson(`/api/meetings/${meetingId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  },

  analyzeMeeting(meetingId: number, signal?: AbortSignal): Promise<MeetingBundle> {
    return requestJson(`/api/meetings/${meetingId}/analyze`, {
      method: 'POST',
      signal,
    });
  },

  async analyzeMeetingStream(
    meetingId: number,
    onStage: (event: AnalysisStageEvent) => void,
    signal?: AbortSignal
  ): Promise<MeetingBundle> {
    const response = await fetch(`/api/meetings/${meetingId}/analyze/stream`, {
      method: 'POST',
      signal,
    });

    if (!response.ok) {
      const contentType = response.headers.get('content-type') || '';
      const errBody = contentType.includes('application/json') ? await response.json() : null;
      throw new ApiError(errBody?.error || `Analysis failed (${response.status})`, {
        statusCode: response.status,
        code: typeof errBody?.code === 'string' ? errBody.code : undefined,
        retryable:
          typeof errBody?.retryable === 'boolean'
            ? errBody.retryable
            : response.status >= 500 || response.status === 429,
        retryAfterSeconds:
          typeof errBody?.retryAfterSeconds === 'number' ? errBody.retryAfterSeconds : undefined,
      });
    }

    if (!response.body) {
      return this.analyzeMeeting(meetingId, signal);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalBundle: MeetingBundle | null = null;

    const processFrame = (frame: string) => {
      if (!frame.trim()) return;
      const lines = frame.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      const dataText = dataLines.join('\n').trim();
      if (!dataText) return;
      const parsed = JSON.parse(dataText);
      if (eventName === 'stage') {
        onStage(parsed as AnalysisStageEvent);
      } else if (eventName === 'done') {
        finalBundle = parsed as MeetingBundle;
      } else if (eventName === 'error') {
        throw new ApiError(parsed.error || 'Analysis failed.', {
          statusCode:
            parsed.code === 'OLLAMA_MODEL_NOT_FOUND'
              ? 404
              : parsed.code === 'RATE_LIMITED'
                ? 429
                : parsed.code === 'OLLAMA_TIMEOUT' || parsed.code === 'GEMINI_TIMEOUT'
                  ? 504
                  : 503,
          code: typeof parsed.code === 'string' ? parsed.code : undefined,
          retryable: typeof parsed.retryable === 'boolean' ? parsed.retryable : true,
          retryAfterSeconds:
            typeof parsed.retryAfterSeconds === 'number' ? parsed.retryAfterSeconds : undefined,
        });
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          processFrame(frame);
        }
      }

      if (buffer.trim()) {
        processFrame(buffer);
      }
    } finally {
      reader.releaseLock();
    }

    if (!finalBundle) {
      throw new ApiError('Analysis stream ended unexpectedly.', {
        statusCode: 503,
        code: 'STREAM_INTERRUPTED',
        retryable: true,
      });
    }
    return finalBundle;
  },

  getMeetings(params?: {
    search?: string;
    date_from?: string;
    date_to?: string;
    status?: string;
  }): Promise<{ items: MeetingListItem[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.date_from) qs.set('date_from', params.date_from);
    if (params?.date_to) qs.set('date_to', params.date_to);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson(`/api/meetings${suffix}`);
  },

  getMeeting(id: number): Promise<MeetingBundle> {
    return requestJson(`/api/meetings/${id}`);
  },

  deleteMeeting(id: number): Promise<{ deleted: boolean; id: number }> {
    return requestJson(`/api/meetings/${id}`, { method: 'DELETE' });
  },

  getActionItems(params?: {
    search?: string;
    assigned_to?: string;
    meeting_id?: number;
    priority?: string;
    status?: string;
    deadline?: string;
    sort?: string;
  }): Promise<{ items: ActionItem[]; total: number; owners: string[] }> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.assigned_to) qs.set('assigned_to', params.assigned_to);
    if (params?.meeting_id) qs.set('meeting_id', String(params.meeting_id));
    if (params?.priority) qs.set('priority', params.priority);
    if (params?.status) qs.set('status', params.status);
    if (params?.deadline) qs.set('deadline', params.deadline);
    if (params?.sort) qs.set('sort', params.sort);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson(`/api/action-items${suffix}`);
  },

  updateActionItem(
    id: number,
    payload: Partial<{
      title: string;
      description: string | null;
      assigned_to: string | null;
      due_date: string | null;
      priority: PriorityLevel;
      status: TaskStatus;
    }>
  ): Promise<ActionItem> {
    return requestJson(`/api/action-items/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  deleteActionItem(id: number): Promise<{ deleted: boolean; id: number }> {
    return requestJson(`/api/action-items/${id}`, { method: 'DELETE' });
  },

  getClarifications(params?: { meeting_id?: number; status?: string }): Promise<{ items: Clarification[] }> {
    const qs = new URLSearchParams();
    if (params?.meeting_id) qs.set('meeting_id', String(params.meeting_id));
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson(`/api/clarifications${suffix}`);
  },

  answerClarification(
    id: number,
    payload: {
      answer?: string;
      assigned_to?: string | null;
      due_date?: string | null;
      priority?: PriorityLevel;
      confirm_assignment?: boolean;
      cancel_task?: boolean;
    }
  ): Promise<{ clarification: Clarification; action_item: ActionItem | null }> {
    return requestJson(`/api/clarifications/${id}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  getAnalytics(): Promise<AnalyticsData> {
    return requestJson('/api/analytics');
  },

  getAiStatus(): Promise<OllamaConnectionStatus> {
    return requestJson('/api/ai/status');
  },

  async testAiConnection(): Promise<OllamaConnectionStatus> {
    const response = await fetch('/api/ai/test', { method: 'POST' });
    const data = (await response.json()) as OllamaConnectionStatus;
    return data;
  },

  getSettings(): Promise<AppSettings> {
    return requestJson('/api/settings');
  },

  updateSettings(payload: {
    default_priority?: PriorityLevel;
    date_format?: DateFormatPreference;
  }): Promise<AppSettings> {
    return requestJson('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  clearAllData(): Promise<{ cleared: boolean }> {
    return requestJson('/api/data/clear', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'CLEAR_ALL_DATA' }),
    });
  },

  getExportUrl(meetingId: number, format: 'pdf' | 'docx' | 'csv'): string {
    return `/api/meetings/${meetingId}/export/${format}`;
  },
};
