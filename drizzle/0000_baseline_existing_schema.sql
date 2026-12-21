CREATE TYPE "public"."practice_target_type" AS ENUM('letter', 'point', 'trait', 'rule', 'example', 'verse', 'question');--> statement-breakpoint
CREATE TYPE "public"."promotion_status" AS ENUM('promoted', 'stayed', 'demoted');--> statement-breakpoint
CREATE TYPE "public"."xp_source_type" AS ENUM('lesson', 'practice', 'quest', 'mistake_review', 'league_bonus');--> statement-breakpoint
CREATE TYPE "public"."letter_tafkhim_type" AS ENUM('always_tafkhim', 'conditional', 'always_tarqiq');--> statement-breakpoint
CREATE TYPE "public"."question_type" AS ENUM('multiple_choice', 'true_false', 'match_pairs', 'spot_in_ayah', 'complete_matan', 'audio_guess');--> statement-breakpoint
CREATE TYPE "public"."rule_category" AS ENUM('nun_sukun_tanwin', 'mim_sukun', 'nun_mim_musyaddadatain', 'madd_letters', 'lam_tarif', 'lam_sakinah', 'ro_condition', 'lafzul_jalalah', 'letter_relations', 'qalqalah', 'waqf_ibtida', 'rasm_utsmani', 'hamzat_wasl', 'hamzat_qata', 'istiadah_basmalah', 'itmamul_harakat', 'iltiqaus_sakinain', 'nabr', 'alifat_sabah', 'kalimat_khashshah', 'saktah', 'dhabth_mushaf', 'other');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_lesson_progress" (
	"user_id" text NOT NULL,
	"topic_slug" text NOT NULL,
	"unit_slug" text NOT NULL,
	"lesson_order" smallint NOT NULL,
	"is_completed" boolean DEFAULT false NOT NULL,
	"score" integer,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ulp_pk" PRIMARY KEY("user_id","topic_slug","unit_slug","lesson_order")
);
--> statement-breakpoint
CREATE TABLE "user_mistake_items" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "user_mistake_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"target_type" "practice_target_type" NOT NULL,
	"target_slug" text NOT NULL,
	"mistake_count" integer DEFAULT 1 NOT NULL,
	"consecutive_correct" smallint DEFAULT 0 NOT NULL,
	"ease_factor" integer DEFAULT 2500 NOT NULL,
	"interval_days" smallint DEFAULT 1 NOT NULL,
	"last_mistake_at" timestamp with time zone DEFAULT now() NOT NULL,
	"next_review_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_resolved" boolean DEFAULT false NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_user_mistake_target" UNIQUE("user_id","target_type","target_slug"),
	CONSTRAINT "chk_umi_slug_kebab" CHECK ("user_mistake_items"."target_slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_umi_mistake_count" CHECK ("user_mistake_items"."mistake_count" >= 1),
	CONSTRAINT "chk_umi_consecutive_nonneg" CHECK ("user_mistake_items"."consecutive_correct" >= 0),
	CONSTRAINT "chk_umi_ease_floor" CHECK ("user_mistake_items"."ease_factor" >= 1300),
	CONSTRAINT "chk_umi_interval_pos" CHECK ("user_mistake_items"."interval_days" >= 1)
);
--> statement-breakpoint
CREATE TABLE "user_saved_items" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "user_saved_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"target_type" "practice_target_type" NOT NULL,
	"target_slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_user_saved_target" UNIQUE("user_id","target_type","target_slug"),
	CONSTRAINT "chk_usi_slug_kebab" CHECK ("user_saved_items"."target_slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "user_section_progress" (
	"user_id" text NOT NULL,
	"topic_slug" text NOT NULL,
	"is_completed" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_section_progress_user_id_topic_slug_pk" PRIMARY KEY("user_id","topic_slug")
);
--> statement-breakpoint
CREATE TABLE "user_unit_progress" (
	"user_id" text NOT NULL,
	"topic_slug" text NOT NULL,
	"unit_slug" text NOT NULL,
	"is_completed" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_unit_progress_user_id_topic_slug_unit_slug_pk" PRIMARY KEY("user_id","topic_slug","unit_slug")
);
--> statement-breakpoint
CREATE TABLE "league_cohorts" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "league_cohorts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"league_slug" text NOT NULL,
	"week_start_date" date NOT NULL,
	"is_processed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_lc_league_valid" CHECK ("league_cohorts"."league_slug" IN ('peace', 'devotion', 'knowledge', 'sincerity', 'humility', 'patience', 'gratitude', 'righteousness', 'wisdom', 'paradise'))
);
--> statement-breakpoint
CREATE TABLE "league_participants" (
	"cohort_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"weekly_xp" integer DEFAULT 0 NOT NULL,
	"final_rank" smallint,
	"promotion_status" "promotion_status",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_participants_cohort_id_user_id_pk" PRIMARY KEY("cohort_id","user_id"),
	CONSTRAINT "chk_lp_xp_nonneg" CHECK ("league_participants"."weekly_xp" >= 0),
	CONSTRAINT "chk_lp_rank_pos" CHECK ("league_participants"."final_rank" IS NULL OR "league_participants"."final_rank" > 0)
);
--> statement-breakpoint
CREATE TABLE "user_achievements" (
	"user_id" text NOT NULL,
	"achievement_slug" text NOT NULL,
	"current_level" smallint DEFAULT 0 NOT NULL,
	"current_progress" integer DEFAULT 0 NOT NULL,
	"unlocked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_achievements_user_id_achievement_slug_pk" PRIMARY KEY("user_id","achievement_slug"),
	CONSTRAINT "chk_ua_nonneg" CHECK ("user_achievements"."current_level" >= 0 AND "user_achievements"."current_progress" >= 0)
);
--> statement-breakpoint
CREATE TABLE "user_daily_quests" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "user_daily_quests_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"quest_date" date NOT NULL,
	"quest_slug" text NOT NULL,
	"current_value" integer DEFAULT 0 NOT NULL,
	"target_value" integer NOT NULL,
	"xp_reward" smallint NOT NULL,
	"gems_reward" smallint DEFAULT 0 NOT NULL,
	"is_completed" boolean DEFAULT false NOT NULL,
	"is_claimed" boolean DEFAULT false NOT NULL,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_user_daily_quests_key" UNIQUE("user_id","quest_date","quest_slug"),
	CONSTRAINT "chk_udq_values" CHECK ("user_daily_quests"."current_value" >= 0 AND "user_daily_quests"."target_value" > 0),
	CONSTRAINT "chk_udq_rewards" CHECK ("user_daily_quests"."xp_reward" >= 0 AND "user_daily_quests"."gems_reward" >= 0),
	CONSTRAINT "chk_udq_claim_requires_complete" CHECK (NOT "user_daily_quests"."is_claimed" OR "user_daily_quests"."is_completed")
);
--> statement-breakpoint
CREATE TABLE "user_gamification" (
	"user_id" text PRIMARY KEY NOT NULL,
	"total_xp" integer DEFAULT 0 NOT NULL,
	"level" smallint DEFAULT 1 NOT NULL,
	"current_streak" integer DEFAULT 0 NOT NULL,
	"longest_streak" integer DEFAULT 0 NOT NULL,
	"last_active_date" date,
	"streak_freezes" smallint DEFAULT 0 NOT NULL,
	"hearts" smallint DEFAULT 5 NOT NULL,
	"max_hearts" smallint DEFAULT 5 NOT NULL,
	"hearts_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"gems" integer DEFAULT 0 NOT NULL,
	"current_league_slug" text DEFAULT 'peace' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_ug_xp_nonneg" CHECK ("user_gamification"."total_xp" >= 0),
	CONSTRAINT "chk_ug_level_pos" CHECK ("user_gamification"."level" >= 1),
	CONSTRAINT "chk_ug_streak_nonneg" CHECK ("user_gamification"."current_streak" >= 0 AND "user_gamification"."longest_streak" >= "user_gamification"."current_streak"),
	CONSTRAINT "chk_ug_freezes_nonneg" CHECK ("user_gamification"."streak_freezes" >= 0),
	CONSTRAINT "chk_ug_max_hearts_pos" CHECK ("user_gamification"."max_hearts" >= 1),
	CONSTRAINT "chk_ug_hearts_range" CHECK ("user_gamification"."hearts" BETWEEN 0 AND "user_gamification"."max_hearts"),
	CONSTRAINT "chk_ug_gems_nonneg" CHECK ("user_gamification"."gems" >= 0),
	CONSTRAINT "chk_ug_league_valid" CHECK ("user_gamification"."current_league_slug" IN ('peace', 'devotion', 'knowledge', 'sincerity', 'humility', 'patience', 'gratitude', 'righteousness', 'wisdom', 'paradise'))
);
--> statement-breakpoint
CREATE TABLE "user_monthly_badges" (
	"user_id" text NOT NULL,
	"year" smallint NOT NULL,
	"month" smallint NOT NULL,
	"badge_slug" text NOT NULL,
	"current_progress" integer DEFAULT 0 NOT NULL,
	"target_progress" integer DEFAULT 20 NOT NULL,
	"is_unlocked" boolean DEFAULT false NOT NULL,
	"unlocked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_monthly_badges_user_id_year_month_pk" PRIMARY KEY("user_id","year","month"),
	CONSTRAINT "chk_umb_year_month" CHECK ("user_monthly_badges"."year" >= 2024 AND "user_monthly_badges"."month" BETWEEN 1 AND 12),
	CONSTRAINT "chk_umb_progress" CHECK ("user_monthly_badges"."current_progress" >= 0 AND "user_monthly_badges"."target_progress" > 0)
);
--> statement-breakpoint
CREATE TABLE "user_xp_ledger" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "user_xp_ledger_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"source_type" "xp_source_type" NOT NULL,
	"source_ref" text NOT NULL,
	"xp_amount" integer NOT NULL,
	"accuracy_score" smallint,
	"time_spent_sec" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_uxl_xp_nonneg" CHECK ("user_xp_ledger"."xp_amount" >= 0),
	CONSTRAINT "chk_uxl_ref_nonempty" CHECK (length(btrim("user_xp_ledger"."source_ref")) > 0),
	CONSTRAINT "chk_uxl_accuracy_range" CHECK ("user_xp_ledger"."accuracy_score" IS NULL OR "user_xp_ledger"."accuracy_score" BETWEEN 0 AND 100),
	CONSTRAINT "chk_uxl_time_nonneg" CHECK ("user_xp_ledger"."time_spent_sec" IS NULL OR "user_xp_ledger"."time_spent_sec" >= 0)
);
--> statement-breakpoint
CREATE TABLE "hij_articulation_areas" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hij_articulation_areas_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"is_muhaqqaq" boolean DEFAULT true NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hij_articulation_areas_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_hij_art_areas_slug_kebab" CHECK ("hij_articulation_areas"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_hij_art_areas_sort_positive" CHECK ("hij_articulation_areas"."sort_order" > 0)
);
--> statement-breakpoint
CREATE TABLE "hij_articulation_points" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hij_articulation_points_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"area_id" integer NOT NULL,
	"slug" text NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hij_articulation_points_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_hij_art_points_slug_kebab" CHECK ("hij_articulation_points"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_hij_art_points_sort_positive" CHECK ("hij_articulation_points"."sort_order" > 0)
);
--> statement-breakpoint
CREATE TABLE "hij_letter_articulations" (
	"letter_id" integer NOT NULL,
	"point_id" integer NOT NULL,
	"is_primary" boolean DEFAULT true NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hij_letter_articulations_letter_id_point_id_pk" PRIMARY KEY("letter_id","point_id"),
	CONSTRAINT "chk_hij_letter_art_sort_positive" CHECK ("hij_letter_articulations"."sort_order" > 0)
);
--> statement-breakpoint
CREATE TABLE "hij_letter_traits" (
	"letter_id" integer NOT NULL,
	"trait_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hij_letter_traits_letter_id_trait_id_pk" PRIMARY KEY("letter_id","trait_id")
);
--> statement-breakpoint
CREATE TABLE "hij_letters" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hij_letters_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"parent_letter_slug" text,
	"symbol" text NOT NULL,
	"tafkhim_type" "letter_tafkhim_type" DEFAULT 'always_tarqiq' NOT NULL,
	"is_madd" boolean DEFAULT false NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hij_letters_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_hij_letters_slug_kebab" CHECK ("hij_letters"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_hij_letters_symbol_nonempty" CHECK (length(btrim("hij_letters"."symbol")) > 0),
	CONSTRAINT "chk_hij_letters_sort_positive" CHECK ("hij_letters"."sort_order" > 0),
	CONSTRAINT "chk_hij_letters_no_self_parent" CHECK ("hij_letters"."parent_letter_slug" IS NULL OR "hij_letters"."parent_letter_slug" <> "hij_letters"."slug")
);
--> statement-breakpoint
CREATE TABLE "hij_trait_groups" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hij_trait_groups_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"is_lazimah" boolean DEFAULT true NOT NULL,
	"has_middle_trait" boolean DEFAULT false NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hij_trait_groups_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_hij_trait_groups_slug_kebab" CHECK ("hij_trait_groups"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_hij_trait_groups_sort_positive" CHECK ("hij_trait_groups"."sort_order" > 0)
);
--> statement-breakpoint
CREATE TABLE "hij_traits" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hij_traits_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"group_id" integer NOT NULL,
	"slug" text NOT NULL,
	"is_middle_trait" boolean DEFAULT false NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hij_traits_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_hij_traits_slug_kebab" CHECK ("hij_traits"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_hij_traits_sort_positive" CHECK ("hij_traits"."sort_order" > 0)
);
--> statement-breakpoint
CREATE TABLE "cur_questions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cur_questions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"topic_slug" text NOT NULL,
	"unit_slug" text NOT NULL,
	"question_type" "question_type" NOT NULL,
	"difficulty" smallint DEFAULT 1 NOT NULL,
	"rule_id" integer,
	"example_id" integer,
	"verse_id" integer,
	"question_data" jsonb NOT NULL,
	"sort_order" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cur_questions_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_cur_questions_slug_kebab" CHECK ("cur_questions"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_cur_questions_topic_kebab" CHECK ("cur_questions"."topic_slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_cur_questions_unit_kebab" CHECK ("cur_questions"."unit_slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_cur_questions_difficulty" CHECK ("cur_questions"."difficulty" BETWEEN 1 AND 3),
	CONSTRAINT "chk_cur_questions_data_obj" CHECK (jsonb_typeof("cur_questions"."question_data") = 'object'),
	CONSTRAINT "chk_cur_questions_sort_positive" CHECK ("cur_questions"."sort_order" > 0)
);
--> statement-breakpoint
CREATE TABLE "hij_articulation_citations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hij_articulation_citations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"point_id" integer NOT NULL,
	"source_id" integer NOT NULL,
	"verse_start" integer NOT NULL,
	"verse_end" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "uq_hij_art_citations_key" UNIQUE("point_id","source_id","verse_start"),
	CONSTRAINT "chk_hij_art_cit_start_positive" CHECK ("hij_articulation_citations"."verse_start" > 0),
	CONSTRAINT "chk_hij_art_cit_verse_range" CHECK ("hij_articulation_citations"."verse_end" IS NULL OR "hij_articulation_citations"."verse_end" >= "hij_articulation_citations"."verse_start")
);
--> statement-breakpoint
CREATE TABLE "hij_trait_citations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hij_trait_citations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"trait_id" integer NOT NULL,
	"source_id" integer NOT NULL,
	"verse_start" integer NOT NULL,
	"verse_end" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "uq_hij_trait_citations_key" UNIQUE("trait_id","source_id","verse_start"),
	CONSTRAINT "chk_hij_trait_cit_start_positive" CHECK ("hij_trait_citations"."verse_start" > 0),
	CONSTRAINT "chk_hij_trait_cit_verse_range" CHECK ("hij_trait_citations"."verse_end" IS NULL OR "hij_trait_citations"."verse_end" >= "hij_trait_citations"."verse_start")
);
--> statement-breakpoint
CREATE TABLE "ref_sources" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_sources_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "ref_sources_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_ref_sources_slug_kebab" CHECK ("ref_sources"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
CREATE TABLE "ref_verses" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ref_verses_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"source_id" integer NOT NULL,
	"verse_number" integer NOT NULL,
	"arabic_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "uq_ref_verses_source_number" UNIQUE("source_id","verse_number"),
	CONSTRAINT "chk_ref_verses_verse_positive" CHECK ("ref_verses"."verse_number" > 0),
	CONSTRAINT "chk_ref_verses_text_nonempty" CHECK (length(btrim("ref_verses"."arabic_text")) > 0)
);
--> statement-breakpoint
CREATE TABLE "taj_examples" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "taj_examples_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"rule_id" integer NOT NULL,
	"letter_id" integer,
	"surah_number" smallint NOT NULL,
	"ayah_number" smallint NOT NULL,
	"arabic_text" text NOT NULL,
	"highlight_text" text NOT NULL,
	"audio_url" text,
	"sort_order" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "taj_examples_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_taj_examples_slug_kebab" CHECK ("taj_examples"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_taj_examples_surah_valid" CHECK ("taj_examples"."surah_number" BETWEEN 1 AND 114),
	CONSTRAINT "chk_taj_examples_ayah_positive" CHECK ("taj_examples"."ayah_number" > 0),
	CONSTRAINT "chk_taj_examples_arabic_nonempty" CHECK (length(btrim("taj_examples"."arabic_text")) > 0),
	CONSTRAINT "chk_taj_examples_highlight_nonempty" CHECK (length(btrim("taj_examples"."highlight_text")) > 0),
	CONSTRAINT "chk_taj_examples_sort_positive" CHECK ("taj_examples"."sort_order" > 0)
);
--> statement-breakpoint
CREATE TABLE "taj_rule_citations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "taj_rule_citations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"rule_id" integer NOT NULL,
	"source_id" integer NOT NULL,
	"verse_start" integer NOT NULL,
	"verse_end" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "uq_taj_rule_citations_key" UNIQUE("rule_id","source_id","verse_start"),
	CONSTRAINT "chk_taj_rule_cit_start_positive" CHECK ("taj_rule_citations"."verse_start" > 0),
	CONSTRAINT "chk_taj_rule_cit_verse_range" CHECK ("taj_rule_citations"."verse_end" IS NULL OR "taj_rule_citations"."verse_end" >= "taj_rule_citations"."verse_start")
);
--> statement-breakpoint
CREATE TABLE "taj_rule_definitions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "taj_rule_definitions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"rule_id" integer NOT NULL,
	"trigger_category" "rule_category" NOT NULL,
	"source_letter_id" integer,
	"meeting_letter_id" integer,
	"condition_metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "uq_taj_rule_definitions_key" UNIQUE NULLS NOT DISTINCT("rule_id","trigger_category","source_letter_id","meeting_letter_id"),
	CONSTRAINT "chk_taj_rule_defs_metadata_obj" CHECK ("taj_rule_definitions"."condition_metadata" IS NULL OR jsonb_typeof("taj_rule_definitions"."condition_metadata") = 'object')
);
--> statement-breakpoint
CREATE TABLE "taj_rules" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "taj_rules_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slug" text NOT NULL,
	"parent_rule_slug" text,
	"category" "rule_category" NOT NULL,
	"sort_order" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "taj_rules_slug_unique" UNIQUE("slug"),
	CONSTRAINT "chk_taj_rules_slug_kebab" CHECK ("taj_rules"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "chk_taj_rules_sort_positive" CHECK ("taj_rules"."sort_order" > 0),
	CONSTRAINT "chk_taj_rules_no_self_parent" CHECK ("taj_rules"."parent_rule_slug" IS NULL OR "taj_rules"."parent_rule_slug" <> "taj_rules"."slug")
);
--> statement-breakpoint
CREATE TABLE "user_follows" (
	"follower_id" text NOT NULL,
	"following_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_follows_follower_id_following_id_pk" PRIMARY KEY("follower_id","following_id"),
	CONSTRAINT "chk_user_follows_no_self" CHECK ("user_follows"."follower_id" <> "user_follows"."following_id")
);
--> statement-breakpoint
CREATE TABLE "user_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"display_name" text NOT NULL,
	"email" text NOT NULL,
	"avatar_color_code" text NOT NULL,
	"locale" text NOT NULL,
	"followers_count" integer DEFAULT 0 NOT NULL,
	"following_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_profiles_username_unique" UNIQUE("username"),
	CONSTRAINT "user_profiles_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_mistake_items" ADD CONSTRAINT "user_mistake_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_saved_items" ADD CONSTRAINT "user_saved_items_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_participants" ADD CONSTRAINT "league_participants_cohort_id_league_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."league_cohorts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_participants" ADD CONSTRAINT "league_participants_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_achievements" ADD CONSTRAINT "user_achievements_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_daily_quests" ADD CONSTRAINT "user_daily_quests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_gamification" ADD CONSTRAINT "user_gamification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_monthly_badges" ADD CONSTRAINT "user_monthly_badges_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_xp_ledger" ADD CONSTRAINT "user_xp_ledger_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_articulation_points" ADD CONSTRAINT "hij_articulation_points_area_id_hij_articulation_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."hij_articulation_areas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_letter_articulations" ADD CONSTRAINT "hij_letter_articulations_letter_id_hij_letters_id_fk" FOREIGN KEY ("letter_id") REFERENCES "public"."hij_letters"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_letter_articulations" ADD CONSTRAINT "hij_letter_articulations_point_id_hij_articulation_points_id_fk" FOREIGN KEY ("point_id") REFERENCES "public"."hij_articulation_points"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_letter_traits" ADD CONSTRAINT "hij_letter_traits_letter_id_hij_letters_id_fk" FOREIGN KEY ("letter_id") REFERENCES "public"."hij_letters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_letter_traits" ADD CONSTRAINT "hij_letter_traits_trait_id_hij_traits_id_fk" FOREIGN KEY ("trait_id") REFERENCES "public"."hij_traits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_letters" ADD CONSTRAINT "hij_letters_parent_letter_slug_hij_letters_slug_fk" FOREIGN KEY ("parent_letter_slug") REFERENCES "public"."hij_letters"("slug") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "hij_traits" ADD CONSTRAINT "hij_traits_group_id_hij_trait_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."hij_trait_groups"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cur_questions" ADD CONSTRAINT "cur_questions_rule_id_taj_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."taj_rules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cur_questions" ADD CONSTRAINT "cur_questions_example_id_taj_examples_id_fk" FOREIGN KEY ("example_id") REFERENCES "public"."taj_examples"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cur_questions" ADD CONSTRAINT "cur_questions_verse_id_ref_verses_id_fk" FOREIGN KEY ("verse_id") REFERENCES "public"."ref_verses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_articulation_citations" ADD CONSTRAINT "hij_articulation_citations_point_id_hij_articulation_points_id_fk" FOREIGN KEY ("point_id") REFERENCES "public"."hij_articulation_points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_articulation_citations" ADD CONSTRAINT "hij_articulation_citations_source_id_ref_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."ref_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_trait_citations" ADD CONSTRAINT "hij_trait_citations_trait_id_hij_traits_id_fk" FOREIGN KEY ("trait_id") REFERENCES "public"."hij_traits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hij_trait_citations" ADD CONSTRAINT "hij_trait_citations_source_id_ref_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."ref_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ref_verses" ADD CONSTRAINT "ref_verses_source_id_ref_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."ref_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taj_examples" ADD CONSTRAINT "taj_examples_rule_id_taj_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."taj_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taj_examples" ADD CONSTRAINT "taj_examples_letter_id_hij_letters_id_fk" FOREIGN KEY ("letter_id") REFERENCES "public"."hij_letters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taj_rule_citations" ADD CONSTRAINT "taj_rule_citations_rule_id_taj_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."taj_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taj_rule_citations" ADD CONSTRAINT "taj_rule_citations_source_id_ref_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."ref_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taj_rule_definitions" ADD CONSTRAINT "taj_rule_definitions_rule_id_taj_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."taj_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taj_rule_definitions" ADD CONSTRAINT "taj_rule_definitions_source_letter_id_hij_letters_id_fk" FOREIGN KEY ("source_letter_id") REFERENCES "public"."hij_letters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taj_rule_definitions" ADD CONSTRAINT "taj_rule_definitions_meeting_letter_id_hij_letters_id_fk" FOREIGN KEY ("meeting_letter_id") REFERENCES "public"."hij_letters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "taj_rules" ADD CONSTRAINT "taj_rules_parent_rule_slug_taj_rules_slug_fk" FOREIGN KEY ("parent_rule_slug") REFERENCES "public"."taj_rules"("slug") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "user_follows" ADD CONSTRAINT "user_follows_follower_id_user_id_fk" FOREIGN KEY ("follower_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_follows" ADD CONSTRAINT "user_follows_following_id_user_id_fk" FOREIGN KEY ("following_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_id_user_id_fk" FOREIGN KEY ("id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "ulp_user_unit_idx" ON "user_lesson_progress" USING btree ("user_id","topic_slug","unit_slug");--> statement-breakpoint
CREATE INDEX "idx_user_mistake_review_queue" ON "user_mistake_items" USING btree ("user_id","is_resolved","next_review_at");--> statement-breakpoint
CREATE INDEX "idx_user_saved_type" ON "user_saved_items" USING btree ("user_id","target_type");--> statement-breakpoint
CREATE INDEX "usp_user_id_idx" ON "user_section_progress" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "uup_user_topic_idx" ON "user_unit_progress" USING btree ("user_id","topic_slug");--> statement-breakpoint
CREATE INDEX "idx_league_cohorts_week" ON "league_cohorts" USING btree ("league_slug","week_start_date");--> statement-breakpoint
CREATE INDEX "idx_league_participants_ranking" ON "league_participants" USING btree ("cohort_id","weekly_xp");--> statement-breakpoint
CREATE INDEX "idx_user_daily_quests_lookup" ON "user_daily_quests" USING btree ("user_id","quest_date");--> statement-breakpoint
CREATE INDEX "idx_user_gamification_league" ON "user_gamification" USING btree ("current_league_slug","total_xp");--> statement-breakpoint
CREATE INDEX "idx_user_xp_ledger_user_date" ON "user_xp_ledger" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_hij_articulation_points_area" ON "hij_articulation_points" USING btree ("area_id");--> statement-breakpoint
CREATE INDEX "idx_hij_letter_articulations_point" ON "hij_letter_articulations" USING btree ("point_id");--> statement-breakpoint
CREATE INDEX "idx_hij_letter_articulations_primary" ON "hij_letter_articulations" USING btree ("letter_id","is_primary");--> statement-breakpoint
CREATE INDEX "idx_hij_letter_traits_trait" ON "hij_letter_traits" USING btree ("trait_id");--> statement-breakpoint
CREATE INDEX "idx_hij_letters_parent" ON "hij_letters" USING btree ("parent_letter_slug");--> statement-breakpoint
CREATE INDEX "idx_hij_letters_tafkhim_type" ON "hij_letters" USING btree ("tafkhim_type");--> statement-breakpoint
CREATE INDEX "idx_hij_letters_is_madd" ON "hij_letters" USING btree ("is_madd");--> statement-breakpoint
CREATE INDEX "idx_hij_letters_sort_order" ON "hij_letters" USING btree ("sort_order");--> statement-breakpoint
CREATE INDEX "idx_hij_letters_madd_sort" ON "hij_letters" USING btree ("is_madd","sort_order");--> statement-breakpoint
CREATE INDEX "idx_hij_trait_groups_lazimah" ON "hij_trait_groups" USING btree ("is_lazimah");--> statement-breakpoint
CREATE INDEX "idx_hij_traits_group" ON "hij_traits" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "idx_hij_traits_group_sort" ON "hij_traits" USING btree ("group_id","sort_order");--> statement-breakpoint
CREATE INDEX "idx_cur_questions_unit" ON "cur_questions" USING btree ("topic_slug","unit_slug","sort_order");--> statement-breakpoint
CREATE INDEX "idx_cur_questions_rule" ON "cur_questions" USING btree ("rule_id");--> statement-breakpoint
CREATE INDEX "idx_cur_questions_example" ON "cur_questions" USING btree ("example_id");--> statement-breakpoint
CREATE INDEX "idx_cur_questions_verse" ON "cur_questions" USING btree ("verse_id");--> statement-breakpoint
CREATE INDEX "idx_cur_questions_data" ON "cur_questions" USING gin ("question_data");--> statement-breakpoint
CREATE INDEX "idx_hij_articulation_citations_point" ON "hij_articulation_citations" USING btree ("point_id");--> statement-breakpoint
CREATE INDEX "idx_hij_articulation_citations_source" ON "hij_articulation_citations" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "idx_hij_articulation_citations_range" ON "hij_articulation_citations" USING btree ("source_id","verse_start","verse_end");--> statement-breakpoint
CREATE INDEX "idx_hij_trait_citations_trait" ON "hij_trait_citations" USING btree ("trait_id");--> statement-breakpoint
CREATE INDEX "idx_hij_trait_citations_source" ON "hij_trait_citations" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "idx_hij_trait_citations_range" ON "hij_trait_citations" USING btree ("source_id","verse_start","verse_end");--> statement-breakpoint
CREATE INDEX "idx_ref_verses_source_id" ON "ref_verses" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "idx_taj_examples_rule" ON "taj_examples" USING btree ("rule_id","sort_order");--> statement-breakpoint
CREATE INDEX "idx_taj_examples_letter" ON "taj_examples" USING btree ("letter_id");--> statement-breakpoint
CREATE INDEX "idx_taj_examples_surah_ayah" ON "taj_examples" USING btree ("surah_number","ayah_number");--> statement-breakpoint
CREATE INDEX "idx_taj_rule_citations_rule" ON "taj_rule_citations" USING btree ("rule_id");--> statement-breakpoint
CREATE INDEX "idx_taj_rule_citations_source" ON "taj_rule_citations" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "idx_taj_rule_citations_range" ON "taj_rule_citations" USING btree ("source_id","verse_start","verse_end");--> statement-breakpoint
CREATE INDEX "idx_taj_rule_definitions_rule" ON "taj_rule_definitions" USING btree ("rule_id");--> statement-breakpoint
CREATE INDEX "idx_taj_rule_definitions_source" ON "taj_rule_definitions" USING btree ("source_letter_id");--> statement-breakpoint
CREATE INDEX "idx_taj_rule_definitions_meeting" ON "taj_rule_definitions" USING btree ("meeting_letter_id");--> statement-breakpoint
CREATE INDEX "idx_taj_rule_definitions_trigger" ON "taj_rule_definitions" USING btree ("trigger_category");--> statement-breakpoint
CREATE INDEX "idx_taj_rule_definitions_metadata" ON "taj_rule_definitions" USING gin ("condition_metadata");--> statement-breakpoint
CREATE INDEX "idx_taj_rules_parent" ON "taj_rules" USING btree ("parent_rule_slug");--> statement-breakpoint
CREATE INDEX "idx_taj_rules_category" ON "taj_rules" USING btree ("category","sort_order");--> statement-breakpoint
CREATE INDEX "idx_user_follows_following" ON "user_follows" USING btree ("following_id");--> statement-breakpoint
CREATE INDEX "idx_user_profiles_username" ON "user_profiles" USING btree ("username");