/**
 * SignRelay end-to-end journey test.
 *
 *   node scripts/e2e.mjs [baseUrl]
 *
 * Runs the complete product journey against a running server:
 *   register → create request → upload ASL video → IRIS 5 job → review →
 *   approve → agent inbox → reply → customer sees it → resolve →
 *   authorization and video-consent checks.
 *
 * Exits non-zero on the first failed assertion. Requires the seed to have run.
 */
import "dotenv/config";

const BASE = (process.argv[2] ?? "http://127.0.0.1:3000").replace(/\/+$/, "");

let passed = 0;
const failures = [];

function check(label, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${label}`);
  } else {
    failures.push(label);
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

function jar() {
  const cookies = new Map();
  return {
    get header() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    absorb(response) {
      const list =
        typeof response.headers.getSetCookie === "function"
          ? response.headers.getSetCookie()
          : [];
      for (const raw of list) {
        const [pair] = raw.split(";");
        const idx = pair.indexOf("=");
        if (idx > 0) cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
      }
    },
  };
}

async function call(j, method, path, body, headers = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(j ? { Cookie: j.header } : {}),
      ...headers,
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  j?.absorb(response);
  let data = null;
  try {
    data = await response.json();
  } catch {
    /* non-JSON */
  }
  return { status: response.status, data, response };
}

async function main() {
  const stamp = Date.now();
  const customer = jar();
  const stranger = jar();
  const agent = jar();

  console.log(`\nSignRelay E2E → ${BASE}\n`);

  /* ---------------------------------------------------------- landing */
  const home = await fetch(`${BASE}/`);
  check("landing page responds", home.status === 200, `got ${home.status}`);
  const homeHtml = await home.text();
  check("landing states the product", homeHtml.includes("Sign in your language."));

  /* ------------------------------------------------------ registration */
  const email = `judge${stamp}@example.test`;
  const register = await call(customer, "POST", "/api/auth/register", {
    name: "Judge Rivera",
    email,
    password: "Passphrase-2026",
    role: "admin", // must be ignored: clients cannot choose their own role
  });
  check("customer can register", register.status === 201, `got ${register.status}`);
  check(
    "registration cannot self-assign a staff role",
    register.data?.user?.role === "customer",
    `role was ${register.data?.user?.role}`,
  );

  const me = await call(customer, "GET", "/api/auth/me");
  check("session cookie identifies the user", me.data?.user?.email === email);

  /* ------------------------------------------------- bad credentials */
  const badLogin = await call(stranger, "POST", "/api/auth/login", {
    email,
    password: "wrong-password-1",
  });
  check("wrong password is rejected", badLogin.status === 401, `got ${badLogin.status}`);

  const noAuth = await call(stranger, "POST", "/api/conversations", {
    subject: "Should not work",
    issueCategory: "other",
  });
  check("unauthenticated request creation is blocked", noAuth.status === 401, `got ${noAuth.status}`);

  const crossOrigin = await call(stranger, "POST", "/api/conversations", {
    subject: "Should not work",
    issueCategory: "other",
  }, { Origin: "https://evil.example.com" });
  check("cross-origin write is rejected", crossOrigin.status === 403, `got ${crossOrigin.status}`);

  /* ------------------------------------------- create support request */
  const created = await call(customer, "POST", "/api/conversations", {
    subject: "Brown shoe received instead of black",
    issueCategory: "wrong_item",
    orderReference: "SR-48219",
    description: "Ordered black, received brown.",
    preferredContact: "video",
  });
  check("customer can create a support request", created.status === 201, `got ${created.status}`);
  const conversationId = created.data?.id;
  check("conversation id returned", Boolean(conversationId));

  const invalid = await call(customer, "POST", "/api/conversations", {
    subject: "x",
    issueCategory: "not-a-category",
  });
  check("invalid request input is rejected", invalid.status === 400, `got ${invalid.status}`);

  /* ------------------------------------- direct upload signature guardrails */
  const sigAnon = await call(stranger, "POST", `/api/conversations/${conversationId}/video-upload`, {
    processingConsent: true,
  });
  check(
    "upload signature requires authentication",
    sigAnon.status === 401,
    `got ${sigAnon.status}`,
  );

  const sigNoConsent = await call(
    customer,
    "POST",
    `/api/conversations/${conversationId}/video-upload`,
    { processingConsent: false },
  );
  check(
    "upload signature requires processing consent",
    sigNoConsent.status === 403,
    `got ${sigNoConsent.status}`,
  );

  const sig = await call(customer, "POST", `/api/conversations/${conversationId}/video-upload`, {
    processingConsent: true,
  });
  if (sig.status === 200) {
    const body = JSON.stringify(sig.data ?? {});
    check("upload signature never exposes the API secret", !body.includes("api_secret"));
    check("upload signature is a SHA-1 digest", /^[0-9a-f]{40}$/.test(sig.data?.signature ?? ""));
    check(
      "upload signature targets an authenticated, non-overwriting video",
      sig.data?.params?.type === "authenticated" && sig.data?.params?.overwrite === "false",
    );
    check(
      "upload signature carries ownership context",
      String(sig.data?.params?.context ?? "").includes(`conversation_id=${conversationId}`),
    );
    check(
      "upload signature returns a server-generated message id",
      /^msg_/.test(sig.data?.messageId ?? ""),
    );
  } else {
    check(
      "missing Cloudinary configuration is reported, never faked",
      sig.status === 503 && sig.data?.code === "cloudinary_not_configured",
      `got ${sig.status}`,
    );
  }

  /* ------------------------------------------------ upload ASL video */
  const form = new FormData();
  form.set("file", new Blob([Buffer.alloc(4096, 7)], { type: "video/webm" }), "sign.webm");
  form.set("processingConsent", "true");
  form.set("videoSharingConsent", "false");
  form.set("durationLabel", "00:14");

  const uploaded = await call(customer, "POST", `/api/conversations/${conversationId}/messages`, form);
  check("signed video uploads", uploaded.status === 200, `got ${uploaded.status}`);
  const messageId = uploaded.data?.messageId;
  check("message id returned", Boolean(messageId));

  const noConsent = new FormData();
  noConsent.set("file", new Blob([Buffer.alloc(1024, 3)], { type: "video/webm" }), "x.webm");
  noConsent.set("processingConsent", "false");
  const refused = await call(customer, "POST", `/api/conversations/${conversationId}/messages`, noConsent);
  check("processing consent is enforced server-side", refused.status === 403, `got ${refused.status}`);

  const badFormat = new FormData();
  badFormat.set("file", new Blob([Buffer.alloc(64, 1)], { type: "application/pdf" }), "doc.pdf");
  badFormat.set("processingConsent", "true");
  const rejected = await call(customer, "POST", `/api/conversations/${conversationId}/messages`, badFormat);
  check("unsupported media type is rejected", rejected.status === 415, `got ${rejected.status}`);

  /* ------------------------------------------------- translation job */
  const job = await call(customer, "POST", "/api/translations", { messageId });
  check("translation job starts", job.status === 200, `got ${job.status}`);
  const jobId = job.data?.jobId;
  check("job id returned", Boolean(jobId));

  const jobAgain = await call(customer, "POST", "/api/translations", { messageId });
  check(
    "repeat click reuses the same job (no duplicate)",
    jobAgain.data?.jobId === jobId && jobAgain.data?.resumed === true,
  );

  let terminal = null;
  for (let i = 0; i < 40; i += 1) {
    const poll = await call(customer, "GET", `/api/translations/${jobId}`);
    if (poll.data?.terminal) {
      terminal = poll.data;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  check("job reaches a terminal state", Boolean(terminal), "timed out");
  check("job completed", terminal?.status === "completed", `status ${terminal?.status}`);
  check("job reports its provider", terminal?.provider === "sign-speak");
  check("demo mode is labelled", terminal?.mode === "demo" || terminal?.mode === "iris");
  check("a draft translation was produced", Boolean(terminal?.text));

  /* ------------------------------------------- review, edit, approve */
  const approvedText =
    "I ordered the black shoe, but the box contained a brown one. Please send the correct black shoe as a replacement.";
  const approval = await call(customer, "POST", `/api/messages/${messageId}/approve`, {
    approvedText,
  });
  check("customer approves the message", approval.status === 200, `got ${approval.status}`);
  check("approval receipt is returned", approval.data?.receipt?.approved === approvedText);
  check("receipt records video sharing as off", approval.data?.receipt?.videoShared === false);

  const doubleApprove = await call(customer, "POST", `/api/messages/${messageId}/approve`, {
    approvedText: "second attempt",
  });
  check("double approval is refused", doubleApprove.status === 409, `got ${doubleApprove.status}`);

  // Optional SignRelay inbox delivery (businesses that use SignRelay).
  const inboxDelivery = await call(customer, "POST", `/api/messages/${messageId}/deliver-inbox`);
  check("customer can deliver to SignRelay inbox", inboxDelivery.status === 200, `got ${inboxDelivery.status}`);

  /* ---------------------------------------------------- agent sign-in */
  const agentLogin = await call(agent, "POST", "/api/auth/login", {
    email: process.env.SEED_AGENT_EMAIL ?? "agent@signrelay.test",
    password: process.env.SEED_AGENT_PASSWORD ?? "",
  });
  if (agentLogin.status !== 200) {
    console.log("  ⚠ agent login failed — set SEED_AGENT_PASSWORD and re-seed to run this leg");
  } else {
    check("support agent signs in", agentLogin.data?.user?.role === "agent");

    const sigAsAgent = await call(
      agent,
      "POST",
      `/api/conversations/${conversationId}/video-upload`,
      { processingConsent: true },
    );
    check(
      "upload signature is limited to the conversation owner",
      sigAsAgent.status === 404,
      `got ${sigAsAgent.status}`,
    );

    const inboxPage = await fetch(`${BASE}/inbox/${conversationId}`, {
      headers: { Cookie: agent.header },
    });
    const inboxHtml = await inboxPage.text();
    check("agent can open the conversation", inboxPage.status === 200, `got ${inboxPage.status}`);
    check("agent sees the approved text", inboxHtml.includes(approvedText));
    check("agent never receives the AI draft", !inboxHtml.includes("the box have the brown shoe inside"));
    check(
      "agent sees that the video is not shared",
      inboxHtml.includes("Original video not shared"),
    );

    const videoAsAgent = await fetch(`${BASE}/api/videos/${messageId}`, {
      headers: { Cookie: agent.header },
    });
    check(
      "agent cannot fetch an unshared recording",
      videoAsAgent.status === 403,
      `got ${videoAsAgent.status}`,
    );

    const reply = await call(agent, "POST", `/api/agent/conversations/${conversationId}/reply`, {
      text: "A black replacement pair is on its way, arriving Thursday.",
    });
    check("agent replies", reply.status === 200, `got ${reply.status}`);

    const assign = await call(agent, "PATCH", `/api/agent/conversations/${conversationId}/status`, {
      priority: "high",
    });
    check("agent can change priority", assign.status === 200, `got ${assign.status}`);

    const resolve = await call(agent, "POST", `/api/agent/conversations/${conversationId}/status`, {
      status: "resolved",
    });
    check("agent resolves the request", resolve.status === 200 && resolve.data?.status === "resolved");

    const reopen = await call(agent, "POST", `/api/agent/conversations/${conversationId}/status`, {
      status: "waiting_for_agent",
    });
    check("agent can reopen it", reopen.status === 200 && reopen.data?.status === "waiting_for_agent");

    const otherOrg = await call(stranger, "POST", `/api/agent/conversations/${conversationId}/reply`, {
      text: "intrusion",
    });
    check("an outsider cannot reply as an agent", otherOrg.status === 401, `got ${otherOrg.status}`);
  }

  /* --------------------------------------------- customer sees reply */
  const thread = await fetch(`${BASE}/customer/conversations/${conversationId}`, {
    headers: { Cookie: customer.header },
  });
  const threadHtml = await thread.text();
  check("customer can reopen the thread", thread.status === 200, `got ${thread.status}`);
  check("customer sees the approved message", threadHtml.includes(approvedText));
  if (agentLogin.status === 200) {
    check(
      "customer sees the agent reply",
      threadHtml.includes("A black replacement pair is on its way"),
    );
  }

  /* --------------------------------------- follow-up typed message */
  const followUp = await call(customer, "POST", `/api/conversations/${conversationId}/messages`, {
    text: "My delivery address has not changed.",
  });
  check("customer sends a follow-up message", followUp.status === 200, `got ${followUp.status}`);

  /* ------------------------------------------------- privacy checks */
  const videoAsOwner = await fetch(`${BASE}/api/videos/${messageId}`, {
    headers: { Cookie: customer.header },
  });
  check("owner can watch their own recording", videoAsOwner.status === 200, `got ${videoAsOwner.status}`);

  const videoAnon = await fetch(`${BASE}/api/videos/${messageId}`);
  check("anonymous video request is hidden", videoAnon.status === 404, `got ${videoAnon.status}`);

  const consentOn = await call(customer, "POST", `/api/conversations/${conversationId}/video-consent`, {
    consent: true,
  });
  check("customer can turn video sharing on", consentOn.status === 200);

  if (agentLogin.status === 200) {
    const videoShared = await fetch(`${BASE}/api/videos/${messageId}`, {
      headers: { Cookie: agent.header },
    });
    check(
      "agent can watch after the customer shares",
      videoShared.status === 200,
      `got ${videoShared.status}`,
    );
  }

  const consentOff = await call(customer, "POST", `/api/conversations/${conversationId}/video-consent`, {
    consent: false,
  });
  check("customer can revoke sharing", consentOff.status === 200);

  if (agentLogin.status === 200) {
    const videoRevoked = await fetch(`${BASE}/api/videos/${messageId}`, {
      headers: { Cookie: agent.header },
    });
    check(
      "revoking sharing blocks the agent immediately",
      videoRevoked.status === 403,
      `got ${videoRevoked.status}`,
    );
  }

  /* ------------------------------------------------------ notifications */
  const notices = await call(customer, "GET", "/api/notifications");
  check("customer notifications endpoint works", notices.status === 200);
  if (agentLogin.status === 200) {
    const agentNotices = await call(agent, "GET", "/api/notifications");
    check("agent notifications endpoint works", agentNotices.status === 200);
  }

  /* --------------------------------------------------------- summary */
  console.log(`\n${passed} passed, ${failures.length} failed\n`);
  if (failures.length > 0) {
    console.log("Failures:");
    for (const f of failures) console.log(`  - ${f}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("\nE2E run crashed:", error);
  process.exitCode = 1;
});
