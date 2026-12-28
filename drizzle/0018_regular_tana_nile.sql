CREATE TABLE "statement_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"share_id" uuid NOT NULL,
	"to_email" text NOT NULL,
	"status" text NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "statement_emails" ADD CONSTRAINT "statement_emails_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_emails" ADD CONSTRAINT "statement_emails_share_id_statement_shares_id_fk" FOREIGN KEY ("share_id") REFERENCES "public"."statement_shares"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "statement_emails_share_idx" ON "statement_emails" USING btree ("workspace_id","share_id","created_at");--> statement-breakpoint
CREATE INDEX "statement_emails_day_idx" ON "statement_emails" USING btree ("workspace_id","created_at");