ALTER TABLE "edits" DROP CONSTRAINT "edits_stage_valid";--> statement-breakpoint
ALTER TABLE "edit_assets" ADD COLUMN "problem" text;--> statement-breakpoint
ALTER TABLE "edits" ADD CONSTRAINT "edits_stage_valid" CHECK ("edits"."stage" in ('uploading', 'preparing', 'planning', 'editing', 'voicing', 'rendering', 'in_review', 'approved', 'archived'));