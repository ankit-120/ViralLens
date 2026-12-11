import fs from "node:fs/promises";
import { prisma } from "../lib/prisma.js";
import { chunkPages, extractPdfPages } from "../services/pdf.js";
import { embedTexts, generateSummary } from "../services/gemini.js";

function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

/**
 * Runs after the upload response has already been sent. Not queued or
 * retried beyond this single attempt — acceptable at take-home scale, but
 * a real deployment would want a durable job queue here.
 */
export async function runIngestion(documentId: string): Promise<void> {
  const document = await prisma.document.findUnique({ where: { id: documentId } });
  if (!document) return;

  try {
    const buffer = await fs.readFile(document.filePath);
    const pages = await extractPdfPages(buffer);
    const chunks = chunkPages(pages);

    if (chunks.length === 0) {
      await prisma.document.update({
        where: { id: documentId },
        data: {
          status: "failed",
          errorMessage: "No extractable text found (the PDF may be scanned images without a text layer).",
          pageCount: pages.length,
        },
      });
      return;
    }

    const vectors = await embedTexts(
      chunks.map((c) => c.content),
      "RETRIEVAL_DOCUMENT"
    );

    await prisma.$transaction(
      chunks.map((chunk, i) =>
        prisma.$executeRaw`
          INSERT INTO "Chunk" (id, "documentId", "userId", page, content, embedding, "createdAt")
          VALUES (gen_random_uuid(), ${documentId}, ${document.userId}, ${chunk.page}, ${chunk.content},
                  ${toVectorLiteral(vectors[i])}::vector, now())
        `
      )
    );

    const fullText = pages.map((p) => p.text).join("\n");
    const summary = await generateSummary(fullText);

    await prisma.document.update({
      where: { id: documentId },
      data: { status: "ready", pageCount: pages.length, summary },
    });
  } catch (err) {
    console.error(`Ingestion failed for document ${documentId}:`, err);
    await prisma.document.update({
      where: { id: documentId },
      data: {
        status: "failed",
        errorMessage: err instanceof Error ? err.message : "Unknown error during processing",
      },
    });
  }
}
