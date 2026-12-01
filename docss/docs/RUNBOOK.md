# Runbook — Production Failure Playbook

Audience: the person paged when production misbehaves. Triage order: **stabilize → diagnose → correct → communicate**. For any action touching results, payments or personal data, record what you did (and why) in the incident log; most of these actions are themselves audited system events.

Generic first steps for any incident:

1. Check `GET /api/v1/health` and container status (`docker ps` / platform dashboard).
2. Check recent deploys (did a release just ship?) — if yes and behavior regressed, roll back per `docs/DEPLOYMENT.md` → Rollback before deep debugging.
3. Pull structured logs for the affected module (`src/<module>`) around the failure window.
4. Check the audit log (`/audit-logs`, Super Admin) for what actually changed.

## 1. Portal down / 5xx spike

- **Symptoms**: health failing, widespread 500s, login failures.
- **Diagnose**: app container logs; DB connectivity (`DATABASE_URL` host reachable? connection-pool exhaustion?); recent migration (a failed `migrate deploy` leaves the old image running — check release notes).
- **Correct**: restart app service; if DB unreachable, follow §2; if a deploy broke it, roll back the image.

## 2. Database pressure / saturation

- **Symptoms**: slow dashboards, timeouts, `too many connections`.
- **Diagnose**: connection count vs pool size; slow-query log (candidates: attendance summaries across semesters, eligibility recomputation over full cohorts, report exports without pagination limits).
- **Correct**: kill long-running ad-hoc queries only (never student-facing transactions mid-flight); scale connection pool; add missing indexes flagged by the slow log; if disk is full (WAL/backup backlog), free backup staging space first.

## 3. Payment / webhook failures (PRD §2.5)

- **Symptoms**: students paid but dues show unpaid; receipts missing; failed transactions spiking.
- **Diagnose**: gateway dashboard vs `fee_transactions` (status `pending`/`failed`); webhook delivery logs — signature failures mean misconfigured webhook secret; duplicates mean idempotency bypass.
- **Correct**:
  - Never manually edit transactions (immutable). Reconcile via the gateway's reconciliation report and let the webhook replay (idempotent by event id) settle states.
  - If the gateway is down: payment initiation fails closed — that is correct; announce via circular, do not disable validation.
  - Escalate to the gateway provider with transaction references.
- **Communicate**: affected students get fee-status notifications after reconciliation.

## 4. Hall-ticket generation failure (PRD §3.1, §3.3)

- **Symptoms**: generation job errors; eligible students missing tickets; seating conflicts reported.
- **Diagnose**: eligibility engine logs (re-check step); scheduling engine conflict reports (room capacity exceeded, elective clash across slots); registration data completeness.
- **Correct**: fix data (room capacity, missing allocation) and re-run generation — generation is repeatable and only produces tickets for students whose latest eligibility re-check passed; flagged students' reasons remain visible to EXAMINATION staff. Do not override eligibility manually except through the authorized override path, which is audited (PRD §6).

## 5. Result publication incident (PRD §3.4)

- **Symptoms**: wrong marks visible, memo generated for wrong exam, premature publication.
- **This is the highest-sensitivity incident.** Procedure:
  1. Freeze: do not edit marks directly.
  2. If publication was premature/partial: unpublish via the results state machine (EXAMINATION role, audited) — the student-facing memo disappears; if any student already saw data, note it.
  3. Correct data through the marks entry/import + re-validation path.
  4. Re-approve and re-release; publish a corrective circular (PRD §3.4 requires the announcement to accompany release).
  5. Super Admin reviews the audit trail (who approved, when) — if the wrong actor published, revoke permissions via role management.
- **Communicate**: corrective circular + in-portal notification to affected students.

## 6. Notification storm / failed delivery (PRD §4)

- **Symptoms**: duplicate notifications; students missing result-availability alerts.
- **Diagnose**: circular targeting (role/course/branch/semester/batch/student) — over-broad targeting duplicates; delivery-status records show channel failures (push/SMS/email per configured channels).
- **Correct**: fix targeting on future sends; for critical announcements (results, hall tickets) also rely on the in-portal channel, which always works; re-send is idempotent per notification record.

## 7. Backup restore (PRD §6)

- Trigger: data corruption, bad migration, ransomware-type event.
- **Approval required** — destructive operation. Steps:
  1. Stop app writes (maintenance page).
  2. Restore latest healthy backup / PITR target (before the corruption window).
  3. Re-apply `prisma migrate deploy` to expected schema version.
  4. Verify: health, RBAC login per role, audit log continuity, spot-check recent attendance/results/fee records with staff.
  5. Resume; document the lost-write window and notify affected workflows (e.g. re-collect attendance marked during the window).

## 8. Escalation & contacts

| Role | Contact |
|---|---|
| System owner (institution) | *[to be filled]* |
| Ops/on-call | *[to be filled]* |
| Examination Department (results incidents) | *[to be filled]* |
| Payment gateway support | *[provider TBD — PRD §8]* |
| Database/hosting provider | *[per ADR-0005]* |
