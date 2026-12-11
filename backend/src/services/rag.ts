import { prisma } from "../lib/prisma.js";
import { embedQuery, generateAnswer, type ChatTurn } from "./gemini.js";

const TOP_K = 8;

interface RetrievedChunk {
  id: string;
  content: string;
  page: number;
  documentId: string;
  title: string;
  distance: number;
}

function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

async function retrieveChunks(userId: string, queryVector: number[]): Promise<RetrievedChunk[]> {
  const literal = toVectorLiteral(queryVector);
  return prisma.$queryRaw<RetrievedChunk[]>`
    SELECT c.id, c.content, c.page, c."documentId", d.title,
           c.embedding <=> ${literal}::vector AS distance
    FROM "Chunk" c
    JOIN "Document" d ON d.id = c."documentId"
    WHERE c."userId" = ${userId} AND d.status = 'ready'
    ORDER BY c.embedding <=> ${literal}::vector
    LIMIT ${TOP_K}
  `;
}

export interface Citation {
  index: number;
  documentId: string;
  documentTitle: string;
  page: number;
  snippet: string;
}

export interface RagAnswer {
  answer: string;
  citations: Citation[];
}

export async function answerQuestion(params: {
  userId: string;
  question: string;
  history: ChatTurn[];
}): Promise<RagAnswer> {
  const { userId, question, history } = params;

  const queryVector = await embedQuery(question);
  const chunks = await retrieveChunks(userId, queryVector);

  if (chunks.length === 0) {
    return {
      answer:
        "You don't have any processed documents yet, so I don't have anything to search. " +
        "Upload a document and wait for it to finish processing, then ask again.",
      citations: [],
    };
  }

  // The LLM needs the FULL chunk text to answer correctly — truncating it
  // here (as previously done, re-using a display-only snippet) silently cut
  // off data mid-table and caused the model to miss answers that were
  // actually retrieved. Only the citation snippet shown in the UI is
  // shortened; the context passed to the model is not.
  const citations: Citation[] = chunks.map((chunk, i) => ({
    index: i + 1,
    documentId: chunk.documentId,
    documentTitle: chunk.title,
    page: chunk.page,
    snippet: chunk.content.slice(0, 400),
  }));

  const context = chunks
    .map((chunk, i) => `[${i + 1}] (${chunk.title}, page ${chunk.page})\n${chunk.content}`)
    .join("\n\n");

  const answer = await generateAnswer({ question, context, history });

  // Citations may appear as "[1]" or grouped as "[1, 2]" — match every
  // number inside any bracket group, not just single-number brackets.
  const usedIndexes = new Set(
    Array.from(answer.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)).flatMap((m) =>
      m[1].split(",").map((n) => Number(n.trim()))
    )
  );
  const usedCitations =
    usedIndexes.size > 0 ? citations.filter((c) => usedIndexes.has(c.index)) : citations;

  return { answer, citations: usedCitations };
}
