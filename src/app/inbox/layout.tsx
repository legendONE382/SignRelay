import type { ReactNode } from "react";

/** Outer shell only — the authenticated desk lives in the `(desk)` route group. */
export default function InboxRootLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
