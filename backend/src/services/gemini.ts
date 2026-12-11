import { GoogleGenAI } from "@google/genai";
import { env } from "../lib/env.js";

const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIM = 768;
export const CHAT_MODEL = "gemini-2.5-flash";

const EMBED_BATCH_SIZE = 32;

export async function embedTexts(
  texts: string[],
  taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY"
): Promise<number[][]> {
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
    const response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: batch,
      config: { taskType, outputDimensionality: EMBEDDING_DIM },
    });
    const embeddings = response.embeddings ?? [];
    for (const e of embeddings) {
      results.push(e.values ?? []);
    }
  }

  return results;
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embedTexts([text], "RETRIEVAL_QUERY");
  return vector;
}

export async function generateSummary(documentText: string): Promise<string> {
  const truncated = documentText.slice(0, 6000);
  const response = await ai.models.generateContent({
    model: CHAT_MODEL,
    contents: `Summarize what this document contains in exactly one plain sentence, ` +
      `so someone who hasn't read it knows what's in it. Don't start with "This document".\n\n${truncated}`,
  });
  return (response.text ?? "").trim() || "Summary unavailable.";
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export async function generateAnswer(params: {
  question: string;
  context: string;
  history: ChatTurn[];
}): Promise<string> {
  const { question, context, history } = params;

  const systemInstruction =
    "You are a careful assistant answering questions about the user's own uploaded documents. " +
    "Answer ONLY using the information in the provided context sources below — never use outside " +
    "knowledge, and never guess. Every factual claim must be supported by a source. Cite sources " +
    "inline using one bracketed number per source, like [1] or [2]. When a claim is supported by " +
    "more than one source, write separate brackets back to back, like [1][2] — never combine " +
    "numbers inside a single bracket like [1, 2]. Match the source numbers given. If the " +
    "context does not contain the answer, say clearly that the documents don't contain that " +
    "information — do not speculate.";

  const historyText = history
    .map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${turn.content}`)
    .join("\n");

  const prompt = [
    systemInstruction,
    "",
    "## Context sources",
    context,
    "",
    historyText ? "## Prior conversation" : "",
    historyText,
    "",
    `## Question\n${question}`,
  ]
    .filter(Boolean)
    .join("\n");

  const response = await ai.models.generateContent({
    model: CHAT_MODEL,
    contents: prompt,
  });

  return (response.text ?? "").trim();
}
