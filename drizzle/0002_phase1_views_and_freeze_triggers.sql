-- Custom migration: pending_offline_deletions view & frozen pilot verse/target triggers

CREATE OR REPLACE VIEW "public"."pending_offline_deletions" AS
SELECT
  rei."id",
  rei."export_id",
  rei."submission_id",
  rei."export_file_ref",
  rei."exported_at",
  rei."offline_copy_deleted_at"
FROM "public"."research_export_items" AS rei
LEFT JOIN "public"."submissions" AS s
  ON s."id" = rei."submission_id"
LEFT JOIN LATERAL (
  SELECT c."action"
  FROM "public"."consents" AS c
  WHERE c."user_id" = s."student_id"
    AND c."consent_type" = 'student_tier2_ai_research'
  ORDER BY c."created_at" DESC, c."id" DESC
  LIMIT 1
) AS latest_t2 ON TRUE
WHERE rei."offline_copy_deleted_at" IS NULL
  AND (
    rei."submission_id" IS NULL
    OR latest_t2."action" IS DISTINCT FROM 'granted'
  );

CREATE OR REPLACE FUNCTION "public"."prevent_frozen_pilot_verse_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD."frozen_at" IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot % frozen pilot_verse % (frozen_at=%)',
      TG_OP, OLD."verse_key", OLD."frozen_at";
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "trg_prevent_frozen_pilot_verse_mutation" ON "public"."pilot_verses";
CREATE TRIGGER "trg_prevent_frozen_pilot_verse_mutation"
  BEFORE UPDATE OR DELETE ON "public"."pilot_verses"
  FOR EACH ROW
  EXECUTE FUNCTION "public"."prevent_frozen_pilot_verse_mutation"();

CREATE OR REPLACE FUNCTION "public"."prevent_frozen_pilot_target_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_verse_id uuid;
  v_frozen_at timestamp with time zone;
BEGIN
  v_verse_id := COALESCE(NEW."pilot_verse_id", OLD."pilot_verse_id");

  SELECT "frozen_at"
  INTO v_frozen_at
  FROM "public"."pilot_verses"
  WHERE "id" = v_verse_id;

  IF v_frozen_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot % pilot_verse_target for frozen pilot_verse % (frozen_at=%)',
      TG_OP, v_verse_id, v_frozen_at;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "trg_prevent_frozen_pilot_target_mutation" ON "public"."pilot_verse_targets";
CREATE TRIGGER "trg_prevent_frozen_pilot_target_mutation"
  BEFORE INSERT OR UPDATE OR DELETE ON "public"."pilot_verse_targets"
  FOR EACH ROW
  EXECUTE FUNCTION "public"."prevent_frozen_pilot_target_mutation"();
