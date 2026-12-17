# Ashoka CMS - System Architecture

## Overview
Ashoka CMS is a college management system for Ashoka Institute of Technology and Management. It has five role-based dashboards: Super Admin, Examination, Accounts, Faculty, Student.

## Stack
- Frontend: Next.js 16, React 19, TypeScript, Tailwind CSS
- Backend: NestJS 11, TypeScript
- ORM: Prisma 6
- Database: PostgreSQL (Supabase)
- Auth: JWT (access + refresh tokens), bcryptjs

## Architecture Flow
```
User Roles
   |
Frontend (Next.js / React)
   |
Backend (NestJS REST APIs)
   |
Authentication & Authorization (JWT + RolesGuard + Permissions)
   |
Business Logic / Services
   |
Prisma ORM
   |
PostgreSQL (Supabase)
```

## Integrations
- File storage module (uploads, generated documents)
- In-app notification module
- Audit logging module
- Rate limiting (throttler guard)
- Email/SMS providers: not verified in codebase

## Security
- JWT-based authentication
- Role-based access control (SUPER_ADMIN, EXAMINATION, ACCOUNTS, FACULTY, STUDENT)
- Granular permissions for non-super-admin roles
- Global exception filter for error handling
```