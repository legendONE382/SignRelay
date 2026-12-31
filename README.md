# SignRelay

**Customer support that starts in ASL.**

SignRelay is an accessible customer-support platform for Deaf customers who communicate in
American Sign Language. A customer records a signed video, **Sign-Speak IRIS 5** turns it
into an English draft, the customer reviews and corrects that draft, and only the
customer-approved text reaches the business's support inbox. The agent replies in English;
the customer can answer with another signed video or with the text alternative.

> **The central rule:** an AI translation is a draft, not a decision. SignRelay never sends
> an AI-generated message automatically. The customer must approve the final English text.

SignRelay supports **American Sign Language only**, through IRIS 5. It makes no claim of
support for other sign languages and publishes no accuracy percentages.

![SignRelay review screen: the ASL recording sits beside the English draft, with Approve and send, Re-record and Discard controls](public/signrelay-review.png)

*The review step: the original ASL recording stays beside the English draft, and nothing is
sent until the customer presses **Approve and send**.*

---

## What works today

A complete customer → agent → customer journey, verified by `scripts/e2e.mjs`:

1. Customer registers and signs in (or restores a session with a link).
2. Records an ASL video in the browser (camera + `MediaRecorder`, no microphone
   required), uploads a file, or types a message instead.
3. Two **separate** consent choices are enforced server-side:
   - required: process the video through Sign-Speak's AI service;
   - optional: share the original recording with the support agent (default **off**).
4. The recording is stored privately and submitted to IRIS 5.
5. The customer reviews the English draft, edits it, and presses **Approve**.
   The approval is written to its own table and produces a **Translation Receipt**.
6. The customer chooses **Email** or **WhatsApp**, enters the business's contact
   details, previews and edits the generated professional message, then opens
   their own application with it prefilled and presses **Send** there.
7. Optionally, the customer can also deliver the approved message to an
   integrated **SignRelay inbox** (for businesses that use SignRelay).
8. The customer can return and mark the message as sent.

### Roles

| Role | How it is obtained | Can do |
| --- | --- | --- |
| `customer` | Self-registration at `/register` | Own conversations only |
| `agent` | Administrator invitation at `/invite/{token}` | Their workspace's conversations |
| `admin` | Seeding, or invited by a workspace owner | Everything an agent can do, plus staff invitations |

A client can never choose its own role: `POST /api/auth/register` ignores any `role` field,
and staff accounts only exist through `POST /api/auth/invite`.

### Demo mode vs live mode

| | Demo (`SIGNRELAY_DEMO_MODE=true`) | Live (`SIGNRELAY_DEMO_MODE=false` + key) |
| --- | --- | --- |
| Translation text | Fixed sample transcript, labelled `sample-transcript.demo` | Real IRIS 5 output |
| Provider calls | None | Real `/v1` uploads and jobs |
| Workflow | Identical, including every state machine step | Identical |
| Missing key | n/a | Returns a **setup error** — never fake text |

The active mode is shown in a persistent banner on the customer screens, the agent desk,
the landing page and the review step.

---

## Routes

### Public
| Route | Purpose |
| --- | --- |
| `/` | Landing page: how it works, customer control, privacy, accessibility, interactive review preview |
| `/login` | Sign in (customers and staff, one form, role read server-side) |
| `/register` | Customer registration |
| `/invite/[token]` | Redeem a single-use staff invitation |

### Customer
| Route | Purpose |
| --- | --- |
| `/customer` | Dashboard — welcome, unread replies, recent requests, empty state |
| `/customer/new` | Guided request form with validation |
| `/customer/conversations/[id]` | Timeline, video-sharing consent, recorder, processing, review, approval |
| `/customer/settings` | Profile and privacy settings |

### Support agent
| Route | Purpose |
| --- | --- |
| `/inbox` | Three-pane desk: sidebar with overview stats, searchable/filterable list, placeholder |
| `/inbox/[id]` | Conversation workspace: reply, status, assignment, priority, video access |

### API (server-side only)
`/api/auth/{register,login,logout,me,profile,password,invite,invite/accept}` ·
`/api/conversations` · `/api/conversations/[id]/{messages,video-consent}` ·
`/api/conversations/[id]/video-upload` · `/api/conversations/[id]/video-upload/finalize` ·
`/api/messages/[id]/{approve,discard}` · `/api/translations` · `/api/translations/[id]` ·
`/api/videos/[id]` · `/api/agent/conversations/[id]/{reply,status}` ·
`/api/notifications` · `/api/status` · `/api/health` · `/api/cron/cloudinary-cleanup`

---

## Install on your phone

SignRelay is a **Progressive Web App**. The landing page, customer journey and support
inbox adapt to phone screens, and the app can be installed to the home screen without an
app store.

| Platform | How to install |
| --- | --- |
| Android (Chrome, Edge) | Open the site → browser menu → **Install app** (or **Add to Home screen**) |
| iPhone / iPad (Safari) | Open the site → **Share** → **Add to Home Screen** |
| Desktop (Chrome, Edge) | Install icon in the address bar, or menu → **Install SignRelay** |

Once installed it opens in standalone mode with the SignRelay icon and splash colours.
An offline shell explains when a connection is needed; recording, uploading and translation
always require a live connection. Installation requires HTTPS, which Vercel provides.

The PWA assets are checked in:

- `src/app/manifest.ts` — name, icons, shortcuts, screenshot, standalone display;
- `public/icons/` — 192 px, 512 px and maskable 512 px icons;
- `src/app/apple-icon.png` — iOS home-screen icon;
- `public/sw.js` + `public/offline.html` — offline shell, registered in production only.

---

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure
cp .env.example .env
#    set DATABASE_URL, then decide demo vs live (SIGNRELAY_DEMO_MODE)

# 3. Create the schema
npx drizzle-kit push          # fastest; or: npx drizzle-kit migrate

# 4. Seed the workspace, staff accounts and labelled demo threads
node scripts/seed.mjs         # prints generated staff passwords once

# 5. Run
npm run dev
```

Open `http://localhost:3000`.

### Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | Neon (or local) PostgreSQL connection string |
| `SIGN_SPEAK_API_KEY` | for live | `s8k_sk_…` secret key. Server-side only. |
| `SIGN_SPEAK_API_BASE_URL` | no | Defaults to `https://api.sign-speak.com/v1` |
| `SIGN_SPEAK_MODEL` | no | Defaults to `iris.5.glance` |
| `SIGNRELAY_DEMO_MODE` | no | `true` = labelled samples, `false` = live IRIS 5 |
| `NEXT_PUBLIC_APP_URL` | yes | Used for the CSRF origin check and invite links |
| `DEFAULT_ORG_SLUG` | no | Workspace used for new requests (default `signrelay-demo`) |
| `SESSION_TTL_DAYS` | no | Session lifetime, default 7 |
| `SEED_*` | no | Seeding credentials; unset values are generated and printed once |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | for production | Private video storage. Server-side only; the API secret never reaches the browser. |
| `CRON_SECRET` | no | Enables the abandoned-upload cleanup endpoint |
| `S3_*` | no | Legacy private object storage (see below) |

No API key is referenced by any client bundle — every Sign-Speak call happens in a server
route handler. `.env` is not committed; `.env.example` contains no real credentials.

---

## Database

Schema lives in `src/db/schema.ts`. Two ways to apply it:

```bash
npx drizzle-kit push     # diff and apply directly (development / quick start)
npx drizzle-kit migrate  # apply the generated SQL in drizzle/0000_*.sql (production)
```

Entities: `organizations`, `users`, `sessions`, `organization_memberships`,
`invitations`, `conversations`, `messages`, `translation_jobs`,
`translation_approvals`, `notifications`, `audit_records` — with foreign keys,
unique constraints and indexes on every lookup path (workspace status, customer,
assignee, activity time, notification read state).

**Data isolation.** Every query takes its scope as an explicit argument
(`getConversationForUser`, `getConversationForOrg`, `listInboxConversations(orgId, …)`),
so a route cannot accidentally read another tenant's rows. Staff reach workspace data only
through `requireMembership()`, which checks an *active* membership row on the server.

> PostgreSQL row-level security is not used because there is no Supabase Auth principal
> in this deployment. Enforcement lives in the data-access layer and route handlers,
> every one of which re-checks the caller before reading or writing. If you deploy on
> Supabase with Auth, move these checks into RLS policies keyed on the authenticated user.

---

## Sign-Speak IRIS 5 integration

Implemented against the current `/v1` documentation at
[docs.sign-speak.com](https://docs.sign-speak.com/):

| Step | Endpoint | Notes |
| --- | --- | --- |
| Upload | `POST /v1/files` | multipart, `purpose=input` **before** `file` (the API refuses a file that arrives first) |
| Validate | `GET /v1/files/{id}` | polled until `ready`; `rejected` fails with the provider's reason; `409 file_not_ready` while processing |
| Start | `POST /v1/sign/translations` | `{ model, input: { file_id }, response_format: "srt" }` + `Idempotency-Key` → `202` |
| Result | `GET /v1/sign/translations/{id}` | polled until `completed` / `failed` / `canceled`; `text` and timed `segments` are persisted |

**Job lifecycle** (`translation_jobs.status`): `queued → uploading → uploaded → processing →
completed | failed | canceled`, with a finer `stage` for the UI
(`preparing, uploading, checking_media, submitting, recognising`).

**Error handling** follows the provider's own guidance: branch on `code`; retry `429`,
`500` and `503` with exponential backoff honouring `Retry-After`; never retry other `4xx`
unchanged; keep `request_id` for support tickets; preserve `error_code` / `error_message`
on the job. Duplicate submissions are impossible — the job row is unique per message and a
repeated click returns the existing job.

**Webhooks** are supported by Sign-Speak (`sign.translation.completed`, Standard Webhooks
signatures). SignRelay currently uses persisted polling because the deployment has no
public callback URL; the job table already stores `provider_job_id`, so switching to
webhooks means adding `POST /api/webhooks/sign-speak` and marking jobs terminal there.

The service is abstracted behind `src/lib/translate/` with two implementations,
`iris.ts` and `demo.ts`. **A live request that fails is never replaced by sample text.**

---

## Video storage

Neon stores references and metadata only — never video bytes.

| Backend | When | Upload | Playback |
| --- | --- | --- | --- |
| `cloudinary` (preferred) | `CLOUDINARY_CLOUD_NAME` + `CLOUDINARY_API_KEY` + `CLOUDINARY_API_SECRET` set | Browser uploads **directly** to Cloudinary with a server-signed request (`type: authenticated`, `overwrite: false`, ownership context) | `302` to a signed `private_download_url` (default 300 s) |
| `s3` | No Cloudinary credentials, `S3_ENDPOINT` + `S3_BUCKET` set | Server-side PUT through the multipart route | `302` to a **presigned GET URL** (default 300 s), SigV4 signed in-process |
| `local` (default in development) | Nothing configured | Server-side write to `private/uploads/` | Streamed by `GET /api/videos/[id]` after re-checking identity + consent |

### Cloudinary direct upload

1. `POST /api/conversations/[id]/video-upload` (authenticated, same-origin, rate
   limited, processing consent required) generates the message id and public id,
   then returns the cloud name, API key, timestamp, signature and only the
   allow-listed upload parameters. The API secret never leaves the server.
2. The browser uploads the recording straight to Cloudinary with `XMLHttpRequest`,
   so progress is real and the file never passes through Vercel.
3. `POST /api/conversations/[id]/video-upload/finalize` looks the asset up through
   Cloudinary's authenticated Admin API and verifies the public id, `type:
   authenticated`, `resource_type: video`, supported format, the 200 MB limit and
   the ownership metadata (`user_id`, `conversation_id`, `message_id`,
   `organization_id`) before writing the message to Neon. Nothing the browser
   reports about the asset is trusted.
4. Only `cloudinary:signrelay/<conversation>/<message>.<format>` is stored in
   Neon. IRIS 5 reads the bytes through `readVideo()` and a fresh short-lived
   `private_download_url`.

Failed verification deletes the asset when its metadata proves it belongs to the
request. Discarding a message deletes its Cloudinary asset. Uploads that never
reach finalization are removed by `GET /api/cron/cloudinary-cleanup` (send
`Authorization: Bearer $CRON_SECRET`; assets older than 24 h with no message row).

Access rules enforced on **every** video request:

- the owning customer always;
- a staff member only when the conversation's live video-sharing consent is on **and**
  the message was sent;
- anyone else → `404` (existence not disclosed), staff without consent → `403`.

There is no public bucket path anywhere, and the stored reference is never returned in a
response body.

---

## Universal communication bridge (default flow)

SignRelay's primary product is no longer a business inbox. The default customer
workflow is:

1. Record an ASL video (or type a message).
2. IRIS 5 translates it into English.
3. The customer reviews and edits the translation.
4. The customer approves the message.
5. The customer chooses **Email** or **WhatsApp**.
6. The customer enters the business's email address or WhatsApp number.
7. SignRelay generates a professional message draft from the approved translation.
8. The customer previews recipient, subject and message (and can edit the draft).
9. The customer clicks **Continue to Email** or **Continue to WhatsApp**.
10. The customer's own Email/WhatsApp application opens with recipient and
    message prefilled.
11. The customer presses **Send** in that application.
12. The customer can return to SignRelay and mark the message as sent.

### WhatsApp

Uses the official WhatsApp Click to Chat URL:

```
https://wa.me/INTERNATIONAL_NUMBER?text=ENCODED_MESSAGE
```

Numbers are validated in international format and normalised (spaces, brackets,
hyphens and the leading `+` removed from the final URL number). SignRelay never
claims delivery — opening the URL is recorded as `opened_externally`.

### Email

Uses a properly constructed `mailto:` link with recipient, subject and body,
URL-encoded. A fallback "copy message" option is provided when no email
application is configured. Opening the composer is recorded as `opened_externally`.

### Message generation

`src/lib/delivery.ts` wraps the approved translation in a short polite greeting
and closing. The approved text is preserved verbatim; no new claims or
commitments are introduced. The customer can edit the complete final draft before
handoff. Nothing is ever sent automatically.

### Persistence

`outbound_deliveries` stores: approved translation, final draft, recipient,
channel, creation timestamp, handoff (opened) timestamp, and the customer's
confirmed-sent status. Honest statuses only:

- `draft_prepared` — draft ready, not yet opened.
- `opened_externally` — the customer's Email/WhatsApp application opened.
- `confirmed_sent` — the customer said they pressed Send.
- `delivered_to_inbox` — delivered to an integrated SignRelay inbox.

SignRelay never labels a message delivered or read without provider
confirmation, and never claims external delivery.

### Optional SignRelay inbox

Businesses that use SignRelay can still receive approved messages in their
inbox. This is an explicit, opt-in action (`POST /api/messages/[id]/deliver-inbox`)
rather than the default. Externally sent messages and inbox-delivered messages
are distinguished in the data model (`outbound_deliveries` vs `messages` with
status `sent`).

## Privacy and consent

- Two separate consent controls — processing through Sign-Speak (required, recorded before
  any upload) and sharing the original video with the agent (optional, default false).
- Recordings can be discarded by the customer before approval; discarding deletes
  SignRelay's copy.
- **Honest limitation, stated in the UI:** deleting a recording from SignRelay does not
  delete copies or processing records retained by Sign-Speak, and SignRelay does not
  promise third-party deletion the provider's API and terms do not support.
- Audit records are written for authentication, consent changes, approvals, video access,
  translation outcomes, assignment and status changes.
- Only consented test recordings should be used. Never record minors.

---

## Notifications

In-app only. `GET /api/notifications` + polling every 20 s from the bell in the header,
with unread badges. Events: agent reply, new customer message, translation completed /
failed, conversation resolved / reopened, assignment.

**No email provider is configured**, so nothing is sent by email and the UI says so
explicitly. Wiring one up requires a provider (`EMAIL_PROVIDER`, `EMAIL_FROM`) plus a
delivery job — it is deliberately not faked.

---

## Testing

```bash
npm run lint          # ESLint — 0 errors
npm run typecheck     # tsc --noEmit
npx vitest run        # 99 unit tests
node scripts/e2e.mjs  # end-to-end assertions (server must be running)
npm run build         # production build
```

**Unit tests** (`src/lib/__tests__/`): password policy and bcrypt round-trip, email
validation, sliding-window rate limiting, CSRF origin rejection and error serialisation
(no internal leakage, `Retry-After` preserved), the demo translation state machine
(ordered transitions, dwell, terminal idempotence), mode resolution (demo / live /
misconfigured), storage backend selection and references (Cloudinary preferred, S3 and
local retained), Cloudinary upload-signature generation (allow-listed parameters only,
no secret leakage), Admin API verification (public id, authenticated type, video
resource, format, 200 MB ceiling, ownership metadata, expiry, missing asset, outage),
Cloudinary reads through a short-lived private download URL, asset deletion, and the
complete video-authorization matrix.

**End-to-end** (`scripts/e2e.mjs`) walks register → create → upload → job (including the
duplicate-click check) → review → approve → agent inbox → reply → resolve/reopen →
follow-up message, plus unauthorised access, cross-origin rejection, consent enforcement,
unsupported media, double approval, the direct-upload signature guardrails (anonymous,
non-owner, missing consent, secret-free response) and the full video-sharing matrix
(owner 200 / anonymous 404 / agent 403 → 200 → 403). The upload leg uses the local
storage backend; run it against a development server without `CLOUDINARY_*` set.

### Manual checks worth doing

1. Camera permission denied → the recorder offers file upload and typing instead.
2. Reload mid-translation → the stage list resumes from persisted job state.
3. Turn video sharing off while an agent is watching → their next request returns 403.
4. Keyboard-only walkthrough; `prefers-reduced-motion` disables the relay animation.
5. Install the PWA on Android and iOS, launch it from the home screen, then go offline and
   confirm the offline shell appears.
6. Resize to 320 px wide: the header actions, hero screenshot and step grid stay inside the
   viewport without horizontal scrolling.

---

## Known limitations

- SignRelay cannot confirm that an externally sent message was actually
  delivered or read. Only the customer's own confirmation (`confirmed_sent`) is
  recorded.
- Email/WhatsApp delivery depends on the customer's device having a configured
  mail client or WhatsApp. A "copy message" fallback is provided for email.
- The rate limiter is in-process. Correct for one instance; move it behind Redis or
  Postgres before scaling horizontally.
- No email delivery — in-app notifications only.
- Webhooks from Sign-Speak are not yet wired (polling is used instead).
- Original videos default to local disk in development; production needs the
  `CLOUDINARY_*` variables (or legacy `S3_*`).
- Password reset is not implemented. An administrator can rotate a staff password by
  re-running the seed with `SEED_*_PASSWORD` set.
- ASL only, by design.

---

## Deploying to Vercel

1. Push the repository to GitHub (`.gitignore` excludes `.env`, `private/`, `.next/`).
2. Import the project in Vercel. Framework preset: **Next.js** (auto-detected).
3. Set the environment variables in the Vercel project settings (see table below).
   At minimum: `DATABASE_URL`, `NEXT_PUBLIC_APP_URL`, `SIGN_SPEAK_API_KEY`
   (or `SIGNRELAY_DEMO_MODE=true`), and the `CLOUDINARY_*` variables — **Vercel's
   filesystem is read-only and ephemeral, so local video storage cannot be used
   in production.** Recordings are uploaded directly from the browser to
   Cloudinary, so large files never hit Vercel's request-size limit. `S3_*`
   remains supported for existing deployments.
4. Run the database migration once: `npx drizzle-kit push` (or `migrate`) against
   the Neon database, then `node scripts/seed.mjs`.
5. Deploy. The build command is `npm run build`.

### Vercel environment variables

| Variable | Required on Vercel |
| --- | --- |
| `DATABASE_URL` | yes (pooled Neon URL) |
| `NEXT_PUBLIC_APP_URL` | yes (your `https://….vercel.app` URL) |
| `SIGN_SPEAK_API_KEY` | for live mode |
| `SIGNRELAY_DEMO_MODE` | `true` for demo, `false` for live |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | yes (Vercel has no writable disk) |
| `CRON_SECRET` | optional (abandoned-upload cleanup) |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | legacy alternative to Cloudinary |
| `S3_REGION`, `S3_FORCE_PATH_STYLE` | legacy, recommended if S3 is used |
| `DEFAULT_ORG_SLUG`, `SESSION_TTL_DAYS` | optional |

### Notes for Vercel

- Serverless functions have a max duration (60 s on Hobby, 300 s on Pro). Long
  translations are polled by the client, so each request stays short, but the
  `/api/translations/[id]` route declares `maxDuration = 300`.
- `vercel.json` schedules `/api/cron/cloudinary-cleanup` daily at 03:00. Vercel
  sends `Authorization: Bearer $CRON_SECRET` automatically when that variable is
  set; without it the endpoint returns 503 and does nothing.
- The rate limiter is in-process and resets per instance. Move it behind Redis
  for multi-instance deployments.
- `.env.local` is gitignored; never commit real credentials.

## Stack

Next.js (App Router) · TypeScript · Tailwind CSS v4 · Drizzle ORM · PostgreSQL/Neon ·
Cloudinary · Sign-Speak IRIS 5 · bcrypt · Vitest · lucide-react · PWA (web manifest + service worker)
