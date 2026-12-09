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
-- NOTE (fixed during P4-03 deployment): operate on text[] first, then cast the
-- fully-mapped array. The previous version cast inside array_agg, which made
-- PostgreSQL evaluate the enum cast before the CASE mapping and fail with
-- invalid input value for enum "UserRole": "COLLEGE_ADMIN".
UPDATE "Notification"
SET "targetRoles" = COALESCE(
  (
    SELECT array_agg(DISTINCT mapped)::"UserRole"[]
    FROM (
      SELECT CASE
        WHEN v IN ('COLLEGE_ADMIN', 'EXAM_ADMIN') THEN 'SUPER_ADMIN'
        ELSE v
      END AS mapped
      FROM unnest("targetRoles"::text[]) AS v
    ) AS mapped_roles
  ),
  ARRAY[]::"UserRole"[]
)
WHERE 'COLLEGE_ADMIN' = ANY("targetRoles"::text[]) OR 'EXAM_ADMIN' = ANY("targetRoles"::text[]);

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
