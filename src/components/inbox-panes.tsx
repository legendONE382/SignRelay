"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Three-pane desk. On desktop the list and the thread sit side by side; on
 * narrow screens the list and the thread swap so neither is squeezed.
 */
export function InboxPanes({ list, children }: { list: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const hasSelection = /^\/inbox\/[^/]+$/.test(pathname);

  return (
    <div className="flex min-h-0 flex-1">
      <section
        aria-label="Conversation list"
        className={`${hasSelection ? "hidden" : "flex"} w-full min-w-0 flex-col border-r border-line bg-white lg:flex lg:w-[340px] lg:shrink-0`}
      >
        {list}
      </section>
      <main
        id="main"
        aria-label="Selected conversation"
        className={`${hasSelection ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 flex-col lg:flex`}
      >
        {children}
      </main>
    </div>
  );
}
