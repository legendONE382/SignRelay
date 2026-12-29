import { ShieldCheck } from "lucide-react";

export function DeskPlaceholder() {
  return (
    <div className="grid flex-1 place-items-center px-6 py-14 text-center">
      <div>
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-paper-2 text-navy">
          <ShieldCheck size={26} aria-hidden="true" />
        </span>
        <h1 className="display mt-4 text-[clamp(1.6rem,3vw,2.2rem)] text-ink">
          Select a conversation
        </h1>
        <p className="mx-auto mt-2.5 max-w-[44ch] text-[15px] leading-relaxed text-muted">
          Each thread contains only the English messages the customer approved. Original recordings
          stay private unless the customer chooses to share them.
        </p>
      </div>
    </div>
  );
}
