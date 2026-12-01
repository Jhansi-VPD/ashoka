# End-to-end tests

Playwright scenarios against a seeded, policy-configured database — the golden paths from `docs/TESTING.md` §4, mapped to PRD workflows:

1. Faculty marks attendance → student sees subject-wise record + percentage (PRD §3.1.1–2).
2. Exam registration: ineligible blocked with reason; eligible gets hall ticket after re-check (PRD §3.1.4–6).
3. Timetable generate → approve → publish → student sees dates/shift/venue/seat; no double-booking (PRD §3.3).
4. Marks import → validate → approve → publish → student sees memo + notification + circular (PRD §3.4).
5. Elective change request → approve → effective-date enrolment; old attendance preserved under original subject (PRD §3.2).
6. Supplementary registration with fee validation → hall ticket → result in history (PRD §3.5).
7. Fee payment (mock gateway) → receipt + due cleared; failure path visible to ACCOUNTS (PRD §2.5).

## Rules

- Dedicated seeded database; never production.
- Include RBAC spot-checks in the browser (e.g. a direct URL fetch of another student's memo fails).
- Runs locally via Playwright config; CI inclusion decided when the app lands.
