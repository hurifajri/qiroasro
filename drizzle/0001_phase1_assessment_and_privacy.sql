CREATE TYPE "public"."assessment_state" AS ENUM('assessed', 'unsure', 'not_assessed');--> statement-breakpoint
CREATE TYPE "public"."assessment_verdict" AS ENUM('ok', 'short', 'long', 'invalid_length', 'makhraj_error', 'sifat_error', 'unsure', 'not_assessed');--> statement-breakpoint
CREATE TYPE "public"."consent_action" AS ENUM('granted', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."consent_type" AS ENUM('adult_confirmation', 'student_tier1_review', 'student_tier2_ai_research', 'teacher_pilot_terms');--> statement-breakpoint
CREATE TYPE "public"."manual_note_category" AS ENUM('makhraj', 'sifat', 'mad', 'other');--> statement-breakpoint
CREATE TYPE "public"."pilot_target_role" AS ENUM('assess', 'reference');--> statement-breakpoint
CREATE TYPE "public"."pilot_target_type" AS ENUM('mad', 'makhraj_sifat');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('draft', 'submitted');--> statement-breakpoint
CREATE TYPE "public"."reviewer_role" AS ENUM('teacher', 'assessor');--> statement-breakpoint
CREATE TYPE "public"."session_check_code" AS ENUM('muttasil_consistency', 'munfasil_consistency', 'arid_consistency', 'layyin_consistency', 'hierarchy_munfasil_le_muttasil', 'hierarchy_layyin_le_arid');--> statement-breakpoint
CREATE TYPE "public"."session_check_verdict" AS ENUM('ok', 'violated', 'indeterminate', 'not_applicable');--> statement-breakpoint
CREATE TYPE "public"."submission_status" AS ENUM('uploading', 'ready_for_review', 'failed');--> statement-breakpoint
CREATE TYPE "public"."tajwid_rule_code" AS ENUM('mad_thabii', 'mad_wajib_muttasil', 'mad_jaiz_munfasil', 'mad_lazim', 'mad_arid_lissukun', 'mad_layyin', 'makhraj_jauf', 'makhraj_aqsha-halq', 'makhraj_wasath-halq', 'makhraj_adna-halq', 'makhraj_aqsha-lisan-fauq', 'makhraj_aqsha-lisan-asfal', 'makhraj_wasath-lisan', 'makhraj_hafah-lisan-adhras', 'makhraj_adna-hafah-lisan', 'makhraj_tharaf-lisan-taht', 'makhraj_tharaf-lisan-zhahr-adkhal', 'makhraj_tharaf-lisan-ushul-tsanaya', 'makhraj_tharaf-lisan-fauq-tsanaya-sufla', 'makhraj_tharaf-lisan-athraf-tsanaya-ulya', 'makhraj_bathn-syafah-sufla', 'makhraj_syafatain', 'makhraj_khaisyum', 'sifat_hams', 'sifat_jahr', 'sifat_syiddah', 'sifat_tawassuth', 'sifat_rakhawah', 'sifat_istila', 'sifat_istifal', 'sifat_itbaq', 'sifat_infitah', 'sifat_idzlaq', 'sifat_ishmat', 'sifat_safir', 'sifat_qalqalah', 'sifat_lin', 'sifat_inhiraf', 'sifat_takrir', 'sifat_tafasyi', 'sifat_istithalah', 'sifat_ghunnah', 'sifat_khafa', 'sifat_tafkhim', 'sifat_tarqiq');--> statement-breakpoint
CREATE TYPE "public"."truth_class" AS ENUM('coarse_violation', 'clearly_ok', 'gray', 'not_scored');--> statement-breakpoint
CREATE TABLE "admin_review_correction_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_id" uuid NOT NULL,
	"operator" text NOT NULL,
	"reason" text NOT NULL,
	"before_json" jsonb NOT NULL,
	"after_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_arcl_operator_nonempty" CHECK (length(btrim("admin_review_correction_logs"."operator")) > 0),
	CONSTRAINT "chk_arcl_reason_nonempty" CHECK (length(btrim("admin_review_correction_logs"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"class_id" uuid NOT NULL,
	"pilot_verse_id" uuid NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_assignments_title_nonempty" CHECK (length(btrim("assignments"."title")) > 0)
);
--> statement-breakpoint
CREATE TABLE "class_assessors" (
	"class_id" uuid NOT NULL,
	"assessor_id" text NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_assessors_class_id_assessor_id_pk" PRIMARY KEY("class_id","assessor_id")
);
--> statement-breakpoint
CREATE TABLE "class_members" (
	"class_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_members_class_id_student_id_pk" PRIMARY KEY("class_id","student_id")
);
--> statement-breakpoint
CREATE TABLE "classes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" text NOT NULL,
	"name" text NOT NULL,
	"invite_code" text NOT NULL,
	"profile_muttasil_harakat" smallint,
	"profile_munfasil_harakat" smallint,
	"profile_arid_harakat" smallint,
	"profile_layyin_harakat" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "classes_invite_code_unique" UNIQUE("invite_code"),
	CONSTRAINT "chk_classes_name_nonempty" CHECK (length(btrim("classes"."name")) > 0),
	CONSTRAINT "chk_classes_invite_nonempty" CHECK (length(btrim("classes"."invite_code")) > 0),
	CONSTRAINT "chk_classes_muttasil_domain" CHECK ("classes"."profile_muttasil_harakat" IS NULL OR "classes"."profile_muttasil_harakat" IN (4, 5)),
	CONSTRAINT "chk_classes_munfasil_domain" CHECK ("classes"."profile_munfasil_harakat" IS NULL OR "classes"."profile_munfasil_harakat" IN (4, 5)),
	CONSTRAINT "chk_classes_arid_domain" CHECK ("classes"."profile_arid_harakat" IS NULL OR "classes"."profile_arid_harakat" IN (2, 4, 6)),
	CONSTRAINT "chk_classes_layyin_domain" CHECK ("classes"."profile_layyin_harakat" IS NULL OR "classes"."profile_layyin_harakat" IN (2, 4, 6)),
	CONSTRAINT "chk_classes_hierarchy_munfasil_le_muttasil" CHECK ("classes"."profile_munfasil_harakat" IS NULL OR "classes"."profile_muttasil_harakat" IS NULL OR "classes"."profile_munfasil_harakat" <= "classes"."profile_muttasil_harakat"),
	CONSTRAINT "chk_classes_hierarchy_layyin_le_arid" CHECK ("classes"."profile_layyin_harakat" IS NULL OR "classes"."profile_arid_harakat" IS NULL OR "classes"."profile_layyin_harakat" <= "classes"."profile_arid_harakat")
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"consent_type" "consent_type" NOT NULL,
	"version" text NOT NULL,
	"action" "consent_action" NOT NULL,
	"text_hash" text NOT NULL,
	"locale" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_consents_version_nonempty" CHECK (length(btrim("consents"."version")) > 0),
	CONSTRAINT "chk_consents_text_hash_hex" CHECK ("consents"."text_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "chk_consents_locale_nonempty" CHECK (length(btrim("consents"."locale")) > 0)
);
--> statement-breakpoint
CREATE TABLE "pilot_verse_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pilot_verse_id" uuid NOT NULL,
	"target_key" text NOT NULL,
	"type" "pilot_target_type" NOT NULL,
	"role" "pilot_target_role" NOT NULL,
	"rule_code" "tajwid_rule_code",
	"label" text NOT NULL,
	"expected_min_harakat" smallint,
	"expected_max_harakat" smallint,
	"word_index" integer NOT NULL,
	"target_surface_text" text NOT NULL,
	"text_anchor_start" integer NOT NULL,
	"text_anchor_end" integer NOT NULL,
	"order_index" integer NOT NULL,
	CONSTRAINT "uq_pilot_verse_targets_key" UNIQUE("pilot_verse_id","target_key"),
	CONSTRAINT "chk_pvt_assess_requires_rule_code" CHECK ("pilot_verse_targets"."role" <> 'assess' OR "pilot_verse_targets"."rule_code" IS NOT NULL),
	CONSTRAINT "chk_pvt_word_index_nonneg" CHECK ("pilot_verse_targets"."word_index" >= 0),
	CONSTRAINT "chk_pvt_order_index_nonneg" CHECK ("pilot_verse_targets"."order_index" >= 0),
	CONSTRAINT "chk_pvt_anchor_bounds" CHECK ("pilot_verse_targets"."text_anchor_start" >= 0 AND "pilot_verse_targets"."text_anchor_end" > "pilot_verse_targets"."text_anchor_start"),
	CONSTRAINT "chk_pvt_expected_harakat_range" CHECK (("pilot_verse_targets"."expected_min_harakat" IS NULL OR "pilot_verse_targets"."expected_min_harakat" BETWEEN 1 AND 7) AND ("pilot_verse_targets"."expected_max_harakat" IS NULL OR "pilot_verse_targets"."expected_max_harakat" BETWEEN 1 AND 7) AND ("pilot_verse_targets"."expected_min_harakat" IS NULL OR "pilot_verse_targets"."expected_max_harakat" IS NULL OR "pilot_verse_targets"."expected_min_harakat" <= "pilot_verse_targets"."expected_max_harakat"))
);
--> statement-breakpoint
CREATE TABLE "pilot_verses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"verse_key" text NOT NULL,
	"surah_name" text NOT NULL,
	"ayah_range" text NOT NULL,
	"source_attribution" text NOT NULL,
	"arabic_text" text NOT NULL,
	"arabic_text_normalized" text NOT NULL,
	"normalization_version" text NOT NULL,
	"normalized_sha256" text NOT NULL,
	"words_json" jsonb NOT NULL,
	"frozen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pilot_verses_verse_key_unique" UNIQUE("verse_key"),
	CONSTRAINT "chk_pilot_verses_sha256_hex" CHECK ("pilot_verses"."normalized_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "chk_pilot_verses_words_array" CHECK (jsonb_typeof("pilot_verses"."words_json") = 'array'),
	CONSTRAINT "chk_pilot_verses_norm_ver_nonempty" CHECK (length(btrim("pilot_verses"."normalization_version")) > 0)
);
--> statement-breakpoint
CREATE TABLE "research_export_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"export_id" uuid NOT NULL,
	"submission_id" uuid,
	"export_file_ref" uuid DEFAULT gen_random_uuid() NOT NULL,
	"exported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"offline_copy_deleted_at" timestamp with time zone,
	CONSTRAINT "research_export_items_export_file_ref_unique" UNIQUE("export_file_ref")
);
--> statement-breakpoint
CREATE TABLE "research_export_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exported_by" text,
	"exported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"purpose" text NOT NULL,
	"item_count" integer NOT NULL,
	CONSTRAINT "chk_rel_purpose_nonempty" CHECK (length(btrim("research_export_logs"."purpose")) > 0),
	CONSTRAINT "chk_rel_item_count_nonneg" CHECK ("research_export_logs"."item_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "review_item_assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_id" uuid NOT NULL,
	"target_item_id" uuid NOT NULL,
	"target_type" "pilot_target_type" NOT NULL,
	"perceived_harakat" smallint,
	"state" "assessment_state" NOT NULL,
	"verdict" "assessment_verdict" NOT NULL,
	"truth_class" "truth_class" NOT NULL,
	"differs_from_profile" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_ria_review_target" UNIQUE("review_id","target_item_id"),
	CONSTRAINT "chk_ria_harakat_by_type_and_state" CHECK (("review_item_assessments"."target_type" = 'mad' AND "review_item_assessments"."state" = 'assessed' AND "review_item_assessments"."perceived_harakat" BETWEEN 1 AND 7) OR (("review_item_assessments"."target_type" <> 'mad' OR "review_item_assessments"."state" <> 'assessed') AND "review_item_assessments"."perceived_harakat" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "review_manual_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_id" uuid NOT NULL,
	"timestamp_ms" integer NOT NULL,
	"category" "manual_note_category" NOT NULL,
	"rule_code" "tajwid_rule_code",
	"note_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_rmn_timestamp_nonneg" CHECK ("review_manual_notes"."timestamp_ms" >= 0),
	CONSTRAINT "chk_rmn_note_nonempty" CHECK (length(btrim("review_manual_notes"."note_text")) > 0)
);
--> statement-breakpoint
CREATE TABLE "review_session_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_id" uuid NOT NULL,
	"check_code" "session_check_code" NOT NULL,
	"derived_verdict" "session_check_verdict" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_rsc_review_check_code" UNIQUE("review_id","check_code")
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"reviewer_id" text NOT NULL,
	"reviewer_role" "reviewer_role" NOT NULL,
	"status" "review_status" DEFAULT 'draft' NOT NULL,
	"voice_note_key" text,
	"overall_note" text,
	"review_duration_sec" integer DEFAULT 0 NOT NULL,
	"duration_capped" boolean DEFAULT false NOT NULL,
	"profile_snapshot_json" jsonb,
	"derivation_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	CONSTRAINT "reviews_voice_note_key_unique" UNIQUE("voice_note_key"),
	CONSTRAINT "uq_reviews_submission_reviewer" UNIQUE("submission_id","reviewer_id"),
	CONSTRAINT "chk_reviews_duration_nonneg" CHECK ("reviews"."review_duration_sec" >= 0),
	CONSTRAINT "chk_reviews_derivation_ver_nonempty" CHECK (length(btrim("reviews"."derivation_version")) > 0)
);
--> statement-breakpoint
CREATE TABLE "storage_deletion_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"object_key" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "chk_sdo_key_nonempty" CHECK (length(btrim("storage_deletion_outbox"."object_key")) > 0),
	CONSTRAINT "chk_sdo_reason_nonempty" CHECK (length(btrim("storage_deletion_outbox"."reason")) > 0),
	CONSTRAINT "chk_sdo_attempts_nonneg" CHECK ("storage_deletion_outbox"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"student_id" text NOT NULL,
	"audio_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer,
	"duration_ms" integer,
	"consent_version" text NOT NULL,
	"tier2_opted_in_snapshot" boolean DEFAULT false NOT NULL,
	"status" "submission_status" DEFAULT 'uploading' NOT NULL,
	"upload_confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "submissions_audio_key_unique" UNIQUE("audio_key"),
	CONSTRAINT "chk_submissions_size_nonneg" CHECK ("submissions"."size_bytes" IS NULL OR "submissions"."size_bytes" >= 0),
	CONSTRAINT "chk_submissions_duration_nonneg" CHECK ("submissions"."duration_ms" IS NULL OR "submissions"."duration_ms" >= 0),
	CONSTRAINT "chk_submissions_consent_ver_nonempty" CHECK (length(btrim("submissions"."consent_version")) > 0)
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "role" text DEFAULT 'student' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "admin_review_correction_logs" ADD CONSTRAINT "admin_review_correction_logs_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_pilot_verse_id_pilot_verses_id_fk" FOREIGN KEY ("pilot_verse_id") REFERENCES "public"."pilot_verses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_assessors" ADD CONSTRAINT "class_assessors_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_assessors" ADD CONSTRAINT "class_assessors_assessor_id_user_id_fk" FOREIGN KEY ("assessor_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_student_id_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_teacher_id_user_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_verse_targets" ADD CONSTRAINT "pilot_verse_targets_pilot_verse_id_pilot_verses_id_fk" FOREIGN KEY ("pilot_verse_id") REFERENCES "public"."pilot_verses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_export_items" ADD CONSTRAINT "research_export_items_export_id_research_export_logs_id_fk" FOREIGN KEY ("export_id") REFERENCES "public"."research_export_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_export_items" ADD CONSTRAINT "research_export_items_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_export_logs" ADD CONSTRAINT "research_export_logs_exported_by_user_id_fk" FOREIGN KEY ("exported_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_item_assessments" ADD CONSTRAINT "review_item_assessments_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_item_assessments" ADD CONSTRAINT "review_item_assessments_target_item_id_pilot_verse_targets_id_fk" FOREIGN KEY ("target_item_id") REFERENCES "public"."pilot_verse_targets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_manual_notes" ADD CONSTRAINT "review_manual_notes_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_session_checks" ADD CONSTRAINT "review_session_checks_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_reviewer_id_user_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_student_id_user_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_arcl_review" ON "admin_review_correction_logs" USING btree ("review_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_assignments_class" ON "assignments" USING btree ("class_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_assignments_pilot_verse" ON "assignments" USING btree ("pilot_verse_id");--> statement-breakpoint
CREATE INDEX "idx_class_assessors_assessor" ON "class_assessors" USING btree ("assessor_id");--> statement-breakpoint
CREATE INDEX "idx_class_members_student" ON "class_members" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "idx_classes_teacher" ON "classes" USING btree ("teacher_id");--> statement-breakpoint
CREATE INDEX "idx_consents_user_type_created" ON "consents" USING btree ("user_id","consent_type","created_at");--> statement-breakpoint
CREATE INDEX "idx_pilot_verse_targets_verse_role" ON "pilot_verse_targets" USING btree ("pilot_verse_id","role","order_index");--> statement-breakpoint
CREATE INDEX "idx_rei_export_id" ON "research_export_items" USING btree ("export_id");--> statement-breakpoint
CREATE INDEX "idx_rei_submission_id" ON "research_export_items" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_rei_offline_pending" ON "research_export_items" USING btree ("offline_copy_deleted_at");--> statement-breakpoint
CREATE INDEX "idx_rel_exported_at" ON "research_export_logs" USING btree ("exported_at");--> statement-breakpoint
CREATE INDEX "idx_ria_target_item" ON "review_item_assessments" USING btree ("target_item_id");--> statement-breakpoint
CREATE INDEX "idx_rmn_review_ts" ON "review_manual_notes" USING btree ("review_id","timestamp_ms");--> statement-breakpoint
CREATE INDEX "idx_reviews_reviewer_status" ON "reviews" USING btree ("reviewer_id","status");--> statement-breakpoint
CREATE INDEX "idx_reviews_status_created" ON "reviews" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_sdo_pending" ON "storage_deletion_outbox" USING btree ("deleted_at","created_at");--> statement-breakpoint
CREATE INDEX "idx_submissions_assignment_status" ON "submissions" USING btree ("assignment_id","status","created_at");--> statement-breakpoint
CREATE INDEX "idx_submissions_student" ON "submissions" USING btree ("student_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_submissions_status_created" ON "submissions" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "chk_user_role" CHECK ("user"."role" IN ('student', 'teacher', 'assessor'));