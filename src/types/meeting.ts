export type PriorityLevel = 'High' | 'Medium' | 'Low';
export type TaskStatus = 'Pending' | 'In Progress' | 'Completed' | 'Blocked' | 'Needs Clarification';
export type DateFormatPreference = 'YYYY-MM-DD' | 'MMM D, YYYY' | 'DD/MM/YYYY';
export type AppPage =
  | 'dashboard'
  | 'new-meeting'
  | 'meetings'
  | 'meeting-detail'
  | 'action-items'
  | 'calendar'
  | 'analytics'
  | 'settings';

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

export interface AnalyzedSummary {
  overall_summary: string;
  main_topics: string[];
  key_discussion_points: string[];
  conclusions: string[];
  next_steps: string[];
}

export interface Meeting {
  id: number;
  title: string;
  meeting_date: string | null;
  meeting_type: string;
  description: string | null;
  original_transcript: string;
  summary: string | null;
  summary_json: string | null;
  analysis_status: 'pending' | 'analyzing' | 'completed' | 'failed';
  analysis_error: string | null;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

export interface MeetingListItem {
  id: number;
  title: string;
  meeting_date: string | null;
  meeting_type: string;
  description: string | null;
  summary: string | null;
  analysis_status: 'pending' | 'analyzing' | 'completed' | 'failed';
  analysis_error: string | null;
  is_demo: number;
  created_at: string;
  updated_at: string;
  participant_count: number;
  decision_count: number;
  action_item_count: number;
  completed_task_count: number;
  unresolved_clarification_count: number;
}

export interface Participant {
  id: number;
  meeting_id: number;
  name: string;
  email: string | null;
}

export interface Decision {
  id: number;
  meeting_id: number;
  description: string;
  context: string | null;
  responsible_party: string | null;
  evidence: string | null;
  confidence: number | null;
  evidence_type: string;
  created_at: string;
}

export interface ActionItem {
  id: number;
  meeting_id: number;
  title: string;
  description: string | null;
  assigned_to: string | null;
  due_date: string | null;
  original_deadline_text: string | null;
  priority: PriorityLevel;
  status: TaskStatus;
  evidence: string | null;
  confidence: number | null;
  evidence_type: string;
  user_clarified: number;
  created_at: string;
  updated_at: string;
  is_overdue?: boolean;
  meeting_title?: string;
  meeting_date?: string | null;
}

export interface Clarification {
  id: number;
  meeting_id: number;
  action_item_id: number | null;
  question: string;
  reason: string | null;
  missing_information: 'owner' | 'deadline' | 'owner_and_deadline' | 'confirmation' | 'scope';
  suggested_owner: string | null;
  suggested_deadline: string | null;
  answer: string | null;
  status: 'Unresolved' | 'Resolved' | 'Rejected';
  created_at: string;
  resolved_at: string | null;
  meeting_title?: string;
  meeting_date?: string | null;
  task_title?: string | null;
  task_description?: string | null;
  task_assigned_to?: string | null;
  task_due_date?: string | null;
  task_original_deadline_text?: string | null;
  task_priority?: PriorityLevel | null;
  task_status?: TaskStatus | null;
  task_evidence?: string | null;
}

export interface MeetingBundle {
  meeting: Meeting;
  summary: AnalyzedSummary | null;
  participants: Participant[];
  decisions: Decision[];
  action_items: ActionItem[];
  clarifications: Clarification[];
}

export interface SampleMeeting {
  slug: string;
  label: string;
  isDemo: true;
  title: string;
  meetingDate: string;
  meetingType: string;
  participants: string[];
  description: string;
  transcript: string;
}

export interface AnalyticsData {
  total_meetings: number;
  analyzed_meetings: number;
  total_tasks: number;
  completed_tasks: number;
  pending_tasks: number;
  in_progress_tasks: number;
  blocked_tasks: number;
  overdue_tasks: number;
  clarification_tasks: number;
  unresolved_clarifications: number;
  completion_percentage: number;
  tasks_by_priority: Array<{ name: string; value: number }>;
  tasks_by_status: Array<{ name: string; value: number }>;
  meeting_activity: Array<{ date: string; meetings: number; action_items: number }>;
  upcoming_deadlines: ActionItem[];
  recent_meetings: MeetingListItem[];
}

export interface OllamaConnectionStatus {
  connected: boolean;
  baseUrl: string;
  modelName: string;
  modelAvailable: boolean;
  availableModels: string[];
  message: string;
  latencyMs: number;
  inferenceOk?: boolean;
}

export interface AppSettings {
  aiProvider: 'ollama';
  ollamaBaseUrl: string;
  ollamaConnected: boolean;
  modelAvailable: boolean;
  availableModels: string[];
  statusMessage?: string;
  modelName: string;
  applicationName: string;
  applicationVersion: string;
  default_priority: PriorityLevel;
  date_format: DateFormatPreference;
}
