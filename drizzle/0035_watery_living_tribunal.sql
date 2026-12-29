CREATE TABLE "einvoice_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"irn" text NOT NULL,
	"ack_no" text NOT NULL,
	"ack_date" timestamp with time zone NOT NULL,
	"signed_qr" text NOT NULL,
	"status" text DEFAULT 'registered' NOT NULL,
	"cancel_reason" text,
	"cancel_remarks" text,
	"cancelled_at" timestamp with time zone,
	"entered_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "einvoice_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "einvoice_records" ADD CONSTRAINT "einvoice_records_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einvoice_records" ADD CONSTRAINT "einvoice_records_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einvoice_records" ADD CONSTRAINT "einvoice_records_entered_by_user_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "einvoice_records_document_uniq" ON "einvoice_records" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "einvoice_records_workspace_irn_uniq" ON "einvoice_records" USING btree ("workspace_id","irn");--> statement-breakpoint
CREATE INDEX "einvoice_records_workspace_idx" ON "einvoice_records" USING btree ("workspace_id");