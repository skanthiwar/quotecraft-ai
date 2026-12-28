CREATE TABLE "client_reminder_rules" (
	"client_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"to_email" text NOT NULL,
	"reply_to" text NOT NULL,
	"base_url" text NOT NULL,
	"first_after_days" integer DEFAULT 1 NOT NULL,
	"every_days" integer DEFAULT 7 NOT NULL,
	"max_count" integer DEFAULT 3 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reminder_schedules" ADD COLUMN "every_days" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "reminder_schedules" ADD COLUMN "max_count" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "reminder_schedules" ADD COLUMN "from_client_rule" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "client_reminder_rules" ADD CONSTRAINT "client_reminder_rules_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_reminder_rules" ADD CONSTRAINT "client_reminder_rules_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;