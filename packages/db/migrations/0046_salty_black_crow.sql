ALTER TABLE "edit_documents" DROP CONSTRAINT "edit_documents_kind_valid";--> statement-breakpoint
ALTER TABLE "edits" DROP CONSTRAINT "edits_stage_valid";--> statement-breakpoint
ALTER TABLE "edit_assets" ADD COLUMN "recording" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "edits" ADD COLUMN "kind" text DEFAULT 'takes' NOT NULL;--> statement-breakpoint
ALTER TABLE "edit_documents" ADD CONSTRAINT "edit_documents_kind_valid" CHECK ("edit_documents"."kind" in ('transcript', 'plan', 'check', 'voice', 'render'));--> statement-breakpoint
ALTER TABLE "edits" ADD CONSTRAINT "edits_kind_valid" CHECK ("edits"."kind" in ('takes', 'camera'));--> statement-breakpoint
ALTER TABLE "edits" ADD CONSTRAINT "edits_stage_valid" CHECK ("edits"."stage" in ('uploading', 'preparing', 'transcribing', 'planning', 'editing', 'voicing', 'rendering', 'in_review', 'approved', 'archived'));