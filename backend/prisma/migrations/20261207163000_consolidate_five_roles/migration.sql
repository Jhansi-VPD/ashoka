-- Ashoka CMS Role Consolidation: 7 roles -> 5 roles (STUDENT, FACULTY, EXAMINATION, ACCOUNTS, SUPER_ADMIN)
-- Preserves all user IDs, emails, password hashes, profile links, timestamps, and historical AuditLog records.

-- 1. Migrate existing COLLEGE_ADMIN / EXAM_ADMIN users to SUPER_ADMIN
UPDATE "User"
SET
  "role" = 'SUPER_ADMIN',
  "permissions" = CASE
    WHEN "permissions" @> ARRAY['system.manage']::TEXT[] THEN "permissions"
    ELSE ARRAY[
      'student.view',
      'student.create',
      'student.sensitive.read',
      'faculty.manage',
      'faculty.allocate',
      'academic.configure',
      'attendance.monitor',
      'attendance.approve',
      'request.approve',
      'results.approve',
      'results.publish',
      'fee.oversight',
      'user.manage',
      'system.manage'
    ]::TEXT[]
  END
WHERE "role"::text IN ('COLLEGE_ADMIN', 'EXAM_ADMIN');

-- 2. Rewrite Notification.targetRoles before enum type swap (replace old admin roles with SUPER_ADMIN and deduplicate)
UPDATE "Notification"
SET "targetRoles" = COALESCE(
  (
    SELECT array_agg(DISTINCT (
      CASE
        WHEN x::text IN ('COLLEGE_ADMIN', 'EXAM_ADMIN') THEN 'SUPER_ADMIN'
        ELSE x::text
      END
    )::"UserRole")
    FROM unnest("targetRoles") AS x
  ),
  ARRAY[]::"UserRole"[]
)
WHERE 'COLLEGE_ADMIN' = ANY("targetRoles") OR 'EXAM_ADMIN' = ANY("targetRoles");

-- 3. Replace PostgreSQL UserRole enum cleanly without subquery in ALTER USING
CREATE TYPE "UserRole_new" AS ENUM ('STUDENT', 'FACULTY', 'EXAMINATION', 'ACCOUNTS', 'SUPER_ADMIN');

ALTER TABLE "User"
  ALTER COLUMN "role" TYPE "UserRole_new"
  USING ("role"::text::"UserRole_new");

ALTER TABLE "Notification"
  ALTER COLUMN "targetRoles" TYPE "UserRole_new"[]
  USING ("targetRoles"::text[]::"UserRole_new"[]);

DROP TYPE "UserRole";
ALTER TYPE "UserRole_new" RENAME TO "UserRole";
