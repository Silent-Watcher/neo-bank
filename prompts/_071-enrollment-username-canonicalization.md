# Enrollment Username Canonicalization (Phase 4 of Validation Refactor)

## Original Request

Implement Phase 4 of the Enrollment Validation Refactor: username canonicalization and validation. The username step must:

1. Accept only ASCII alphanumeric + underscore (3–30 characters)
2. Normalize to lowercase
3. Reject consecutive underscores (`__`)
4. Reject reserved system names (after removing all underscores)
5. Use a single generic error message for all validation failures
6. Update database CHECK constraints via forward migration
7. Update Swagger documentation

## Implementation Summary

### Changes Made

#### 1. Constants (`enrollments.enums.ts`)

- `ENROLLMENT_USERNAME_FORMAT` changed from `^[a-z0-9._-]{3,30}$` to `^[a-z0-9_]{3,30}$`
- Added `ENROLLMENT_USERNAME_NO_DOUBLE_UNDERSCORE = "!~ '__'"`
- Added `RESERVED_USERNAMES` array with 38 canonical lowercase entries

#### 2. Normalization Functions (`enrollments.input-validation.ts`)

- `normalizeUsername(value: string)` — pure normalizer:
  - Trims outer Unicode whitespace
  - Lowercases
  - Validates ASCII alphanumeric + underscore charset (3–30 chars)
  - Rejects consecutive underscores
  - Rejects reserved names (after removing all underscores)
  - Returns lowercase canonical form on success; returns lowercased value for schema to reject on failure
- `isReservedUsername(value: string)` — pure function for schema's superRefine

#### 3. Zod Schema (`enrollments.schema.ts`)

- `usernameStepSchema` updated with `transform(normalizeUsername).pipe(superRefine(charset → double underscore → reserved))`
- Single i18n key `validation.username` for all rejection paths

#### 4. Database Migration (`Migration20261201023443.ts`)

- Drops old `username ~ '^[a-z0-9._-]{3,30}$'` CHECK
- Adds new `username ~ '^[a-z0-9_]{3,30}$'` CHECK
- Adds `username !~ '__'` CHECK for no consecutive underscores

#### 5. Migration Parity Test (`migrations-parity.db-spec.ts`)

- Added `Migration20261201023443` to `MIGRATIONS_LIST`

#### 6. Entity Decorators (`enrollment.entity.ts`)

- Updated `@Check` for `usernameFormat` to use both format constants

#### 7. Swagger Documentation (`enrollments.swagger.ts`)

- Updated `SwaggerSubmitUsername` description to reflect new format

#### 8. Unit Tests (`enrollments.input-validation.spec.ts`)

- Comprehensive tests for `normalizeUsername` (valid, uppercase→lowercase, trim, consecutive underscore rejection, reserved name rejection, charset rejection, length boundaries, idempotency, non-string handling)
- Tests for `isReservedUsername` (exact reserved, underscore variations, non-reserved, empty, non-string)

#### 9. Database Tests (`enrollment.db-spec.ts`)

- Username CHECK constraint tests (charset, length, consecutive underscores, dots, hyphens)

### Decisions

1. **Pure normalizer pattern** — consistent with Phases 1–3 (ADR-049, ADR-050). Transform never throws; validation deferred to schema's `superRefine`.

2. **Single generic error message** — all three rejection paths (charset, double underscore, reserved) use `validation.username` i18n key. Prevents enumeration of which rule failed.

3. **Reserved name matching** — exact match after removing all underscores. Catches `admin`, `ADMIN`, `a_d_m_i_n`, `_admin`, `admin_`, etc.

4. **Static reserved list** — 38 entries hardcoded in `enrollments.enums.ts`. Dynamic management deferred (`DEFERRED.md`).

5. **No leetspeak detection** — explicitly deferred per developer decision (`DEFERRED.md`).

6. **Dots and hyphens removed** — legacy permissiveness with no business justification.

### Validation Results

All tests pass:

- Unit tests: 620/620
- Database integration tests: 53/53 (includes new username CHECK tests)
- E2E tests: 123/123
- Redis integration tests: 89/89
- Migration parity: all migrations replay successfully

### Files Modified

- `apps/api/src/modules/enrollments/enrollments.enums.ts`
- `apps/api/src/modules/enrollments/enrollments.input-validation.ts`
- `apps/api/src/modules/enrollments/enrollments.schema.ts`
- `apps/api/src/modules/enrollments/enrollments.swagger.ts`
- `apps/api/src/modules/enrollments/entities/enrollment.entity.ts`
- `apps/api/src/modules/enrollments/enrollments.input-validation.spec.ts`
- `apps/api/src/shared/database/migrations/Migration20261201023443.ts`
- `apps/api/test/migrations-parity.db-spec.ts`
- `apps/api/test/enrollment.db-spec.ts`

### ADR Created

ADR-051: Enrollment Username Canonicalization — Pure Normalizer Before Validation (Accepted, 2026-12-01)

### Deferred Items (recorded in DEFERRED.md)

- Reserved Username Database Management (operational) — dedicated table, admin panel
- Leetspeak Username Detection (security) — e.g., `4dm1n` not caught by current exact matching

### Documentation Updated

- `DECISIONS.md` (ADR-051)
- `docs/current-state.md` (Phase 4 entry)
- `docs/api.md` (username step endpoint)
- `docs/ai-decisions.md` (Decision 41)
- `DEFERRED.md` (items already present)
- `prompts/_071-enrollment-username-canonicalization.md` (this record)
