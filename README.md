# MeetMind AI – Intelligent Meeting-to-Action Assistant

**M1-P2: AI-Powered Meeting-to-Action Assistant**

MeetMind AI is a full-stack meeting intelligence platform that transforms raw meeting transcripts into structured executive summaries, verified decisions, trackable action items, confirmed deadlines, and ambiguity-aware clarification workflows.

---

## Key Features

- **Multi-Format Transcript Ingestion**: Paste transcripts directly or upload `.pdf`, `.docx`, `.txt`, and `.csv` files with drag-and-drop, validation, and editable text preview prior to analysis.
- **Gemini AI Structured Extraction**: Server-side analysis powered by `@google/genai` (`gemini-4-hydrogen`) using strict JSON schema enforcement, safe JSON recovery, retry backoff, and context-preserving chunking for long transcripts.
- **Anti-Hallucination & Ambiguity Detection**: Strictly separates explicitly stated facts from missing or tentative information (`"someone"`, `"soon"`, `"might"`, `"maybe"`). Never invents task owners, decisions, or calendar dates.
- **Clarification Center**: Automatically generates natural-language clarification questions for incomplete tasks, allowing users to assign existing or new participants, set confirmed deadlines, or confirm/reject suggested assignments.
- **7-Tab Meeting Intelligence Report**: View Overview, Summary, Decisions (with transcript evidence), Action Items, Clarifications, Participants, and searchable Original Transcript.
- **Cross-Meeting Action Items & Calendar**: Filterable/sortable task table with automatic overdue detection, plus Monthly Calendar and Weekly List views showing confirmed deadlines.
- **Live Analytics Dashboard**: Real-time SQLite metrics and Recharts visualizations for completion rate, priority breakdown, status distribution, and meeting activity.
- **Multi-Format Report Export**: Download formatted **PDF**, **DOCX**, and formula-safe **CSV** reports with MeetMind AI headers/footers.
- **Demo Sample Meetings**: Built-in sample transcripts (College Project Planning, Software Development Team, Marketing Strategy) clearly marked as demo data.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React, Recharts
- **Backend**: Node.js 22, Express, TypeScript (`tsx`)
- **AI**: Google Gemini API via `@google/genai` (`gemini-4-hydrogen`)
- **Database**: Relational SQLite (`node:sqlite`) with foreign keys, indexes, and transactions
- **File Processing & Exports**: `pdf-parse`, `mammoth`, `pdfkit`, `docx`, `multer`

---

## Folder Structure

```text
.
├── server.ts                         # Express + Vite server entry point (port 3000)
├── server/
│   ├── db/
│   │   └── database.ts               # SQLite schema, indexes, transactions, settings
│   ├── prompts/
│   │   └── meetingPrompts.ts         # Modular prompt templates & system instructions
│   ├── services/
│   │   ├── geminiService.ts          # Gemini API client, validation, recovery, chunking
│   │   ├── fileParserService.ts      # PDF, DOCX, TXT, CSV extraction & validation
│   │   ├── reportExportService.ts    # PDF, DOCX, and CSV report generators
│   │   └── sampleDataService.ts      # 3 built-in demo meeting transcripts
│   └── routes/
│       └── api.ts                    # Complete REST API router
├── src/
│   ├── components/                   # Dashboard, NewMeeting, MeetingDetail, ActionItems, Calendar, Analytics, Settings, ClarificationCenter
│   ├── services/api.ts               # Typed frontend API client
│   ├── types/meeting.ts              # Shared TypeScript interfaces
│   ├── utils/formatters.ts           # Date formatting, overdue & status helpers
│   ├── App.tsx                       # Root application shell
│   └── index.css                     # Tailwind CSS & typography config
├── tests/
│   └── meetmind.test.ts              # Unit & API integration tests (mocked Gemini)
├── .env.example                      # Environment variable template
├── package.json
└── README.md
```

---

## Prerequisites

- **Node.js** `>= 22.0.0` (includes built-in `node:sqlite` and `node:test`)
- **npm** `>= 10.0.0`
- A **Google Gemini API Key** from [Google AI Studio](https://aistudio.google.com/)

---

## Installation & Configuration

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set your Gemini API key:
   ```env
   GEMINI_API_KEY="your_actual_gemini_api_key"
   DATABASE_URL="./meetmind.db"
   APP_URL="http://localhost:3000"
   FRONTEND_ORIGIN="http://localhost:3000"
   ```
   *(In Google AI Studio Build, configure `GEMINI_API_KEY` via **Settings > Secrets**—never place API keys in frontend code.)*

3. **Database Initialization**:
   SQLite initializes automatically on server startup at `DATABASE_URL` (default `./meetmind.db`), creating all tables (`users`, `meetings`, `participants`, `decisions`, `action_items`, `clarifications`, `app_settings`) with foreign-key cascades and indexes.

---

## Running the Application

- **Development mode** (Express API + Vite middleware on port 3000):
  ```bash
  npm run dev
  ```
- **Production build & start**:
  ```bash
  npm run build
  npm start
  ```

Open `http://localhost:3000` in your browser.

---

## Running Tests

Automated unit and integration tests run with `node:test` using an in-memory SQLite database and mocked Gemini responses (no API credits required):

```bash
npm test
```

Type-checking and production build verification:

```bash
npm run lint
npm run build
```

---

## REST API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Server, SQLite, and Gemini configuration health check |
| `GET` | `/api/samples` | List built-in demo meeting transcripts |
| `POST` | `/api/files/extract` | Extract text from uploaded PDF, DOCX, TXT, or CSV file |
| `POST` | `/api/meetings` | Create and save a meeting record |
| `GET` | `/api/meetings` | List meetings with search, date filters, and task counts |
| `GET` | `/api/meetings/:id` | Fetch complete meeting report bundle |
| `DELETE` | `/api/meetings/:id` | Delete a meeting and cascade child records |
| `POST` | `/api/meetings/:id/analyze` | Analyze transcript via Gemini AI and persist structured output |
| `GET` | `/api/meetings/:id/decisions` | Fetch extracted decisions for a meeting |
| `GET` | `/api/meetings/:id/participants` | Fetch participants for a meeting |
| `GET` | `/api/action-items` | List/filter/sort action items across all meetings |
| `GET` | `/api/action-items/:id` | Get single action item details |
| `PUT` | `/api/action-items/:id` | Update action item owner, deadline, priority, or status |
| `DELETE` | `/api/action-items/:id` | Delete an action item |
| `GET` | `/api/clarifications` | List clarification questions across meetings |
| `POST` | `/api/clarifications/:id/answer` | Submit clarification answer and update linked action item |
| `GET` | `/api/analytics` | Compute live workspace metrics and chart datasets |
| `GET` | `/api/settings` | Fetch workspace preferences and Gemini status |
| `PUT` | `/api/settings` | Update default task priority and date format |
| `DELETE` | `/api/data/clear` | Clear all meeting data (requires confirmation payload) |
| `GET` | `/api/meetings/:id/export/pdf` | Download formatted PDF meeting report |
| `GET` | `/api/meetings/:id/export/docx` | Download formatted DOCX meeting report |
| `GET` | `/api/meetings/:id/export/csv` | Download action items CSV export |

---

## Troubleshooting

- **"Gemini API key is not configured"**: Ensure `GEMINI_API_KEY` is set in `.env` (local) or **Settings > Secrets** (AI Studio) and restart the server.
- **PDF upload yields no text**: Scanned image-only PDFs without embedded text layers cannot be parsed as text; paste the transcript directly into Text Input.
- **Port 3000 already in use**: Set `PORT=3001` or stop the conflicting process before running `npm run dev`.
