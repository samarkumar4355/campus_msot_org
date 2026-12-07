-- Custom SQL migration file, put your code below! --
-- The runtime role can insert rows only during the running freeze. A row lock serializes this
-- check against completion, so no writer can append data after a completed snapshot.
CREATE OR REPLACE FUNCTION protect_readiness_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_user = 'campus_app' THEN
      RAISE EXCEPTION 'Snapshots cannot be deleted' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF current_user = 'campus_app' THEN
    IF (OLD.id, OLD.label, OLD.taken_by, OLD.config_version_id, OLD.note, OLD.created_at)
       IS DISTINCT FROM
       (NEW.id, NEW.label, NEW.taken_by, NEW.config_version_id, NEW.note, NEW.created_at)
       OR OLD.hidden_at IS NOT NULL AND NEW.hidden_at IS DISTINCT FROM OLD.hidden_at
       OR OLD.hidden_by IS NOT NULL AND NEW.hidden_by IS DISTINCT FROM OLD.hidden_by
       OR OLD.status = 'complete' AND NEW.status <> 'complete'
       OR OLD.status = 'failed' AND NEW.status <> 'failed'
       OR OLD.status = 'running' AND NEW.status NOT IN ('running', 'complete', 'failed')
       OR OLD.taken_at IS NOT NULL AND NEW.taken_at IS DISTINCT FROM OLD.taken_at
       OR NEW.status = 'complete' AND NEW.taken_at IS NULL
       OR NEW.hidden_at IS NOT NULL AND (NEW.hidden_by IS NULL OR NEW.status <> 'complete')
    THEN
      RAISE EXCEPTION 'Snapshot metadata is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION require_running_readiness_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE snapshot_status text;
BEGIN
  SELECT status INTO snapshot_status FROM readiness_snapshot WHERE id = NEW.snapshot_id FOR SHARE;
  IF snapshot_status IS DISTINCT FROM 'running' THEN
    RAISE EXCEPTION 'Snapshot rows can only be inserted while running' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER readiness_snapshot_row_insert_guard BEFORE INSERT ON readiness_snapshot_row
FOR EACH ROW EXECUTE FUNCTION require_running_readiness_snapshot();
