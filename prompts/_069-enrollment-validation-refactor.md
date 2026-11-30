# Enrollment Validation Refactor — Phase 1 (Full Name Canonicalization) & Phase 2 (National Code Canonicalization)

**Prompt record:** `_069`
**Date:** 2026-11-30
**Branch:** `feature/enrollment-validation`
**Base commit:** `5b3e35d` (master)

## Task Summary

Phase 1 of the "Enrollment Validation Refactor & Database Query Governance" task:
implement the confirmed full-name canonicalization policy (ADR-049).
Phase 2 adds national code digit normalization and Iranian mod-11 checksum.

The eight step endpoints accepted loosely validated input; the master prompt §4
confirms a strict target contract for every field. Phase 1 covers the full name
(`firstName`/`lastName`). Phase 2 covers the national code (`nationalCode`).
Birth date, referral code, username, password, occupation, and video verification
remain at their pre-refactor validation and are handled in subsequent phases.

## ADR-049 (Accepted 2026-11-30)

The decision records the canonicalization policy for the full name step (Phase 1)
and national code step (Phase 2):

- One pure validation module: `enrollments.input-validation.ts`
- `normalizeFullName`: NFC → Arabic→Persian letter map (أ إ آ ٱ→ا, ؤ→و, ئ ي→ی, ء removed, ك→ک) → Arabic harakat removal → outer Unicode whitespace trim → inter-word space collapse to one ASCII space
- `FULL_NAME_PATTERN`: `^[L]+(?:‌[L]+| [L]+)*$` over the 34-letter allowlist (Persian alphabet + ة + ى); ZWNJ only between two letters
- Post-canonicalization 50-code-point cap (measured after normalization)
- **Phase 2 — National Code:**
  - `normalizeNationalCode`: outer Unicode whitespace trim, Persian (۰-۹) and Arabic-Indic (٠-٩) digits mapped to ASCII; never throws, preserves internal chars for pattern to reject
  - `NATIONAL_CODE_PATTERN`: exactly 10 ASCII digits (`^[0-9]{10}$`)
  - `nationalCodeChecksumValid`: Iranian mod-11 checksum (weights 10→2 on first 9 digits, sum mod 11, remainder < 2 → remainder else 11 - remainder); early length guard (`digits.length !== 10`)
  - Zod schema: `transform(normalizeNationalCode).pipe(superRefine(...))` with single generic error message
- Strict objects: `.strict()` on all enrollment request schemas (regression test over all 10)
- Messages and Swagger: bilingual en/fa, Swagger derived from Zod

Amends ADR-042 (username charset) — the amendment note is appended inside ADR-042.

## Implementation

### New Files

- `apps/api/src/modules/enrollments/enrollments.input-validation.ts` — pure normalizers (`normalizeFullName`, `normalizeNationalCode`, `trimOuterWhitespace`, `FULL_NAME_PATTERN`, `FULL_NAME_LETTERS`, `NATIONAL_CODE_PATTERN`, `nationalCodeChecksumValid`); never throws
- `apps/api/src/modules/enrollments/enrollments.input-validation.spec.ts` — 176 tests (letter mappings, harakat, NFC, whitespace, ZWNJ, length, idempotency; digit mapping, checksum, pattern, type guards)
- `apps/api/test/enrollments-full-name.e2e-spec.ts` — 7 e2e tests (canonicalization through real guard, localized 400 rejection, unknown-field rejection, fa locale, 401 missing token, 401 malformed token, 403 ownership mismatch)

### Modified Files

- `DECISIONS.md` — ADR-049 (Phase 1+2 scope) + ADR-042 amendment note (username charset tightened)
- `apps/api/src/modules/enrollments/enrollments.schema.ts` — `fullNameStepSchema` now `transform(normalizeFullName).pipe(z.string().regex(FULL_NAME_PATTERN).max(50))`; `nationalCodeStepSchema` now `transform(normalizeNationalCode).pipe(superRefine(pattern + checksum))`
- `apps/api/src/modules/enrollments/enrollments.schema.spec.ts` — new `describe('fullNameStepSchema')` and `describe('nationalCodeStepSchema')` + strict-object regression across all 10 request schemas
- `apps/api/src/modules/enrollments/enrollments.swagger.ts` — Swagger descriptions for full-name and national-code steps with canonicalization details and examples
- `apps/api/src/i18n/en/validation.json` + `fa/validation.json` — updated `firstName`/`lastName` messages (bilingual: "The provided first name is invalid." / «نام واردشده معتبر نیست.») and `nationalCode` message (bilingual: "The provided national code is invalid." / «کد ملی واردشده معتبر نیست.»)
- `docs/current-state.md` — added Phase 1 and Phase 2 descriptions
- `docs/api.md` — added full-name and national-code step endpoint documentation
- `DEFERRED.md` — appended deferred items from Phase 1 (age calculation, referral issuance, reserved username DB, leetspeak, video upload, occupation dynamic management); Phase 2 SEC-01 (plaintext PII) and SEC-02 (trivial patterns)
- `docs/judge-findings.md` — Wave 40: CR-01 (lone surrogate fix), CR-02 (Swagger assertion), CR-03 (any types), ENR-SEC-022 (ZWNJ/confusable letters informational); Wave 41: CR-01/02/03/13 (ADR scope, checksum length guard, normalize type guard, test fix), SEC-01/02 (plaintext PII, trivial checksum patterns — documented)
- `docs/ai-decisions.md` — appended independent decisions from Phase 1 and Phase 2 (entry 38)

### Tests

All four tiers green:

- Unit: 620 tests (620 passed)
- E2E: 123 tests (123 passed, including 7 new full-name tests + 1 new Swagger test)
- Redis: 89 tests (89 passed)
- DB: 53 tests (53 passed)

### Review Gates

1. **Code Reviewer**: `APPROVED_WITH_SUGGESTIONS` → remediated → `APPROVED`
   - CR-01: `normalizeFullName` lone-surrogate RangeError fixed
   - CR-02: Swagger e2e assertion added
   - CR-03: `any` types removed from e2e helpers
   - CR-01 (Phase 2): ADR-049 scope line updated to include Phase 2
   - CR-02 (Phase 2): `nationalCodeChecksumValid` early length guard added
   - CR-03 (Phase 2): `normalizeNationalCode` type guard added
   - CR-13 (Phase 2): Unit test updated to match new guard behavior
2. **Code Security Analyzer**: `SECURITY_CHANGES_REQUIRED` → remediated → `SECURITY_APPROVED_WITH_INFORMATIONAL_FINDINGS`
   - SEC-01 (Phase 1, Informational): ZWNJ and confusable-letter variants (`ى`/`ی`, `ة`/`ه`) accepted into stored names. No downstream consumer today; hardening note for future name-matching/screening feature.
   - SEC-01 (Phase 2, Informational): National code stored as plaintext PII. Documented in `DEFERRED.md`.
   - SEC-02 (Phase 2, Informational): Mod-11 checksum accepts trivial patterns (all-zero, uniform digits). Documented in `DEFERRED.md`.
3. **Documentation Writer**: synced (no additional changes needed)

### Deviations from Master Prompt

- ADR-049 written for Phase 1+2 scope (full name + national code), not Phases 1-4. Subsequent ADRs (050, 051) will cover remaining phases.
- The master prompt suggested one ADR per phase; I proposed three ADRs (049/050/051) and received approval for this grouping.
- The "31-letter allowlist" in the master prompt was actually 34 letters (32 Persian + ة + ى); corrected in ADR-049 and implementation.

### Next Phase

Phase 3 (Birth Date, Referral Code): strict validation with canonical formats, strict-object regression test.

### Files Changed (git diff --stat)

```
DECISIONS.md                                       |  85 +-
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
