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

  const citations: Citation[] = chunks.map((chunk, i) => ({
    index: i + 1,
    documentId: chunk.documentId,
    documentTitle: chunk.title,
    page: chunk.page,
    snippet: chunk.content.slice(0, 400),
  }));

  const context = citations
    .map((c) => `[${c.index}] (${c.documentTitle}, page ${c.page})\n${c.snippet}`)
    .join("\n\n");

  const answer = await generateAnswer({ question, context, history });

  const usedIndexes = new Set(
    Array.from(answer.matchAll(/\[(\d+)\]/g)).map((m) => Number(m[1]))
  );
  const usedCitations =
    usedIndexes.size > 0 ? citations.filter((c) => usedIndexes.has(c.index)) : citations;

  return { answer, citations: usedCitations };
}
