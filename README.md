# PayPulse — Monthly Salary & Bill Reminder System

A full-stack, timezone-aware monthly recurring payment and reminder system built for households and individuals to track recurring obligations such as domestic staff salaries (cook, cleaner, driver, dog-walker), house rent, and variable utility bills (electricity).

Designed with a decoupled scheduling, outbox, and Redis/BullMQ worker pipeline capable of scaling horizontally toward 1 million users (~6 million recurring reminders).

---

## 1. Project Overview

PayPulse manages recurring monthly payments from creation through notification dispatch and monthly payment settlement:
- Users configure monthly reminders in their local **IANA timezone** (e.g., `Asia/Kolkata`), and the backend computes and stores the next due trigger in **UTC**.
- A separate **Scheduler + Outbox Dispatcher** process claims due reminders atomically in batches, writes idempotent payment occurrences and outbox events, advances `nextRunAt` to the following month, and publishes lightweight jobs to **Redis / BullMQ**.
- Separate **Notification Worker** processes consume BullMQ jobs with rate limiting, concurrency control, exponential backoff retries, and idempotency checks before invoking the configured `NotificationProvider` (`MockNotificationProvider` in this MVP).

---

## 2. Problem Statement

People routinely manage recurring monthly financial obligations across multiple dates, amounts, and payees:
- Fixed monthly staff salaries (cook, cleaner, driver, dog-walker)
- Fixed housing expenses (rent)
- Variable monthly utility bills (electricity, where the exact billed amount is unknown until the bill arrives)

A naive scheduler using per-reminder `setTimeout` timers or in-memory cron jobs fails on process restarts, cannot scale to millions of reminders, and breaks across month lengths, leap years, and timezones. This project implements a durable, database-backed, timezone-aware monthly scheduling architecture.

---

## 3. Features

- **JWT Authentication & User Settings**: Secure registration/login (`bcryptjs` + JWT) and configurable default IANA timezone (`GET/PATCH /api/auth/me`).
- **Reminder CRUD**: Create, view, search, filter, sort, paginate, edit, pause/resume, and soft-delete recurring monthly reminders.
- **Variable Bill Support**: Supports nullable `amount` (e.g., electricity bills) excluded from fixed monthly totals, requiring actual `amountPaid` upon settlement.
- **Payment Settlement & Duplicate Prevention**: Mark any billing month (`YYYY-MM`) as `PAID` with actual amount paid and notes, while preserving the active recurring reminder for future months. Unique compound index prevents duplicate payment records per reminder and month.
- **Payment History**: Per-reminder and global paginated history displaying billing month, due date, expected vs. paid amount, status, and settlement timestamp (retained even after soft-deleting a reminder).
- **Dashboard Summary**: Live counts for total, active, upcoming, paid, pending, and overdue payments, fixed monthly total, recent payment activity, and recent worker delivery logs.
- **Decoupled Scheduling Pipeline**: Indexed UTC `nextRunAt` polling + fenced `lockToken` lease & `scheduleVersion` optimistic concurrency + idempotent `STAGING -> PENDING` Outbox pattern + Redis/BullMQ queue + idempotent worker.

---

## 4. Architecture Diagram

```mermaid
flowchart LR
  UI["React + Vite + Tailwind UI"] -->|"REST JSON + JWT"| API["Express TypeScript API"]
  API -->|"CRUD / Queries"| MONGO[("MongoDB")]

  SCHED["Scheduler Process"] -->|"1. Atomic lease claim on active due reminders"| MONGO
  SCHED -->|"2. Create PaymentOccurrence & NotificationOutbox"| MONGO
  SCHED -->|"3. Advance nextRunAt in UTC"| MONGO

  DISP["Outbox Dispatcher"] -->|"4. Claim PENDING outbox rows"| MONGO
  DISP -->|"5. Enqueue deterministic jobId"| REDIS[("Redis + BullMQ Queue")]

  WORKER["Notification Worker Pool"] -->|"6. Consume jobs with concurrency & rate limit"| REDIS
  WORKER -->|"7. Verify active, unpaid, not already delivered"| MONGO
  WORKER -->|"8. Send via NotificationProvider interface"| PROV["MockNotificationProvider / FCM / Resend"]
  WORKER -->|"9. Persist delivery outcome"| MONGO
```

---

## 5. Technology Stack & Reasoning

| Layer | Technology | Why Selected |
| :--- | :--- | :--- |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Axios, React Router | Fast typed SPA development, clean utility styling, centralized JWT request/401 handling via Axios interceptors. |
| Backend API | Node.js, Express, TypeScript, Zod, Helmet | Lightweight, high-throughput I/O runtime with strict schema validation, centralized error handling, and security headers. |
| Database | MongoDB + Mongoose | Flexible document storage for reminder metadata & outbox payloads, with rich compound indexes (`{ status, nextRunAt }`, unique `(reminderId, occurrenceKey)`). |
| Date / Timezone | Luxon (`DateTime`, `IANAZone`) | Reliable IANA timezone conversions, month-length clamping, and DST-aware local-to-UTC timestamp calculation without mutating dates. |
| Queue / Background | Redis + BullMQ | Persistent Redis-backed job queue supporting deterministic `jobId` deduplication, exponential backoff retries, worker concurrency, and rate limiting. |
| Auth & Security | `bcryptjs`, `jsonwebtoken`, `express-rate-limit` | Salted adaptive password hashing, stateless JWT API authentication, and brute-force protection on auth endpoints. |
| Testing | Vitest + Supertest | Fast TypeScript-native test runner with HTTP integration testing against real MongoDB and Redis/BullMQ instances. |

---

## 6. Database Schema Explanation

1. **`users`**: Stores `name`, unique lowercase `email`, `passwordHash` (`select: false`), and default `timezone`.
   - Index: `{ email: 1 }` (unique).
2. **`reminders`**: Stores reminder details (`title`, `category`, `personName`, `description`, nullable `amount`, `currency`, `dueDay`, `reminderTime`, `timezone`, `frequency`, `notificationChannel`, `status`, `nextRunAt`, `lockedUntil`, `lockToken`, `scheduleVersion`, `deletedAt`).
   - Indexes:
     - `{ status: 1, nextRunAt: 1 }` (core due-reminder index)
     - `{ status: 1, deletedAt: 1, nextRunAt: 1, lockedUntil: 1 }` (scheduler lease-safe polling)
     - `{ userId: 1, nextRunAt: 1 }` (user schedule lookup)
     - `{ userId: 1, deletedAt: 1, nextRunAt: 1 }` (user dashboard & upcoming sort)
     - `{ userId: 1, deletedAt: 1, category: 1, status: 1 }` (filtered user queries)
3. **`paymentoccurrences`**: Tracks each monthly billing cycle (`occurrenceKey` formatted `YYYY-MM`, `dueDate`, `amountDue`, `amountPaid`, `status`, `paidAt`, `notes`).
   - Unique compound index: `{ reminderId: 1, occurrenceKey: 1 }` prevents duplicate payment records for the same month.
   - Query indexes: `{ userId: 1, occurrenceKey: 1, status: 1 }` and `{ userId: 1, dueDate: -1 }`.
4. **`notificationoutboxes`**: Stores staged/pending/dispatched notification events (`occurrenceKey`, `notificationType`, `channel`, lightweight `payload`, `scheduleVersion`, `stagingLockToken`, `status` in `STAGING | PENDING | PROCESSING | DISPATCHED | SKIPPED | FAILED`, `attempts`, `lockedAt`, `lastError`).
   - Unique compound index: `{ reminderId: 1, occurrenceKey: 1, notificationType: 1 }` prevents duplicate outbox events.
   - Poll index: `{ status: 1, createdAt: 1 }`.
5. **`notificationdeliveries`**: Records worker execution outcomes (`status`, `providerName`, `providerMessageId`, `errorMessage`, `sentAt`, `attempts`).
   - Unique compound index: `{ reminderId: 1, occurrenceKey: 1, channel: 1 }` prevents duplicate deliveries per occurrence and channel.
   - History index: `{ userId: 1, createdAt: -1 }`.

---

## 7. API Documentation

All endpoints return JSON in the standard envelope:
- Success: `{ "success": true, "message": "...", "data": { ... } }`
- Error: `{ "success": false, "message": "...", "code": "ERROR_CODE" }`

### Authentication
- `POST /api/auth/register` — Register a new user (`name`, `email`, `password`, `timezone`).
- `POST /api/auth/login` — Authenticate and receive a JWT token.
- `GET /api/auth/me` — Fetch authenticated user profile (Bearer token).
- `PATCH /api/auth/me` — Update `name` or default `timezone`.

### Reminders CRUD (Protected)
- `POST /api/reminders` — Create a monthly reminder and compute initial UTC `nextRunAt`.
- `GET /api/reminders` — Paginated list supporting `search`, `category`, `status`, `paymentStatus`, `sortBy`, `sortOrder`, `page`, `limit`.
- `GET /api/reminders/:id` — Fetch single reminder owned by authenticated user.
- `PUT /api/reminders/:id` — Update fields; recalculates `nextRunAt` if schedule changes while preserving payment history.
- `PATCH /api/reminders/:id/status` — Toggle `ACTIVE` / `PAUSED`; recomputes `nextRunAt` when resuming.
- `DELETE /api/reminders/:id` — Soft-delete (`deletedAt` timestamp) so future notifications stop while history remains.

### Payments, History & Health
- `PATCH /api/reminders/:id/pay` — Mark billing month (`occurrenceKey`, default current month) as `PAID` with optional `amountPaid` and `notes`. Returns `409 ALREADY_PAID` on duplicates.
- `GET /api/reminders/:id/history` — Payment history for a single reminder.
- `GET /api/payments/history` — Paginated global payment history (`occurrenceKey`, `status`, `page`, `limit`).
- `GET /api/dashboard/summary` — Summary metrics, fixed monthly totals (both aggregate and grouped per currency in `currencyTotals`), upcoming reminders, recent payments, and recent worker delivery records.
- `GET /api/health` — Checks MongoDB and Redis connectivity (`200` when healthy, `503` when degraded; exempt from API rate limiting).

Example Create Request:
```bash
curl -X POST http://localhost:5000/api/reminders \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Cook Salary",
    "category": "STAFF_SALARY",
    "personName": "Ramesh",
    "amount": 4000,
    "currency": "INR",
    "dueDay": 5,
    "reminderTime": "09:00",
    "timezone": "Asia/Kolkata",
    "frequency": "MONTHLY"
  }'
```

---

## 8. Monthly Scheduling Explanation

Implemented in `backend/src/utils/dateCalc.ts` (`calculateNextRunDate(reminder, referenceDate)`):
1. Converts `referenceDate` (UTC) into the reminder's IANA `timezone` using Luxon.
2. Evaluates `thisMonthCandidate` by clamping `dueDay` to `daysInMonth` of the local calendar month (e.g., `dueDay: 31` becomes Feb 28 in 2026, Feb 29 in leap year 2024, Apr 30 in April).
3. If `thisMonthCandidate > referenceDate`, schedules it in the current month; otherwise advances to `startOf('month').plus({ months: 1 })` and re-applies `Math.min(dueDay, daysInMonth)` so day `31` never drifts to `28` in March.
4. Converts the local timestamp back to UTC for storage in `nextRunAt`.

---

## 9. Scalability Strategy for 1 Million Users

Assuming **1,000,000 users × 6 reminders ≈ 6,000,000 active recurring reminders**:
- **Stateless Horizontal API Pods**: Express servers hold no session state (JWT auth) and paginate all queries using compound user indexes.
- **Indexed Due-Date Polling**: The scheduler queries `{ status: 'ACTIVE', deletedAt: null, nextRunAt: { $lte: now } }` backed by `{ status: 1, deletedAt: 1, nextRunAt: 1, lockedUntil: 1 }` in bounded batches (`limit: 100`). Only the active slice due right now is scanned—not all 6M rows.
- **Safe Multi-Scheduler Claiming**: Multiple scheduler replicas claim rows atomically via conditional `findOneAndUpdate` setting a short `lockedUntil` lease before writing outbox rows and advancing `nextRunAt`.
- **Outbox + BullMQ Decoupling**: Heavy notification I/O never blocks API threads or scheduler loops. Redis/BullMQ buffers traffic spikes (e.g., 1st and 5th of the month) across horizontally scaled worker processes.
- **Worker Concurrency & Provider Rate Limiting**: BullMQ workers enforce `WORKER_CONCURRENCY` and `limiter` (`WORKER_RATE_LIMIT_MAX` / `WORKER_RATE_LIMIT_DURATION_MS`) to protect downstream email/push gateways.
- **Future Production Topology**:
  - **MongoDB Replica Set + Sharding**: Shard `reminders`, `paymentoccurrences`, and `notificationdeliveries` by hashed `userId` (or compound `{ userId, _id }`) once dataset exceeds single-primary RAM/IOPS, with read preference options for analytics.
  - **Redis Cluster / Sentinel**: High-availability Redis for BullMQ persistence (`appendonly yes`).
  - **Observability**: Ship structured JSON logs to OpenTelemetry / Datadog / Grafana with queue lag, dead-letter count, and scheduler drift alerts.

*(Note: The codebase implements the horizontal patterns above; actual 1M-user load testing has not been performed in this time-boxed assignment.)*

---

## 10. Validation & Error Handling

- **Zod Schema Validation**: Enforces required `title`, valid `category`, positive `amount` (or `null`), 3-letter ISO `currency`, integer `dueDay` (1–31), 24h `HH:mm` `reminderTime`, valid IANA `timezone` via Luxon, and `MONTHLY` frequency.
- **ObjectId & Ownership Enforcement**: `assertValidObjectId` enforces a strict 24-hex ObjectId regex alongside `mongoose.Types.ObjectId.isValid` (`400 INVALID_OBJECT_ID`); service checks enforce `reminder.userId === req.user.id` (`403 FORBIDDEN`). JWT verification locks `HS256` and validates the `sub` claim before database lookup.
- **Centralized Error Middleware**: Normalizes `AppError`, malformed JSON (`400 INVALID_JSON`), oversized bodies (`413 PAYLOAD_TOO_LARGE`), Mongoose `CastError`/`ValidationError`, and Mongo `E11000` errors into consistent `{ success: false, message, code }` JSON responses without leaking stack traces or secrets.

---

## 11. Failure, Consistency & Retry Handling

- **Standalone MongoDB Consistency Model (No Multi-Document ACID Transactions)**:
  - Standalone MongoDB deployments (such as local dev or a single Docker container without a replica set) do not support multi-document transactions. Therefore, the scheduler's writes across `PaymentOccurrence`, `NotificationOutbox`, and `Reminder` are **not** executed inside a single multi-document ACID transaction.
  - Instead, consistency is achieved through **fenced leases, optimistic versioning, two-phase `STAGING -> PENDING` outbox promotion, and idempotent crash recovery**:
    1. The scheduler acquires a 30s lease with a unique `lockToken` and records `scheduleVersion`.
    2. User edits, pause/resume, and soft-deletes use conditional `$inc: { scheduleVersion: 1 }` updates and **never** clear `lockedUntil` or `lockToken`.
    3. The scheduler creates `PaymentOccurrence` (`PENDING`) and `NotificationOutbox` (`STAGING`, invisible to the dispatcher).
    4. The scheduler atomically advances `Reminder.nextRunAt` only if `lockToken`, `scheduleVersion`, `status: 'ACTIVE'`, `deletedAt: null`, and `nextRunAt` still match. If any changed, it aborts, deletes only its own `STAGING` outbox (and freshly created `PENDING` occurrence), and releases only its own `lockToken`.
    5. Only after the fenced `Reminder` advance succeeds is the outbox promoted from `STAGING` to `PENDING`.
    6. **Crash Recovery**: If a scheduler crashes before advancing `nextRunAt`, lease expiry allows a successor to adopt the `STAGING` row idempotently via unique indexes. If it crashes *after* advancing `nextRunAt` but *before* promoting `STAGING -> PENDING`, the dispatcher's orphan recovery promotes `STAGING` rows older than 35s when `Reminder.nextRunAt` has already advanced and `scheduleVersion` still matches.
- **Strengthening Production Consistency with Replica Set Transactions**:
  - When deployed on a **MongoDB Replica Set** in production, the scheduler can wrap `PaymentOccurrence` insertion, `NotificationOutbox` (`PENDING`) creation, and the fenced `Reminder.nextRunAt` update inside a single `session.withTransaction(...)` block. This provides atomic all-or-nothing durability across all three collections, removing the intermediate `STAGING` state and orphan-recovery window.
- **Outbox Stale Lock Recovery**: If a dispatcher crashes mid-enqueue, `PROCESSING` rows older than 60s are automatically reclaimed on the next dispatcher tick.
- **BullMQ Exponential Backoff**: Transient provider failures trigger up to 5 retries with exponential backoff (`2s, 4s, 8s, 16s, 32s`).
- **Dead-Letter Tracking**: After exhausting attempts, the worker updates `NotificationOutbox.status = 'FAILED'` with `lastError` and preserves the failed BullMQ job (`removeOnFail: false`) and `NotificationDelivery.status = 'FAILED'` record.
- **Idempotency & Honest Delivery Semantics**: Deterministic BullMQ job IDs (`reminder_<id>_<YYYY-MM>_<type>`), unique outbox/delivery indexes, and worker pre-send checks provide strong deduplication. External notification delivery remains **at-least-once** if a provider succeeds right before a network timeout prevents persisting the DB acknowledgement.

---

## 12. Setup Instructions

### Prerequisites
- Node.js v20+
- MongoDB 7+ and Redis 7+ (via Docker Compose or local installation)

### Start Infrastructure (Docker Compose)
```bash
docker compose up -d
```

### Install Dependencies & Configure Environment
```bash
cp .env.example .env
npm --prefix backend install
npm --prefix frontend install
```

### Seed Demo Data (Optional for Local Development)
```bash
npm run seed
```
Demo account created by `seed`:
- Email: `demo@paypulse.local`
- Password: `DemoUser123!`

---

## 13. Environment Variables

See [`.env.example`](./.env.example):
- `PORT`, `CORS_ORIGIN`, `NODE_ENV`
- `MONGODB_URI`, `REDIS_URL`
- `JWT_SECRET`, `JWT_EXPIRES_IN`
- `SCHEDULER_POLL_INTERVAL_MS`, `DISPATCHER_POLL_INTERVAL_MS`, `SCHEDULER_BATCH_SIZE`, `DISPATCHER_BATCH_SIZE`
- `WORKER_CONCURRENCY`, `WORKER_RATE_LIMIT_MAX`, `WORKER_RATE_LIMIT_DURATION_MS`
- `NOTIFICATION_PROVIDER` (`mock`)
- `VITE_API_BASE_URL`

---

## 14. Running Frontend, Backend, Scheduler & Worker

Open separate terminals (or run via root npm scripts):

1. **Backend API**:
   ```bash
   npm run dev:backend
   ```
2. **Scheduler & Outbox Dispatcher**:
   ```bash
   npm run dev:scheduler
   ```
3. **BullMQ Notification Worker**:
   ```bash
   npm run dev:worker
   ```
4. **Frontend (Vite React UI)**:
   ```bash
   npm run dev:frontend
   ```

---

## 15. Running Tests, Linting & Builds

```bash
# Run all backend and frontend tests (backend tests require MongoDB & Redis running)
npm test

# Run ESLint across backend and frontend
npm run lint

# Typecheck both backend and frontend
npm run typecheck

# Production build for backend and frontend
npm run build
```

---

## 16. Known Limitations & Future Improvements

- **Mock Notification Provider**: `MockNotificationProvider` logs and persists `MOCK_DELIVERED` records; real external delivery requires plugging in Resend/SendGrid (`EMAIL`), Firebase Cloud Messaging (`PUSH`), and Twilio (`SMS`) adapters implementing `NotificationProvider`.
- **Single-Host & Test Verification**: Automated verification covers 28 backend tests (8 test files) and 5 frontend component/page tests (1 test file) against local MongoDB and Redis (`Memurai`). Multi-million-row sharded load testing and replica-set session transactions remain production work.
- **Upcoming Enhancements**: Advance reminder lead-time (e.g., "remind 2 days before due date"), weekly/quarterly recurrences, receipt attachment uploads, and user-facing dead-letter retry controls.
