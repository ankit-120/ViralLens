const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });

  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {
      // response had no JSON body
    }
    throw new ApiError(message, res.status);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export interface User {
  id: string;
  email: string;
}

export interface Document {
  id: string;
  title: string;
  filename: string;
  pageCount: number;
  summary: string | null;
  status: "processing" | "ready" | "failed";
  errorMessage: string | null;
  version: number;
  createdAt: string;
}

export interface Citation {
  index: number;
  documentId: string;
  documentTitle: string;
  page: number;
  snippet: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[] | null;
  createdAt: string;
}

export const api = {
  signup: (email: string, password: string) =>
    request<User>("/auth/signup", { method: "POST", body: JSON.stringify({ email, password }) }),
  login: (email: string, password: string) =>
    request<User>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  me: () => request<User>("/auth/me"),

  listDocuments: () => request<Document[]>("/documents"),
  uploadDocument: async (file: File, replacesDocumentId?: string) => {
    const formData = new FormData();
    formData.append("file", file);
    if (replacesDocumentId) formData.append("replacesDocumentId", replacesDocumentId);
    const res = await fetch(`${API_URL}/documents`, {
      method: "POST",
      credentials: "include",
      body: formData,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new ApiError(body?.error ?? res.statusText, res.status);
    }
    return res.json() as Promise<{ id: string; status: string }>;
  },
  deleteDocument: (id: string) => request<void>(`/documents/${id}`, { method: "DELETE" }),

  listMessages: () => request<ChatMessage[]>("/chat"),
  sendMessage: (message: string) =>
    request<ChatMessage>("/chat", { method: "POST", body: JSON.stringify({ message }) }),
};
