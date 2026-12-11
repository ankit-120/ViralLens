import { Router } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { prisma } from "../lib/prisma.js";
import { env } from "../lib/env.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { runIngestion } from "../jobs/ingest.js";

export const documentsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype !== "application/pdf") {
      cb(new Error("Only PDF files are supported"));
      return;
    }
    cb(null, true);
  },
});

documentsRouter.use(requireAuth);

documentsRouter.get("/", async (req: AuthedRequest, res) => {
  const documents = await prisma.document.findMany({
    where: { userId: req.userId! },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      filename: true,
      pageCount: true,
      summary: true,
      status: true,
      errorMessage: true,
      version: true,
      createdAt: true,
    },
  });
  res.json(documents);
});

documentsRouter.post("/", upload.single("file"), async (req: AuthedRequest, res) => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  const userId = req.userId!;
  const replacesDocumentId =
    typeof req.body.replacesDocumentId === "string" && req.body.replacesDocumentId
      ? req.body.replacesDocumentId
      : null;

  let version = 1;
  let title = req.file.originalname.replace(/\.pdf$/i, "");

  if (replacesDocumentId) {
    const existing = await prisma.document.findFirst({
      where: { id: replacesDocumentId, userId },
    });
    if (!existing) {
      res.status(404).json({ error: "Document to replace was not found" });
      return;
    }
    version = existing.version + 1;
    title = existing.title;
  }

  const userDir = path.join(env.uploadDir, userId);
  await fs.mkdir(userDir, { recursive: true });

  const document = await prisma.document.create({
    data: {
      userId,
      title,
      filename: req.file.originalname,
      filePath: "",
      version,
      status: "processing",
    },
  });

  const filePath = path.join(userDir, `${document.id}.pdf`);
  await fs.writeFile(filePath, req.file.buffer);
  await prisma.document.update({ where: { id: document.id }, data: { filePath } });

  if (replacesDocumentId) {
    // Hard delete the old version now that the new one is safely stored —
    // satisfies both "no stale answers" and "delete means gone".
    const old = await prisma.document.findUnique({ where: { id: replacesDocumentId } });
    if (old) {
      await fs.rm(old.filePath, { force: true });
      await prisma.document.delete({ where: { id: replacesDocumentId } });
    }
  }

  void runIngestion(document.id);

  res.status(201).json({ id: document.id, status: document.status });
});

documentsRouter.delete("/:id", async (req: AuthedRequest, res) => {
  const document = await prisma.document.findFirst({
    where: { id: req.params.id, userId: req.userId! },
  });
  if (!document) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  await fs.rm(document.filePath, { force: true });
  await prisma.document.delete({ where: { id: document.id } });
  res.status(204).send();
});
