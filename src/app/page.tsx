import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  BadgeCheck,
  Camera,
  Check,
  Eye,
  FileText,
  Keyboard,
  Lock,
  MessageSquare,
  Send,
  ShieldCheck,
  Type,
} from "lucide-react";
import { Logo, ModeFlag, Wordmark } from "@/components/brand";
import { ApprovalPreview } from "@/components/approval-preview";
import { getModeInfo } from "@/lib/translate";

const STEPS = [
  {
    title: "Record your message in ASL",
    body: "Open the camera, sign your message in American Sign Language, and check the preview. No microphone is ever required.",
    icon: Camera,
  },
  {
    title: "Review the English translation",
    body: "IRIS 5 returns a draft. You edit it until it says exactly what you meant — nothing is sent automatically.",
    icon: FileText,
  },
  {
    title: "Choose Email or WhatsApp",
    body: "Pick the channel the business already uses. SignRelay prepares a professional message from your approved text.",
    icon: MessageSquare,
  },
  {
    title: "Send it yourself",
    body: "Your own Email or WhatsApp opens with the message prefilled. You press Send. SignRelay never sends anything for you.",
    icon: Send,
  },
];

const CONTROL = [
  "The AI produces a draft. You decide what is actually sent.",
  "Edit the text, re-record, or discard the video and type instead.",
  "Every sent message carries a Translation Receipt recording the draft, your approved text, and the model used.",
  "Nothing reaches a support agent while a message is still in review.",
];

const PRIVACY = [
  {
    title: "Processing consent",
    icon: Eye,
    body: "Before a recording leaves your device you are told that Sign-Speak's AI service will process it to produce an English draft. This is a separate, required choice.",
    tag: "Required",
  },
  {
    title: "Sharing the original video",
    icon: Lock,
    body: "The agent sees your approved English text by default. Sending them the original recording is a second, optional choice you can change at any time.",
    tag: "Optional",
  },
];

const ACCESS = [
  "Semantic HTML, labelled form controls, and a skip link on every page.",
  "Keyboard-operable recording, review, and inbox flows with visible focus rings.",
  "Status changes announced to screen readers — progress is never colour-only.",
  "Large touch targets, because most customers will record on a phone.",
  "Text alternative for every recording step, and no audio requirement anywhere.",
  "Reduced-motion support throughout.",
];

export default function LandingPage() {
  const mode = getModeInfo();

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-line bg-paper">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-2 px-4 py-3.5 sm:gap-4 sm:px-8 lg:px-10">
          <Link href="/" className="link-plain shrink-0" aria-label="SignRelay home">
            <Wordmark size={28} />
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
            <a href="#how-it-works" className="link-plain text-sm font-medium hover:text-signal">
              How it works
            </a>
            <a href="#control" className="link-plain text-sm font-medium hover:text-signal">
              Your control
            </a>
            <a href="#privacy" className="link-plain text-sm font-medium hover:text-signal">
              Privacy
            </a>
            <a href="#accessibility" className="link-plain text-sm font-medium hover:text-signal">
              Accessibility
            </a>
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            <Link href="/login" className="btn btn-secondary btn-sm">
              Sign in
            </Link>
            <Link href="/customer/new" className="btn btn-primary btn-sm">
              <span className="sm:hidden">Start</span>
              <span className="hidden sm:inline">Start a request</span>
            </Link>
          </div>
        </div>
      </header>

      <main id="main">
        {/* ---------------------------------------------------------- hero */}
        <section className="border-b border-line">
          <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-5 py-12 sm:px-8 lg:grid-cols-[1.06fr_0.94fr] lg:gap-14 lg:px-10 lg:py-20">
            <div>
              <p className="eyebrow text-signal">American Sign Language → Email or WhatsApp</p>
              <h1 className="display mt-5 text-[clamp(2.6rem,7vw,4.75rem)] text-ink">
                Sign in your language. Send with confidence.
              </h1>
              <p className="mt-6 max-w-[54ch] text-[clamp(1.05rem,1.6vw,1.2rem)] leading-relaxed text-muted">
                Record a message in American Sign Language. Review and approve the English
                translation. Then open your own Email or WhatsApp with the message prefilled
                and press Send yourself.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/customer/new" className="btn btn-primary btn-lg">
                  Start a support request <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <Link href="/login?next=/inbox" className="btn btn-secondary btn-lg">
                  Open support inbox
                </Link>
              </div>
              <dl className="mt-10 grid max-w-lg grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-7 sm:grid-cols-3">
                <div>
                  <dt className="eyebrow text-muted">Recognition</dt>
                  <dd className="mt-1.5 text-sm font-semibold text-ink">
                    Sign-Speak IRIS&nbsp;5
                    <span className="mono ml-1.5 text-[11px] font-normal text-muted">
                      iris.5.glance
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="eyebrow text-muted">Language</dt>
                  <dd className="mt-1.5 text-sm font-semibold text-ink">ASL only</dd>
                </div>
                <div>
                  <dt className="eyebrow text-muted">Send rule</dt>
                  <dd className="mt-1.5 text-sm font-semibold text-ink">Customer approves</dd>
                </div>
              </dl>
            </div>

            <div className="relative">
              <div className="grain relative overflow-hidden rounded-card border border-navy bg-gradient-to-br from-navy via-[#1a2d4a] to-[#0a1628] p-3 sm:p-5">
                <div className="absolute inset-0 opacity-30" aria-hidden="true">
                  <div className="absolute -top-10 -right-10 h-40 w-40 rounded-full bg-signal/40 blur-3xl" />
                  <div className="absolute -bottom-10 -left-10 h-40 w-40 rounded-full bg-teal/30 blur-3xl" />
                </div>
                <figure className="relative">
                  <div className="overflow-hidden rounded-[12px] border border-white/15 bg-white shadow-[0_18px_60px_-20px_rgba(0,0,0,0.7)]">
                    <Image
                      src="/signrelay-review.png"
                      alt="The SignRelay review screen: a customer's ASL recording beside the English draft, with Approve and send, Re-record and Discard controls."
                      width={992}
                      height={477}
                      priority
                      sizes="(min-width: 1024px) 560px, (min-width: 640px) 88vw, 92vw"
                      className="h-auto w-full"
                    />
                  </div>
                  <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1">
                    <span className="inline-flex items-center gap-2 rounded-[10px] border border-white/15 bg-white/10 px-3 py-1.5 backdrop-blur-sm">
                      <span className="eyebrow text-white/60">Signed video</span>
                      <span className="mono text-[11px] text-white/60">00:14</span>
                    </span>
                    <span className="text-[13px] text-white/85">
                      → English draft awaiting your approval
                    </span>
                  </figcaption>
                </figure>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <ModeFlag mode={mode.mode} label={mode.label} reason={mode.reason} />
                <span className="text-[13px] text-muted">Recordings are never auto-sent.</span>
              </div>
            </div>
          </div>
        </section>

        {/* -------------------------------------------------- how it works */}
        <section id="how-it-works" className="scroll-mt-24 border-b border-line">
          <div className="mx-auto max-w-[1200px] px-5 py-14 sm:px-8 lg:px-10 lg:py-20">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow text-signal">How it works</p>
                <h2 className="display mt-3 text-[clamp(2rem,4vw,3rem)] text-ink">
                  Four steps, one thread.
                </h2>
              </div>
              <p className="max-w-[42ch] text-[15px] leading-relaxed text-muted">
                The whole journey — from signing to a resolved request — happens in SignRelay. No
                phone call, no relay operator, no third party reading your message for you.
              </p>
            </div>

            <ol className="relative mt-12 grid gap-10 md:grid-cols-4 md:gap-8">
              <div
                className="absolute left-0 right-0 top-[19px] hidden h-px bg-line-strong md:block"
                aria-hidden="true"
              />
              {STEPS.map((step, index) => {
                const Icon = step.icon;
                return (
                  <li key={step.title} className="relative">
                    <div className="relative z-10 flex h-10 w-10 items-center justify-center rounded-full border border-navy bg-paper text-navy">
                      <span className="mono text-[13px] font-semibold">{index + 1}</span>
                    </div>
                    <div className="mt-5 flex items-start gap-2.5">
                      <Icon size={17} className="mt-0.5 shrink-0 text-signal" aria-hidden="true" />
                      <h3 className="text-[17px] font-semibold leading-snug text-ink">
                        {step.title}
                      </h3>
                    </div>
                    <p className="mt-2.5 text-[14.5px] leading-relaxed text-muted">{step.body}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* ------------------------------------------------- review preview */}
        <section className="border-b border-line bg-paper-2">
          <div className="mx-auto max-w-[1200px] px-5 py-14 sm:px-8 lg:px-10 lg:py-20">
            <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
              <div>
                <p className="eyebrow text-signal">The review step</p>
                <h2 className="display mt-3 text-[clamp(1.9rem,3.6vw,2.75rem)] text-ink">
                  A draft is never a decision.
                </h2>
                <p className="mt-5 text-[15.5px] leading-relaxed text-muted">
                  SignRelay stops where most translation demos stop, then keeps going. The AI hands
                  you a draft; you correct it; only your approved wording is delivered to the
                  business. Try the step below — it is the same interaction customers use.
                </p>
                <p className="mt-4 text-[15.5px] leading-relaxed text-muted">
                  This preview uses a sample transcript because no live API key is configured for
                  this deployment.
                </p>
              </div>
              <ApprovalPreview />
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- control */}
        <section id="control" className="scroll-mt-24 border-b border-line">
          <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-5 py-14 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:px-10 lg:py-20">
            <div className="order-2 lg:order-1">
              <div className="grain relative overflow-hidden rounded-card border border-navy bg-gradient-to-br from-[#0a1628] via-[#132240] to-navy p-10 sm:p-12">
                <div className="absolute inset-0 opacity-40" aria-hidden="true">
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-48 w-48 rounded-full bg-signal/30 blur-3xl" />
                </div>
                <div className="relative flex flex-col items-center justify-center py-8">
                  <div className="flex items-center gap-4">
                    <div className="grid h-16 w-16 place-items-center rounded-full border-2 border-signal/40 bg-signal/10">
                      <ShieldCheck size={28} className="text-signal" aria-hidden="true" />
                    </div>
                    <div className="grid h-16 w-16 place-items-center rounded-full border-2 border-white/20 bg-white/5">
                      <FileText size={28} className="text-white/80" aria-hidden="true" />
                    </div>
                    <div className="grid h-16 w-16 place-items-center rounded-full border-2 border-teal/40 bg-teal/10">
                      <Send size={28} className="text-teal" aria-hidden="true" />
                    </div>
                  </div>
                  <p className="mt-6 text-center text-[14px] leading-relaxed text-white/70">
                    ASL → English draft → your approved message → sent by you
                  </p>
                </div>
              </div>
            </div>
            <div className="order-1 lg:order-2">
              <p className="eyebrow text-signal">Customer control and approval</p>
              <h2 className="display mt-3 text-[clamp(1.9rem,3.6vw,2.75rem)] text-ink">
                You are the author of your own message.
              </h2>
              <ul className="mt-7 space-y-4">
                {CONTROL.map((item) => (
                  <li key={item} className="flex gap-3 text-[15.5px] leading-relaxed text-ink">
                    <Check
                      size={18}
                      className="mt-1 shrink-0 text-green"
                      aria-hidden="true"
                      strokeWidth={2.5}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-8 rounded-card border border-line bg-white p-5">
                <div className="flex items-center gap-2 text-signal">
                  <BadgeCheck size={17} aria-hidden="true" />
                  <span className="eyebrow">Translation Receipt</span>
                </div>
                <p className="mt-2.5 text-[14.5px] leading-relaxed text-muted">
                  Every approved message carries a receipt: the original AI draft, your final text,
                  the model used, the approval time, and whether you chose to share your video. It
                  documents the approval — it is not a certified or cryptographically verified
                  translation.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- privacy */}
        <section id="privacy" className="scroll-mt-24 border-b border-line bg-paper-2">
          <div className="mx-auto max-w-[1200px] px-5 py-14 sm:px-8 lg:px-10 lg:py-20">
            <p className="eyebrow text-signal">Privacy and video sharing</p>
            <h2 className="display mt-3 max-w-[20ch] text-[clamp(1.9rem,3.6vw,2.75rem)] text-ink">
              Two separate choices, never one vague checkbox.
            </h2>

            <div className="mt-9 grid gap-6 md:grid-cols-2">
              {PRIVACY.map((item) => {
                const Icon = item.icon;
                return (
                  <article key={item.title} className="card p-6">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="grid h-9 w-9 place-items-center rounded-[9px] bg-signal-soft text-signal-dark">
                          <Icon size={17} aria-hidden="true" />
                        </span>
                        <h3 className="text-[17px] font-semibold text-ink">{item.title}</h3>
                      </div>
                      <span
                        className={`pill ${item.tag === "Required" ? "pill-signal" : "pill-muted"}`}
                      >
                        {item.tag}
                      </span>
                    </div>
                    <p className="mt-4 text-[15px] leading-relaxed text-muted">{item.body}</p>
                  </article>
                );
              })}
            </div>

            <div className="mt-6 rounded-card border border-line bg-white p-6">
              <div className="flex items-start gap-3">
                <ShieldCheck size={19} className="mt-0.5 shrink-0 text-teal" aria-hidden="true" />
                <div className="text-[14.5px] leading-relaxed text-muted">
                  <p className="font-semibold text-ink">How recordings are stored</p>
                  <p className="mt-1.5">
                    Original videos are kept in private storage and are only served after the
                    viewer&apos;s identity and your sharing choice are re-checked on every request. No
                    permanent file path is ever sent to a browser. Deleting a recording from
                    SignRelay removes SignRelay&apos;s copy — it does not delete copies or processing
                    records retained by Sign-Speak, and we do not claim otherwise.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------- accessibility */}
        <section id="accessibility" className="scroll-mt-24 border-b border-line">
          <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-14 sm:px-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16 lg:px-10 lg:py-20">
            <div>
              <p className="eyebrow text-signal">Accessible customer support</p>
              <h2 className="display mt-3 text-[clamp(1.9rem,3.6vw,2.75rem)] text-ink">
                Accessibility is the product, not a page about it.
              </h2>
              <p className="mt-5 text-[15.5px] leading-relaxed text-muted">
                SignRelay is built against WCAG 2.2 AA where practical. These are the concrete
                decisions in the interface — not a claim of certification.
              </p>
              <div className="mt-7 flex flex-wrap gap-2.5">
                <span className="pill pill-muted">
                  <Keyboard size={12} aria-hidden="true" /> Full keyboard access
                </span>
                <span className="pill pill-muted">
                  <Type size={12} aria-hidden="true" /> Text alternative to camera
                </span>
                <span className="pill pill-muted">
                  <Eye size={12} aria-hidden="true" /> No audio required
                </span>
              </div>
            </div>
            <ul className="grid gap-3.5 sm:grid-cols-2">
              {ACCESS.map((item) => (
                <li
                  key={item}
                  className="card-flat flex h-full gap-3 p-4 text-[14.5px] leading-relaxed text-ink"
                >
                  <Check
                    size={16}
                    className="mt-1 shrink-0 text-signal"
                    aria-hidden="true"
                    strokeWidth={2.5}
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* --------------------------------------------------------- cta */}
        <section className="bg-navy text-white">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-8 px-5 py-14 sm:px-8 lg:px-10 lg:py-16">
            <div>
              <h2 className="display text-[clamp(1.9rem,3.6vw,2.6rem)] text-white">
                Start a support request in ASL.
              </h2>
              <p className="mt-3 max-w-[48ch] text-[15.5px] leading-relaxed text-white/75">
                Recording takes about a minute. You will see the English draft before anything is
                sent, and you can change your mind at any point.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/customer/new" className="btn btn-lg btn-primary">
                Start a support request <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <Link
                href="/login?next=/inbox"
                className="btn btn-lg"
                style={{ background: "#fff", color: "#0a1628" }}
              >
                Open support inbox
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-paper">
        <div className="mx-auto grid max-w-[1200px] gap-8 px-5 py-12 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr] lg:px-10">
          <div>
            <Wordmark size={28} />
            <p className="mt-4 max-w-[42ch] text-sm leading-relaxed text-muted">
              Customer support that starts in ASL. SignRelay translates signed video into an English
              draft that the customer reviews and approves before it reaches a business.
            </p>
            <div className="mt-4">
              <ModeFlag mode={mode.mode} label={mode.label} reason={mode.reason} />
            </div>
          </div>
          <nav aria-label="Customer">
            <p className="eyebrow text-muted">Customers</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link href="/register" className="link-underline hover:text-signal">
                  Create a customer account
                </Link>
              </li>
              <li>
                <Link href="/login" className="link-underline hover:text-signal">
                  Sign in
                </Link>
              </li>
              <li>
                <Link href="/customer/new" className="link-underline hover:text-signal">
                  Start a support request
                </Link>
              </li>
            </ul>
          </nav>
          <nav aria-label="Businesses">
            <p className="eyebrow text-muted">Businesses</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link href="/login?next=/inbox" className="link-underline hover:text-signal">
                  Support inbox
                </Link>
              </li>
              <li>
                <Link href="/register" className="link-underline hover:text-signal">
                  Customer sign up
                </Link>
              </li>
            </ul>
          </nav>
        </div>
        <div className="border-t border-line">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-5 py-5 text-[12.5px] text-muted sm:px-8 lg:px-10">
            <p>
              IRIS 5 recognition supports American Sign Language only. SignRelay does not claim
              support for other sign languages.
            </p>
            <p className="mono">Prototype · IRIS 5 Sign-Speak Hackathon</p>
          </div>
        </div>
      </footer>
    </>
  );
}
