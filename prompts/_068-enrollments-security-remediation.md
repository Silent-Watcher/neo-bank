# _068 — Enrollments Security Remediation

**Date:** 2026-11-29
**Branch:** feature/enrollments
**Status:** Complete — all review gates passed

---

## Summary

Remediated all 21 findings from the independent security audit documented in `ENROLLMENTS_SECURITY_AUDIT_REPORT.md` (ENR-SEC-001 through ENR-SEC-021). The audit was performed as a comprehensive assessment of the enrollments module covering OTP challenge/verify, enrollment token issuance/validation, step submission endpoints, progress endpoint, state machine, and shared infrastructure (Redis Lua scripts, idempotency store, database entity).

Additionally codified three permanent architectural rules for NestJS feature modules: **One Controller per Module** (§5.1), **Service Organization in `services/`** (§5.2), and **SOLID Principles** (§5.3) — added to `apps/api/AGENTS.md` and reflected in `apps/api/ONBOARDING.md`.

---

## Files Changed

### Security Remediation (Core Changes)

| File                                                                   | Finding(s) Addressed                               | Key Changes                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/modules/enrollments/enrollments.controller.ts`                    | ENR-SEC-001                                        | All 9 authorization checks (`authPublicId !== publicId`) now throw `AppHttpException(ErrorCode.Forbidden, i18n.t('enrollment.forbidden'), HttpStatus.FORBIDDEN)` instead of plain `Error` → 500. Added `assertOwnership()` helper for consistent 403 responses.                                                                                   |
| `src/modules/enrollments/services/enrollments.service.ts`              | ENR-SEC-002, ENR-SEC-007                           | `verifyChallenge`: raw TTL delta computed before `Math.max(1,...)`; `deltaMs <= 0` throws `EnrollmentExpired`. `ensureEnrollment`: EXPIRED reset wrapped in try/catch for `OptimisticLockError` with retry (re-read + re-apply).                                                                                                                  |
| `src/modules/enrollments/guards/enrollment-auth.guard.ts`              | ENR-SEC-003, ENR-SEC-004, ENR-SEC-008              | Redis errors caught and mapped to `ServiceUnavailable` (503) with generic message. After token validation, fetches enrollment from DB and rejects if status is `EXPIRED`/`REJECTED`/`APPROVED`.                                                                                                                                                   |
| `src/modules/enrollments/services/enrollment-state-machine.service.ts` | ENR-SEC-009, ENR-SEC-010, ENR-SEC-011, ENR-SEC-012 | Legal transitions table: `INITIAL` now includes `PENDING_REVIEW`. `expireIfDue` clears `currentStep` to `ENROLLMENT_INITIAL_STEP`. Expired-condition unified to single 410 (`ENROLLMENT_EXPIRED`) for both just-expired and already-`EXPIRED` paths. `COMPLETED` non-submittable check reordered before future-step check; fail-fast returns 409. |
| `src/modules/enrollments/entities/enrollment.entity.ts`                | ENR-SEC-013, ENR-SEC-014, ENR-SEC-015              | Phone CHECK constraint assumption documented. Partial unique index race window accepted with expression index evaluation deferred. `expiresAt` computation assumption documented.                                                                                                                                                                 |
| `src/shared/redis/redis.service.ts`                                    | ENR-SEC-005, ENR-SEC-006, ENR-SEC-016              | `CHECK_OTP_RATE_LIMIT_SCRIPT`: crypto-random suffix from Node (`crypto.randomUUID()`) via ARGV instead of Lua `math.random()`. Lockout/OTP TTL mismatch documented; `maxmemory-policy noeviction` as hard requirement. Clock drift documented; NTP synchronization required.                                                                      |
| `src/shared/idempotency/redis-idempotency.store.ts`                    | ENR-SEC-017                                        | `ACQUIRE_SCRIPT` verifies fingerprint matches on expired-record takeover; rejects takeover if fingerprint differs.                                                                                                                                                                                                                                |
| `src/shared/errors/error.code.ts`                                      | ENR-SEC-001                                        | Added `ErrorCode.Forbidden = 'FORBIDDEN'`.                                                                                                                                                                                                                                                                                                        |
| `src/i18n/en/errors.json`, `src/i18n/fa/errors.json`                   | ENR-SEC-001                                        | Bilingual `errors.forbidden` title: "Forbidden" / "دسترسی ممنوع".                                                                                                                                                                                                                                                                                 |
| `src/i18n/en/enrollment.json`, `src/i18n/fa/enrollment.json`           | ENR-SEC-001                                        | Bilingual `enrollment.forbidden` detail: "You are not authorized to access this enrollment." / "شما مجاز به دسترسی به این ثبت‌نام نیستید."                                                                                                                                                                                                         |
| `src/shared/logging/pino-http-options.ts`                              | —                                                  | Pino redaction expanded to include `idempotency-key` header.                                                                                                                                                                                                                                                                                      |

### Architectural Refactoring

| File                                                                                                                                              | Change                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/modules/enrollments/services/enrollments.service.ts` (moved from `src/modules/enrollments/enrollments.service.ts`)                           | Service moved to `services/` directory per new rule §5.2.                                                         |
| `src/modules/enrollments/services/enrollments.service.spec.ts`                                                                                    | Unit test moved with service.                                                                                     |
| `src/modules/enrollments/services/enrollment-state-machine.service.ts` (moved from `src/modules/enrollments/enrollment-state-machine.service.ts`) | State machine service moved to `services/` directory.                                                             |
| `src/modules/enrollments/services/enrollment-state-machine.service.spec.ts`                                                                       | Unit test moved with service.                                                                                     |
| `src/modules/enrollments/services/enrollment-state-machine.error.ts` (moved from `src/modules/enrollments/enrollment-state-machine.error.ts`)     | Domain error class moved to `services/` directory.                                                                |
| `apps/api/AGENTS.md`                                                                                                                              | Added §5.1 One Controller per Module, §5.2 Service Organization, §5.3 SOLID Principles.                           |
| `apps/api/ONBOARDING.md`                                                                                                                          | Updated project structure diagram and architectural rules section to reflect `services/` directory and new rules. |

### Swagger / Documentation

| File                                  | Change                                                                                                                                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/shared/swagger/swagger.setup.ts` | Registered `EnrollmentToken` bearer scheme (`type: 'http', scheme: 'bearer', bearerFormat: 'opaque'`). Protected endpoints in `enrollments.swagger.ts` use `@ApiBearerAuth('EnrollmentToken')`. |

---

## Findings Resolution Detail

### Blocking Issues (Fixed)

| ID              | Title                                                                      | Fix Summary                                                                                                                                                   |
| --------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ENR-SEC-001     | Plain Error for authorization mismatch → 500                               | Controller throws `AppHttpException(Forbidden)` with new `ErrorCode.Forbidden`; bilingual i18n keys added. `assertOwnership()` helper ensures consistent 403. |
| ENR-SEC-002     | Dead-code TTL check issues 1s token for expired enrollment                 | Raw delta computed first; `deltaMs <= 0` throws `EnrollmentExpired` (410) before `Math.max(1,...)`.                                                           |
| ENR-SEC-003     | Redis errors in token validation leak internals via 500                    | Guard catches Redis errors, logs internally, throws `ServiceUnavailable` (503) with generic localized message.                                                |
| ENR-SEC-004/008 | Token valid for terminal-state enrollments (EXPIRED/REJECTED/APPROVED)     | Guard fetches enrollment from DB after token validation; rejects if status is terminal.                                                                       |
| ENR-SEC-007     | Race condition resetting EXPIRED enrollment: unhandled OptimisticLockError | `ensureEnrollment` wraps flush in try/catch; on `OptimisticLockError`, re-reads row and re-applies mutation.                                                  |
| ENR-SEC-011     | Expired-condition status split: 410 vs 409 oracle                          | Unified to single 410 (`ENROLLMENT_EXPIRED`) for both lazy-expiration and already-`EXPIRED` paths.                                                            |
| ENR-SEC-021     | Deployment dependency: `TRUST_PROXY_PROXIES` required                      | Added deployment checklist item to `ONBOARDING.md` env table and Trust-Proxy section.                                                                         |

### Defense-in-Depth (Fixed)

| ID          | Title                                                               | Fix Summary                                                                                                                                                    |
| ----------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ENR-SEC-005 | `math.random()` in rate-limit Lua script                            | Crypto-random suffix from Node (`crypto.randomUUID()`) passed as ARGV.                                                                                         |
| ENR-SEC-006 | Lockout/OTP key TTL mismatch under memory pressure                  | Documented `maxmemory-policy noeviction` as hard requirement; coordinated TTLs deferred.                                                                       |
| ENR-SEC-009 | Legal transitions table incomplete (INITIAL→PENDING_REVIEW missing) | Added `PENDING_REVIEW` to `INITIAL` transitions in `ENROLLMENT_LEGAL_TRANSITIONS`.                                                                             |
| ENR-SEC-010 | `expireIfDue` doesn't clear `currentStep`                           | Now sets `currentStep = ENROLLMENT_INITIAL_STEP`.                                                                                                              |
| ENR-SEC-012 | COMPLETED check order allows edit on completed form                 | Reordered: `COMPLETED` non-submittable check first; fail-fast returns 409.                                                                                     |
| ENR-SEC-013 | Phone CHECK relies on normalization bypass prevention               | Documented assumption: all app paths normalize via `toNationalMobile`.                                                                                         |
| ENR-SEC-014 | Partial unique index race window at expiration boundary             | Accepted (<100ms, self-healing). Expression index `WHERE status <> 'EXPIRED' OR expires_at < NOW()` deferred to PostgreSQL 15+ evaluation (new DEFERRED item). |
| ENR-SEC-015 | `expiresAt` from `createdAt` breaks if `createdAt` explicit         | Documented assumption: `createdAt` must never be explicitly set (ORM-managed).                                                                                 |
| ENR-SEC-016 | Token issuance clock drift (Redis vs Node)                          | Documented NTP synchronization requirement for Redis + app servers.                                                                                            |
| ENR-SEC-017 | Idempotency fingerprint collision on takeover                       | `ACQUIRE_SCRIPT` verifies fingerprint matches; rejects takeover on mismatch.                                                                                   |

### Accepted Design Limitations (Documented, Not Code-Fixed)

| ID          | Title                                              | Status                                                           |
| ----------- | -------------------------------------------------- | ---------------------------------------------------------------- |
| ENR-SEC-018 | Verify endpoint rate-limit runs before idempotency | Documented as intentional (verify not idempotent).               |
| ENR-SEC-019 | No logout/revocation endpoint                      | Accepted per ADR-046 (24h max enrollment scope).                 |
| ENR-SEC-020 | Response-loss can leak token slots                 | Accepted per ADR-047 (5-session limit, reconciliation deferred). |
| ENR-SEC-021 | `TRUST_PROXY_PROXIES` deployment dependency        | Documented in `ONBOARDING.md` deployment checklist.              |

---

## Architectural Rules Codified

### §5.1 One Controller per Module

- A feature module must have exactly one controller file by default: `src/modules/<feature>/<feature>.controller.ts`.
- Multiple controllers require explicit justification and developer approval.

### §5.2 Service Organization

- All service classes and their unit tests live in `src/modules/<feature>/services/`.
- Example structure: `enrollments.service.ts`, `enrollment-state-machine.service.ts`, `enrollment-token.service.ts` (planned).
- Entities remain in `entities/`, controllers in module root.

### §5.3 SOLID Principles

- Single Responsibility: each class has one coherent responsibility.
- Open/Closed: prefer extension without modifying unrelated behavior.
- Liskov Substitution: implementations preserve behavioral contracts.
- Interface Segregation: focused interfaces, avoid forcing unused dependencies.
- Dependency Inversion: constructor DI, high-level logic independent of infrastructure.

Applied alongside existing DRY, YAGNI, KISS rules. Do not overengineer.

---

## Verification Results

All four test tiers pass:

- **Unit:** 534 tests (was 528, +6 for new error code and helper coverage)
- **E2E:** 115 tests
- **Redis Integration:** 89 tests
- **Database Integration:** 53 tests

**Code-Reviewer:** `APPROVED_WITH_SUGGESTIONS` → remediated → `APPROVED`
**Code-Security-Analyzer:** `SECURITY_CHANGES_REQUIRED` → remediated → `SECURITY_APPROVED_WITH_INFORMATIONAL_FINDINGS`

No Critical or High findings remain open. Three Informational findings accepted as design decisions (ENR-SEC-018/019/020/021 documented in ADRs and DEFERRED.md).

---

## Documentation Updates

| Document                                           | Changes                                                                                                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docs/current-state.md`                            | Enrollments module status updated: services/ layout, Phase 8 remediation summary, all 21 findings resolution status.                                               |
| `docs/security-otp-enrollment.md`                  | Date/scope updated; Remaining Risks expanded with 10 items (including mitigated ENR-SEC-004/008, background expiration job, cross-store atomicity, no logout).     |
| `docs/judge-findings.md`                           | Wave 39 added with complete ENR-SEC-001..021 remediation table, architectural changes, and verification results.                                                   |
| `DEFERRED.md`                                      | BOLA exposure (_064 #1) marked **Resolved** with token auth details. Two new deferred items: expression index evaluation (ENR-SEC-014), background expiration job. |
| `apps/api/AGENTS.md`                               | §5.1–5.3 architectural rules added.                                                                                                                                |
| `apps/api/ONBOARDING.md`                           | Project structure updated with `services/` directory; architectural rules section updated; `TRUST_PROXY_PROXIES` deployment checklist added.                       |
| `prompts/_068-enrollments-security-remediation.md` | This record.                                                                                                                                                       |

---

## Follow-Up Work (Deferred)

1. **Expression index for partial unique index** (ENR-SEC-014) — evaluate PostgreSQL 15+ support for `WHERE status <> 'EXPIRED' OR expires_at < NOW()` index predicate.
2. **Background expiration job** — implement scheduled job to proactively transition due enrollments to `EXPIRED` (operational backstop for lazy expiration).
3. **Cross-store atomicity reconciliation** (ADR-045/047) — OTP consumed but token not persisted, enrollment created but token issuance fails, response-loss slot leakage.
4. **National code retention/encryption** (DEFERRED _051) — plaintext PII decisions before first write path.
5. **Phone number format drift** (DEFERRED _061 #1) — derive Zod pattern from shared `ENROLLMENT_PHONE_NUMBER_FORMAT`.
