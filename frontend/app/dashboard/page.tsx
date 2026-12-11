"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AuthenticatedShell from "@/components/AuthenticatedShell";
import { api, ApiError, type Document } from "@/lib/api";

function StatusBadge({ status }: { status: Document["status"] }) {
  const styles: Record<Document["status"], string> = {
    processing: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
    ready: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
    failed: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${styles[status]}`}>
      {status === "processing" ? "Processing…" : status}
    </span>
  );
}

function DashboardContent() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    const docs = await api.listDocuments();
    setDocuments(docs);
    return docs;
  }, []);

  useEffect(() => {
    async function load() {
      try {
        await refresh();
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [refresh]);

  useEffect(() => {
    const hasProcessing = documents.some((d) => d.status === "processing");
    if (hasProcessing && !pollRef.current) {
      pollRef.current = setInterval(() => {
        refresh();
      }, 3000);
    }
    if (!hasProcessing && pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [documents, refresh]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    const file = fileInputRef.current?.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      await api.uploadDocument(file, replaceTarget || undefined);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setReplaceTarget("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this document and everything derived from it? This cannot be undone.")) {
      return;
    }
    await api.deleteDocument(id);
    await refresh();
  }

  const readyDocuments = documents.filter((d) => d.status === "ready");

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <h1 className="mb-1 text-xl font-semibold tracking-tight">Your documents</h1>
      <p className="mb-6 text-sm text-zinc-500">
        Only you can see these. Upload a PDF, then ask questions about it in Chat.
      </p>

      <form onSubmit={handleUpload} className="mb-8 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className="mb-1 block text-sm font-medium">PDF file</label>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              required
              className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white dark:file:bg-zinc-100 dark:file:text-zinc-900"
            />
          </div>
          {readyDocuments.length > 0 && (
            <div className="sm:w-64">
              <label className="mb-1 block text-sm font-medium">Replaces (optional)</label>
              <select
                value={replaceTarget}
                onChange={(e) => setReplaceTarget(e.target.value)}
                className="w-full rounded-md border border-zinc-300 px-2 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="">New document</option>
                {readyDocuments.map((d) => (
                  <option key={d.id} value={d.id}>
                    New version of &ldquo;{d.title}&rdquo; (v{d.version})
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="submit"
            disabled={uploading}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {uploading ? "Uploading…" : "Upload"}
          </button>
        </div>
        {replaceTarget && (
          <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
            The old version will be permanently deleted once the new one is stored.
          </p>
        )}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </form>

      {loading ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : documents.length === 0 ? (
        <p className="text-sm text-zinc-500">No documents yet. Upload a PDF to get started.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {documents.map((doc) => (
            <li
              key={doc.id}
              className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{doc.title}</span>
                    <span className="text-xs text-zinc-400">v{doc.version}</span>
                    <StatusBadge status={doc.status} />
                  </div>
                  {doc.status === "ready" && doc.summary && (
                    <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{doc.summary}</p>
                  )}
                  {doc.status === "failed" && doc.errorMessage && (
                    <p className="mt-1 text-sm text-red-600">{doc.errorMessage}</p>
                  )}
                  <p className="mt-1 text-xs text-zinc-400">
                    {doc.pageCount > 0
                      ? `${doc.pageCount} page${doc.pageCount === 1 ? "" : "s"} · `
                      : ""}
                    uploaded {new Date(doc.createdAt).toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={() => handleDelete(doc.id)}
                  className="shrink-0 rounded-md px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AuthenticatedShell>
      <DashboardContent />
    </AuthenticatedShell>
  );
}
