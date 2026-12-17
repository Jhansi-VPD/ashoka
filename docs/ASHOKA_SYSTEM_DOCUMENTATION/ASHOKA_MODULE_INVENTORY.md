# Ashoka CMS - Module Inventory

## Backend Modules (from AppModule)
1. Auth - authentication, JWT, refresh tokens, role guards
2. Students - student profiles, enrolment, import, status history
3. Academics - academic years, courses, branches, semesters, subjects
4. Academic Calendar - calendar generation, events, holidays, approvals
5. Faculty - faculty profiles, allocations, subject expertise
6. Attendance - sessions, records, adjustments, approvals, reports
7. Requests - student and faculty requests
8. Examinations - exam planning, sessions, seating, question papers, grace marks, malpractice, photocopies, remuneration
9. Results - marks processing, verification, publication, memos
10. Fees - fee structures, student fees, payments, receipts, extensions
11. Notifications - in-app notifications and delivery tracking
12. Reports - report generation and history
13. Admin - admin provisioning and oversight
14. Timetables - class timetables, periods, versions, approvals, import, auto-generation
15. Assignments - internal assessment components and marks
16. Curriculum - curriculum structure, electives, syllabus
17. Assessments - assessments and marks
18. Evaluation - evaluation batches
19. Invigilation - invigilation duties and swaps
20. Queries - student queries and replies
21. Portal Sync - portal workspace state synchronization
22. Storage - file storage and downloads
23. Audit - audit logging

## Dashboards
- Super Admin (/admin)
- Examination (/examination)
- Accounts (/accounts)
- Faculty (/faculty)
- Student (/student)

## Database
- 160 Prisma models covering all domains above.
```