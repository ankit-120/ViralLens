import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

interface TextItem {
  str: string;
  transform: number[];
  width: number;
}

interface Line {
  y: number;
  items: { x: number; text: string }[];
}

/**
 * Groups a page's text items into lines by y-coordinate, then joins items
 * within a line left-to-right. When a line has several widely-spaced items
 * (a strong signal of table columns rather than prose), cells are joined
 * with " | " so the row keeps its column structure instead of collapsing
 * into run-on text.
 */
function linesToText(items: TextItem[]): string {
  const lines: Line[] = [];
  const Y_TOLERANCE = 2.5;

  for (const item of items) {
    const text = item.str;
    if (!text || !text.trim()) continue;
    const x = item.transform[4];
    const y = item.transform[5];

    let line = lines.find((l) => Math.abs(l.y - y) <= Y_TOLERANCE);
    if (!line) {
      line = { y, items: [] };
      lines.push(line);
    }
    line.items.push({ x, text });
  }

  // Reading order: top of page first, then left to right within a line.
  lines.sort((a, b) => b.y - a.y);
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
  }

  const outputLines: string[] = [];
  for (const line of lines) {
    const gaps: number[] = [];
    for (let i = 1; i < line.items.length; i++) {
      gaps.push(line.items[i].x - line.items[i - 1].x);
    }
    const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
    const TABLE_GAP_THRESHOLD = 25;
    const looksLikeTableRow = gaps.some((g) => g > TABLE_GAP_THRESHOLD) && avgGap > 8;

    if (looksLikeTableRow) {
      outputLines.push(line.items.map((i) => i.text.trim()).join(" | "));
    } else {
      outputLines.push(line.items.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim());
    }
  }

  return outputLines.filter(Boolean).join("\n");
}

export interface ExtractedPage {
  page: number;
  text: string;
}

export async function extractPdfPages(buffer: Buffer): Promise<ExtractedPage[]> {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
  });
  const pdf = await loadingTask.promise;
  const pages: ExtractedPage[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const text = linesToText(content.items as TextItem[]);
    pages.push({ page: pageNum, text });
  }

  await pdf.destroy();
  return pages;
}

export interface TextChunk {
  page: number;
  content: string;
}

const CHUNK_SIZE = 1200;
const CHUNK_OVERLAP = 200;

/**
 * Chunks per page (never spans pages, so every chunk has one unambiguous
 * citation) and splits long pages on paragraph/line boundaries where
 * possible rather than mid-word.
 */
export function chunkPages(pages: ExtractedPage[]): TextChunk[] {
  const chunks: TextChunk[] = [];

  for (const { page, text } of pages) {
    const trimmed = text.trim();
    if (!trimmed) continue;

    if (trimmed.length <= CHUNK_SIZE) {
      chunks.push({ page, content: trimmed });
      continue;
    }

    let start = 0;
    while (start < trimmed.length) {
      let end = Math.min(start + CHUNK_SIZE, trimmed.length);
      if (end < trimmed.length) {
        const breakPoint = trimmed.lastIndexOf("\n", end);
        if (breakPoint > start + CHUNK_SIZE / 2) {
          end = breakPoint;
        }
      }
      const slice = trimmed.slice(start, end).trim();
      if (slice) chunks.push({ page, content: slice });
      if (end >= trimmed.length) break;
      start = end - CHUNK_OVERLAP;
    }
  }

  return chunks;
}
