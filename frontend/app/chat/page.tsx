"use client";

import { useEffect, useRef, useState } from "react";
import AuthenticatedShell from "@/components/AuthenticatedShell";
import { api, ApiError, type ChatMessage } from "@/lib/api";

function Citations({ citations }: { citations: ChatMessage["citations"] }) {
  const [open, setOpen] = useState(false);
  if (!citations || citations.length === 0) return null;

  return (
    <div className="mt-2">
      <button
        onClick={() => setOpen((v) => !v)}
        className="text-xs font-medium text-zinc-500 underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-300"
      >
        {open ? "Hide sources" : `Show sources (${citations.length})`}
      </button>
      {open && (
        <ul className="mt-2 flex flex-col gap-2">
          {citations.map((c) => (
            <li
              key={c.index}
              className="rounded-md border border-zinc-200 bg-zinc-50 p-2 text-xs dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="mb-1 font-medium text-zinc-700 dark:text-zinc-300">
                [{c.index}] {c.documentTitle} · page {c.page}
              </div>
              <p className="text-zinc-500 dark:text-zinc-400">{c.snippet}…</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ChatContent() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .listMessages()
      .then(setMessages)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setError(null);
    setInput("");
    setSending(true);

    const optimisticUser: ChatMessage = {
      id: `pending-${Date.now()}`,
      role: "user",
      content: text,
      citations: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const reply = await api.sendMessage(text);
      setMessages((prev) => [...prev, reply]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to send message");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-8">
      <h1 className="mb-1 text-xl font-semibold tracking-tight">Chat with your documents</h1>
      <p className="mb-6 text-sm text-zinc-500">
        Answers only use what&rsquo;s in your uploaded, ready documents — with sources.
      </p>

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <p className="text-sm text-zinc-500">Loading…</p>
        ) : messages.length === 0 ? (
          <p className="text-sm text-zinc-500">
            No messages yet. Ask something about one of your documents.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
                  m.role === "user"
                    ? "self-end bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "self-start bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                }`}
              >
                <p className="whitespace-pre-wrap">{m.content}</p>
                {m.role === "assistant" && <Citations citations={m.citations} />}
              </div>
            ))}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}

      <form onSubmit={handleSend} className="mt-4 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a question about your documents…"
          className="flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {sending ? "Thinking…" : "Send"}
        </button>
      </form>
    </div>
  );
}

export default function ChatPage() {
  return (
    <AuthenticatedShell>
      <ChatContent />
    </AuthenticatedShell>
  );
}
