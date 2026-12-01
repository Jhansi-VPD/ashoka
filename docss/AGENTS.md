# AGENTS.md — rules for AI agents working in this repository

You (AI agent) are working on the College Management System, built from the PRD `College_Management_System_Functional_Scope_Revised.md`. Follow these rules at all times. Detailed conventions live in `.agent/rules/`; task recipes live in `.agent/workflows/`.

## Always-on rules

1. **Read first.** Load `.agent/rules/01-stack-and-structure.md` and the rules relevant to your task (coding, testing, security) before writing anything.
2. **Follow workflows.** Use the matching `.agent/workflows/*.md` recipe for: a new feature slice, a new endpoint, a new migration, a bug fix. Don't improvise the process.
3. **Never hardcode institutional policy.** Minimum attendance percentage, eligibility/rounding rules, condonation handling, elective change windows, exam scheduling constraints, marks/grading scheme, fee categories, payment gateway details, notification channels are configurable settings (PRD §8). If the institution hasn't confirmed a value, leave it unconfigured and surface an open question — do not invent a default.
4. **No hallucinated scope.** Every feature you implement must trace to a PRD section (§) or an approved issue. Cite the section in the PR. If a request contradicts the PRD, ask instead of guessing.
5. **Secrets.** Never read, print, commit or log real secrets or `.env` values. `.env.example` documents variables with placeholder values only.
6. **Personal data.** Aadhaar and emergency-contact fields: never log, never render unmasked, never seed with real values. Synthetic test data only (PRD §2.1, §6).
7. **Sensitive actions require audit logs** (PRD §6): attendance changes, elective approvals, hall-ticket overrides, marks updates, result publication, role/permission changes, settings changes. If your change adds one of these operations, wire the audit write or the PR is incomplete.
8. **Results are read-only for students** (PRD §2.4). Never add an endpoint that lets a student (or unauthorized faculty/admin role) modify marks, result records or publication state.
9. **Preserve attendance history on elective changes** (PRD §3.2): recorded attendance stays under the original subject; new-subject attendance counts from the approved effective date unless a configured transition rule says otherwise. Never silently reassign attendance records.
10. **Migrations.** Follow `.agent/workflows/new-migration.md`. Never edit an applied migration; generate a new one.
11. **Contracts stay in sync.** Changing an API, entity or permission requires updating `docs/API.md` / `docs/DATA_MODEL.md` and `CHANGELOG.md` in the same change.
12. **Verification before "done".** Run lint, typecheck and tests. If you cannot run something, say so explicitly — do not claim success.

## Environment notes

- Windows host, Git Bash shell, Node.js 24.
- Do not start a second instance of the dev server or kill processes on ports — ask the user first.
- No git commits or pushes unless the user explicitly asks.
