CREATE TABLE "mad_lab_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"reviewer_id" text NOT NULL,
	"target_key" text NOT NULL,
	"rule_code" "tajwid_rule_code",
	"ai_verdict" text NOT NULL,
	"ai_zone" text NOT NULL,
	"ai_ratio" double precision,
	"agrees_with_ai" boolean NOT NULL,
	"teacher_perceived_harakat" smallint,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_mlf_session_reviewer_target" UNIQUE("session_id","reviewer_id","target_key"),
	CONSTRAINT "chk_mlf_target_key_nonempty" CHECK (length(btrim("mad_lab_feedback"."target_key")) > 0),
	CONSTRAINT "chk_mlf_harakat_range" CHECK ("mad_lab_feedback"."teacher_perceived_harakat" IS NULL OR "mad_lab_feedback"."teacher_perceived_harakat" BETWEEN 1 AND 7)
);
--> statement-breakpoint
CREATE TABLE "mad_lab_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"pilot_verse_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"audio_key" text,
	"mime_type" text,
	"size_bytes" integer,
	"audio_duration_ms" integer,
	"model_label" text,
	"baseline_method" text,
	"baseline_ms" integer,
	"processing_ms" integer,
	"analysis_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mad_lab_sessions_audio_key_unique" UNIQUE("audio_key"),
	CONSTRAINT "chk_mls_mode_domain" CHECK ("mad_lab_sessions"."mode" IN ('guided_pace', 'free_ai', 'streaming_live')),
	CONSTRAINT "chk_mls_size_nonneg" CHECK ("mad_lab_sessions"."size_bytes" IS NULL OR "mad_lab_sessions"."size_bytes" >= 0),
	CONSTRAINT "chk_mls_duration_nonneg" CHECK ("mad_lab_sessions"."audio_duration_ms" IS NULL OR "mad_lab_sessions"."audio_duration_ms" >= 0)
);
--> statement-breakpoint
ALTER TABLE "mad_lab_feedback" ADD CONSTRAINT "mad_lab_feedback_session_id_mad_lab_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."mad_lab_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mad_lab_feedback" ADD CONSTRAINT "mad_lab_feedback_reviewer_id_user_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mad_lab_sessions" ADD CONSTRAINT "mad_lab_sessions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mad_lab_sessions" ADD CONSTRAINT "mad_lab_sessions_pilot_verse_id_pilot_verses_id_fk" FOREIGN KEY ("pilot_verse_id") REFERENCES "public"."pilot_verses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_mlf_session" ON "mad_lab_feedback" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "idx_mls_user_created" ON "mad_lab_sessions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_mls_verse_created" ON "mad_lab_sessions" USING btree ("pilot_verse_id","created_at");