CREATE TABLE "send_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"to_email" text NOT NULL,
	"reply_to" text NOT NULL,
	"base_url" text NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"send_date" date NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"note" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "send_schedules" ADD CONSTRAINT "send_schedules_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "send_schedules" ADD CONSTRAINT "send_schedules_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "send_schedules_doc_uniq" ON "send_schedules" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "send_schedules_due_idx" ON "send_schedules" USING btree ("status","send_date");--> statement-breakpoint
CREATE INDEX "send_schedules_workspace_idx" ON "send_schedules" USING btree ("workspace_id");