# Enrollment Video Verification and Direct S3 Upload

## Original Request

Implement the Enrollment video-verification flow from the approved master prompt
provided with this task. The browser records live camera and microphone media,
uploads directly to development Silo with a backend-issued Presigned POST, and
asks the API to validate, promote, and persist the accepted object before the
Enrollment can enter `PENDING_REVIEW`.

## Current State

- `Enrollment.videoKey` already exists as a nullable field with a 500-character
  database length check (ADR-042).
- `POST /enrollments/:publicId/step/video-verification` accepts `{}` and calls
  the generic step flow with an empty callback. The state machine then sets
  `currentStep = COMPLETED` and `status = PENDING_REVIEW` without requiring a
  `videoKey`. This is a completion bypass that the implementation must remove.
- There are no video Challenge or Upload Intent entities, S3 integration,
  Silo service, media-validation runtime, or Enrollment recording UI.
- `apps/web` remains a scaffold. Development Compose maps its port to host
  port 3000, matching the approved Silo CORS origin `http://localhost:3000`.

## Approved Scope and Architecture

- Silo is development-only, pinned to the approved image tag
  `RELEASE.2026-11-12T00-00-00Z`, with a dedicated named volume and loopback
  ports 9000/9001. API startup must tolerate Silo unavailability.
- Use one private Bucket, `neo-bank-enrollment-videos`, with `staging/` and
  `videos/YYYY/MM/DD/` prefixes. The backend owns both keys; only staging is
  browser-writable. Persist `Enrollment.videoKey` only after successful
  validation and promotion.
- Use separate internal and browser-facing AWS SDK v3 S3 clients. The approved
  packages are installed at `@aws-sdk/client-s3@3.1182.0` and
  `@aws-sdk/s3-presigned-post@3.1149.0`.
- Add `EnrollmentVideoChallenge` and `EnrollmentVideoUploadIntent` entities
  under the Enrollment module, with the exact fields and constraints in the
  master prompt. Use forward-only migrations, BaseEntity, `TIMESTAMPTZ(3)`,
  PostgreSQL transactions, and the Enrollment row lock.
- Preserve existing Enrollment token authentication, ownership checks, scope,
  response envelope, Problem Details, Zod, Swagger, rate-limit, and bilingual
  translation conventions.
- Finalization uses a fenced two-minute lease, Silo object inspection, bounded
  temporary download, FFprobe metadata checks, conditional copy, destination
  verification, then one PostgreSQL transaction to set `videoKey`, verify the
  intent, and complete the Enrollment step. Staging cleanup follows commit.
- Frontend recording and upload are Phase 7, after backend and storage
  contracts are stable. File selection is excluded.
- Production Silo, a second Bucket, full decoding, advanced liveness, arbitrary
  retention, and background workers are excluded.

## Applicable Accepted Decisions

- ADR-027, ADR-029, ADR-030, and ADR-033 govern MikroORM, BaseEntity, UTC
  timestamps, immutable migrations, and migration review.
- ADR-039 governs the existing Redis-backed API idempotency boundary.
- ADR-041 and ADR-042 govern Enrollment lifecycle and step data, including the
  existing `videoKey` field.
- ADR-045 and ADR-048 govern opaque Enrollment tokens and request access
  context.
- ADR-021 governs English and Persian user-facing messages.

## ADR Plan

- **ADR-053 is Accepted** for the approved one-Bucket Silo flow, Challenge and
  Intent lifecycle, and verified Enrollment finalization.
- **ADR-054 is Accepted.** AWS SDK dependencies and the FFmpeg 9.1 source
  runtime were approved. The Silo image was approved, but its registry returned
  HTTP 403, so its runtime behavior remains unverified.
- Do not add schema constraints or indexes beyond those approved in the master
  prompt without presenting their technical need and receiving approval.

## Approved Lifecycle and Recovery Contracts

- While an Intent is `PENDING` or `PROCESSING`, requesting a new Challenge
  returns HTTP 409. An expired Presigned POST for a still-valid `PENDING`
  Intent is refreshed for the same key without consuming another attempt.
- Verify Silo `LastModified` precision and reject timestamps inside a measured
  safety margin around policy expiry. The copied object carries server-set
  `x-amz-meta-enrollment-video-intent-id` metadata for retry recovery. Neither
  behavior is verified until tested against the pinned image.
- Permanently invalid media transitions to `FAILED`; attempt bounded staging
  deletion and let the seven-day lifecycle rule cover deletion failure.
- Provision the Bucket, Service Account, policy, CORS, and lifecycle rule
  separately with operator-only credentials. API credentials cannot provision
  storage.
- The approved development browser origin is `http://localhost:3000`.

No additional database constraints or indexes are approved. Conditional copy,
metadata replacement, policy behavior, timestamp precision, and provisioning
commands remain verification gates because the approved image pull returned
HTTP 403.

## Phase Plan and Stop Conditions

1. **Phase 0 — Discovery and records:** complete repository/source inspection,
   baseline tests, this feature record, deferred registry, and ADR plan. Stop
   for review before infrastructure or application changes. Complete.
2. **Phase 1 — Dependency and storage infrastructure:** evaluation and
   dependency approval are complete. SDK dependencies, FFprobe build, and
   development-only pinned Silo Compose service are present. The approved Silo
   image cannot be pulled here (HTTP 403); actual storage compatibility remains
   blocked.
3. **Phase 2 — Schema:** entities and immutable forward migration are present
   and passed independent migration review. Real PostgreSQL integration and
   applying the migration remain unverified because Testcontainers is
   unavailable in this environment.
4. **Phase 3 — Domain lifecycle:** Challenge and Intent quotas, Enrollment row
   locking, idempotency, retry behavior, and authenticated endpoints are
   implemented with targeted unit coverage; real PostgreSQL concurrency tests
   remain outstanding.
5. **Phase 4 — Storage module:** two S3 clients, Presigned POST generation,
   bounded operations, conditional copy, and cleanup are implemented. The
   operator setup guide is present. Exact Silo behavior still needs integration
   verification.
6. **Phase 5 — API:** Challenge, Intent, and finalization endpoints and Swagger
   contracts are implemented; the empty-body completion bypass is removed.
7. **Phase 6 — Finalization:** bounded FFprobe inspection, lease fencing,
   conditional promotion, retry recovery, cleanup, and a dry-run-by-default
   operator reconciliation CLI are implemented. Silo timestamp precision and
   the five-second safety margin remain unmeasured, so release verification is
   incomplete.
8. **Phase 7 — Web:** deferred because the web app has no Enrollment form or
   state machine to integrate with. Do not add a standalone recording UI.
9. **Phase 8 — Hardening:** independent code and security reviews are complete;
   their correctness findings were fixed. Targeted type/test/format checks are
   still required. Silo, e2e, PostgreSQL, and full quality-gate verification
   remain incomplete.

## Baseline

- Repository status before Phase 0 documentation changes was clean.
- `pnpm test` could not start: the installed pnpm 12.18.0 could not acquire its
  package-manager engine-store lock for the pinned 12.10.1 (`ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK`).
- Direct API unit command, `node node_modules/vitest/vitest.mjs run`: 702/705
  passed; three `startup-url.spec.ts` cases failed because
  `uv_interface_addresses` returned `Unknown system error 1` in this host.
- Direct API e2e command failed during Vitest startup with `No test files found`
  and a source-map `code.charCodeAt is not a function` error; no e2e tests ran.
- Direct Redis integration command: all six suites failed to obtain a
  Testcontainers runtime; 89 tests were skipped.
- Direct PostgreSQL integration command: all six suites failed to obtain a
  Testcontainers runtime; 57 tests were skipped.
- Silo integration baseline does not exist; the service is defined in
  development Compose but the image could not be pulled to run its tests.

ADR-053 and ADR-054 were accepted after developer approval. AWS SDK packages,
the two entities, module registration, metadata and lifecycle tests, the
forward migration, API endpoints, storage module, finalization, operator guide,
and reconciliation CLI are present. The approved Silo Compose service is
configured but cannot be run until the image registry is reachable.
