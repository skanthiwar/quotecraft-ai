ALTER TABLE "business_profiles" ADD COLUMN "default_due_days" integer;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "default_currency" text;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "default_tax_kind" text;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "default_gst_rate" text;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "signature_data" "bytea";--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "signature_mime" text;--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "signature_updated_at" timestamp with time zone;