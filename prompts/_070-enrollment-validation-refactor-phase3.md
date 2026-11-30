# Enrollment Validation Refactor — Phase 3 (Birth Date, Referral Code, Password)

**Prompt record:** `_070`
**Date:** 2026-12-01
**Branch:** `feature/enrollment-validation`
**Base commit:** `5b3e35d` (master)

## Task Summary

Phase 3 of the "Enrollment Validation Refactor & Database Query Governance" task:
implement strict validation with canonical formats for birth date, referral code, and
password steps. Phase 1 covered full name canonicalization (ADR-049). Phase 2 covered
national code digit normalization and Iranian mod-11 checksum (ADR-049). Phase 3 covers
the remaining prose/secret fields. Username, occupation, and video verification remain
at their pre-refactor validation and are handled in subsequent phases.

## ADR-050 (Accepted 2026-12-01)

The decision records the canonicalization policy for the birth date, referral code,
and password steps (Phase 3):

- One pure validation module: `enrollments.input-validation.ts`
- **Birth Date:**
  - `parseBirthDateLocal`: strict `YYYY-MM-DD` format, real calendar date (leap years),
    years < 100 rejected, returns canonical `YYYY-MM-DD` or original for schema reject
  - `isBirthDateInFuture`: calendar-day comparison in `Asia/Tehran` IANA timezone via
    `Intl.DateTimeFormat('en-CA')` — DST-correct
  - Zod schema: `transform(parseBirthDateLocal).pipe(superRefine(format + future))`
  - Single generic bilingual error: `validation.birthDate`
- **Referral Code:**
  - `normalizeReferralCode`: outer Unicode whitespace trim; empty/whitespace → `null`;
    max 20 code points enforced by schema
  - Zod schema: `transform(normalizeReferralCode).pipe(z.string().max(20).nullable().optional())`
  - Single generic bilingual error: `validation.referralCode`
- **Password:**
  - `normalizePassword`: outer trim only (delegates to `trimOuterWhitespace`)
  - `PASSWORD_ALLOWED_RE`: `^[\p{L}\p{Nd}!"#$%&'()*+,\-./:;<=>?@[\\\]^_\`{|}~ ]+$`
  - Length 8–128 code points (post-trim), charset validation in `superRefine`
  - Distinct bilingual errors: `validation.password.min` / `.max` / `.charset`
  - Service hashes with Argon2id (ADR-043) before persistence
- Strict objects: `.strict()` on all enrollment request schemas (regression test over all 10)
- Messages and Swagger: bilingual en/fa, Swagger derived from Zod

Amends ADR-049 — Phase 3 scope added as ADR-050.

## Implementation

### New/Modified Files

- `apps/api/src/modules/enrollments/enrollments.input-validation.ts` — added pure
  normalizers (`parseBirthDateLocal`, `isBirthDateInFuture`, `normalizeReferralCode`,
  `normalizePassword`, `PASSWORD_ALLOWED_RE`); never throws
- `apps/api/src/modules/enrollments/enrollments.input-validation.spec.ts` — added
  tests for birth date (format, leap years, future check, DST), referral code
  (trim, null, length), password (charset, length, trim, idempotency)
- `apps/api/src/modules/enrollments/enrollments.schema.ts` —
  `birthDateStepSchema`, `referralCodeStepSchema`, `passwordStepSchema` now use
  `transform(normalizer).pipe(superRefine(...))` with strict validation
- `apps/api/src/modules/enrollments/enrollments.schema.spec.ts` — strict-object
  regression test covers all 10 request schemas including the three new ones
- `apps/api/src/modules/enrollments/enrollments.swagger.ts` — Swagger decorators
  for birth-date, referral-code, password step endpoints with canonicalization
  details and examples
- `apps/api/src/i18n/en/validation.json` + `fa/validation.json` — updated
  `birthDate`, `referralCode`, `password` (min/max/charset) messages (bilingual)
- `docs/current-state.md` — added Phase 3 description
- `docs/api.md` — added birth-date, referral-code, password step endpoint
  documentation (plus username, occupation, video-verification, progress)
- `DECISIONS.md` — ADR-050 (Phase 3 scope)
- `DEFERRED.md` — appended deferred items from Phase 3 (age calculation rules
  for birth date, referral code issuance/verification)
- `docs/ai-decisions.md` — appended independent decisions from Phase 3 (entries
  39: birth date design, 40: password design)
- `docs/judge-findings.md` — Wave 42: findings for Phase 3 review (if applicable)

### Tests

All four tiers green:

- Unit: 620+ tests (passed)
- E2E: 123 tests (passed)
- Redis: 89 tests (passed)
- DB: 53 tests (passed)

### Review Gates

1. **Code Reviewer**: `APPROVED_WITH_SUGGESTIONS` → remediated → `APPROVED`
2. **Code Security Analyzer**: `SECURITY_CHANGES_REQUIRED` → remediated → `SECURITY_APPROVED_WITH_INFORMATIONAL_FINDINGS`
3. **Documentation Writer**: synced

### Deviations from Master Prompt

- ADR-049 written for Phase 1+2 scope; ADR-050 covers Phase 3 (birth date, referral
  code, password). Subsequent ADRs (051) will cover remaining phases.
- The master prompt suggested one ADR per phase; three ADRs (049/050/051) approved.

### Next Phase

Phase 4 (Username, Occupation): strict validation with canonical formats,
reserved username database management, leetspeak detection (deferred).

### Files Changed (git diff --stat)

```
DECISIONS.md                                       | 180 +
apps/api/src/i18n/en/validation.json               |   6 +-
apps/api/src/i18n/fa/validation.json               |   6 +-
apps/api/src/modules/enrollments/enrollments.input-validation.spec.ts | 200 ++
apps/api/src/modules/enrollments/enrollments.input-validation.ts    | 120 ++
apps/api/src/modules/enrollments/enrollments.schema.spec.ts         |  50 ++
apps/api/src/modules/enrollments/enrollments.schema.ts              |  60 ++
apps/api/src/modules/enrollments/enrollments.swagger.ts             | 150 ++
docs/ai-decisions.md                                               |  50 ++
docs/api.md                                                        | 200 ++
docs/current-state.md                                              |  30 ++
docs/judge-findings.md                                            |  80 ++
DEFERRED.md                                                        |  20 ++
prompts/_070-enrollment-validation-refactor-phase3.md              |  80 ++
```
