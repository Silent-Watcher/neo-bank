# Database Query Catalog

**Last verified:** 2026-12-02
**Legend:** Read = SELECT; Write = INSERT/UPDATE/DELETE/UPSERT.

---

## Enrollments Module (`apps/api/src/modules/enrollments/`)

### ENR-001: Get Enrollment by Internal ID (for authenticated operations)

| Field          | Value                                                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-001                                                                                                                                                                 |
| **Purpose**    | Load enrollment by internal BIGINT `id` for authenticated step submissions and progress checks.                                                                         |
| **Location**   | `enrollments.service.ts:312`, `enrollments.service.ts:409` (`getProgress`, `submitStep`)                                                                                |
| **Operation**  | Read                                                                                                                                                                    |
| **Tables**     | `enrollments`                                                                                                                                                           |
| **Filters**    | `id = :enrollmentId` (BIGINT PK)                                                                                                                                        |
| **Joins**      | None                                                                                                                                                                    |
| **Projection** | Full entity (`Enrollment` with all BaseEntity + step-data columns + `occupationId` FK)                                                                                  |
| **Ordering**   | None                                                                                                                                                                    |
| **Pagination** | Single row (PK lookup)                                                                                                                                                  |
| **Indexes**    | PK `id` (bigserial) — implicit B-tree                                                                                                                                   |
| **Notes**      | Runs inside `LockMode.PESSIMISTIC_WRITE` in `submitStep` to serialize concurrent step submissions and expiration race. Returns full entity for state machine mutations. |

### ENR-002: Get Enrollment by Phone Number (upsert/lookup)

| Field          | Value                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-002                                                                                                                                                                         |
| **Purpose**    | Find existing enrollment by canonical phone number during OTP verification (`ensureEnrollment`).                                                                                |
| **Location**   | `enrollments.service.ts:524` (`ensureEnrollment`)                                                                                                                               |
| **Operation**  | Read                                                                                                                                                                            |
| **Tables**     | `enrollments`                                                                                                                                                                   |
| **Filters**    | `phone_number = :phoneNumber` (canonical `09XXXXXXXXX`)                                                                                                                         |
| **Joins**      | None                                                                                                                                                                            |
| **Projection** | Full entity                                                                                                                                                                     |
| **Ordering**   | None                                                                                                                                                                            |
| **Pagination** | Single row (partial unique index `enrollments_phone_active_unique` guarantees at most one non-EXPIRED row)                                                                      |
| **Indexes**    | Partial unique index `enrollments_phone_active_unique` on `phone_number` WHERE `status <> 'EXPIRED'`                                                                            |
| **Notes**      | Critical for one-active-per-phone invariant. Must return null or the single active enrollment. Subsequent `flush` on concurrent create uses PG unique constraint for atomicity. |

### ENR-003: Create Enrollment (upsert branch)

| Field          | Value                                                                                                                                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-003                                                                                                                                                                                                          |
| **Purpose**    | Insert new `Enrollment` row when no active enrollment exists for the phone.                                                                                                                                      |
| **Location**   | `enrollments.service.ts:531-532` (`ensureEnrollment`)                                                                                                                                                            |
| **Operation**  | Write (INSERT)                                                                                                                                                                                                   |
| **Tables**     | `enrollments`                                                                                                                                                                                                    |
| **Filters**    | N/A                                                                                                                                                                                                              |
| **Joins**      | N/A                                                                                                                                                                                                              |
| **Projection** | N/A                                                                                                                                                                                                              |
| **Ordering**   | N/A                                                                                                                                                                                                              |
| **Pagination** | N/A                                                                                                                                                                                                              |
| **Indexes**    | PK `id`, partial unique `phone_active_unique`, `publicId` uuidv7() default                                                                                                                                       |
| **Notes**      | `public_id` generated by PG `uuidv7()`; `created_at` by `em.create` initializer; `expires_at` by entity initializer (`createdAt + 24h`). Optimistic lock `version=1`. Retries on unique constraint race (23505). |

### ENR-004: Reset Expired Enrollment to INITIAL

| Field          | Value                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-004                                                                                                                                                                               |
| **Purpose**    | Reset an `EXPIRED` enrollment back to `INITIAL` with fresh `expiresAt` (same phone).                                                                                                  |
| **Location**   | `enrollments.service.ts:569-576` (`ensureEnrollment`)                                                                                                                                 |
| **Operation**  | Write (UPDATE)                                                                                                                                                                        |
| **Tables**     | `enrollments`                                                                                                                                                                         |
| **Filters**    | `id = :enrollmentId` (PK)                                                                                                                                                             |
| **Joins**      | N/A                                                                                                                                                                                   |
| **Projection** | N/A (updates `status`, `currentStep`, `expiresAt`, `version++`)                                                                                                                       |
| **Ordering**   | N/A                                                                                                                                                                                   |
| **Pagination** | Single row (PK)                                                                                                                                                                       |
| **Indexes**    | PK `id`                                                                                                                                                                               |
| **Notes**      | Runs after lazy expiration persisted. Uses `version` optimistic lock; retries on `OptimisticLockError`. Releases phone number from partial unique index by clearing `EXPIRED` status. |

### ENR-005: Submit Enrollment Step (guarded state transition)

| Field          | Value                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Query ID**   | ENR-005                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Purpose**    | Persist step data and advance enrollment state machine (`submitStep`).                                                                                                                                                                                                                                                                                                                                                                           |
| **Location**   | `enrollments.service.ts:312-350` (`submitStep`)                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Operation**  | Write (UPDATE)                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Tables**     | `enrollments`                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Filters**    | `id = :enrollmentId` (PK)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Joins**      | None                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Projection** | N/A (writes step-data column + `currentStep` + `status` + `version++`)                                                                                                                                                                                                                                                                                                                                                                           |
| **Ordering**   | N/A                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Pagination** | Single row (PK)                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Indexes**    | PK `id`; partial unique indexes on `national_code`, `username` (with `status <> 'EXPIRED'`); `occupation_id` FK index                                                                                                                                                                                                                                                                                                                            |
| **Notes**      | Runs inside `LockMode.PESSIMISTIC_WRITE` (line 315). Runs `expireIfDue` BEFORE apply callback; if expired, persists `EXPIRED` transition and throws 410 before state machine. State machine validates guards (expiration, receptive status, step order) then invokes `apply()` callback. Flush uses optimistic lock; maps `OptimisticLockError` → 409. Maps PG unique violations: `national_code`/`username` collisions → indistinguishable 409. |

### ENR-006: Get Enrollment Progress (read-only status check)

| Field          | Value                                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-006                                                                                                          |
| **Purpose**    | Return current enrollment status for authenticated client (`getProgress`).                                       |
| **Location**   | `enrollments.service.ts:409-428` (`getProgress`)                                                                 |
| **Operation**  | Read                                                                                                             |
| **Tables**     | `enrollments`                                                                                                    |
| **Filters**    | `id = :enrollmentId` (PK)                                                                                        |
| **Joins**      | None                                                                                                             |
| **Projection** | Full entity (returns `publicId`, `status`, `currentStep`, `expiresAt`)                                           |
| **Ordering**   | None                                                                                                             |
| **Pagination** | Single row (PK)                                                                                                  |
| **Indexes**    | PK `id`                                                                                                          |
| **Notes**      | Runs `expireIfDue` read-only; if expired, flushes transition and throws 410. No lock acquired (read-only check). |

### ENR-007: Get Occupation Catalog (full list)

| Field          | Value                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Query ID**   | ENR-007                                                                                                                  |
| **Purpose**    | Return all 22 catalog entries for client dropdown (`getOccupationCatalog`).                                              |
| **Location**   | `enrollments.service.ts:601-606` (`getOccupationCatalog`)                                                                |
| **Operation**  | Read                                                                                                                     |
| **Tables**     | `occupations`                                                                                                            |
| **Filters**    | None (all rows)                                                                                                          |
| **Joins**      | None                                                                                                                     |
| **Projection** | `title`, `category` only (explicit projection in map: `{ title: o.title, category: o.category }`)                        |
| **Ordering**   | `title ASC` (Persian collation)                                                                                          |
| **Pagination** | None (fixed 22 rows)                                                                                                     |
| **Indexes**    | PK `id`, unique `occupations_title_unique` on `title`                                                                    |
| **Notes**      | 22 rows — negligible latency. No caching needed. Projection explicitly excludes internal `id` (never exposed to client). |

### ENR-008: Resolve Occupation Title to FK (exact match)

| Field          | Value                                                                                                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-008                                                                                                                                                                    |
| **Purpose**    | Validate submitted occupation title against catalog and extract internal `id` (`submitOccupation`).                                                                        |
| **Location**   | `enrollments.service.ts:622` (`submitOccupation`)                                                                                                                          |
| **Operation**  | Read                                                                                                                                                                       |
| **Tables**     | `occupations`                                                                                                                                                              |
| **Filters**    | `title = :occupationTitle` (exact match, case-sensitive)                                                                                                                   |
| **Joins**      | None                                                                                                                                                                       |
| **Projection** | Full entity (to read `id`)                                                                                                                                                 |
| **Ordering**   | None                                                                                                                                                                       |
| **Pagination** | Single row (unique `title` constraint)                                                                                                                                     |
| **Indexes**    | Unique constraint `occupations_title_unique` on `title`                                                                                                                    |
| **Notes**      | Exact title match — no normalization. Unknown title → 400 `ENROLLMENT_STEP_NOT_ALLOWED` with distinct `validation.occupationNotInCatalog` message. Returns `null` on miss. |

### ENR-009: Create Enrollment Token (Redis — not PG)

| Field          | Value                                                                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-009                                                                                                                                   |
| **Purpose**    | Issue opaque Bearer token bound to enrollment after OTP verification (`verifyChallenge`).                                                 |
| **Location**   | `enrollments.service.ts:218-270` (`verifyChallenge` → `redisService.issueEnrollmentToken`)                                                |
| **Operation**  | Write (Redis)                                                                                                                             |
| **Tables**     | Redis keys: `neo-bank:enrollments:token:<digest>`, `neo-bank:enrollments:sessions:<enrollmentId>`                                         |
| **Filters**    | N/A                                                                                                                                       |
| **Joins**      | N/A                                                                                                                                       |
| **Projection** | N/A                                                                                                                                       |
| **Ordering**   | N/A                                                                                                                                       |
| **Pagination** | N/A                                                                                                                                       |
| **Indexes**    | Redis key namespacing; sorted set by `expiresAtMs` for session cap (5)                                                                    |
| **Notes**      | Atomic Lua script enforces 5-session limit (REJECT_NEW policy). TTL = min(24h, `enrollment.expiresAt`). Token digest = SHA-256(rawToken). |

### ENR-010: Validate Enrollment Token (Redis — not PG)

| Field          | Value                                                                                                                                                                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-010                                                                                                                                                                                                                                                                      |
| **Purpose**    | Validate Bearer token on protected endpoints (`EnrollmentAuthGuard`).                                                                                                                                                                                                        |
| **Location**   | `enrollment-auth.guard.ts:130-165` (`canActivate` → `redisService.validateEnrollmentToken`)                                                                                                                                                                                  |
| **Operation**  | Read (Redis)                                                                                                                                                                                                                                                                 |
| **Tables**     | Redis keys: `neo-bank:enrollments:token:<digest>`, `neo-bank:enrollments:sessions:<enrollmentId>`                                                                                                                                                                            |
| **Filters**    | Token digest lookup + scope check                                                                                                                                                                                                                                            |
| **Joins**      | N/A                                                                                                                                                                                                                                                                          |
| **Projection** | Returns `enrollmentId`, `scopes`, `issuedAtMs`, `expiresAtMs`                                                                                                                                                                                                                |
| **Ordering**   | N/A                                                                                                                                                                                                                                                                          |
| **Pagination** | N/A                                                                                                                                                                                                                                                                          |
| **Indexes**    | Redis key lookup O(1); session sorted set for capacity                                                                                                                                                                                                                       |
| **Notes**      | Atomic Lua script validates existence, TTL, and first required scope in one round trip. On success, fetches enrollment by PK to populate CLS context with `publicId` for ownership verification. Rejects if enrollment status is terminal (`EXPIRED`/`REJECTED`/`APPROVED`). |

### ENR-011: OTP Challenge/Verify (Redis — not PG)

| Field          | Value                                                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**   | ENR-011                                                                                                                                                                            |
| **Purpose**    | Store HMAC-SHA256(OTP) with per-issuance challenge ID; verify with attempt gate and lockout.                                                                                       |
| **Location**   | `enrollments.service.ts:97-150` (`requestChallenge`), `152-192` (`verifyChallenge`)                                                                                                |
| **Operation**  | Write + Read (Redis)                                                                                                                                                               |
| **Tables**     | Redis keys: `neo-bank:enrollments:challenge:otp:<phone>`, `...:lockout:<phone>`, `...:attempts:<phone>`, `...:rate:<phone>`                                                        |
| **Filters**    | Phone number (canonical)                                                                                                                                                           |
| **Joins**      | N/A                                                                                                                                                                                |
| **Projection** | N/A                                                                                                                                                                                |
| **Ordering**   | N/A                                                                                                                                                                                |
| **Pagination** | N/A                                                                                                                                                                                |
| **Indexes**    | Redis key namespacing; TTL 120s (OTP), 900s (lockout)                                                                                                                              |
| **Notes**      | Atomic Lua scripts: `issueOtp` (120s TTL, challenge ID), `resolveOtpVerification` (attempt gate, lockout 900s). Per-phone hourly rate limit (5/60min) via `challengeRateLimitKey`. |

### ENR-012: Enrollment Token Cleanup on Expiration (Redis — not PG)

| Field         | Value                                                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**  | ENR-012                                                                                                                                                                       |
| **Purpose**   | Remove expired tokens and session index entries on enrollment expiration (`expireIfDue`).                                                                                     |
| **Location**  | `enrollments.service.ts:321` (`submitStep` calls `expireIfDue` which persists EXPIRED; token cleanup happens in `verifyChallenge`/`verifyChallenge` when tokens are accessed) |
| **Operation** | Write (Redis)                                                                                                                                                                 |
| **Tables**    | Redis keys: `neo-bank:enrollments:token:<digest>`, `neo-bank:enrollments:sessions:<enrollmentId>`                                                                             |
| **Filters**   | `enrollmentId`                                                                                                                                                                |
| **Notes**     | Token TTL bounded by `enrollment.expiresAt`; automatic expiry via Redis TTL. Session index uses sorted set by `expiresAtMs` for capacity enforcement.                         |

### ENR-013: Database Health Probe (PG)

| Field         | Value                                                                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Query ID**  | ENR-013                                                                                                                                                                                             |
| **Purpose**   | Liveness/readiness check for PostgreSQL (`DatabaseHealthProbe`).                                                                                                                                    |
| **Location**  | `database.probe.ts` (shared)                                                                                                                                                                        |
| **Operation** | Read                                                                                                                                                                                                |
| **Tables**    | N/A (single-row probe)                                                                                                                                                                              |
| **Filters**   | N/A                                                                                                                                                                                                 |
| **Notes**     | Executes `SELECT 1` with 2s statement_timeout. Coalesced probe with 5s success / 3s failure cache. Borrows client from pool; ensures client release on deadline/failure to prevent black-hole slot. |

### ENR-014: Migration Parity Check (PG — test only)

| Field         | Value                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Query ID**  | ENR-014                                                                                                                        |
| **Purpose**   | Verify migration replay produces identical schema (`migrations-parity.db-spec.ts`).                                            |
| **Location**  | `test/migrations-parity.db-spec.ts`                                                                                            |
| **Operation** | Read (test)                                                                                                                    |
| **Tables**    | `information_schema.columns`, `information_schema.check_constraints`, `pg_indexes`, `pg_constraint`                            |
| **Notes**     | Compares generated schema vs applied migrations. Verifies `occupation_id` column, `occupations` table, unique constraints, FK. |

---

## Index Summary (from migrations)

| Table         | Index / Constraint                        | Columns         | Type                  | Notes                                                                                                                                          |
| ------------- | ----------------------------------------- | --------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `enrollments` | PK                                        | `id`            | B-tree (bigserial)    | Implicit                                                                                                                                       |
| `enrollments` | `enrollments_phone_active_unique`         | `phone_number`  | Partial unique B-tree | `WHERE status <> 'EXPIRED'` — one active per phone                                                                                             |
| `enrollments` | `enrollments_public_id_unique`            | `public_id`     | Unique B-tree         | uuidv7() default                                                                                                                               |
| `enrollments` | `enrollments_national_code_active_unique` | `national_code` | Partial unique B-tree | `WHERE national_code IS NOT NULL AND status <> 'EXPIRED'`                                                                                      |
| `enrollments` | `enrollments_username_active_unique`      | `username`      | Partial unique B-tree | `WHERE username IS NOT NULL AND status <> 'EXPIRED'`                                                                                           |
| `enrollments` | `enrollments_occupation_id_idx`           | `occupation_id` | B-tree                | FK source index (CR-05)                                                                                                                        |
| `enrollments` | `enrollments_occupation_id_foreign`       | `occupation_id` | FK                    | `ON DELETE RESTRICT`                                                                                                                           |
| `enrollments` | CHECK constraints                         | various         | CHECK                 | `phone_number`, `public_id` uuidv7, `status`, `current_step`, `national_code` format, `username` format, prose lengths, `password_hash` length |
| `occupations` | PK                                        | `id`            | B-tree (bigserial)    | Implicit                                                                                                                                       |
| `occupations` | `occupations_title_unique`                | `title`         | Unique B-tree         | Exact title match (Persian, ZWNJ preserved)                                                                                                    |
| `occupations` | CHECK `base_entity_id_positive`           | `id > 0`        | CHECK                 | Inherited from BaseEntity                                                                                                                      |

---

## Query Catalog Conventions

- **Query IDs** are stable: prefix `ENR-` for enrollments, `AUTH-` for auth, `SYS-` for system.
- **Projection** field must note whether full entity or explicit subset.
- **Indexes** column lists only indexes relevant to the query (not all table indexes).
- **Notes** include locking, atomicity, idempotency, and any known performance constraints.
- Redis operations prefixed with "Redis" in Notes; not PG queries.
- Test-only queries (ENR-014) marked as test-only.
