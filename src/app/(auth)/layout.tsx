import Link from "next/link";
import type { ReactNode } from "react";
import { ModeFlag, Wordmark } from "@/components/brand";
import { getModeInfo } from "@/lib/translate";

export const metadata = { title: "Sign in" };

export default function AuthLayout({ children }: { children: ReactNode }) {
  const mode = getModeInfo();
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="hidden flex-col justify-between bg-navy px-12 py-14 lg:flex">
        <Link href="/" className="link-plain">
          <Wordmark size={30} dark />
        </Link>
        <div>
          <p className="eyebrow text-white/50">Customer support that starts in ASL</p>
          <h1 className="display mt-4 max-w-[16ch] text-[clamp(2.25rem,4vw,3.5rem)] text-white">
            Sign in and pick up where you left off.
          </h1>
          <p className="mt-5 max-w-[46ch] text-[15.5px] leading-relaxed text-white/70">
            Customers record and approve their own messages. Support agents reply in English from
            the same thread — no phone call in between.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ModeFlag mode={mode.mode} label={mode.label} reason={mode.reason} compact />
          <span className="mono text-[11.5px] text-white/45">Sign-Speak IRIS 5 · ASL</span>
        </div>
      </div>

      <div className="flex items-center justify-center bg-paper px-5 py-12 sm:px-10">
        <main id="main" className="w-full max-w-md">
          <Link
            href="/"
            className="link-plain text-[17px] font-semibold tracking-[-0.02em] text-ink lg:hidden"
          >
            <Wordmark size={26} />
          </Link>
          {children}
        </main>
      </div>
    </div>
  );
}
