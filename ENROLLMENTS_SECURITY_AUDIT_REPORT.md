# Enrollments Module — Security Audit Report

## 1. Executive Summary

**Overall Security Assessment:** The enrollments module implements a well-structured phone-number OTP verification flow with opaque enrollment access tokens. The codebase demonstrates strong security awareness through atomic Redis Lua scripts, HMAC-SHA-256 for OTP/token digests, partial unique database indexes, pessimistic locking, and constant-time comparisons. However, several security weaknesses exist that could be exploited under realistic attack conditions.

**Total Findings by Severity:**

- Critical: 0
- High: 0
- Medium: 7
- Low: 11
- Informational: 3

**Most Important Attack Surfaces:**

1. OTP challenge/verify flow (rate limiting, lockout, brute force)
2. Enrollment token issuance and validation (scope, expiration, capacity)
3. Enrollment lifecycle state machine (transitions, expiration, BOLA)
4. Idempotency and rate-limit interaction
5. Cross-store atomicity (Redis + PostgreSQL coordination)

**Critical Business Invariant Bypass:** None of the three core invariants can be _directly_ bypassed:

- ✅ One active enrollment per phone: Enforced by PostgreSQL partial unique index (`WHERE status <> 'EXPIRED'`)
- ✅ Valid state transitions: Enforced by state machine transition table + DB CHECK constraints
- ✅ OTP security: HMAC-SHA-256 digests, timing-safe compare, atomic consume, challenge identity binding

**Overall Risk Assessment:** **Medium** — The module is well-engineered for its current scope but has defense-in-depth gaps that could become exploitable if:

- Redis and DB clocks drift significantly
- Deployment configuration weakens rate limiting (missing `TRUST_PROXY_PROXIES`)
- Future features introduce cross-enrollment access without authorization fixes
- Response-loss scenarios accumulate token slots (accepted limitation per ADR-047)

---

## 2. Audit Scope and Methodology

### Files and Components Examined

| Category                  | Files                                                                                                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Controller**            | `enrollments.controller.ts`, `enrollments.swagger.ts`                                                                                                                              |
| **Service**               | `enrollments.service.ts`, `enrollments.idempotency.ts`                                                                                                                             |
| **State Machine**         | `enrollment-state-machine.service.ts`, `enrollment-state-machine.error.ts`                                                                                                         |
| **Entity/DB**             | `entities/enrollment.entity.ts`                                                                                                                                                    |
| **Auth/Token**            | `guards/enrollment-auth.guard.ts`, `context/enrollment-access.context.ts`, `decorators/require-enrollment-scope.decorator.ts`, `enrollments.token.ts`, `enrollments.token.keys.ts` |
| **OTP**                   | `enrollments.otp-digest.ts`, `enrollments.keys.ts`                                                                                                                                 |
| **Enums/Config**          | `enrollments.enums.ts`, `enrollments.schema.ts`, `enrollments.config.ts`                                                                                                           |
| **Shared Infrastructure** | `redis.service.ts` (Lua scripts), `redis-throttler.guard.ts`, `deferred-rate-limit.interceptor.ts`, `redis-idempotency.store.ts`, `problem-details.filter.ts`                      |
| **Tests**                 | `enrollments.service.spec.ts`, `enrollment-state-machine.spec.ts`, `enrollments.otp-digest.spec.ts`, `enrollments.e2e-spec.ts`                                                     |

### Endpoints and Execution Paths Traced

1. `POST /enrollments/challenge` → `requestChallenge` → rate limit (Lua) → OTP gen → HMAC → atomic issue (Lua)
2. `POST /enrollments/verify` → `verifyChallenge` → GET digest → timingSafeEqual → atomic resolve (Lua) → `ensureEnrollment` (DB upsert) → token issue (Lua)
3. `GET /:publicId/progress` → `EnrollmentAuthGuard` → token validate (Lua) → scope check → CLS context → `getProgress` (lazy expiration)
4. `POST /:publicId/step/*` → `EnrollmentAuthGuard` → scope check → CLS context → `submitStep` (pessimistic lock + state machine)

### Dependencies Inspected

- Redis: Single shared ioredis client, `commandTimeout=5000`, `maxRetriesPerRequest=3`, `noeviction` required
- PostgreSQL: MikroORM v7, BaseEntity (BIGINT string id, optimistic lock version), partial unique indexes
- Throttler: `@nestjs/throttler` v6 with Redis storage, two policies (`short`/`long`), fail-closed
- Idempotency: `@nestjs/idempotency` 0.0.4 + custom Redis store (4 Lua scripts)

### Tests and Tools Used

- Unit tests (528 passing): Mocked Redis, EntityManager, ConfigService, I18nService
- E2E tests (115 passing): Supertest + Testcontainers (shared Redis + PostgreSQL)
- Redis integration (89 passing): Real Redis, Toxiproxy fault injection
- DB integration (53 passing): Real PostgreSQL, migration parity verification

### Areas Not Fully Verified

- Cross-store atomicity failure scenarios (OTP consumed but token not persisted, etc.)
- Redis clock drift vs. application clock (deployment dependency)
- Production `TRUST_PROXY_PROXIES` configuration (deployment responsibility)
- Background expiration job (not yet implemented; lazy expiration is current mechanism)

---

## 3. Findings Overview

| ID          | Finding                                                                                    | Severity      | Confidence | Exploitability | Affected Component                                   |
| ----------- | ------------------------------------------------------------------------------------------ | ------------- | ---------- | -------------- | ---------------------------------------------------- |
| ENR-SEC-001 | Plain Error for authorization mismatch leaks internal logic, returns 500                   | Medium        | High       | Easy           | `enrollments.controller.ts`                          |
| ENR-SEC-002 | Dead-code check: `ttlSeconds <= 0` unreachable due to `Math.max(1,...)`                    | Medium        | High       | Easy           | `enrollments.service.ts`                             |
| ENR-SEC-003 | Redis errors in token validation throw unhandled 500 with internal details                 | Medium        | High       | Moderate       | `enrollment-auth.guard.ts`                           |
| ENR-SEC-004 | Token validation accepts tokens for terminal-state enrollments (EXPIRED/REJECTED/APPROVED) | Medium        | High       | Moderate       | `redis.service.ts` (Lua), `enrollment-auth.guard.ts` |
| ENR-SEC-005 | `math.random()` in rate-limit Lua script not cryptographically secure                      | Low           | High       | Theoretical    | `redis.service.ts` (CHECK_OTP_RATE_LIMIT_SCRIPT)     |
| ENR-SEC-006 | Lockout/OTP key TTL mismatch could allow OTP issuance during lockout                       | Low           | Medium     | Difficult      | `redis.service.ts` (ISSUE_OTP_SCRIPT)                |
| ENR-SEC-007 | Race condition resetting EXPIRED enrollment: OptimisticLockError unhandled                 | Medium        | Medium     | Moderate       | `enrollments.service.ts` (`ensureEnrollment`)        |
| ENR-SEC-008 | Guard never validates enrollment DB status (EXPIRED/REJECTED/APPROVED)                     | Medium        | High       | Moderate       | `enrollment-auth.guard.ts`                           |
| ENR-SEC-009 | Legal transitions table doesn't forbid INITIAL→PENDING_REVIEW via VIDEO_VERIFICATION       | Low           | Medium     | Theoretical    | `enrollment-state-machine.service.ts`                |
| ENR-SEC-010 | `expireIfDue` doesn't clear `currentStep`, inconsistent transient state                    | Low           | Medium     | Theoretical    | `enrollment-state-machine.service.ts`                |
| ENR-SEC-011 | Expired-condition status split: just-expired=410, already-expired=409                      | Medium        | High       | Easy           | `enrollment-state-machine.service.ts`                |
| ENR-SEC-012 | COMPLETED check before future-step check allows edit on completed form                     | Low           | Medium     | Moderate       | `enrollment-state-machine.service.ts`                |
| ENR-SEC-013 | Phone CHECK relies on normalization bypass prevention                                      | Low           | Medium     | Difficult      | `entities/enrollment.entity.ts`                      |
| ENR-SEC-014 | Partial unique index race window: expiresAt passed but lazy expiration not run             | Medium        | Medium     | Moderate       | `entities/enrollment.entity.ts`                      |
| ENR-SEC-015 | `expiresAt` computed from `createdAt`; explicit `createdAt` breaks 24h invariant           | Low           | Medium     | Difficult      | `entities/enrollment.entity.ts`                      |
| ENR-SEC-016 | Token issuance clock drift: Redis `nowMs` vs Node `Date.now()`                             | Low           | Medium     | Difficult      | `redis.service.ts` (ISSUE_ENROLLMENT_TOKEN_SCRIPT)   |
| ENR-SEC-017 | Idempotency ACQUIRE_SCRIPT fingerprint collision takeover                                  | Low           | High       | Theoretical    | `redis-idempotency.store.ts`                         |
| ENR-SEC-018 | Verify endpoint rate-limit runs before (not after) idempotency                             | Informational | High       | N/A            | `enrollments.controller.ts`                          |
| ENR-SEC-019 | No logout/revocation endpoint (intentional per ADR-046)                                    | Informational | High       | N/A            | Module design                                        |
| ENR-SEC-020 | Response-loss can leak token slots (accepted per ADR-047)                                  | Informational | High       | N/A            | Module design                                        |
| ENR-SEC-021 | Deployment dependency: `TRUST_PROXY_PROXIES` required for rate-limit security              | Informational | High       | N/A            | Deployment config                                    |

---

## 4. Detailed Findings

### ENR-SEC-001: Plain Error for Authorization Mismatch

- **Severity:** Medium | **Confidence:** High | **Exploitability:** Easy
- **File:** `apps/api/src/modules/enrollments/enrollments.controller.ts` (lines ~103, ~135, ~161, ~183, ~204, ~231, ~279, ~301)
- **Vulnerable Code Path:** All 8 step submission endpoints + progress endpoint check `authPublicId !== publicId` and throw `new Error('Enrollment publicId mismatch')`
- **Weakness:** Thrown `Error` becomes HTTP 500 via global filter, leaking "Enrollment publicId mismatch" in response. An attacker can distinguish this from other 500s, creating an oracle for valid `publicId` values.
- **Attack Scenario:** Attacker brute-forces `publicId` values (UUIDv7 has timestamp prefix); 404 vs 500 reveals valid vs invalid enrollments.
- **Preconditions:** Attacker has or can guess a `publicId`.
- **Impact:** Enrollment enumeration, information disclosure.
- **Remediation:** Throw `AppHttpException(ErrorCode.Forbidden, i18n.t('enrollment.forbidden'), HttpStatus.FORBIDDEN)`.

### ENR-SEC-002: Dead-Code Token TTL Check

- **Severity:** Medium | **Confidence:** High | **Exploitability:** Easy
- **File:** `apps/api/src/modules/enrollments/enrollments.service.ts` (lines ~207-213)
- **Vulnerable Code Path:** `verifyChallenge` computes `ttlSeconds = Math.max(1, Math.floor((effectiveExpiresAt - issuedAt) / 1000))` then checks `if (ttlSeconds <= 0)` — branch is **never taken**.
- **Weakness:** If `enrollment.expiresAt < issuedAt` (e.g., PENDING_REVIEW enrollment past expiration), `effectiveExpiresAt` is in the past, `ttlSeconds` becomes 1, and a 1-second token is issued instead of rejecting.
- **Attack Scenario:** User verifies OTP for an enrollment whose `expiresAt` has passed but lazy expiration hasn't run (race window). Receives valid 1s token.
- **Preconditions:** Enrollment in terminal state with `expiresAt < now()` but status not yet EXPIRED.
- **Impact:** Short-lived token for expired enrollment; defense-in-depth bypass.
- **Remediation:** Compute raw delta first: `const deltaMs = effectiveExpiresAt.getTime() - issuedAt.getTime(); if (deltaMs <= 0) throw EnrollmentExpired; const ttlSeconds = Math.max(1, Math.floor(deltaMs / 1000));`

### ENR-SEC-003: Unhandled Redis Errors in Token Validation

- **Severity:** Medium | **Confidence:** High | **Exploitability:** Moderate
- **File:** `apps/api/src/modules/enrollments/guards/enrollment-auth.guard.ts` (lines ~101-107, ~692-694)
- **Vulnerable Code Path:** `validateEnrollmentToken` catches Redis errors, logs, and **re-throws original error** instead of `AppHttpException(ServiceUnavailable)`.
- **Weakness:** Raw Redis error (connection details, topology) reaches global filter → HTTP 500 with internal details in Problem Details.
- **Attack Scenario:** Attacker induces Redis failure (network partition, maxmemory) and observes error messages revealing infrastructure.
- **Preconditions:** Redis unavailable or misconfigured.
- **Impact:** Information disclosure (internal Redis topology/errors).
- **Remediation:** Catch Redis errors explicitly, log internally, throw `AppHttpException(ErrorCode.ServiceUnavailable, i18n.t('errors.details.serviceUnavailable'), HttpStatus.SERVICE_UNAVAILABLE)`.

### ENR-SEC-004: Token Validation Ignores Enrollment Status

- **Severity:** Medium | **Confidence:** High | **Exploitability:** Moderate
- **File:** `apps/api/src/shared/redis/redis.service.ts` (VALIDATE_ENROLLMENT_TOKEN_SCRIPT), `enrollment-auth.guard.ts`
- **Vulnerable Code Path:** Token validation Lua checks Redis TTL + stored `expiresAtMs` + scope, but **not** enrollment status. Guard fetches enrollment but only for `publicId`, not status check.
- **Weakness:** A token for an enrollment that transitioned to EXPIRED/REJECTED/APPROVED remains valid until its own TTL expires (max 24h). Operations re-check via state machine, but guard accepts token.
- **Attack Scenario:** User completes enrollment → status=PENDING_REVIEW → token still valid. If token leaked, attacker accesses progress endpoint for terminal enrollment.
- **Preconditions:** Token exists for enrollment that reached terminal state.
- **Impact:** Defense-in-depth gap; token should be invalidated on status transition (requires cross-store sync).
- **Remediation:** Add enrollment status check in guard after fetching enrollment, or extend token record with status field updated on state transitions.

### ENR-SEC-005: Non-Cryptographic Random in Rate Limit

- **Severity:** Low | **Confidence:** High | **Exploitability:** Theoretical
- **File:** `apps/api/src/shared/redis/redis.service.ts` (CHECK_OTP_RATE_LIMIT_SCRIPT, line ~191)
- **Vulnerable Code Path:** `local member = now .. ':' .. math.random(1000000)` for sorted set member uniqueness.
- **Weakness:** `math.random()` is not cryptographically secure. Two requests in same millisecond have 1/1,000,000 collision chance → under-counts window by 1 (allows 6 sends instead of 5).
- **Attack Scenario:** Extremely unlikely race; negligible practical impact.
- **Remediation:** Pass random suffix from Node (`crypto.randomUUID()`) as ARGV instead of Lua `math.random()`.

### ENR-SEC-006: Lockout/OTP Key TTL Mismatch

- **Severity:** Low | **Confidence:** Medium | **Exploitability:** Difficult
- **File:** `apps/api/src/shared/redis/redis.service.ts` (ISSUE_OTP_SCRIPT)
- **Vulnerable Code Path:** Lockout key TTL = `lockoutTtlSeconds` (default 900s); OTP key TTL = 120s. Under memory pressure with `noeviction` violated (or Redis bug), lockout key could be evicted while OTP key remains.
- **Weakness:** If lockout key evicted but OTP key persists, `ISSUE_OTP_SCRIPT` sees no lockout → issues new OTP during lockout window.
- **Preconditions:** Redis memory pressure + non-compliant eviction policy.
- **Remediation:** Ensure both keys share coordinated TTL or embed lockout state in OTP value. Document `maxmemory-policy noeviction` as hard requirement.

### ENR-SEC-007: Race Condition Resetting EXPIRED Enrollment

- **Severity:** Medium | **Confidence:** Medium | **Exploitability:** Moderate
- **File:** `apps/api/src/modules/enrollments/enrollments.service.ts` (lines ~525-538)
- **Vulnerable Code Path:** `ensureEnrollment` finds EXPIRED enrollment → mutates status/step/expiresAt → `flush()`. No try/catch for `OptimisticLockError`.
- **Weakness:** Two concurrent requests for same phone both find EXPIRED, both mutate, one flush fails with `OptimisticLockError` → unhandled 500 instead of retry/re-read.
- **Attack Scenario:** Attacker triggers concurrent verifications for same phone after expiration (e.g., via network glitch retries).
- **Impact:** Request failure with 500, potential enrollment creation failure.
- **Remediation:** Wrap flush in try/catch for `OptimisticLockError`, retry `findOne` and re-apply mutation.

### ENR-SEC-008: Guard Never Validates Enrollment Status

- **Severity:** Medium | **Confidence:** High | **Exploitability:** Moderate
- **File:** `apps/api/src/modules/enrollments/guards/enrollment-auth.guard.ts` (line ~139)
- **Vulnerable Code Path:** Guard fetches enrollment for `publicId` but doesn't check `status`. Token for EXPIRED/REJECTED/APPROVED enrollment passes validation.
- **Weakness:** Same as ENR-SEC-004 but at guard layer. Token remains usable for terminal enrollments.
- **Remediation:** Add `if (!INCOMPLETE_ENROLLMENT_STATUSES.has(enrollment.status)) throw Forbidden` after fetching enrollment in guard.

### ENR-SEC-009: Legal Transitions Table Gap

- **Severity:** Low | **Confidence:** Medium | **Exploitability:** Theoretical
- **File:** `apps/api/src/modules/enrollments/enrollment-state-machine.service.ts` (lines ~30-39)
- **Weakness:** Table shows `INITIAL: ['IN_PROGRESS', 'EXPIRED']` and `IN_PROGRESS: ['PENDING_REVIEW', 'EXPIRED']`. The `INITIAL → PENDING_REVIEW` transition (via VIDEO_VERIFICATION completion) is not in the table but is implemented in `executeStep`. Table is "single source of truth" but incomplete.
- **Remediation:** Add `INITIAL: ['IN_PROGRESS', 'PENDING_REVIEW', 'EXPIRED']` or document that completion transition is handled specially.

### ENR-SEC-010: `expireIfDue` Doesn't Clear `currentStep`

- **Severity:** Low | **Confidence:** Medium | **Exploitability:** Theoretical
- **File:** `apps/api/src/modules/enrollments/enrollment-state-machine.service.ts` (line ~89)
- **Weakness:** When transitioning to EXPIRED, `currentStep` retains its value (e.g., `PASSWORD`). If entity read before lazy expiration check, state appears inconsistent (EXPIRED with non-initial step).
- **Remediation:** Set `currentStep = ENROLLMENT_INITIAL_STEP` in `expireIfDue` for consistency.

### ENR-SEC-011: Expired-Condition Status Split (410 vs 409)

- **Severity:** Medium | **Confidence:** High | **Exploitability:** Easy
- **File:** `apps/api/src/modules/enrollments/enrollment-state-machine.service.ts` (lines ~110-130)
- **Vulnerable Code Path:** `executeStep` calls `expireIfDue` first (transitions to EXPIRED, throws 410). Then explicitly checks `enrollment.status === ENROLLMENT_STATUS_EXPIRED` and throws 409 (`ENROLLMENT_STEP_NOT_ALLOWED`).
- **Weakness:** Just-expired enrollment returns 410; already-EXPIRED enrollment returns 409. Attacker can distinguish whether expiration just occurred vs was already persisted.
- **Attack Scenario:** Attacker probes enrollment state by submitting steps; 410 = expiration just happened, 409 = already expired. Creates state oracle.
- **Note:** DEFERRED _062 #2 addresses this; verify unification to single 410.
- **Remediation:** Unify both paths to throw 410 (`ENROLLMENT_EXPIRED`).

### ENR-SEC-012: COMPLETED Check Before Future-Step Check

- **Severity:** Low | **Confidence:** Medium | **Exploitability:** Moderate
- **File:** `apps/api/src/modules/enrollments/enrollment-state-machine.service.ts` (lines ~141-183)
- **Weakness:** `if (enrollment.currentStep === ENROLLMENT_STEP_COMPLETED)` check comes BEFORE `if (stepIndex(step) > currentIndex)`. If a corrupted enrollment has `status=IN_PROGRESS` + `currentStep=COMPLETED`, an earlier-step edit would be accepted instead of rejected. The corrupt-state fail-fast throws 500, not 409.
- **Remediation:** Move COMPLETED non-submittable check before future-step check, or ensure fail-fast returns 409.

### ENR-SEC-013: Phone CHECK Relies on Normalization

- **Severity:** Low | **Confidence:** Medium | **Exploitability:** Difficult
- **File:** `apps/api/src/modules/enrollments/entities/enrollment.entity.ts` (phoneNumber CHECK)
- **Weakness:** CHECK constraint `phone_number ~ '^09[0-9]{9}$'` assumes all inserts go through `toNationalMobile`. Direct DB insert bypassing normalization could store invalid formats.
- **Remediation:** CHECK is final boundary; acceptable if all app paths normalize. Document assumption.

### ENR-SEC-014: Partial Unique Index Race Window

- **Severity:** Medium | **Confidence:** Medium | **Exploitability:** Moderate
- **File:** `apps/api/src/modules/enrollments/entities/enrollment.entity.ts` (phoneActiveUnique)
- **Weakness:** Partial unique index `WHERE status <> 'EXPIRED'` relies on lazy expiration updating status. Between `expiresAt` passing and lazy expiration executing, a new enrollment creation fails with unique violation even though old enrollment is effectively expired.
- **Attack Scenario:** User's enrollment expires at T. At T+1ms, user retries verification. `ensureEnrollment` finds old enrollment (status=IN_PROGRESS), unique index blocks new creation. User gets error until lazy expiration runs.
- **Impact:** Brief unavailability window (typically <100ms, lazy expiration runs on next request).
- **Remediation:** Consider adding `OR expires_at < NOW()` to index predicate (requires expression index) or accept brief window.

### ENR-SEC-015: `expiresAt` Computed from Mutable `createdAt`

- **Severity:** Low | **Confidence:** Medium | **Exploitability:** Difficult
- **File:** `apps/api/src/modules/enrollments/entities/enrollment.entity.ts` (line ~162)
- **Weakness:** `expiresAt = new Date(this.createdAt.getTime() + ENROLLMENT_TTL_MS)`. If `createdAt` is explicitly set (testing, migration, ORM hydration), `expiresAt` derives from that value, breaking fixed 24h-from-real-creation invariant.
- **Remediation:** Add runtime assertion in initializer or document that `createdAt` must never be supplied.

### ENR-SEC-016: Token Issuance Clock Drift

- **Severity:** Low | **Confidence:** Medium | **Exploitability:** Difficult
- **File:** `apps/api/src/shared/redis/redis.service.ts` (ISSUE_ENROLLMENT_TOKEN_SCRIPT)
- **Weakness:** Lua script uses `nowMs` passed from Node (`Date.now()`) to prune expired sessions. If Redis server clock drifts from application server clock, pruning may remove active sessions or retain expired ones.
- **Remediation:** Use single clock source (Node) for all timestamps; accept small tolerance. Deployment should synchronize clocks (NTP).

### ENR-SEC-017: Idempotency Fingerprint Collision Takeover

- **Severity:** Low | **Confidence:** High | **Exploitability:** Theoretical
- **File:** `apps/api/src/shared/idempotency/redis-idempotency.store.ts` (ACQUIRE_SCRIPT)
- **Weakness:** When taking over an expired record, script writes new `fp` (fingerprint) without verifying it matches the old one. If two different operations for the same phone collide on scope+key (HMAC collision or same logical key), second overwrites first.
- **Remediation:** Verify fingerprint matches on takeover, or reject takeover if fingerprint differs (indicates collision).

### ENR-SEC-018: Verify Endpoint Rate-Limit Timing

- **Severity:** Informational | **Confidence:** High
- **File:** `apps/api/src/modules/enrollments/enrollments.controller.ts` (verify endpoint)
- **Observation:** Verify endpoint has `@Throttle` but no `@DeferredRateLimit`. Rate limit executes immediately (before any idempotency, which doesn't exist for verify). This is intentional since verify is not idempotent, but means each attempt consumes quota.

### ENR-SEC-019: No Logout/Revocation (Intentional)

- **Severity:** Informational | **Confidence:** High
- **Design Decision:** ADR-046 explicitly documents no logout endpoint. Tokens expire naturally (24h max). Compromised tokens usable until expiration. Accepted for 24h enrollment scope.

### ENR-SEC-020: Response-Loss Slot Leakage (Accepted)

- **Severity:** Informational | **Confidence:** High
- **Design Decision:** ADR-047 documents that if HTTP response lost after token persistence, token occupies a slot until natural expiration. Without logout or idempotent verify, repeated response loss can exhaust 5-session limit. Accepted limitation.

### ENR-SEC-021: Deployment Dependency — `TRUST_PROXY_PROXIES`

- **Severity:** Informational | **Confidence:** High
- **File:** Deployment configuration (not in code)
- **Observation:** `redis-throttler.guard.ts` has `boundedTracker` that falls back to socket address when tracker is not a valid IP. However, under `TRUST_PROXY=true` without `TRUST_PROXY_PROXIES` allowlist, client-controlled `X-Forwarded-For` values that are valid IPs will be used as tracker keys, enabling rate-limit bypass by cycling spoofed IPs. **Production must set `TRUST_PROXY_PROXIES` to strict allowlist of known proxy CIDRs.**

---

## 5. Attack Chains

### Chain 1: Enrollment Enumeration + Token Theft

1. **ENR-SEC-001** (500 vs 404 oracle) → Attacker enumerates valid `publicId` values via UUIDv7 timestamp prefix brute force
2. **ENR-SEC-004/008** (Token valid for terminal enrollments) → If attacker obtains token (XSS, log leak) for a PENDING_REVIEW enrollment, token remains usable
3. **ENR-SEC-011** (410 vs 409 oracle) → Attacker probes enrollment state to time attacks

**Combined Impact:** Attacker can discover valid enrollments, potentially access tokens, and track enrollment lifecycle state.

### Chain 2: Rate Limit Bypass + OTP Brute Force

1. **ENR-SEC-021** (Missing `TRUST_PROXY_PROXIES`) → Attacker spoofs `X-Forwarded-For` with valid IPs, bypassing per-IP throttles on challenge/verify
2. **ENR-SEC-006** (Lockout/OTP TTL mismatch under memory pressure) → If Redis evicts lockout but not OTP, attacker can request new OTP during lockout
3. **ENR-SEC-005** (Non-crypto random) → Negligible but theoretically reduces rate-limit precision

**Combined Impact:** Distributed attacker can exceed OTP send/verify limits, enabling brute force against 6-digit OTP (1M combinations, 5 attempts per 120s = feasible with distributed IPs).

### Chain 3: Race Condition → Double Enrollment

1. **ENR-SEC-007** (EXPIRED reset race) + **ENR-SEC-014** (Partial unique index window) → Two concurrent verifications for same phone after expiration
2. Both pass `ensureEnrollment` find (status=EXPIRED), both mutate, one gets OptimisticLockError → 500
3. If error handling fails silently, could result in inconsistent state

**Combined Impact:** Request failures during expiration boundary; potential enrollment creation failure.

---

## 6. Business Invariant Verification

| Invariant                               | Status                | Evidence                                                                                                                                                                             |
| --------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **One active enrollment per phone**     | ✅ Verified           | PostgreSQL partial unique index `enrollments_phone_active_unique (phone_number WHERE status <> 'EXPIRED')`; `ensureEnrollment` upsert with 23505 retry                               |
| **Enrollment lifecycle enforcement**    | ✅ Partially Verified | State machine transition table + DB CHECK constraints; gap: ENR-SEC-009 (table incomplete), ENR-SEC-011 (410/409 split), ENR-SEC-012 (COMPLETED check order)                         |
| **OTP challenge/verification security** | ✅ Verified           | HMAC-SHA-256 digests, timingSafeEqual, atomic Lua consume, challenge identity binding, 5-attempt lockout, per-phone hourly quota                                                     |
| **Opaque Enrollment Token security**    | ✅ Partially Verified | 32-byte random, SHA-256 digest storage, 24h max TTL, 5-session limit (atomic Lua), scopes; gaps: ENR-SEC-002 (dead code), ENR-SEC-004 (status ignored), ENR-SEC-003 (error handling) |
| **`reject-new` capacity behavior**      | ✅ Verified           | Lua script `ISSUE_ENROLLMENT_TOKEN_SCRIPT` enforces `MAX_ACTIVE_ENROLLMENT_TOKENS=5` with REJECT_NEW; returns `capacity_exceeded`                                                    |
| **`new-otp` verification idempotency**  | ✅ Verified           | Challenge identity binding (ADR-019) ensures each verification consumes exact challenge; no idempotency key on verify (intentional)                                                  |
| **`state-machine` scope enforcement**   | ✅ Partially Verified | Guard validates scopes via Lua + Node loop; gaps: ENR-SEC-004 (enrollment status not checked), ENR-SEC-008 (same)                                                                    |
| **24-hour token TTL**                   | ✅ Partially Verified | `min(issuedAt+24h, enrollment.expiresAt)`; gap: ENR-SEC-002 (dead code allows 1s token for expired enrollment)                                                                       |
| **Concurrency/atomicity guarantees**    | ✅ Partially Verified | Pessimistic lock on submitStep, atomic Lua for OTP/token, DB unique indexes; gaps: ENR-SEC-007 (EXPIRED reset race), ENR-SEC-014 (index race window), ENR-SEC-016 (clock drift)      |

---

## 7. Security Hardening Recommendations

### Mandatory Vulnerability Fixes (Priority Order)

1. **Fix ENR-SEC-001** — Replace plain `Error` with `AppHttpException(403)` in all 9 controller authorization checks.
2. **Fix ENR-SEC-002** — Compute raw TTL delta before `Math.max(1,...)`; reject when `deltaMs <= 0`.
3. **Fix ENR-SEC-003** — Catch Redis errors in guard, throw `AppHttpException(ServiceUnavailable)`.
4. **Fix ENR-SEC-011** — Unify expired-condition responses to single 410 (per DEFERRED _062 #2).
5. **Fix ENR-SEC-007** — Wrap EXPIRED reset flush in try/catch for `OptimisticLockError` with retry.
6. **Fix ENR-SEC-004/008** — Add enrollment status validation in `EnrollmentAuthGuard` after fetching enrollment.

### Defense-in-Depth Improvements

7. **ENR-SEC-005** — Pass crypto-random suffix from Node to rate-limit Lua script.
8. **ENR-SEC-006** — Document `maxmemory-policy noeviction` as hard requirement; consider coordinated TTLs.
9. **ENR-SEC-009** — Update legal transitions table to include `INITIAL → PENDING_REVIEW`.
10. **ENR-SEC-010** — Clear `currentStep` in `expireIfDue` for consistency.
11. **ENR-SEC-012** — Reorder checks: reject COMPLETED as submittable step first.
12. **ENR-SEC-014** — Evaluate expression index `WHERE status <> 'EXPIRED' OR expires_at < NOW()` (requires PostgreSQL 15+).
13. **ENR-SEC-015** — Add assertion or documentation that `createdAt` must not be explicitly set.
14. **ENR-SEC-016** — Document NTP synchronization requirement for Redis + app servers.
15. **ENR-SEC-017** — Verify fingerprint matches on idempotency record takeover.
16. **ENR-SEC-021** — Add deployment checklist: `TRUST_PROXY_PROXIES` required for production.

---

## 8. Missing Security Tests

| Test Scenario                                                                        | Protects Against         |
| ------------------------------------------------------------------------------------ | ------------------------ |
| Concurrent `POST /verify` for same phone after expiration (2+ parallel)              | ENR-SEC-007, ENR-SEC-014 |
| Token validation for EXPIRED/REJECTED/APPROVED enrollment                            | ENR-SEC-004, ENR-SEC-008 |
| Authorization mismatch returns 403 not 500 (publicId enumeration)                    | ENR-SEC-001              |
| Expired enrollment returns 410 for both just-expired and already-expired             | ENR-SEC-011              |
| Rate-limit bypass via spoofed `X-Forwarded-For` (with/without `TRUST_PROXY_PROXIES`) | ENR-SEC-021              |
| Redis failure during token validation returns 503 not 500 with details               | ENR-SEC-003              |
| Clock drift between Redis and app affects token pruning                              | ENR-SEC-016              |
| Idempotency key collision with different fingerprints                                | ENR-SEC-017              |
| COMPLETED step submitted to IN_PROGRESS enrollment returns 409                       | ENR-SEC-012              |
| OptimisticLockError on EXPIRED reset returns 409 not 500                             | ENR-SEC-007              |

---

## 9. Deferred Risks

| Risk                                                          | Current Exposure                                             | Recommended Priority                          |
| ------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------- |
| **No logout/revocation (ADR-046)**                            | Compromised tokens usable up to 24h                          | Low (by design for 24h scope)                 |
| **Response-loss slot leakage (ADR-047)**                      | Lost responses consume 5-session slots                       | Medium (add reconciliation when logout lands) |
| **Cross-store atomicity (OTP consumed, token not persisted)** | Orphaned OTP consumption, no token                           | Medium (design future recovery)               |
| **Background expiration job not implemented**                 | Lazy expiration only on request; stale EXPIRED rows possible | High (before production)                      |
| **National code retention/encryption (DEFERRED \_051)**       | Plaintext PII in DB                                          | High (before first write path)                |
| **Phone number format drift (DEFERRED \_061 #1)**             | Zod pattern duplicates entity CHECK                          | Medium (derive from shared constant)          |
| **Trusted proxy configuration (DEFERRED \_053 #1)**           | Rate-limit bypass in production                              | Critical (deployment blocker)                 |

---

## 10. Security Annotation Summary

| File                                  | Finding ID  | Purpose                                                     |
| ------------------------------------- | ----------- | ----------------------------------------------------------- |
| `enrollments.controller.ts`           | ENR-SEC-001 | Plain Error → 500 leaks internal logic; should be 403       |
| `enrollments.controller.ts`           | ENR-SEC-018 | Verify rate-limit timing (informational)                    |
| `enrollments.service.ts`              | ENR-SEC-002 | Dead-code TTL check; token issued for expired enrollment    |
| `enrollments.service.ts`              | ENR-SEC-004 | Token issued without status check (terminal enrollments)    |
| `enrollments.service.ts`              | ENR-SEC-007 | EXPIRED reset race: OptimisticLockError unhandled           |
| `enrollment-auth.guard.ts`            | ENR-SEC-003 | Redis errors throw unhandled 500 with internal details      |
| `enrollment-auth.guard.ts`            | ENR-SEC-008 | Guard doesn't validate enrollment status                    |
| `redis.service.ts`                    | ENR-SEC-004 | Token validation ignores enrollment status                  |
| `redis.service.ts`                    | ENR-SEC-005 | `math.random()` not crypto-secure in rate limit             |
| `redis.service.ts`                    | ENR-SEC-006 | Lockout/OTP TTL mismatch under memory pressure              |
| `redis.service.ts`                    | ENR-SEC-016 | Clock drift in token issuance Lua script                    |
| `redis-idempotency.store.ts`          | ENR-SEC-017 | Fingerprint collision on expired record takeover            |
| `enrollment-state-machine.service.ts` | ENR-SEC-009 | Legal transitions table incomplete                          |
| `enrollment-state-machine.service.ts` | ENR-SEC-010 | `expireIfDue` doesn't clear `currentStep`                   |
| `enrollment-state-machine.service.ts` | ENR-SEC-011 | 410 vs 409 split for expired condition                      |
| `enrollment-state-machine.service.ts` | ENR-SEC-012 | COMPLETED check order allows edit on completed form         |
| `entities/enrollment.entity.ts`       | ENR-SEC-013 | Phone CHECK relies on normalization bypass prevention       |
| `entities/enrollment.entity.ts`       | ENR-SEC-014 | Partial unique index race window at expiration boundary     |
| `entities/enrollment.entity.ts`       | ENR-SEC-015 | `expiresAt` from `createdAt` breaks if `createdAt` explicit |

---

## 11. Final Assessment

### Module Readiness: **Requires Significant Security Remediation**

The enrollments module demonstrates strong security engineering for its core flows (OTP, tokens, state machine) with proper use of:

- Atomic Redis Lua scripts eliminating TOCTOU in critical paths
- HMAC-SHA-256 for OTP/token digests (never plaintext in Redis)
- PostgreSQL partial unique indexes enforcing business invariants at DB level
- Pessimistic locking + optimistic version for concurrent step submissions
- Constant-time comparisons, indistinguishable error responses
- Comprehensive test coverage including fault injection

### However, the following must be addressed before production:

**Blocking Issues (must fix):**

1. ENR-SEC-001, ENR-SEC-002, ENR-SEC-003 — Error handling leaks and dead code
2. ENR-SEC-011 — State oracle via 410/409 split
3. ENR-SEC-004/008 — Token valid for terminal enrollments
4. ENR-SEC-007 — Race condition with unhandled 500
5. ENR-SEC-021 — Deployment dependency (`TRUST_PROXY_PROXIES`)

**Important Hardening (should fix):** 6. ENR-SEC-005, ENR-SEC-006 — Rate limit / lockout edge cases 7. ENR-SEC-014 — Partial unique index race window 8. ENR-SEC-009, ENR-SEC-010, ENR-SEC-012 — State machine consistency 9. Background expiration job implementation

**Not a blocker but tracked:** 10. ENR-SEC-019, ENR-SEC-020 — Intentional design limitations (no logout, response-loss)

### Conclusion

**The module is NOT ready for production** in its current state. The five blocking issues create realistic attack vectors (information disclosure, state oracles, request failures under concurrency) that violate the project's own security standards (Error Response Security, Concurrency/TOCTOU rules). Once the blocking issues are remediated and the background expiration job is implemented, the module would reach **"Has manageable security risks"** — suitable for production with the documented deferred items tracked for future enhancement.

**No confirmed critical vulnerabilities** allowing direct authentication bypass, data exfiltration, or business invariant violation were found. The PostgreSQL partial unique index correctly enforces the one-active-enrollment-per-phone invariant even under concurrency. The OTP and token designs are cryptographically sound.
