# System Context Diagram

C4-style context view of the College Management System (PRD §1, §2, §9).

```mermaid
flowchart TB
    subgraph Users["Users (PRD §2, §6, Tech Spec §13 — 7 roles)"]
        S["Student (Active / Passed-Out)<br/>(web portal + mobile app)"]
        F["Faculty"]
        CA["College Admin"]
        SA["Super Admin"]
        EC["Examination Controller"]
        EA["Examination Dept Admin"]
        A["Accounts Admin"]
    end

    subgraph CMS["College Management System (modular monolith — ADR-0001)"]
        WEB["Web portal: 5 integrated portals<br/>Student / Faculty / Admin / Exam&Results / Fee Mgmt"]
        API["REST API /api/v1<br/>7-Role RBAC + audit (src/auth, src/admin)"]
        DB[("PostgreSQL 16<br/>(ADR-0003)")]
        MOBILE["Student Mobile App<br/>(React Native/Expo — ADR-0002)"]
    end

    PG["Payment Gateway<br/>(pluggable interface — PRD §8)"]
    CHANNELS["SMS / Email / Push channels<br/>(optional — PRD §8)"]

    S -- HTTPS --> WEB
    F -- HTTPS --> WEB
    CA -- HTTPS --> WEB
    SA -- HTTPS --> WEB
    EC -- HTTPS --> WEB
    EA -- HTTPS --> WEB
    A -- HTTPS --> WEB
    S -- HTTPS --> MOBILE
    MOBILE -- REST /api/v1 --> API
    WEB --> API
    API --> DB
    API <-- signed webhooks --> PG
    API -. optional outbound .-> CHANNELS
```

Notes:

- All six user roles authenticate through the same API; authorization is enforced server-side per role and per record (PRD §6, ADR-0004).
- The payment gateway is the only external system the API *accepts* inbound traffic from (signed, idempotent webhooks — PRD §2.5).
- SMS/email/push are outbound-only, optional channels pending institutional confirmation (PRD §8); in-portal notifications always exist (PRD §4).
