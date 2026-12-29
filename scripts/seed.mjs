/**
 * SignRelay database seed.
 *
 *   npx drizzle-kit push     # create / update tables
 *   node scripts/seed.mjs    # create the workspace + accounts + demo threads
 *
 * Idempotent: running it twice does not duplicate anything. It never writes a
 * password to disk — staff passwords come from SEED_*_PASSWORD, and when those
 * are unset a random one is generated and printed to the terminal exactly once.
 *
 * Demo customer accounts use a documented password so judges can sign in;
 * they are labelled `source = seed` in the database and marked "demo" in the UI.
 */
import "dotenv/config";
import pg from "pg";
import bcrypt from "bcryptjs";
import { randomBytes, createHash } from "node:crypto";

const { Client } = pg;

const TABLES = [
  "organizations",
  "users",
  "sessions",
  "organization_memberships",
  "invitations",
  "conversations",
  "messages",
  "translation_jobs",
  "translation_approvals",
  "notifications",
  "audit_records",
];

function id(prefix) {
  return `${prefix}_${randomBytes(10).toString("hex")}`;
}

function randomPassword() {
  return `Sr-${randomBytes(9).toString("base64url")}-2026`;
}

async function tableExists(client, name) {
  const { rows } = await client.query(
    "select 1 from information_schema.tables where table_schema = 'public' and table_name = $1",
    [name],
  );
  return rows.length > 0;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("\n  DATABASE_URL is not set. Copy .env.example to .env first.\n");
    process.exit(1);
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  try {
    for (const table of TABLES) {
      if (!(await tableExists(client, table))) {
        console.error(
          `\n  Table "${table}" does not exist.\n` +
            `  Run  npx drizzle-kit push  first, then re-run this seed.\n`,
        );
        process.exit(1);
      }
    }

    const existingOrg = await client.query(
      "select id, name from organizations where slug = $1 limit 1",
      [process.env.DEFAULT_ORG_SLUG ?? "signrelay-demo"],
    );

    let organizationId;
    if (existingOrg.rows.length > 0) {
      organizationId = existingOrg.rows[0].id;
      console.log(`• Workspace already present: ${existingOrg.rows[0].name}`);
    } else {
      organizationId = id("org");
      await client.query(
        `insert into organizations (id, name, slug, description, settings)
         values ($1, $2, $3, $4, $5)`,
        [
          organizationId,
          "Northwind Outfitters",
          process.env.DEFAULT_ORG_SLUG ?? "signrelay-demo",
          "Demonstration workspace for the IRIS 5 Sign-Speak Hackathon.",
          JSON.stringify({ signature: "Northwind Outfitters Support" }),
        ],
      );
      console.log("• Created workspace: Northwind Outfitters");
    }

    const created = [];

    async function upsertUser({ email, name, role, password, status = "active", rotate = false }) {
      const found = await client.query("select id, password_hash from users where email = $1", [
        email,
      ]);
      if (found.rows.length > 0) {
        // An explicitly supplied SEED_*_PASSWORD rotates the stored hash so an
        // operator can always get back in without touching the database.
        if (rotate) {
          const hash = await bcrypt.hash(password, 12);
          await client.query(
            "update users set name = $1, role = $2, status = $3, password_hash = $4, updated_at = now() where id = $5",
            [name, role, status, hash, found.rows[0].id],
          );
        } else {
          await client.query(
            "update users set name = $1, role = $2, status = $3, updated_at = now() where id = $4",
            [name, role, status, found.rows[0].id],
          );
        }
        return { id: found.rows[0].id, password: rotate ? password : null };
      }
      const userId = id("usr");
      const hash = await bcrypt.hash(password, 12);
      await client.query(
        `insert into users (id, name, email, password_hash, role, status)
         values ($1, $2, $3, $4, $5, $6)`,
        [userId, name, email, hash, role, status],
      );
      created.push({ email, role, password });
      return { id: userId, password };
    }

    async function upsertMembership(userId, role) {
      const found = await client.query(
        "select id from organization_memberships where organization_id = $1 and user_id = $2",
        [organizationId, userId],
      );
      if (found.rows.length > 0) {
        await client.query(
          "update organization_memberships set role = $1, status = 'active', updated_at = now() where id = $2",
          [role, found.rows[0].id],
        );
        return;
      }
      await client.query(
        `insert into organization_memberships (id, organization_id, user_id, role, status)
         values ($1, $2, $3, $4, 'active')`,
        [id("mem"), organizationId, userId, role],
      );
    }

    /* ---------------------------------------------------- staff accounts */

    const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? "admin@signrelay.test").toLowerCase();
    const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? randomPassword();
    const admin = await upsertUser({
      email: adminEmail,
      name: process.env.SEED_ADMIN_NAME ?? "Northwind Admin",
      role: "admin",
      password: adminPassword,
      rotate: Boolean(process.env.SEED_ADMIN_PASSWORD),
    });
    await upsertMembership(admin.id, "admin");

    const agentEmail = (process.env.SEED_AGENT_EMAIL ?? "agent@signrelay.test").toLowerCase();
    const agentPassword = process.env.SEED_AGENT_PASSWORD ?? randomPassword();
    const agent = await upsertUser({
      email: agentEmail,
      name: process.env.SEED_AGENT_NAME ?? "Sam Okafor",
      role: "agent",
      password: agentPassword,
      rotate: Boolean(process.env.SEED_AGENT_PASSWORD),
    });
    await upsertMembership(agent.id, "agent");

    /* ------------------------------------- demo customers + conversations */

    const demoPassword = process.env.SEED_DEMO_PASSWORD ?? "demo-signrelay-2026";

    const demoThreads = [
      {
        email: "maya@example.test",
        name: "Maya Alvarez",
        order: "SR-48219",
        category: "wrong_item",
        subject: "Brown shoe received instead of black",
        description: "Ordered the black colourway, the box contained brown.",
        status: "waiting_for_agent",
        priority: "high",
        sharing: false,
        assigned: agent.id,
        daysAgo: 0.2,
        draft:
          "i order the black shoe but the box have the brown shoe inside i want the black one send again",
        approved:
          "I ordered the black shoe, but the box contained a brown one. Please send the correct black shoe as a replacement.",
        agentReply: null,
      },
      {
        email: "dev@example.test",
        name: "Dev Raman",
        order: "SR-47903",
        category: "delivery_problem",
        subject: "Tracking says delivered, nothing arrived",
        description: "Parcel marked delivered but nothing left at the address.",
        status: "waiting_for_customer",
        priority: "normal",
        sharing: true,
        assigned: agent.id,
        daysAgo: 1.1,
        draft: "the tracking say delivered but nothing come to my door please check the driver",
        approved:
          "The tracking says delivered, but nothing arrived at my door. Please check with the driver where the parcel was left.",
        agentReply:
          "Thanks for flagging this. I have opened a trace with our courier using order SR-47903. Could you confirm the delivery address you used at checkout? If the parcel is not located within 2 working days we will send a replacement at no cost.",
      },
      {
        email: "priya@example.test",
        name: "Priya Nandakumar",
        order: "SR-47188",
        category: "refund_request",
        subject: "Refund for returned order",
        description: "Item returned and scanned in at the warehouse.",
        status: "resolved",
        priority: "low",
        sharing: false,
        assigned: agent.id,
        daysAgo: 3,
        draft:
          "i return the item already it reach your warehouse two days ago please refund my card",
        approved:
          "I have already returned the item and tracking shows it reached your warehouse two days ago. Please refund the amount to my card.",
        agentReply:
          "Your return was scanned in at our warehouse and the refund of $84.00 has been issued to the original payment method. It should appear within 3–5 working days. Closing this request — reply here any time to reopen it.",
      },
    ];

    let seeded = 0;

    for (const thread of demoThreads) {
      const existingConv = await client.query(
        "select id from conversations where organization_id = $1 and subject = $2 limit 1",
        [organizationId, thread.subject],
      );
      if (existingConv.rows.length > 0) continue;

      const customer = await upsertUser({
        email: thread.email,
        name: thread.name,
        role: "customer",
        password: demoPassword,
      });
      await upsertMembership(customer.id, "customer");

      const conversationId = id("conv");
      const base = new Date(Date.now() - thread.daysAgo * 24 * 3600 * 1000);
      const approvedAt = new Date(base.getTime() + 4 * 60 * 1000);

      await client.query(
        `insert into conversations
           (id, organization_id, customer_id, assigned_agent_id, customer_name, customer_email,
            order_reference, issue_category, subject, description, preferred_contact,
            status, priority, video_sharing_consent, source, created_at, updated_at, last_activity_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'video',$11,$12,$13,'seed',$14,$14,$14)`,
        [
          conversationId,
          organizationId,
          customer.id,
          thread.assigned,
          thread.name,
          thread.email,
          thread.order,
          thread.category,
          thread.subject,
          thread.description,
          thread.status,
          thread.priority,
          thread.sharing,
          base,
        ],
      );

      const messageId = id("msg");
      await client.query(
        `insert into messages
           (id, conversation_id, sender_id, sender_role, message_type, status,
            processing_consent, shared_video, draft_translation, approved_text, message_text,
            translation_status, translation_model, translation_mode, approval_timestamp,
            created_at, updated_at)
         values ($1,$2,$3,'customer','signed_video','sent',true,$4,$5,$5,$5,
                 'completed','sample-transcript.demo','demo',$6,$6,$6)`,
        [messageId, conversationId, customer.id, thread.sharing, thread.approved, approvedAt],
      );

      await client.query(
        `insert into translation_jobs
           (id, message_id, provider, model, status, stage, stage_entered_at,
            idempotency_key, result_text, segments, attempts, started_at, completed_at, created_at, updated_at)
         values ($1,$2,'sign-speak','sample-transcript.demo','completed','completed',$3,
                 $4,$5,'[]'::jsonb,5,$3,$3,$3,$3)`,
        [id("trj"), messageId, approvedAt, randomBytes(16).toString("hex"), thread.approved],
      );

      await client.query(
        `insert into translation_approvals
           (id, message_id, user_id, approved_text, draft_snapshot, model, video_sharing_consent, approved_at, created_at)
         values ($1,$2,$3,$4,$5,'sample-transcript.demo',$6,$7,$7)`,
        [
          id("apr"),
          messageId,
          customer.id,
          thread.approved,
          thread.draft,
          thread.sharing,
          approvedAt,
        ],
      );

      if (thread.agentReply) {
        await client.query(
          `insert into messages
             (id, conversation_id, sender_id, sender_role, message_type, status, message_text,
              shared_video, translation_status, created_at, updated_at)
           values ($1,$2,$3,'agent','text','sent',$4,false,'skipped',$5,$5)`,
          [id("msg"), conversationId, agent.id, thread.agentReply, approvedAt],
        );
      }

      seeded += 1;
    }

    console.log(
      seeded > 0
        ? `• Seeded ${seeded} labelled demo conversation(s)`
        : "• Demo conversations already present",
    );

    /* ---------------------------------------------------------- summary */

    console.log("\n──────────────────────────────────────────────────────────");
    console.log("  SignRelay seed complete");
    console.log("──────────────────────────────────────────────────────────");
    console.log(`  Workspace        Northwind Outfitters`);
    console.log(`  Administrator    ${adminEmail}${admin.password ? `  /  ${admin.password}` : "  (existing)"}`);
    console.log(`  Support agent    ${agentEmail}${agent.password ? `  /  ${agent.password}` : "  (existing)"}`);
    if (seeded > 0) {
      console.log(`  Demo customers   maya@example.test, dev@example.test, priya@example.test`);
      console.log(`                   all /  ${demoPassword}`);
    }
    console.log("──────────────────────────────────────────────────────────");
    if (created.some((c) => c.role !== "customer")) {
      console.log("  ⚠ Staff passwords above are shown once. Store them now.");
      console.log("    Set SEED_ADMIN_PASSWORD / SEED_AGENT_PASSWORD to choose your own.");
    }
    console.log("  Demo accounts are labelled as sample data inside the app.\n");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("\n  Seed failed:", error.message, "\n");
  process.exit(1);
});
