# Doppel R1 Assignment Submission — Monthly Salary & Bill Reminder System

## 1. My Understanding of the Problem

Users need a reliable way to track recurring monthly household and personal payments such as domestic staff salaries (cook, cleaner, driver, dog-walker), house rent, and variable monthly utility bills (electricity).

The core engineering challenge is **not** simple CRUD — it is building a timezone-accurate recurring scheduling and notification pipeline that:
- Handles variable month lengths (28/29/30/31 days), leap years, and local IANA timezones accurately while storing UTC timestamps.
- Separates **recurring schedule definitions** (`Reminder`) from **monthly billing settlements** (`PaymentOccurrence`) so marking a month paid never breaks next month's schedule and prevents duplicate payments.
- Avoids in-memory `setTimeout` timers per user/reminder, instead using a durable database-driven scheduling engine + queue architecture capable of scaling horizontally to 1 million users (~6 million reminders).

---

## 2. My Proposed Architecture

I separated the system into four independent tiers:
1. **React + Vite + Tailwind Frontend**: Communicates exclusively with REST JSON APIs using Axios and JWT bearer tokens.
2. **Stateless Express + TypeScript API Server**: Handles authentication, validation, reminder CRUD, payment recording, history queries, and dashboard aggregations.
3. **MongoDB (Data + Outbox Store)**: Persists users, reminders, monthly payment occurrences, notification outbox events, and notification delivery logs with targeted compound indexes.
4. **Background Processing Layer (Scheduler + Outbox Dispatcher + Redis/BullMQ + Worker)**:
   - **Scheduler** polls MongoDB on a process-level interval using an indexed query for active due reminders, claims each reminder atomically with a short lease, idempotently writes `PaymentOccurrence` and `NotificationOutbox` records, and advances `nextRunAt` to the next month.
   - **Outbox Dispatcher** reads pending outbox events and enqueues lightweight jobs into **BullMQ (Redis)** with deterministic job IDs.
   - **Notification Workers** consume jobs concurrently with rate limiting and exponential backoff, perform final safety checks (reminder active, not deleted, not already paid, not already delivered), execute the `NotificationProvider`, and write delivery logs.

---

## 3. CRUD Operations and API Design

All endpoints enforce JWT authentication (except `/register`, `/login`, `/health`), input validation via Zod, ownership checks (`reminder.userId === req.user.id`), invalid `ObjectId` guards, and uniform JSON response envelopes (`{ success, message, data }` / `{ success: false, message, code }`):

- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/me` (profile/timezone settings).
- **Reminders**:
  - `POST /api/reminders`: Validates fields, supports `amount: null` for variable bills, computes initial UTC `nextRunAt`.
  - `GET /api/reminders`: Supports search, category filter, schedule status filter, current-month payment status filter (`PAID`/`PENDING`/`OVERDUE`), sorting (`nextRunAt`, `amount`, `title`), and pagination.
  - `GET /api/reminders/:id`, `PUT /api/reminders/:id`: Ownership-checked fetch and update; recalculates `nextRunAt` when `dueDay`, `reminderTime`, `timezone`, or `status` changes while preserving historical occurrences.
  - `PATCH /api/reminders/:id/status`: Pauses or resumes a reminder (recomputing `nextRunAt` on resume).
  - `DELETE /api/reminders/:id`: Soft-deletes (`deletedAt`) so future schedules stop immediately while historical payments remain queryable.
- **Payments & Dashboard**:
  - `PATCH /api/reminders/:id/pay`: Settles a billing month (`YYYY-MM`), requires `amountPaid` for variable bills, rejects duplicates with `409 ALREADY_PAID`, and leaves the recurring reminder active.
  - `GET /api/reminders/:id/history` & `GET /api/payments/history`: Per-reminder and paginated global payment history.
  - `GET /api/dashboard/summary`: Aggregated counts, known fixed monthly total (excluding variable bills), upcoming reminders, recent payments, and recent worker delivery records.
- **Health**: `GET /api/health` probes MongoDB and Redis status.

---

## 4. Database Design

- **`users`**: `name`, unique `email`, `passwordHash` (`select: false`), `timezone`.
- **`reminders`**: `userId`, `title`, `category`, `personName`, `description`, nullable `amount`, `currency`, `dueDay`, `reminderTime`, `timezone`, `frequency`, `notificationChannel`, `status`, `nextRunAt`, `lockedUntil`, `lockToken`, `scheduleVersion`, `deletedAt`.
  - Key indexes: `{ status: 1, nextRunAt: 1 }`, `{ status: 1, deletedAt: 1, nextRunAt: 1, lockedUntil: 1 }`, `{ userId: 1, nextRunAt: 1 }`, `{ userId: 1, deletedAt: 1, nextRunAt: 1 }`, `{ userId: 1, deletedAt: 1, category: 1, status: 1 }`.
- **`paymentoccurrences`**: `userId`, `reminderId`, `occurrenceKey` (`YYYY-MM`), `dueDate`, `amountDue`, `amountPaid`, `currency`, `status` (`PENDING`, `PAID`, `OVERDUE`, `SKIPPED`), `paidAt`, `notes`.
  - Unique compound index `{ reminderId: 1, occurrenceKey: 1 }` prevents duplicate payments for the same billing month.
- **`notificationoutboxes`**: `reminderId`, `userId`, `occurrenceKey`, `notificationType`, `channel`, `payload`, `scheduleVersion`, `stagingLockToken`, `status` (`STAGING`, `PENDING`, `PROCESSING`, `DISPATCHED`, `SKIPPED`, `FAILED`), `attempts`, `lockedAt`, `lastError`.
  - Unique compound index `{ reminderId: 1, occurrenceKey: 1, notificationType: 1 }` ensures one outbox record per reminder occurrence.
- **`notificationdeliveries`**: `outboxId`, `reminderId`, `userId`, `occurrenceKey`, `channel`, `status`, `providerName`, `providerMessageId`, `errorMessage`, `sentAt`, `attempts`.
  - Unique compound index `{ reminderId: 1, occurrenceKey: 1, channel: 1 }` prevents duplicate delivery records per occurrence and channel.

---

## 5. Why I Selected Each Technology / Service

- **Express + TypeScript + Zod**: Clean separation between validation, controllers, services, and error middleware with strict static typing.
- **MongoDB + Mongoose**: Natural fit for reminder + occurrence + outbox models; compound indexes support both user-scoped paginated reads and global time-ordered scheduler scans.
- **Luxon**: Correctly handles IANA timezones, DST rules, and month-length clamping (`daysInMonth`) before converting to UTC.
- **Redis + BullMQ**: Provides durable, persistent queuing with built-in exponential backoff retries, worker concurrency, provider rate limiting, and deterministic `jobId` deduplication—without tying up API servers or MongoDB with polling workers.
- **React + Vite + Tailwind + Axios**: Fast, clean SaaS UI with responsive layout and centralized auth error handling.

---

## 6. Monthly Scheduling Workflow

1. When a reminder is created/updated/resumed, `calculateNextRunDate(reminder, now)` evaluates the due timestamp in the reminder's local IANA timezone:
   - Clamps `dueDay` to the target month's actual days (`Math.min(dueDay, daysInMonth)`), handling Jan 31 -> Feb 28/29 -> Mar 31 -> Apr 30 without day drift.
   - If the local due moment is strictly after `now`, schedules this month; otherwise advances to next month and re-clamps `dueDay`.
   - Converts the result to UTC in `nextRunAt`.
2. The scheduler runs periodically, querying `{ status: 'ACTIVE', deletedAt: null, nextRunAt: { $lte: now } }` in batches (`limit: 100`).
3. It acquires an atomic 30s lease with a unique `lockToken` (`findOneAndUpdate`), checks `scheduleVersion`, idempotently writes `PaymentOccurrence` and a `STAGING` `NotificationOutbox` event (skipping if that month is already `PAID`), atomically advances `nextRunAt` only if `lockToken` and `scheduleVersion` still match, and then promotes `STAGING -> PENDING`. User edits/pauses/deletes increment `scheduleVersion` without clearing `lockedUntil`, ensuring an in-flight scheduler aborts cleanly rather than emitting stale notifications or overwriting newer user edits.
4. The outbox dispatcher recovers any orphaned `STAGING` rows (>35s old) from crashed schedulers when `nextRunAt` has already advanced, and publishes `PENDING` outbox rows to BullMQ using deterministic job IDs (`reminder_<id>_<YYYY-MM>_<type>`).
5. The worker checks that the reminder is still active/non-deleted, unpaid, and not already delivered, calls `NotificationProvider.send()`, and stores the outcome in `NotificationDeliveries`.

---

## 7. How I Would Scale to 1 Million Users

At **1M users × 6 reminders = ~6M reminders**:
- **API Scaling**: Stateless Express instances behind a load balancer; every user query is scoped by `userId` and backed by compound indexes with pagination (`skip/limit` or cursor pagination at larger page depths).
- **Scheduler Partitioning & Batching**: Because the scheduler queries `{ status: 1, deletedAt: 1, nextRunAt: 1 }` for `nextRunAt <= now` in bounded batches, it only scans the tiny fraction of reminders due in the current time window rather than all 6M documents. Multiple scheduler instances safely share work via atomic `lockedUntil` conditional updates (and at higher scale can partition by `userId` hash prefix or dedicated shard keys).
- **Spike Absorption via Redis/BullMQ**: Monthly spikes (e.g., 9:00 AM IST on the 1st and 5th) are buffered in Redis queues while BullMQ workers drain them smoothly under controlled concurrency and rate limits.
- **Database & Cache Evolution**: Move from single-node MongoDB/Redis to a MongoDB Replica Set (and hash-shard on `userId` if working set outgrows primary RAM) and Redis Cluster / Sentinel for high availability, paired with structured logging and queue lag alerts.

---

## 8. Validation and Error Handling

- Zod validates every request body and query parameter (`dueDay` 1–31, valid `HH:mm`, valid IANA timezone via `IANAZone.isValidZone`, positive or null `amount`, valid category/currency).
- `assertValidObjectId` catches malformed MongoDB IDs early (`400 INVALID_OBJECT_ID`).
- Centralized Express error middleware converts `AppError`, malformed JSON, Mongoose cast/validation errors, and `E11000` conflicts into standardized JSON error responses without leaking internal traces or sensitive credentials.

---

## 9. Reliability, Retries, and Duplicate Prevention

- **Duplicate Payment Prevention**: Checked in service logic (`409 ALREADY_PAID`) and enforced atomically in MongoDB via unique index `{ reminderId: 1, occurrenceKey: 1 }`.
- **Duplicate Scheduler & Race Prevention**: Atomic lease acquisition (`lockToken` + `lockedUntil`) combined with `scheduleVersion` optimistic fencing prevents concurrent schedulers from double-claiming and ensures user updates/pauses/deletes are never overwritten by stale scheduler workers. Unique index `{ reminderId: 1, occurrenceKey: 1, notificationType: 1 }` enforces at-most-one outbox row per occurrence.
- **Standalone MongoDB Consistency vs. Production Replica Set Transactions**: Because standalone MongoDB does not support multi-document transactions, writes across `PaymentOccurrence`, `NotificationOutbox`, and `Reminder` are sequential rather than wrapped in a single ACID transaction. Instead, consistency relies on two-phase `STAGING -> PENDING` outbox promotion, `lockToken` fencing, unique indexes, and idempotent crash recovery (orphan `STAGING` promotion / re-claim on lease expiry). In a production MongoDB Replica Set, wrapping those three writes inside a single `session.withTransaction(...)` block eliminates the intermediate `STAGING` recovery window with true multi-document atomicity.
- **Duplicate Job/Delivery Prevention**: Deterministic BullMQ `jobId` deduplicates enqueues, and the worker checks `NotificationDelivery` (`{ reminderId, occurrenceKey, channel }` unique index) before calling the provider.
- **Retries & Failures**: BullMQ retries transient provider errors up to 5 times with exponential backoff (`2s * 2^attempt`). Exhausted failures record `FAILED` in both `NotificationDelivery` and `NotificationOutbox` (dead-lettered for inspection).
- **Honest Delivery Guarantee**: External notification delivery is **at-least-once**, not strictly exactly-once, because a downstream email/push provider could succeed right before a network drop prevents writing the database acknowledgement.

---

## 10. What I Actually Implemented

- Complete TypeScript backend (`backend/src/`) with Express REST APIs, JWT auth, Zod validation, Luxon timezone-aware monthly calculator, atomic scheduler + outbox dispatcher, BullMQ producer & worker, and `MockNotificationProvider`.
- Complete TypeScript React + Vite + Tailwind CSS frontend (`frontend/src/`) covering Login, Register, Dashboard (with metrics, category/status filters, recent activity, worker deliveries), All Reminders (search, filter, sort, pagination), Create/Edit Reminder, Mark Paid modal, Payment History, and Settings/Timezone.
- Infrastructure files (`docker-compose.yml`, `.env.example`), CLI demo seed script, ESLint configuration, 28 backend unit/integration tests across 8 files (`vitest` + `supertest` against real MongoDB and Redis/BullMQ), and 5 frontend component/page tests (`vitest` + React Testing Library).

---

## 11. What Remains a Production Improvement

- **MongoDB Replica Set Multi-Document Transactions**: Run MongoDB as a replica set and wrap `PaymentOccurrence`, `NotificationOutbox`, and `Reminder` updates in `ClientSession` transactions for all-or-nothing multi-collection atomicity.

- **Real Notification Providers**: Implement concrete `NotificationProvider` adapters for Resend/SendGrid (email), Firebase Cloud Messaging (push), and an SMS provider using real API credentials.
- **1M-User Load Testing**: Execute distributed load tests (e.g., k6 against API + synthetic 6M reminder benchmark in MongoDB sharded cluster) to tune batch sizes, connection pools, and worker autoscaling thresholds.
- **Operational Tooling**: Add a dead-letter replay endpoint/UI, Prometheus `/metrics` endpoint, OpenTelemetry tracing, and advance-notice reminder offsets (e.g., 2 days before due date).
