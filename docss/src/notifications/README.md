# Module: notifications

## Owns

- Circulars and announcements with targeting by role, course, branch, semester, batch or individual student (PRD §4).
- Per-user in-portal notifications: examination updates, timetable/hall-ticket updates, result availability, fee reminders & payment confirmations, academic circulars (PRD §4, §7).
- Read-state tracking and delivery status where the channel supports it.

## Does NOT own

- The *content* of domain events (result publication, hall-ticket release, payment confirmations are emitted by their owning modules); delivery-channel credentials/selection (institution settings).

## Channels

- In-portal + student mobile push are in scope now (PRD §1, §4).
- SMS/email are **optional channels pending institutional confirmation** (PRD §8) — implement behind a `DeliveryChannel` interface; no channel is enabled by default.

## Public API (index.ts)

Circular publish (role-scoped authors), targeted reads, notification creation API for other modules (domain events → user notifications), read receipts.

## PRD references

§3.4.5–6 (result announcement), §4, §7 (Communications).

## Open questions

Whether SMS/email/push beyond in-portal are required (PRD §8); notification digests/preferences — not requested by PRD, do not build without confirmation.
