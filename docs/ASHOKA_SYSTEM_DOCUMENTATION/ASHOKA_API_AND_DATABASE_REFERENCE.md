# Ashoka CMS - API and Database Reference

## Base Path
All endpoints use the global prefix `/api/v1`.

## Authentication
- JWT access token required on most routes.
- Refresh token endpoint for renewal.
- Role and permission guards enforce access.

## Controller Locations
Controllers are co-located inside module files:
- Auth: backend/src/auth/auth.controller.ts -> /auth
- Students: backend/src/students/students.module.ts -> /students
- Academics: backend/src/academics/academics.module.ts
- Timetables: backend/src/timetables/timetables.module.ts -> /timetables
- Examinations: backend/src/examinations/*.controller.ts
- Fees: backend/src/fees/fees.module.ts
- Attendance: backend/src/attendance/attendance.module.ts
- Notifications: backend/src/notifications/notifications.module.ts
- Reports: backend/src/reports/reports.module.ts -> /reports
- Storage: backend/src/common/storage.module.ts -> /files

## Database
- 160 Prisma models. See backend/prisma/schema.prisma for full definitions and relationships.
- Key models: User, Student, Faculty, Subject, Batch, Branch, Course, Semester, AcademicYear, ClassTimetableVersion, ClassTimetableEntry, TimetablePeriod, Notification, etc.

## Timetable API (verified)
- GET /timetables/workspace - overview counts
- GET /timetables/config - period configuration
- POST /timetables/versions/:id/validate - conflict validation
- POST /timetables/versions/:id/submit - submit for approval
- POST /timetables/versions/:id/approve - approve
- POST /timetables/versions/:id/publish - publish
```