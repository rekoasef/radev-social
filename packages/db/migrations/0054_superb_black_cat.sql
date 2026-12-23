CREATE TABLE "guide_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work" text NOT NULL,
	"brand_id" uuid,
	"request" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"title" text,
	"content" text,
	"model" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" real,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "guide_drafts_work_valid" CHECK ("guide_drafts"."work" in ('ideas', 'script', 'images', 'package', 'recording', 'camera', 'takes')),
	CONSTRAINT "guide_drafts_status_valid" CHECK ("guide_drafts"."status" in ('queued', 'running', 'succeeded', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "ai_routes" DROP CONSTRAINT "ai_routes_task_valid";--> statement-breakpoint
ALTER TABLE "generation_runs" DROP CONSTRAINT "generation_runs_task_valid";--> statement-breakpoint
ALTER TABLE "guide_drafts" ADD CONSTRAINT "guide_drafts_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guide_drafts_created_idx" ON "guide_drafts" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "ai_routes" ADD CONSTRAINT "ai_routes_task_valid" CHECK ("ai_routes"."task" in ('carousel.generate', 'slide.rewrite', 'ideas.generate', 'ideas.research', 'caption.variants', 'metrics.extract', 'video.research', 'video.sources', 'video.images', 'video.script', 'video.review', 'video.package', 'video.ideas', 'video.ideas.research', 'edit.plan', 'edit.check', 'edit.script', 'edit.publish', 'guide.draft'));--> statement-breakpoint
ALTER TABLE "generation_runs" ADD CONSTRAINT "generation_runs_task_valid" CHECK ("generation_runs"."task" in ('carousel.generate', 'slide.rewrite', 'ideas.generate', 'ideas.research', 'caption.variants', 'metrics.extract', 'video.research', 'video.sources', 'video.images', 'video.script', 'video.review', 'video.package', 'video.ideas', 'video.ideas.research', 'edit.plan', 'edit.check', 'edit.script', 'edit.publish', 'guide.draft'));