CREATE TABLE "document_counters" (
	"workspace_id" uuid NOT NULL,
	"type" text NOT NULL,
	"year" integer NOT NULL,
	"last" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "document_counters_workspace_id_type_year_pk" PRIMARY KEY("workspace_id","type","year")
);
--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "payment_details" text;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "default_terms" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "number" text;--> statement-breakpoint
ALTER TABLE "document_counters" ADD CONSTRAINT "document_counters_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_workspace_number_uniq" ON "documents" USING btree ("workspace_id","number");