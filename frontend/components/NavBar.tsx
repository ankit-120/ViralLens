"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api, type User } from "@/lib/api";

export default function NavBar({ user }: { user: User }) {
  const pathname = usePathname();
  const router = useRouter();

  const linkClass = (href: string) =>
    `px-3 py-1.5 rounded-md text-sm font-medium ${
      pathname === href
        ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
    }`;

  async function handleLogout() {
    await api.logout();
    router.replace("/login");
  }

  return (
    <nav className="flex items-center justify-between border-b border-zinc-200 px-6 py-3 dark:border-zinc-800">
      <div className="flex items-center gap-6">
        <span className="font-semibold tracking-tight">ViralLens</span>
        <div className="flex gap-1">
          <Link href="/dashboard" className={linkClass("/dashboard")}>
            Documents
          </Link>
          <Link href="/chat" className={linkClass("/chat")}>
            Chat
          </Link>
        </div>
      </div>
      <div className="flex items-center gap-3 text-sm text-zinc-500">
        <span>{user.email}</span>
        <button
          onClick={handleLogout}
          className="rounded-md px-3 py-1.5 font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Log out
        </button>
      </div>
    </nav>
  );
}
