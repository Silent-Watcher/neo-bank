# Enrollment Validation Refactor — Phase 1 (Full Name Canonicalization)

**Prompt record:** `_069`
**Date:** 2026-11-30
**Branch:** `feature/enrollment-validation`
**Base commit:** `5b3e35d` (master)

## Task Summary

Phase 1 of the "Enrollment Validation Refactor & Database Query Governance" task:
implement the confirmed full-name canonicalization policy (ADR-049).

The eight step endpoints accepted loosely validated input; the master prompt §4
confirms a strict contract for every field. Phase 1 covers the full name
(`firstName`/`lastName`) only; national code, birth date, referral code,
username, password, occupation, and video verification remain at their
pre-refactor validation and are handled in subsequent phases.

## ADR-049 (Accepted 2026-11-30)

The decision records the canonicalization policy for the full name step:

- One pure validation module: `enrollments.input-validation.ts`
- `normalizeFullName`: NFC → Arabic→Persian letter map (أ إ آ ٱ→ا, ؤ→و, ئ ي→ی, ء removed, ك→ک) → Arabic harakat removal → outer Unicode whitespace trim → inter-word space collapse to one ASCII space
- `FULL_NAME_PATTERN`: `^[L]+(?:‌[L]+| [L]+)*$` over the 34-letter allowlist (Persian alphabet + ة + ى); ZWNJ only between two letters
- Post-canonicalization 50-code-point cap (measured after normalization)
- Strict objects: `.strict()` on all enrollment request schemas (regression test over all 10)
- Messages and Swagger: bilingual en/fa, Swagger derived from Zod

Amends ADR-042 (username charset) — the amendment note is appended inside ADR-042.

## Implementation

### New Files

- `apps/api/src/modules/enrollments/enrollments.input-validation.ts` — pure normalizers (`normalizeFullName`, `trimOuterWhitespace`, `FULL_NAME_PATTERN`, `FULL_NAME_LETTERS`); never throws
- `apps/api/src/modules/enrollments/enrollments.input-validation.spec.ts` — 108 tests (letter mappings, harakat, NFC, whitespace, ZWNJ, length, idempotency)
- `apps/api/test/enrollments-full-name.e2e-spec.ts` — 7 e2e tests (canonicalization through real guard, localized 400 rejection, unknown-field rejection, fa locale, 401 missing token, 401 malformed token, 403 ownership mismatch)

### Modified Files

- `DECISIONS.md` — ADR-049 (Phase 1 scope) + ADR-042 amendment note (username charset tightened)
- `apps/api/src/modules/enrollments/enrollments.schema.ts` — `fullNameStepSchema` now `transform(normalizeFullName).pipe(z.string().regex(FULL_NAME_PATTERN).max(50))`
- `apps/api/src/modules/enrollments/enrollments.schema.spec.ts` — new `describe('fullNameStepSchema')` + strict-object regression across all 10 request schemas
- `apps/api/src/modules/enrollments/enrollments.swagger.ts` — Swagger description for full-name step with canonicalization details and example
- `apps/api/src/i18n/en/validation.json` + `fa/validation.json` — updated `firstName`/`lastName` messages (bilingual: "The provided first name is invalid." / «نام واردشده معتبر نیست.»)
- `docs/current-state.md` — added Phase 1 description
- `docs/api.md` — added full-name step endpoint documentation
- `DEFERRED.md` — appended deferred items from this task (age calculation, referral issuance, reserved username DB, leetspeak, video upload, occupation dynamic management)
- `docs/judge-findings.md` — Wave 40: CR-01 (lone surrogate fix), CR-02 (Swagger assertion), CR-03 (any types), ENR-SEC-022 (ZWNJ/confusable letters informational)
- `docs/ai-decisions.md` — appended independent decisions from this phase

### Tests

All four tiers green:

- Unit: 584 tests (584 passed)
- E2E: 123 tests (123 passed, including 7 new full-name tests + 1 new Swagger test)
- Redis: 89 tests (89 passed)
- DB: 53 tests (53 passed)

### Review Gates

1. **Code Reviewer**: `APPROVED_WITH_SUGGESTIONS` → remediated → `APPROVED`
   - CR-01: `normalizeFullName` lone-surrogate RangeError fixed
   - CR-02: Swagger e2e assertion added
   - CR-03: `any` types removed from e2e helpers
2. **Code Security Analyzer**: `SECURITY_CHANGES_REQUIRED` → remediated → `SECURITY_APPROVED_WITH_INFORMATIONAL_FINDINGS`
   - SEC-01 (Informational): ZWNJ and confusable-letter variants (`ى`/`ی`, `ة`/`ه`) accepted into stored names. No downstream consumer today; hardening note for future name-matching/screening feature.
3. **Documentation Writer**: synced (no additional changes needed)

### Deviations from Master Prompt

- ADR-049 written for Phase 1 scope only (full name), not Phases 1-4. Subsequent ADRs (050, 051) will cover remaining phases.
- The master prompt suggested one ADR per phase; I proposed three ADRs (049/050/051) and received approval for this grouping.
- The "31-letter allowlist" in the master prompt was actually 34 letters (32 Persian + ة + ى); corrected in ADR-049 and implementation.

### Next Phase

Phase 2 (National Code): digit normalization (ASCII/Persian/Arabic-Indic), mod-11 checksum, generic message, strict-object regression test.

### Files Changed (git diff --stat)

```
DECISIONS.md                                       |  61 +-
apps/api/src/i18n/en/validation.json               |   4 +-
apps/api/src/i18n/fa/validation.json               |   4 +-
apps/api/src/modules/enrollments/enrollments.input-validation.spec.ts | 696 ++
apps/api/src/modules/enrollments/enrollments.input-validation.ts    | 555 ++
apps/api/src/modules/enrollments/enrollments.schema.spec.ts         | 205 ++
apps/api/src/modules/enrollments/enrollments.schema.ts              |  46 +-
apps/api/src/modules/enrollments/enrollments.swagger.ts             |   2 +-
apps/api/test/enrollments-full-name.e2e-spec.ts                     | 267 ++
apps/api/test/swagger.e2e-spec.ts                                   |  53 ++
docs/ai-decisions.md                                               |  12 ++
docs/current-state.md                                              |  14 ++
docs/api.md                                                        |  22 ++
docs/judge-findings.md                                            |  82 ++
DEFERRED.md                                                        |  36 ++
```
