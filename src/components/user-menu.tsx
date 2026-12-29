"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bell, Check, LogOut, Settings, UserRound } from "lucide-react";

type Notice = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  conversationId: string | null;
  read: boolean;
  createdAt: string;
};

function relative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** In-app notification bell with polling — SignRelay has no email provider. */
export function NotificationBell({ base }: { base: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notice[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  async function load() {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { notifications: Notice[]; unread: number };
      setItems(data.notifications);
      setUnread(data.unread);
    } catch {
      /* offline — keep the last known state */
    }
  }

  useEffect(() => {
    // Defer the first fetch so the effect body itself never sets state.
    const kick = window.setTimeout(() => void load(), 0);
    const id = window.setInterval(() => void load(), 20_000);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markAll() {
    setLoading(true);
    try {
      await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      await load();
    } finally {
      setLoading(false);
    }
  }

  async function openItem(item: Notice) {
    if (!item.read) {
      await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
    }
    setOpen(false);
    if (item.conversationId) router.push(`${base}/${item.conversationId}`);
    else void load();
  }

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        className="btn btn-ghost btn-sm relative"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={17} aria-hidden="true" />
        <span className="sr-only">Notifications</span>
        {unread > 0 ? (
          <span
            className="absolute -right-1 -top-1 grid min-h-[18px] min-w-[18px] place-items-center rounded-full bg-signal px-1 text-[10.5px] font-semibold leading-none text-white"
            aria-label={`${unread} unread notifications`}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-card border border-line bg-white shadow-[0_18px_44px_-24px_rgba(10,22,40,0.5)]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line bg-paper-2 px-4 py-3">
            <span className="eyebrow text-muted">Notifications</span>
            <button
              type="button"
              className="text-[12.5px] font-medium text-signal link-underline disabled:opacity-60"
              onClick={markAll}
              disabled={loading || unread === 0}
            >
              Mark all read
            </button>
          </div>

          {items.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <Check size={20} className="mx-auto text-muted" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium text-ink">You are all caught up</p>
              <p className="mt-1 text-[13px] text-muted">
                New replies, translations and status changes appear here.
              </p>
            </div>
          ) : (
            <ul className="max-h-[22rem] divide-y divide-line overflow-y-auto">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => void openItem(item)}
                    className={`block w-full px-4 py-3 text-left transition-colors hover:bg-paper-2 ${
                      item.read ? "" : "bg-signal-soft"
                    }`}
                  >
                    <span className="flex items-start gap-2.5">
                      {!item.read ? (
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-signal"
                          aria-label="Unread"
                        />
                      ) : (
                        <span className="mt-1.5 h-2 w-2 shrink-0" aria-hidden="true" />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-medium text-ink">
                          {item.title}
                        </span>
                        {item.body ? (
                          <span className="mt-0.5 block line-clamp-2 text-[13px] leading-snug text-muted">
                            {item.body}
                          </span>
                        ) : null}
                        <span className="mono mt-1 block text-[11px] text-muted">
                          {relative(item.createdAt)}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function UserMenu({
  name,
  email,
  role,
  settingsHref,
}: {
  name: string;
  email: string;
  role: string;
  settingsHref: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/");
    router.refresh();
  }

  const initials = name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="flex items-center gap-2.5 rounded-full border border-line-strong bg-white py-1 pl-1 pr-3 transition-colors hover:border-navy"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="grid h-8 w-8 place-items-center rounded-full bg-navy text-[12px] font-semibold text-white">
          {initials}
        </span>
        <span className="hidden text-left sm:block">
          <span className="block max-w-[9rem] truncate text-[13.5px] font-semibold leading-tight text-ink">
            {name}
          </span>
          <span className="block text-[11.5px] capitalize leading-tight text-muted">{role}</span>
        </span>
        <span className="sr-only">Account menu</span>
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-60 overflow-hidden rounded-card border border-line bg-white shadow-[0_18px_44px_-24px_rgba(10,22,40,0.5)]"
        >
          <div className="border-b border-line px-4 py-3">
            <p className="truncate text-[14px] font-semibold text-ink">{name}</p>
            <p className="truncate text-[12.5px] text-muted">{email}</p>
          </div>
          <div className="p-1.5">
            <Link
              href={settingsHref}
              role="menuitem"
              className="flex items-center gap-2.5 rounded-[8px] px-3 py-2.5 text-sm text-ink hover:bg-paper-2"
              onClick={() => setOpen(false)}
            >
              <Settings size={16} aria-hidden="true" /> Settings &amp; privacy
            </Link>
            <Link
              href="/login"
              role="menuitem"
              className="flex items-center gap-2.5 rounded-[8px] px-3 py-2.5 text-sm text-ink hover:bg-paper-2"
              onClick={() => setOpen(false)}
            >
              <UserRound size={16} aria-hidden="true" /> Switch account
            </Link>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2.5 text-left text-sm text-red hover:bg-red-soft"
              onClick={() => void signOut()}
            >
              <LogOut size={16} aria-hidden="true" /> Sign out
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
