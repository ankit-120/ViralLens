import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { answerQuestion } from "../services/rag.js";
import type { ChatTurn } from "../services/gemini.js";

export const chatRouter = Router();

chatRouter.use(requireAuth);

const HISTORY_LIMIT = 10;

chatRouter.get("/", async (req: AuthedRequest, res) => {
  const messages = await prisma.chatMessage.findMany({
    where: { userId: req.userId! },
    orderBy: { createdAt: "asc" },
  });
  res.json(messages);
});

const askSchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

chatRouter.post("/", async (req: AuthedRequest, res) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Message is required" });
    return;
  }
  const userId = req.userId!;
  const { message } = parsed.data;

  const priorMessages = await prisma.chatMessage.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
  });
  const history: ChatTurn[] = priorMessages
    .reverse()
    .map((m) => ({ role: m.role, content: m.content }));

  await prisma.chatMessage.create({ data: { userId, role: "user", content: message } });

  const { answer, citations } = await answerQuestion({ userId, question: message, history });

  const saved = await prisma.chatMessage.create({
    data: { userId, role: "assistant", content: answer, citations: citations as unknown as object[] },
  });

  res.status(201).json(saved);
});
