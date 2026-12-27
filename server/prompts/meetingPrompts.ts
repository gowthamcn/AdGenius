export const MEETMIND_SYSTEM_INSTRUCTION = `You are MeetMind AI, an intelligent meeting analysis assistant. Analyze the provided transcript carefully and extract only information supported by the conversation.

Never fabricate facts, participants, task assignments, decisions or deadlines.

Distinguish between:
- Explicitly stated information.
- Reasonable inference.
- Missing information.
- Ambiguous information.

Every extracted decision and task should have supporting evidence from the transcript whenever possible.

Do not convert suggestions, possibilities or hypothetical statements into confirmed assignments.

Do not assume task ownership based on the person speaking.

If a task has no clear owner, identify the missing owner.

If a task has no clear deadline, identify the missing deadline.

If an assignment is uncertain, flag it for clarification.

Use null for unavailable information rather than inventing values.

Return valid structured JSON matching the requested schema.

Do not include markdown fences or additional conversational text in structured JSON responses.`;

export const SUMMARIZATION_PROMPT_TEMPLATE = `### 1. Meeting Summarization Rules
- Write a concise, clear, and professionally structured overall_summary (2-4 sentences).
- Extract main_topics (array of short topic titles discussed).
- Extract key_discussion_points (array of factual points covered in the meeting).
- Extract conclusions (array of key takeaways or agreed outcomes).
- Extract next_steps (array of high-level follow-ups).
- Base every point strictly on the transcript.`;

export const DECISION_EXTRACTION_PROMPT_TEMPLATE = `### 2. Decision Extraction Rules
- Identify every important decision agreed upon during the meeting.
- For each decision provide:
  - description: clear statement of what was decided.
  - context: brief background explaining why the decision was made (or null).
  - responsible_party: person or group responsible for enacting the decision if explicitly stated, otherwise null.
  - evidence: exact supporting quote or excerpt from the transcript.
  - confidence: number between 0.0 and 1.0.
  - evidence_type: "explicit" | "inferred" | "ambiguous".
- Do not classify open proposals or unconfirmed ideas as confirmed decisions.`;

export const ACTION_ITEM_EXTRACTION_PROMPT_TEMPLATE = `### 3. Action Item & Participant Extraction Rules
- Identify every task, commitment, and follow-up activity mentioned.
- Identify participants explicitly named or speaking in the transcript (combine with known participant metadata without inventing people).
- Associate assigned_to ONLY when the transcript clearly supports the assignment. Never assume the speaker owns a task unless they explicitly commit or are assigned.
- If someone says "maybe Priya", "someone should", "we need to", or uses tentative phrasing ("might", "could"), set assigned_to to null (or keep suggested_owner in clarification) and mark status as "Needs Clarification".
- Priority must be one of: "High", "Medium", "Low" (default to the provided default priority if priority is unspecified).
- Status must be one of: "Pending", "In Progress", "Completed", "Blocked", "Needs Clarification".
- Use "Needs Clarification" whenever owner is missing, deadline is missing/unclear, or assignment is tentative/ambiguous.
- Provide supporting transcript excerpt in evidence, confidence (0.0-1.0), and evidence_type ("explicit" | "inferred" | "ambiguous" | "missing").`;

export const DEADLINE_EXTRACTION_PROMPT_TEMPLATE = `### 4. Deadline Extraction Rules
- Identify explicit calendar dates and convert them to ISO YYYY-MM-DD format in due_date.
- For relative deadlines ("tomorrow", "next Monday", "by Friday", "end of week", "in two weeks"):
  - Always preserve the exact phrase in original_deadline_text.
  - If a valid Meeting Date (YYYY-MM-DD) is provided as the reference date, resolve relative deadlines to ISO YYYY-MM-DD in due_date only when unambiguous (e.g., "tomorrow" or "by Friday" relative to a known date), and set evidence_type appropriately.
  - If the exact Meeting Date is unavailable or the relative phrasing is vague ("soon", "later", "ASAP", "shortly"), set due_date to null, preserve original_deadline_text, and flag for clarification.
- Never guess or invent calendar dates.`;

export const AMBIGUITY_DETECTION_PROMPT_TEMPLATE = `### 5. Ambiguity & Incomplete Action Detection Rules
Flag an action item for clarification if ANY of the following apply:
1. Missing owner (e.g. "Someone should prepare the presentation").
2. Missing deadline (e.g. "Rahul will complete the documentation").
3. Vague deadline (e.g. "We need to finish the database soon").
4. Tentative / unconfirmed assignment (e.g. "Priya might update the frontend", "Maybe Alex can handle testing").
5. Unclear scope or conflicting statements.`;

export const CLARIFICATION_GENERATION_PROMPT_TEMPLATE = `### 6. Clarification Question Generation Rules
For every incomplete or ambiguous action item, generate a matching clarification entry linked by action_item_index (0-based index into action_items array):
- question: clear, natural-language question asking the user to resolve the gap (e.g., "Who will be responsible for preparing the presentation?", "When should Rahul complete the documentation?", "Has Priya officially been assigned the frontend update?").
- reason: brief explanation of why clarification is needed based on the transcript.
- missing_information: one of "owner", "deadline", "owner_and_deadline", "confirmation", "scope".
- suggested_owner: name if tentatively mentioned (e.g., "Priya"), otherwise null.
- suggested_deadline: ISO date or phrase if tentatively mentioned, otherwise null.
- Never fabricate answers.`;

export interface PromptContext {
  title: string;
  meetingDate: string | null;
  meetingType: string;
  participants: string[];
  description: string | null;
  defaultPriority: 'High' | 'Medium' | 'Low';
  transcript: string;
  chunkInfo?: { index: number; total: number };
}

export const JSON_SCHEMA_SPEC = `{
  "summary": {
    "overall_summary": "string (2-4 concise factual sentences)",
    "main_topics": ["string"],
    "key_discussion_points": ["string"],
    "conclusions": ["string"],
    "next_steps": ["string"]
  },
  "participants": ["string"],
  "decisions": [
    {
      "description": "string",
      "context": "string | null",
      "responsible_party": "string | null",
      "evidence": "string | null",
      "confidence": 0.0,
      "evidence_type": "explicit | inferred | ambiguous"
    }
  ],
  "action_items": [
    {
      "title": "string",
      "description": "string | null",
      "assigned_to": "string | null",
      "due_date": "YYYY-MM-DD | null",
      "original_deadline_text": "string | null",
      "priority": "High | Medium | Low",
      "status": "Pending | In Progress | Completed | Blocked | Needs Clarification",
      "evidence": "string | null",
      "confidence": 0.0,
      "evidence_type": "explicit | inferred | ambiguous | missing"
    }
  ],
  "clarifications": [
    {
      "action_item_index": 0,
      "question": "string",
      "reason": "string",
      "missing_information": "owner | deadline | owner_and_deadline | confirmation | scope",
      "suggested_owner": "string | null",
      "suggested_deadline": "string | null"
    }
  ]
}`;

export function buildMeetingAnalysisPrompt(ctx: PromptContext): string {
  const chunkHeader = ctx.chunkInfo
    ? `\nNOTE: This is chunk ${ctx.chunkInfo.index + 1} of ${ctx.chunkInfo.total} from a longer meeting transcript. Extract all details visible in this chunk accurately without inventing context outside it.\n`
    : '';

  return `Analyze the following meeting metadata and transcript, and return strictly valid JSON matching the exact schema below. Do not output <think> tags or markdown fences—output ONLY raw JSON.
${chunkHeader}
Meeting Metadata:
- Title: ${ctx.title}
- Reference Meeting Date (ISO YYYY-MM-DD or Unavailable): ${ctx.meetingDate || 'Unavailable'}
- Meeting Type: ${ctx.meetingType}
- Known Participants: ${ctx.participants.length > 0 ? ctx.participants.join(', ') : 'None provided upfront'}
- Description: ${ctx.description || 'None'}
- Default Task Priority (if unspecified): ${ctx.defaultPriority}

${SUMMARIZATION_PROMPT_TEMPLATE}

${DECISION_EXTRACTION_PROMPT_TEMPLATE}

${ACTION_ITEM_EXTRACTION_PROMPT_TEMPLATE}

${DEADLINE_EXTRACTION_PROMPT_TEMPLATE}

${AMBIGUITY_DETECTION_PROMPT_TEMPLATE}

${CLARIFICATION_GENERATION_PROMPT_TEMPLATE}

Required JSON Output Schema:
${JSON_SCHEMA_SPEC}

Meeting Transcript:
"""
${ctx.transcript}
"""`;
}

export function buildConsolidationPrompt(
  ctx: Omit<PromptContext, 'transcript' | 'chunkInfo'>,
  partialSummaries: unknown[]
): string {
  return `You are consolidating partial analyses extracted from ${partialSummaries.length} sequential chunks of a single long meeting transcript. Return ONLY strictly valid JSON matching the schema below.

Meeting Metadata:
- Title: ${ctx.title}
- Reference Meeting Date: ${ctx.meetingDate || 'Unavailable'}
- Meeting Type: ${ctx.meetingType}
- Known Participants: ${ctx.participants.length > 0 ? ctx.participants.join(', ') : 'None'}

Instructions:
- Merge and deduplicate participants, decisions, action_items, and clarifications across all chunks.
- Never duplicate the same task or decision if it appeared in overlapping chunk boundaries.
- Synthesize one cohesive overall_summary, main_topics, key_discussion_points, conclusions, and next_steps covering the entire meeting.
- Ensure every clarification's action_item_index accurately points to the consolidated 0-based index in action_items.
- Preserve evidence quotes and never invent missing owners or deadlines.

Required JSON Output Schema:
${JSON_SCHEMA_SPEC}

Partial Chunk Analyses JSON:
${JSON.stringify(partialSummaries)}`;
}
