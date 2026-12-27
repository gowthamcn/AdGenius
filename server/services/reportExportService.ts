import PDFDocument from 'pdfkit';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  ActionItemRecord,
  ClarificationRecord,
  DecisionRecord,
  MeetingRecord,
  ParticipantRecord,
} from '../db/database.js';
import type { AnalyzedSummary } from './ollamaService.js';

export interface MeetingExportBundle {
  meeting: MeetingRecord;
  summary: AnalyzedSummary | null;
  participants: ParticipantRecord[];
  decisions: DecisionRecord[];
  actionItems: ActionItemRecord[];
  clarifications: ClarificationRecord[];
}

export function parseSummaryJson(meeting: MeetingRecord): AnalyzedSummary | null {
  if (meeting.summary_json) {
    try {
      return JSON.parse(meeting.summary_json) as AnalyzedSummary;
    } catch {
      // fall through
    }
  }
  if (meeting.summary) {
    return {
      overall_summary: meeting.summary,
      main_topics: [],
      key_discussion_points: [],
      conclusions: [],
      next_steps: [],
    };
  }
  return null;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV spreadsheet formula injection
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateActionItemsCsv(bundle: MeetingExportBundle): Buffer {
  const headers = [
    'Task ID',
    'Meeting Title',
    'Meeting Date',
    'Task Title',
    'Description',
    'Assigned To',
    'Due Date',
    'Original Deadline Text',
    'Priority',
    'Status',
    'Evidence Type',
    'Evidence Excerpt',
  ];

  const rows = bundle.actionItems.map((item) => [
    item.id,
    bundle.meeting.title,
    bundle.meeting.meeting_date || 'Unspecified',
    item.title,
    item.description || '',
    item.assigned_to || 'Unassigned',
    item.due_date || 'Unscheduled',
    item.original_deadline_text || '',
    item.priority,
    item.status,
    item.user_clarified ? 'user_clarified' : item.evidence_type,
    item.evidence || '',
  ]);

  const csvString = [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\r\n');

  return Buffer.from(csvString, 'utf8');
}

export async function generateMeetingPdf(bundle: MeetingExportBundle): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      bufferPages: true,
      info: {
        Title: `${bundle.meeting.title} - MeetMind AI Report`,
        Author: 'MeetMind AI',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const primaryNavy = '#0F172A';
    const accentBlue = '#2563EB';
    const mutedSlate = '#475569';
    const borderGray = '#CBD5E1';

    // Top Header
    doc.fontSize(10).fillColor(accentBlue).font('Helvetica-Bold').text('MEETMIND AI · INTELLIGENT MEETING REPORT');
    doc.moveDown(0.3);
    doc.fontSize(20).fillColor(primaryNavy).font('Helvetica-Bold').text(bundle.meeting.title);
    doc.moveDown(0.2);

    const metaLine = [
      `Date: ${bundle.meeting.meeting_date || 'Unspecified'}`,
      `Type: ${bundle.meeting.meeting_type}`,
      `Participants: ${bundle.participants.length}`,
      `Status: ${bundle.meeting.analysis_status}`,
    ].join('   ·   ');
    doc.fontSize(10).fillColor(mutedSlate).font('Helvetica').text(metaLine);
    doc.moveDown(0.6);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor(borderGray).lineWidth(1).stroke();
    doc.moveDown(0.8);

    const sectionTitle = (title: string) => {
      if (doc.y > 700) doc.addPage();
      doc.moveDown(0.4);
      doc.fontSize(13).fillColor(primaryNavy).font('Helvetica-Bold').text(title);
      doc.moveDown(0.3);
    };

    // 1. Participants
    sectionTitle('1. Participants');
    if (bundle.participants.length === 0) {
      doc.fontSize(10).fillColor(mutedSlate).font('Helvetica').text('No participants identified.');
    } else {
      doc.fontSize(10).fillColor(primaryNavy).font('Helvetica').text(
        bundle.participants.map((p) => p.name).join(', ')
      );
    }

    // 2. Summary & Discussion Points
    sectionTitle('2. Meeting Summary');
    const summary = bundle.summary;
    if (summary?.overall_summary) {
      doc.fontSize(10).fillColor(primaryNavy).font('Helvetica').text(summary.overall_summary, { lineGap: 3 });
      if (summary.main_topics.length > 0) {
        doc.moveDown(0.4);
        doc.fontSize(10).fillColor(primaryNavy).font('Helvetica-Bold').text('Main Topics:');
        doc.font('Helvetica').fillColor(mutedSlate).text(summary.main_topics.join(' · '));
      }
      if (summary.key_discussion_points.length > 0) {
        doc.moveDown(0.4);
        doc.fontSize(10).fillColor(primaryNavy).font('Helvetica-Bold').text('Main Discussion Points:');
        for (const pt of summary.key_discussion_points) {
          doc.font('Helvetica').fillColor(primaryNavy).text(`•  ${pt}`, { indent: 10, lineGap: 2 });
        }
      }
      if (summary.conclusions.length > 0) {
        doc.moveDown(0.4);
        doc.fontSize(10).fillColor(primaryNavy).font('Helvetica-Bold').text('Conclusions:');
        for (const c of summary.conclusions) {
          doc.font('Helvetica').fillColor(primaryNavy).text(`•  ${c}`, { indent: 10, lineGap: 2 });
        }
      }
    } else {
      doc.fontSize(10).fillColor(mutedSlate).font('Helvetica').text('No summary available.');
    }

    // 3. Important Decisions
    sectionTitle('3. Important Decisions');
    if (bundle.decisions.length === 0) {
      doc.fontSize(10).fillColor(mutedSlate).font('Helvetica').text('No explicit decisions recorded.');
    } else {
      bundle.decisions.forEach((d, idx) => {
        if (doc.y > 700) doc.addPage();
        doc.fontSize(10).fillColor(primaryNavy).font('Helvetica-Bold').text(`${idx + 1}. ${d.description}`);
        if (d.context) {
          doc.fontSize(9.5).fillColor(mutedSlate).font('Helvetica').text(`Context: ${d.context}`, { indent: 12 });
        }
        if (d.responsible_party) {
          doc.fontSize(9.5).fillColor(mutedSlate).font('Helvetica').text(`Responsible: ${d.responsible_party}`, { indent: 12 });
        }
        if (d.evidence) {
          doc.fontSize(9).fillColor(mutedSlate).font('Helvetica-Oblique').text(`Evidence: "${d.evidence}"`, { indent: 12 });
        }
        doc.moveDown(0.35);
      });
    }

    // 4. Action Items
    sectionTitle('4. Action Items');
    if (bundle.actionItems.length === 0) {
      doc.fontSize(10).fillColor(mutedSlate).font('Helvetica').text('No action items extracted.');
    } else {
      bundle.actionItems.forEach((item, idx) => {
        if (doc.y > 690) doc.addPage();
        doc.fontSize(10).fillColor(primaryNavy).font('Helvetica-Bold').text(`${idx + 1}. ${item.title}`);
        const details = [
          `Assigned To: ${item.assigned_to || 'Unassigned'}`,
          `Due Date: ${item.due_date || item.original_deadline_text || 'Unscheduled'}`,
          `Priority: ${item.priority}`,
          `Status: ${item.status}`,
        ].join('  |  ');
        doc.fontSize(9.5).fillColor(accentBlue).font('Helvetica').text(details, { indent: 12 });
        if (item.description) {
          doc.fontSize(9.5).fillColor(mutedSlate).font('Helvetica').text(item.description, { indent: 12 });
        }
        doc.moveDown(0.35);
      });
    }

    // 5. Unresolved Clarifications
    const unresolved = bundle.clarifications.filter((c) => c.status === 'Unresolved');
    sectionTitle('5. Unresolved Clarifications');
    if (unresolved.length === 0) {
      doc.fontSize(10).fillColor(mutedSlate).font('Helvetica').text('All clarification questions have been resolved.');
    } else {
      unresolved.forEach((c, idx) => {
        if (doc.y > 700) doc.addPage();
        doc.fontSize(10).fillColor('#B45309').font('Helvetica-Bold').text(`${idx + 1}. ${c.question}`);
        if (c.reason) {
          doc.fontSize(9.5).fillColor(mutedSlate).font('Helvetica').text(`Reason: ${c.reason}`, { indent: 12 });
        }
        doc.moveDown(0.3);
      });
    }

    // Add footers to all pages
    const pageRange = doc.bufferedPageRange();
    for (let i = 0; i < pageRange.count; i++) {
      doc.switchToPage(i);
      doc
        .fontSize(8.5)
        .fillColor('#64748B')
        .font('Helvetica')
        .text(
          `Generated by MeetMind AI   ·   Page ${i + 1} of ${pageRange.count}`,
          48,
          doc.page.height - 36,
          { align: 'center', width: doc.page.width - 96 }
        );
    }

    doc.end();
  });
}

export async function generateMeetingDocx(bundle: MeetingExportBundle): Promise<Buffer> {
  const summary = bundle.summary;
  const unresolved = bundle.clarifications.filter((c) => c.status === 'Unresolved');

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      text: bundle.meeting.title,
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `Meeting Date: ${bundle.meeting.meeting_date || 'Unspecified'}`, bold: true }),
        new TextRun({ text: `   |   Type: ${bundle.meeting.meeting_type}   |   Generated by MeetMind AI` }),
      ],
      spacing: { after: 240 },
    }),

    // Participants
    new Paragraph({ text: 'Participants', heading: HeadingLevel.HEADING_1 }),
    new Paragraph({
      text:
        bundle.participants.length > 0
          ? bundle.participants.map((p) => p.name).join(', ')
          : 'No participants identified.',
      spacing: { after: 200 },
    }),

    // Summary
    new Paragraph({ text: 'Meeting Summary', heading: HeadingLevel.HEADING_1 }),
    new Paragraph({
      text: summary?.overall_summary || 'No summary available.',
      spacing: { after: 160 },
    }),
  ];

  if (summary && summary.key_discussion_points.length > 0) {
    children.push(new Paragraph({ text: 'Main Discussion Points', heading: HeadingLevel.HEADING_2 }));
    for (const pt of summary.key_discussion_points) {
      children.push(new Paragraph({ text: pt, bullet: { level: 0 } }));
    }
  }

  if (summary && summary.conclusions.length > 0) {
    children.push(new Paragraph({ text: 'Key Conclusions', heading: HeadingLevel.HEADING_2 }));
    for (const c of summary.conclusions) {
      children.push(new Paragraph({ text: c, bullet: { level: 0 } }));
    }
  }

  // Decisions
  children.push(new Paragraph({ text: 'Important Decisions', heading: HeadingLevel.HEADING_1, spacing: { before: 200 } }));
  if (bundle.decisions.length === 0) {
    children.push(new Paragraph({ text: 'No explicit decisions recorded.' }));
  } else {
    bundle.decisions.forEach((d, idx) => {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${idx + 1}. ${d.description}`, bold: true }),
            ...(d.context ? [new TextRun({ text: ` — ${d.context}` })] : []),
          ],
          spacing: { after: 100 },
        })
      );
    });
  }

  // Action Items Table
  children.push(new Paragraph({ text: 'Action Items', heading: HeadingLevel.HEADING_1, spacing: { before: 200, after: 120 } }));

  if (bundle.actionItems.length === 0) {
    children.push(new Paragraph({ text: 'No action items extracted.' }));
  } else {
    const headerRow = new TableRow({
      tableHeader: true,
      children: ['Task', 'Assigned To', 'Deadline', 'Priority', 'Status'].map(
        (h) =>
          new TableCell({
            shading: { fill: 'F1F5F9' },
            children: [new Paragraph({ children: [new TextRun({ text: h, bold: true })] })],
          })
      ),
    });

    const bodyRows = bundle.actionItems.map(
      (item) =>
        new TableRow({
          children: [
            item.title,
            item.assigned_to || 'Unassigned',
            item.due_date || item.original_deadline_text || 'Unscheduled',
            item.priority,
            item.status,
          ].map(
            (val) =>
              new TableCell({
                children: [new Paragraph({ text: val })],
              })
          ),
        })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
          bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
          left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
          right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
          insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
          insideVertical: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
        },
        rows: [headerRow, ...bodyRows],
      })
    );
  }

  // Unresolved Clarifications
  children.push(
    new Paragraph({
      text: 'Unresolved Clarifications',
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 240, after: 120 },
    })
  );

  if (unresolved.length === 0) {
    children.push(new Paragraph({ text: 'All clarifications have been resolved.' }));
  } else {
    unresolved.forEach((c, idx) => {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${idx + 1}. ${c.question}`, bold: true }),
            ...(c.reason ? [new TextRun({ text: ` (${c.reason})` })] : []),
          ],
          spacing: { after: 100 },
        })
      );
    });
  }

  const doc = new Document({
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: 'MeetMind AI · Meeting Intelligence Report', size: 18, color: '64748B' })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: 'Generated by MeetMind AI', size: 18, color: '64748B' })],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
