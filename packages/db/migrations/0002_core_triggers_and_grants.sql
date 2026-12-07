-- 0002 core triggers and grants (Phase 2, Prompt 2.3). Hand-written (drizzle-kit --custom): Drizzle
-- cannot express triggers or REVOKE. Runs as campus_owner after 0001_core_schema.
-- Rollback: local `pnpm db:reset:local && pnpm db:migrate`. In production, forward-only: a later
-- migration may DROP TRIGGER / DROP FUNCTION or re-GRANT; no data depends on these objects.

-- updated_at --------------------------------------------------------------------------------
-- Keeps updated_at correct for every UPDATE, including raw SQL (plan.md §9.1).
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER campus_set_updated_at BEFORE UPDATE ON campus
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER academic_session_set_updated_at BEFORE UPDATE ON academic_session
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER program_set_updated_at BEFORE UPDATE ON program
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER batch_set_updated_at BEFORE UPDATE ON batch
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER section_set_updated_at BEFORE UPDATE ON section
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER batch_session_year_set_updated_at BEFORE UPDATE ON batch_session_year
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER allowed_email_domain_set_updated_at BEFORE UPDATE ON allowed_email_domain
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER system_setting_set_updated_at BEFORE UPDATE ON system_setting
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER student_set_updated_at BEFORE UPDATE ON student
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER enrolment_set_updated_at BEFORE UPDATE ON enrolment
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER student_profile_set_updated_at BEFORE UPDATE ON student_profile
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER field_visibility_override_set_updated_at BEFORE UPDATE ON field_visibility_override
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER external_account_set_updated_at BEFORE UPDATE ON external_account
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- Enrolment scope (plan.md §9.4) -------------------------------------------------------------
-- 1. A section always belongs to the enrolment's batch (every row, active or history).
-- 2. An ACTIVE enrolment's batch is on the student's campus. Inactive rows are history and may
--    point at a previous campus after a transfer.
-- Rows are read FOR SHARE, so a concurrent change of the student's campus, the batch's campus or
-- the section's batch waits for this transaction (and is then checked by the triggers below).
-- Violations raise SQLSTATE 23514 (check_violation) with a named constraint.
CREATE FUNCTION enrolment_scope_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  student_campus uuid;
  batch_campus   uuid;
  section_batch  uuid;
BEGIN
  IF NEW.section_id IS NOT NULL THEN
    SELECT batch_id INTO section_batch FROM section WHERE id = NEW.section_id FOR SHARE;
    IF FOUND AND section_batch <> NEW.batch_id THEN
      RAISE EXCEPTION 'section % does not belong to batch %', NEW.section_id, NEW.batch_id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'enrolment_section_batch_check',
              TABLE = 'enrolment';
    END IF;
  END IF;

  IF NEW.is_active THEN
    SELECT campus_id INTO student_campus FROM student WHERE id = NEW.student_id FOR SHARE;
    SELECT campus_id INTO batch_campus FROM batch WHERE id = NEW.batch_id FOR SHARE;
    -- A missing student or batch is left to the foreign keys.
    IF student_campus IS NOT NULL AND batch_campus IS NOT NULL
       AND batch_campus <> student_campus THEN
      RAISE EXCEPTION 'batch % is not on the campus of student %', NEW.batch_id, NEW.student_id
        USING ERRCODE = 'check_violation', CONSTRAINT = 'enrolment_batch_campus_check',
              TABLE = 'enrolment';
    END IF;
  END IF;

  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER enrolment_scope_check
  BEFORE INSERT OR UPDATE OF student_id, batch_id, section_id, is_active ON enrolment
  FOR EACH ROW EXECUTE FUNCTION enrolment_scope_check();
--> statement-breakpoint

-- The same invariant, checked from the other side: moving a student, batch or section must not
-- leave an active enrolment pointing across campuses (or a section outside its batch).
CREATE FUNCTION student_campus_change_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM enrolment e JOIN batch b ON b.id = e.batch_id
     WHERE e.student_id = NEW.id AND e.is_active AND b.campus_id <> NEW.campus_id
  ) THEN
    RAISE EXCEPTION 'student % has an active enrolment on another campus; end it first', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'enrolment_batch_campus_check',
            TABLE = 'student';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER student_campus_change_check
  AFTER UPDATE OF campus_id ON student
  FOR EACH ROW WHEN (OLD.campus_id IS DISTINCT FROM NEW.campus_id)
  EXECUTE FUNCTION student_campus_change_check();
--> statement-breakpoint
CREATE FUNCTION batch_campus_change_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM enrolment e JOIN student s ON s.id = e.student_id
     WHERE e.batch_id = NEW.id AND e.is_active AND s.campus_id <> NEW.campus_id
  ) THEN
    RAISE EXCEPTION 'batch % has active enrolments of students on another campus', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'enrolment_batch_campus_check',
            TABLE = 'batch';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER batch_campus_change_check
  AFTER UPDATE OF campus_id ON batch
  FOR EACH ROW WHEN (OLD.campus_id IS DISTINCT FROM NEW.campus_id)
  EXECUTE FUNCTION batch_campus_change_check();
--> statement-breakpoint
CREATE FUNCTION section_batch_change_check() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM enrolment e WHERE e.section_id = NEW.id AND e.batch_id <> NEW.batch_id)
  THEN
    RAISE EXCEPTION 'section % is used by enrolments of another batch', NEW.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'enrolment_section_batch_check',
            TABLE = 'section';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER section_batch_change_check
  AFTER UPDATE OF batch_id ON section
  FOR EACH ROW WHEN (OLD.batch_id IS DISTINCT FROM NEW.batch_id)
  EXECUTE FUNCTION section_batch_change_check();
--> statement-breakpoint

-- audit_log is append-only for the runtime role (plan.md §9.11) -------------------------------
-- Migration 0000's default privileges granted SELECT, INSERT, UPDATE, DELETE; take back the last two.
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM campus_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_log TO campus_app;
