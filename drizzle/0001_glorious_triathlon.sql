CREATE TABLE "outbound_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"message_id" text,
	"conversation_id" text,
	"channel" text DEFAULT 'whatsapp' NOT NULL,
	"approved_text" text NOT NULL,
	"draft" text NOT NULL,
	"subject" text,
	"reference_number" text,
	"recipient" text NOT NULL,
	"normalized_recipient" text,
	"handoff_url" text,
	"status" text DEFAULT 'draft_prepared' NOT NULL,
	"draft_prepared_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_externally_at" timestamp with time zone,
	"confirmed_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_deliveries" ADD CONSTRAINT "outbound_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_deliveries" ADD CONSTRAINT "outbound_deliveries_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_deliveries" ADD CONSTRAINT "outbound_deliveries_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_deliveries_user_idx" ON "outbound_deliveries" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_deliveries_message_idx" ON "outbound_deliveries" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "outbound_deliveries_channel_idx" ON "outbound_deliveries" USING btree ("channel");