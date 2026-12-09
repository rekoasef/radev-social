CREATE TABLE "edit_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edit_id" uuid NOT NULL,
	"ref" text NOT NULL,
	"kind" text NOT NULL,
	"original_name" text NOT NULL,
	"file" text,
	"mime" text NOT NULL,
	"bytes" bigint NOT NULL,
	"seconds" real,
	"width" integer,
	"height" integer,
	"prepared_file" text,
	"frames" jsonb,
	"prepared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "edit_assets_kind_valid" CHECK ("edit_assets"."kind" in ('video', 'photo', 'logo', 'music', 'voice')),
	CONSTRAINT "edit_assets_bytes_valid" CHECK ("edit_assets"."bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "edit_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edit_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"origin" text NOT NULL,
	"generation_run_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "edit_documents_kind_valid" CHECK ("edit_documents"."kind" in ('plan', 'check', 'voice', 'render')),
	CONSTRAINT "edit_documents_origin_valid" CHECK ("edit_documents"."origin" in ('office', 'operator')),
	CONSTRAINT "edit_documents_version_valid" CHECK ("edit_documents"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "edits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brand_id" uuid,
	"name" text NOT NULL,
	"brief" text NOT NULL,
	"facts" text DEFAULT '' NOT NULL,
	"format" text NOT NULL,
	"voice_source" text NOT NULL,
	"voice_id" uuid,
	"stage" text NOT NULL,
	"paused_at" timestamp with time zone,
	"pause_reason" text,
	"resume_at" timestamp with time zone,
	"failure" jsonb,
	"note" text,
	"approved_at" timestamp with time zone,
	"originals_deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "edits_stage_valid" CHECK ("edits"."stage" in ('uploading', 'preparing', 'planning', 'plan_review', 'voicing', 'rendering', 'in_review', 'approved', 'archived')),
	CONSTRAINT "edits_format_valid" CHECK ("edits"."format" in ('9x16', '16x9')),
	CONSTRAINT "edits_voice_source_valid" CHECK ("edits"."voice_source" in ('elevenlabs', 'uploaded', 'none')),
	CONSTRAINT "edits_pause_reason_valid" CHECK ("edits"."pause_reason" in ('operator', 'provider_limit', 'budget', 'window')),
	CONSTRAINT "edits_pause_consistent" CHECK (("edits"."paused_at" is null) = ("edits"."pause_reason" is null))
);
--> statement-breakpoint
ALTER TABLE "edit_assets" ADD CONSTRAINT "edit_assets_edit_id_edits_id_fk" FOREIGN KEY ("edit_id") REFERENCES "public"."edits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edit_documents" ADD CONSTRAINT "edit_documents_edit_id_edits_id_fk" FOREIGN KEY ("edit_id") REFERENCES "public"."edits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edit_documents" ADD CONSTRAINT "edit_documents_generation_run_id_generation_runs_id_fk" FOREIGN KEY ("generation_run_id") REFERENCES "public"."generation_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edits" ADD CONSTRAINT "edits_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edits" ADD CONSTRAINT "edits_voice_id_voices_id_fk" FOREIGN KEY ("voice_id") REFERENCES "public"."voices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "edit_assets_edit_ref_unique" ON "edit_assets" USING btree ("edit_id","ref");--> statement-breakpoint
CREATE UNIQUE INDEX "edit_documents_edit_kind_version_unique" ON "edit_documents" USING btree ("edit_id","kind","version");--> statement-breakpoint
CREATE INDEX "edits_stage_idx" ON "edits" USING btree ("stage");