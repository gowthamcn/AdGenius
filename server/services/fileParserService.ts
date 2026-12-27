import path from 'node:path';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.csv']);

export class FileExtractionError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'FileExtractionError';
    this.statusCode = statusCode;
  }
}

export function sanitizeTranscriptText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function stripPdfPageMarkers(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gm, '')
    .trim();
}

function decodeTextBuffer(buffer: Buffer): string {
  if (buffer.length >= 2) {
    // UTF-16 LE BOM
    if (buffer[0] === 0xff && buffer[1] === 0xfe) {
      return buffer.subarray(2).toString('utf16le');
    }
    // UTF-16 BE BOM -> swap byte pairs into LE
    if (buffer[0] === 0xfe && buffer[1] === 0xff) {
      const swapped = Buffer.allocUnsafe(buffer.length - 2);
      for (let i = 2; i + 1 < buffer.length; i += 2) {
        swapped[i - 2] = buffer[i + 1];
        swapped[i - 1] = buffer[i];
      }
      return swapped.toString('utf16le');
    }
  }

  // Reject binary payloads masquerading as TXT/CSV (null bytes in non-UTF-16 files)
  const sampleLen = Math.min(buffer.length, 4096);
  let suspiciousControls = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = buffer[i];
    if (b === 0x00) {
      throw new FileExtractionError(
        'The uploaded text file appears to be a binary or corrupted file rather than plain text.',
        422
      );
    }
    if (b < 0x09 || (b > 0x0d && b < 0x20 && b !== 0x1b)) {
      suspiciousControls++;
    }
  }
  if (sampleLen > 0 && suspiciousControls / sampleLen > 0.1) {
    throw new FileExtractionError(
      'The uploaded file contains binary data that cannot be decoded as readable transcript text.',
      422
    );
  }

  // Strip UTF-8 BOM if present
  const start = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? 3 : 0;
  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(buffer.subarray(start));
  const replacementCount = (decoded.match(/\uFFFD/g) || []).length;
  if (decoded.length > 0 && replacementCount / decoded.length > 0.15) {
    throw new FileExtractionError(
      'Unable to decode file character encoding cleanly. Please save the transcript as UTF-8 text and try again.',
      422
    );
  }
  return decoded;
}

function validateFileSignature(buffer: Buffer, ext: string): void {
  if (ext === '.pdf') {
    const head = buffer.subarray(0, 1024).toString('latin1');
    if (!head.includes('%PDF-')) {
      throw new FileExtractionError(
        'Invalid PDF file: the uploaded file does not have a valid PDF signature (%PDF-).',
        422
      );
    }
    return;
  }

  if (ext === '.docx') {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
        (buffer[2] === 0x05 && buffer[3] === 0x06) ||
        (buffer[2] === 0x07 && buffer[3] === 0x08));
    if (!isZip) {
      throw new FileExtractionError(
        'Invalid DOCX file: the uploaded file is not a valid Word (.docx) document.',
        422
      );
    }
  }
}

function parseCsvToTranscript(csvContent: string): string {
  const lines = csvContent
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) return '';

  const parseRow = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const rows = lines.map(parseRow);
  const firstRowLower = rows[0].map((c) => c.toLowerCase());
  const hasHeader =
    firstRowLower.some(
      (c) => c.includes('speaker') || c.includes('text') || c.includes('transcript') || c.includes('time')
    );

  const dataRows = hasHeader ? rows.slice(1) : rows;
  return dataRows
    .map((cells) => {
      const nonEmpty = cells.filter(Boolean);
      if (nonEmpty.length >= 2) {
        if (nonEmpty.length >= 3 && /\d{1,2}:\d{2}/.test(nonEmpty[0])) {
          return `[${nonEmpty[0]}] ${nonEmpty[1]}: ${nonEmpty.slice(2).join(' ')}`;
        }
        return `${nonEmpty[0]}: ${nonEmpty.slice(1).join(' ')}`;
      }
      return nonEmpty.join(' ');
    })
    .filter(Boolean)
    .join('\n');
}

export async function extractTextFromUploadedFile(
  buffer: Buffer,
  originalName: string,
  sizeBytes: number
): Promise<{ text: string; filename: string; extension: string; sizeBytes: number }> {
  if (!originalName) {
    throw new FileExtractionError('Uploaded file is missing a filename.', 400);
  }

  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new FileExtractionError(
      `Unsupported file format "${ext || 'unknown'}". Please upload a PDF, DOCX, TXT, or CSV file.`,
      400
    );
  }

  if (sizeBytes <= 0 || buffer.length === 0) {
    throw new FileExtractionError('The uploaded file is empty.', 422);
  }

  if (sizeBytes > MAX_UPLOAD_BYTES || buffer.length > MAX_UPLOAD_BYTES) {
    throw new FileExtractionError('File exceeds the 10 MB maximum upload limit.', 413);
  }

  validateFileSignature(buffer, ext);

  let extracted = '';

  try {
    if (ext === '.txt') {
      extracted = decodeTextBuffer(buffer);
    } else if (ext === '.csv') {
      extracted = parseCsvToTranscript(decodeTextBuffer(buffer));
    } else if (ext === '.docx') {
      const result = await mammoth.extractRawText({ buffer });
      extracted = (result.value || '').replace(/\n{3,}/g, '\n\n');
    } else if (ext === '.pdf') {
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try {
        const result = await parser.getText();
        extracted = stripPdfPageMarkers(result?.text || '');
      } finally {
        await parser.destroy().catch(() => {});
      }
    }
  } catch (err) {
    if (err instanceof FileExtractionError) {
      throw err;
    }
    const detail = err instanceof Error ? err.message : 'Unknown parsing error';
    throw new FileExtractionError(
      `Failed to read ${ext.toUpperCase().slice(1)} file. The file may be corrupted or encrypted (${detail}).`,
      422
    );
  }

  const sanitized = sanitizeTranscriptText(extracted);
  if (!sanitized) {
    throw new FileExtractionError(
      'No readable text could be extracted from this file. If this is a scanned PDF without embedded text, please paste the transcript text directly.',
      422
    );
  }

  return {
    text: sanitized,
    filename: path.basename(originalName),
    extension: ext.slice(1).toUpperCase(),
    sizeBytes,
  };
}
