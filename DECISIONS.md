# Architecture Decision Records

## ADR-001: Choose Turborepo for Monorepo Management

- **Status:** Accepted
- **Date:** 2026-10-23

### Context

The project consists of three applications maintained by a single developer:

- `apps/api`: NestJS backend.
- `apps/web`: Next.js web application.
- `apps/admin`: React application built with Vite.

The repository needs a unified development workflow, efficient task orchestration, reliable caching, and a structure that allows AI coding agents to understand and work across the entire codebase.

Since the team consists of one developer, minimizing operational overhead and unnecessary complexity is more valuable than adopting an extensive enterprise-oriented toolchain.

### Decision

Use **Turborepo** with pnpm workspaces to manage the monorepo.

The repository will use Turborepo for task orchestration, dependency-aware execution, local and remote caching when needed, and coordination of development, build, lint, test, and type-checking tasks.

Keeping all applications in one repository also allows AI coding agents to access the shared codebase, understand cross-application dependencies, and implement changes across application boundaries without coordinating separate repositories.

### Reasons for Choosing Turborepo

- **Solo development:** A lightweight setup with low maintenance overhead is better suited to a single-developer workflow.
- **AI-assisted development:** A unified repository provides AI coding agents with broader project context, making cross-application changes and shared configuration easier to understand and implement.
- **Task caching:** Turborepo can reuse cached task outputs and avoid unnecessary rebuilds when inputs have not changed.
- **Dependency-aware execution:** Tasks can run in the correct order based on workspace dependencies.
- **Parallel execution:** Independent tasks can run concurrently to improve development efficiency.
- **Incremental scalability:** The repository can introduce additional applications and packages without immediately requiring a more complex orchestration system.
- **Low configuration overhead:** Turborepo provides the orchestration capabilities needed by this project without requiring an extensive framework-specific architecture.

### Alternatives Considered

#### Nx

Nx is a mature monorepo tool with excellent Angular, React, and Node.js support, powerful code generators, and distributed task execution. However, it introduces significant conceptual overhead (projects, libraries, affected graph, computation caching configuration) that exceeds this project's needs. The learning curve and configuration surface area are disproportionate for a three-app repository with a single developer.

#### Yarn Workspaces + Custom Scripts

pnpm workspaces already provide dependency hoisting and isolation. Adding custom scripts for build, test, and lint orchestration would work but lacks Turborepo's intelligent caching, task dependency graph, and parallel execution. Maintaining custom orchestration scripts becomes a maintenance burden as the repository grows.

#### Npm Workspaces

Similar to Yarn workspaces but with slower installation and less mature lockfile management. pnpm is already the chosen package manager (ADR-004 equivalent).

### Consequences

**Positive**

- Fast, cached builds and tests across the monorepo.
- AI coding agents can navigate and modify cross-application code with full context.
- Adding a fourth application or shared package requires only a `package.json` in a new workspace directory.
- Turborepo's remote caching (when enabled) accelerates CI by reusing artifacts across runs.

**Negative**

- Turborepo adds a build dependency and requires a `turbo.json` configuration.
- The team must learn basic Turborepo concepts (pipeline, dependsOn, outputs, cacheDir).

### Implementation Notes

- `turbo.json` defines the pipeline: `build`, `lint`, `typecheck`, `test`, `dev`, `format` with appropriate `dependsOn` and `outputs`.
- `pnpm turbo run <task>` executes tasks in dependency order with caching.
- All three applications and any shared packages are pnpm workspaces under `apps/` and `packages/`.

### References

- [Turborepo Documentation](https://turbo.build/repo/docs)
- pnpm Workspaces: https://pnpm.io/workspaces
- Repository structure: `apps/api`, `apps/web`, `apps/admin`

---

## ADR-002: Adopt Fastify as the NestJS HTTP Platform

- **Status:** Accepted (superseded by ADR-032, 2026-11-15 — the Fastify adapter is replaced by the official Node HTTP adapter; this entry is retained as decision history)
- **Date:** 2026-10-23

### Context

NestJS supports two HTTP platforms: Express (the default) and Fastify. The choice affects performance, ecosystem compatibility, and the types used throughout the application (`FastifyRequest`/`FastifyReply` vs Express `Request`/`Response`).

### Decision

Use **Fastify** as the HTTP platform for the NestJS API.

### Reasons for Choosing Fastify

- **Performance:** Fastify has lower overhead and higher throughput than Express, which matters for a banking API serving concurrent requests.
- **Schema-based validation:** Fastify's native JSON Schema validation integrates cleanly with the project's Zod-based validation layer.
- **Type safety:** Fastify's TypeScript types are first-class and work well with NestJS's dependency injection.
- **Modern architecture:** Fastify is designed for async/await and modern Node.js patterns.

### Alternatives Considered

#### Express

Express is the NestJS default with the largest ecosystem of middleware. However, it has higher overhead, callback-based patterns, and weaker TypeScript integration compared to Fastify. The project does not depend on Express-specific middleware.

### Consequences

- All HTTP-related code must use Fastify types (`FastifyRequest`, `FastifyReply`) and patterns.
- Third-party middleware must be Fastify-compatible or wrapped.
- The global `HttpAdapterHost` and any platform-specific utilities must use the Fastify adapter.

### Implementation Notes

- `main.ts` creates the NestJS app with `NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter())`.
- `bootstrap()` configures Fastify-specific options: `trustProxy`, `bodyLimit`, etc.
- No Express imports or types appear in the codebase.

### References

- [NestJS Fastify Documentation](https://docs.nestjs.com/techniques/performance)
- [Fastify Documentation](https://www.fastify.io/docs/latest/)

---

## ADR-003: Adopt SWC for TypeScript Compilation

- **Status:** Accepted
- **Date:** 2026-10-23

### Context

The project needs a fast TypeScript compiler for development and production builds. Options include `tsc` (built-in), `esbuild`, `swc`, and `vite` (for frontend).

### Decision

Use **SWC** (via `@swc/cli` and `@swc/core`) for the NestJS API compilation.

### Reasons for Choosing SWC

- **Speed:** SWC is significantly faster than `tsc` for both development (watch mode) and production builds.
- **NestJS integration:** `@nestjs/swc` provides first-party integration with NestJS CLI.
- **ESM support:** SWC handles ESM output correctly for the project's `"type": "module"` configuration.
- **Minimal configuration:** A `.swcrc` file with a few options is sufficient.

### Alternatives Considered

#### tsc (TypeScript Compiler)

`tsc` is the reference compiler but is slower, especially in watch mode. It does not provide the compilation speed benefits needed for an efficient development loop.

#### esbuild

esbuild is extremely fast but has limited TypeScript type-checking support (it strips types without full checking). The project uses `pnpm typecheck` (tsc --noEmit) for type checking separately, so esbuild could work for compilation, but SWC's NestJS integration is more mature.

### Consequences

- `pnpm build` uses `nest build` with the SWC compiler.
- `pnpm dev` uses `nest start --watch` with SWC.
- Type checking is a separate `pnpm typecheck` step (`tsc --noEmit`).
- `.swcrc` contains the SWC configuration (module: ESNext, target: ES2022, etc.).

### References

- [SWC Documentation](https://swc.rs/)
- [@nestjs/swc](https://www.npmjs.com/package/@nestjs/swc)

---

## ADR-004: Use @nestjs/config and Zod for Configuration and Environment Validation

- **Status:** Accepted
- **Date:** 2026-10-24

### Context

The application needs a robust configuration system that validates environment variables at startup, provides type-safe access throughout the codebase, and follows the single-source-of-truth principle for environment definitions.

### Decision

Use **@nestjs/config** for configuration management and **Zod** for environment validation schemas.

### Reasons for Choosing This Combination

- **Single source of truth:** Zod schemas in `src/shared/config/env/schema/` define all environment variables with types, defaults, and validation. The `@nestjs/config` `registerAs` factories consume the validated Zod output.
- **Fail-fast startup:** Invalid configuration throws at bootstrap, before the application serves traffic.
- **Type safety:** `ConfigService.getOrThrow<T>()` returns fully typed config objects.
- **No `process.env` in application code:** The only `process.env` access is in the single validation layer (`env.config.ts`), enforced by Oxlint rules.
- **Per-feature config isolation:** Each feature module defines its own Zod schema and config factory (e.g., `enrollments.env.ts`, `enrollments.config.ts`).

### Alternatives Considered

#### @nestjs/config alone (class-validator / manual validation)

`@nestjs/config` supports `validationSchema` with Joi or class-validator, but Zod provides better TypeScript inference, a more ergonomic API, and is already used for request validation.

#### dotenv + manual validation

Reading `process.env` directly throughout the codebase violates the project's security and maintainability rules (lint-enforced `no-process-env`).

### Consequences

- Every new environment variable requires: a Zod schema entry in the feature's schema file, a config factory entry, and updates to `.env.example` + all environment-specific files.
- Configuration is accessed via `ConfigService.getOrThrow<FeatureConfig>(FEATURE_CONFIG)`.
- The `config.ts` wiring file re-exports all feature config symbols for convenience.

### Implementation Notes

- `src/shared/config/env/env.config.ts`: single validation entry point, calls all feature Zod schemas.
- `src/shared/config/config.ts`: barrel file re-exporting all feature config symbols.
- Feature config files: `src/shared/config/env/schema/<feature>.env.ts` + `src/shared/config/<feature>.config.ts`.

### References

- [@nestjs/config Documentation](https://docs.nestjs.com/techniques/configuration)
- [Zod Documentation](https://zod.dev/)

---

## ADR-005: Use URI-Based API Versioning

- **Status:** Accepted
- **Date:** 2026-10-24

### Context

The API needs a versioning strategy to allow backward-compatible evolution. Options include URI path versioning (`/api/v1/...`), header-based versioning, and query parameter versioning.

### Decision

Use **URI path versioning** with a global `/api` prefix and version in the path (e.g., `/api/v1/enrollments/challenge`).

### Reasons for Choosing URI Path Versioning

- **Explicit and discoverable:** Clients see the version in every request URL.
- **Simple routing:** NestJS controllers naturally map to versioned paths via `@Controller('api/v1/enrollments')`.
- **Caching friendly:** CDNs and proxies can cache per-version endpoints naturally.
- **No client complexity:** Clients don't need to manage custom headers.

### Alternatives Considered

#### Header-based versioning (`Accept-Version` or custom header)

More REST-purist but adds client complexity and is harder to debug (version not visible in URLs/logs).

#### Query parameter versioning (`?v=1`)

Least RESTful, easily stripped by proxies, not cache-friendly.

### Consequences

- Global prefix `/api` and version `v1` configured in `main.ts` bootstrap.
- Controllers use `@Controller('v1/enrollments')` (the `/api` prefix is global).
- Future versions add new controller modules (e.g., `v2/`) without modifying v1.

### Implementation Notes

- `app.setGlobalPrefix('api')` in `main.ts`.
- `app.enableVersioning({ type: VersioningType.URI, prefix: 'v', defaultVersion: '1' })`.
- Controllers: `@Controller({ path: 'enrollments', version: '1' })` or `@Controller('v1/enrollments')`.

### References

- [NestJS Versioning Documentation](https://docs.nestjs.com/techniques/versioning)

---

## ADR-006: Configure a Maximum Request Body Size of 1 MiB

- **Status:** Accepted
- **Date:** 2026-10-24

### Context

The Fastify server must enforce a reasonable request body size limit to prevent resource exhaustion from oversized payloads.

### Decision

Set the Fastify `bodyLimit` to **1 MiB** (1,048,576 bytes).

### Reasons

- Sufficient for all current and foreseeable JSON payloads (OTP requests, verification, etc.).
- Prevents memory exhaustion from malicious large payloads.
- Aligns with common API defaults.

### Alternatives Considered

#### Default (unlimited or very high)

Fastify's default is 1 MiB actually; explicitly setting it makes the limit visible and intentional.

#### Lower (e.g., 64 KiB)

Too restrictive for future endpoints that may accept base64-encoded documents or images.

### Consequences

- Requests exceeding 1 MiB receive HTTP 413 Payload Too Large.
- Configured in `main.ts` bootstrap: `bodyLimit: 1048576`.

---

## ADR-007: Use a Global `api` Prefix with a `/health` Exception

- **Status:** Accepted
- **Date:** 2026-10-24

### Context

The API should have a consistent base path for all versioned endpoints while allowing the health check to be accessible at a stable, version-neutral path.

### Decision

- Global prefix: `/api`
- Versioned endpoints under `/api/v1/...`
- Health check at `/health` (no prefix, no version)

### Reasons

- `/health` is a standard infrastructure endpoint used by load balancers, Kubernetes probes, and monitoring.
- Versioning the health check would require clients to know the API version for liveness/readiness probes.

### Consequences

- Configured in `main.ts`: `app.setGlobalPrefix('api', { exclude: ['/health'] })`.
- Health controller at `@Controller('health')` without version.

---

## ADR-008: Choose Pino for Structured Application Logging

- **Status:** Accepted
- **Date:** 2026-10-24

### Context

The application needs a fast, structured JSON logger that integrates with log aggregation systems and supports log levels, redaction, and child loggers.

### Decision

Use **Pino** as the core logging library.

### Reasons

- **Performance:** Pino is one of the fastest Node.js loggers, with minimal overhead.
- **Structured output:** JSON lines are ideal for log aggregation (ELK, Loki, Datadog).
- **Redaction:** Built-in support for redacting sensitive fields (e.g., `req.headers.authorization`).
- **Child loggers:** Hierarchical loggers with bound context (module, request ID).

### Alternatives Considered

#### Winston

Mature but slower and with a more complex API. Pino's performance and simplicity are preferred.

#### Console.log

Not structured, not production-ready, lint-banned in this project.

### Consequences

- All logging uses the injected `PinoLogger` or NestJS `Logger` (backed by nestjs-pino).
- Log level configured via `LOG_LEVEL` env var (default `info`).
- `LOG_LEVEL=debug` enables debug output in development.

---

## ADR-009: Use nestjs-pino for the NestJS Integration

- **Status:** Accepted
- **Date:** 2026-10-24

### Context

NestJS uses its own `LoggerService` abstraction. The application needs Pino integrated as the NestJS logger.

### Decision

Use **nestjs-pino** to bridge Pino with NestJS's logging abstraction.

### Reasons

- Seamless integration: `Logger` injected via `@Inject(PinoLogger)` or standard `Logger` works with Pino backend.
- Request ID correlation via `nestjs-pino`'s `http` context.
- Configuration through NestJS `ConfigModule`.

### Consequences

- `PinoLogger` provided by `nestjs-pino` module in `src/shared/logging/`.
- Application code uses standard NestJS `Logger` (from `@nestjs/common`); output goes to Pino.
- No direct Pino imports in feature modules.

---

## ADR-010: Use UUIDv4 for Request IDs

- **Status:** Accepted
- **Date:** 2026-10-24

### Context

Every HTTP request needs a unique identifier for tracing, debugging, and correlation across logs.

### Decision

Generate **UUIDv4** request IDs for every incoming request.

### Reasons

- Globally unique without coordination.
- Standard format, widely recognized in observability tools.
- Low collision probability for the project's scale.

### Alternatives Considered

#### ULID / KSUID

Sortable and include timestamp, but larger and less universally recognized than UUIDv4.

#### Incrementing integer

Requires coordination, not suitable for distributed systems.

### Consequences

- Request ID generated in `src/shared/http/request-id.middleware.ts` (or interceptor).
- Added to response headers as `X-Request-ID`.
- Included in all log lines via Pino child logger.
- Included in Problem Details error responses.

---

## ADR-011: Exclude Special Response Types from the Standard Success Envelope

- **Status:** Accepted
- **Date:** 2026-10-24

### Context

The application wraps all successful JSON responses in a standard envelope: `{ data, meta, apiVersion }`. Some responses (file downloads, streaming, redirects) must bypass this envelope.

### Decision

The following response types bypass the success envelope interceptor:

1. **File downloads** (`Content-Disposition: attachment`)
2. **Streaming responses** (Server-Sent Events, WebSockets)
3. **Redirects** (3xx status codes)
4. **Problem Details errors** (already handled by the global filter, never reach the envelope interceptor)

### Consequences

- `ResponseEnvelopeInterceptor` checks response headers/status before wrapping.
- Documented in `src/shared/interceptors/response-envelope.interceptor.ts`.

---

## ADR-012: Use ioredis Directly Without a Third-Party NestJS Redis Wrapper

- **Status:** Accepted
- **Date:** 2026-10-25

### Context

The application needs a Redis client for OTP storage, rate limiting, and future features. Options include raw `ioredis`, `@nestjs-modules/ioredis`, or a custom wrapper.

### Decision

Use **raw ioredis** directly, wrapped in a project-owned `RedisModule` with a `RedisService` abstraction.

### Reasons

- **No wrapper overhead:** Third-party wrappers add indirection, version lock-in, and often lag behind ioredis updates.
- **Full control:** The project owns the connection lifecycle, error handling, and method surface area.
- **Minimal surface:** `RedisService` exposes only what the application needs (get, set, setNxEx, deleteIfEquals, verifyOtpAndCountAttempts, checkOtpRateLimit, scanKeys, increment, etc.), not the full ioredis API.
- **Single connection:** One ioredis client shared via `RedisModule`, lifecycle managed by `RedisService` (`OnModuleInit`, `OnApplicationShutdown`).

### Alternatives Considered

#### @nestjs-modules/ioredis

Popular wrapper but adds a dependency, abstracts the client in ways that can conflict with custom Lua scripts and connection settings, and the project would still need a `RedisService` for application-level methods.

#### Custom wrapper around ioredis without NestJS module

Would lack NestJS lifecycle integration and DI.

### Consequences

- `src/shared/redis/redis.module.ts` provides the ioredis client as `REDIS_CLIENT` token.
- `RedisService` is the application interface, injectable everywhere.
- Direct client access via `@InjectRedis()` is an escape hatch for exceptional cases only.
- Lua scripts are defined as constants in `redis.service.ts` and executed via `client.eval()`.

---

## ADR-013: Global Redis Module with an Application-Level Abstraction

- **Status:** Accepted
- **Date:** 2026-10-25

### Context

The Redis client and its lifecycle must be managed centrally, with a clean application-level interface for feature modules.

### Decision

Create a **global `RedisModule`** in `src/shared/redis/` that:

- Provides a single ioredis client (`REDIS_CLIENT` token)
- Exposes `RedisService` with application-specific methods
- Manages connection lifecycle (`OnModuleInit`, `OnApplicationShutdown`)
- Provides `buildRedisKey()` for centralized key naming
- Reports health via a Terminus health indicator

### Consequences

- Feature modules import `RedisModule` and inject `RedisService`.
- No feature module creates its own Redis connection or imports ioredis directly.
- Key naming follows `<app>:<module>:<feature>:<resource>:<identifier>` via `buildRedisKey()`.
- Lua scripts are co-located in `RedisService` as constants.

---

## ADR-014: Use Swagger/OpenAPI with Development-Only Availability

- **Status:** Accepted
- **Date:** 2026-10-26

### Context

The API needs interactive documentation for development and consumer integration, but must not expose it in test or production.

### Decision

Use **@nestjs/swagger** with the following constraints:

- Swagger UI at `/docs`, document at `/docs/json` and `/docs/yaml`.
- Only enabled when `APP_ENV=development`.
- Request schemas derived from Zod via `toJsonSchemaObject()`.
- Shared response schemas (envelope, Problem Details) in `src/shared/swagger/openapi.schemas.ts`.
- Every endpoint must have Swagger decorators; undocumented endpoints are incomplete.

### Consequences

- `src/shared/swagger/swagger.setup.ts` configures Swagger.
- `main.ts` calls `setupSwagger(app)` only when `APP_ENV === 'development'`.
- E2E tests verify Swagger document completeness (`test/swagger.e2e-spec.ts`).

---

## ADR-015: Global HTTP Rate Limiting with Redis-Backed @nestjs/throttler

- **Status:** Accepted
- **Date:** 2026-10-26

### Context

The API needs rate limiting to prevent abuse. Options include in-memory, Redis-backed, or external (API gateway).

### Decision

Use **@nestjs/throttler** with a **custom Redis-backed storage** (`RedisThrottlerStorage`) for global rate limiting, with named policies (`short`, `long`) and endpoint-specific overrides via `@Throttle()`.

### Reasons

- **Redis-backed:** Works across multiple instances in production; survives restarts.
- **Named policies:** Global defaults (`short`: 10 req/1s, `long`: 100 req/1m) with per-endpoint overrides.
- **Atomic Lua script:** The custom storage uses a Lua script for atomic check-and-increment.
- **NestJS integration:** Guards, decorators, and module work natively.

### Consequences

- `src/shared/throttler/` contains the storage, guard, and module.
- `RATE_LIMIT_CONFIG` symbol configures default limits via env vars.
- Enrollments endpoints use `@Throttle({ short: { limit: 2, ttl: seconds(120) } })` for challenge and `{ short: { limit: 5, ttl: seconds(120) } }` for verify.

---

## ADR-016: Adopt Testcontainers for Integration and E2E Testing

- **Status:** Accepted
- **Date:** 2026-10-27

### Context

Integration and E2E tests require real Redis (for atomic Lua scripts, TTL, connection lifecycle) and future PostgreSQL. The project previously relied on a shared Docker Compose stack (`compose.dev.yml`) which caused test isolation issues.

### Decision

Use **Testcontainers** (Node.js) to start isolated Redis/PostgreSQL containers per test file or worker, with dynamic ports.

### Consequences

- `apps/api/test/testcontainers.ts` provides `TestRedis` class.
- `pnpm test:redis` and `pnpm test:e2e` use real containers.
- Unit tests (`pnpm test`) continue mocking `RedisService` — no Docker required.
- Image versions pinned in code (`redis:8.2-alpine`).

---

## ADR-017: OTP Verification Attempt Lockout for Enrollment Security

- **Status:** Accepted
- **Date:** 2026-11-08

### Context

The enrollment module implements OTP-based phone verification. The existing implementation:

- Generates a 6-digit OTP (900,000 possibilities) and stores it in Redis with a 120s TTL using `SET NX EX`.
- Tracks failed verification attempts in a separate Redis key (`attempts:<phone>`) with a 120s TTL (matching the OTP window).
- Atomically verifies and counts attempts via a Lua script: on success, both keys are deleted; on failure, attempts are incremented and the OTP is invalidated when attempts reach the configured maximum (default 5).
- Has a per-phone hourly rate limit (5 sends/hour) on the challenge endpoint via a sorted-set Lua script.
- Has per-IP throttling via `@nestjs/throttler` (challenge: 2/120s, verify: 5/120s).

**Vulnerability discovered:** The attempt limit is bypassable by requesting a new OTP after the previous one is invalidated:

1. Attacker requests OTP → OTP stored, no attempts key yet.
2. Attacker submits 5 wrong OTPs → attempts=5, OTP key UNLINKed (max reached).
3. Attacker requests new OTP → SET NX EX succeeds (old OTP key gone), new OTP stored, attempts=5 persists (TTL ~115s).
4. Attacker submits wrong OTP → attempts=6 ≥ 5 → new OTP immediately UNLINKed (1 guess per new OTP).
5. Rate limit allows 5 sends/hour → 9 total guesses/hour (5 initial + 4×1).
6. If the attempts key expires (120s from first failure) before the next OTP request, the counter resets → 5 fresh attempts per OTP → 25 guesses/hour.
7. **Critical:** The verify script's SUCCESS path does NOT check the attempts counter. A correct guess on a newly-issued OTP after max attempts still succeeds — the lockout only blocks wrong guesses.

Additionally, the 120s cooldown (enforced by `SET NX EX` on the OTP key) is bypassed when the OTP is invalidated by the attempt limit, because the key is deleted.

The rate limit and attempt limit enforce different boundaries: rate limit restricts OTP _issuance_ (5/hour), attempt limit restricts _verification guesses_ per OTP (5). They are not integrated, allowing the bypass.

### Decision

Introduce a **lockout mechanism** that prevents both OTP issuance and verification after the maximum failed attempts is reached, with a configurable lockout window independent of the OTP TTL.

**Changes:**

1. **New Redis key:** `neo-bank:enrollments:challenge:lockout:<phone>` — set atomically when attempts >= maxAttempts, TTL = `lockoutTtlSeconds` (configurable, default 900s = 15 min).

2. **Extended attempts key TTL:** The `attempts` key TTL becomes `lockoutTtlSeconds` (not OTP TTL), so the failure counter persists across OTP regeneration within the lockout window.

3. **Verify Lua script updated:**
   - First check: if lockout key exists → return 0 (reject) WITHOUT incrementing attempts (prevents lockout extension via verification spam).
   - On correct OTP: delete OTP key, attempts key, AND lockout key (defense-in-depth; success implies lockout shouldn't exist but clear it anyway).
   - On failure: increment attempts; if attempts >= maxAttempts → SET lockout key with TTL, UNLINK OTP key.

4. **Send (challenge) Lua script created:** New atomic `ISSUE_OTP_SCRIPT` combining:
   - Lockout key check → return `3` (locked) if present.
   - `SET NX EX` for OTP key → return `1` (created) or `0` (active OTP exists).
   - This replaces the two-call sequence (`checkOtpRateLimit` + `setNxEx`) for the security-critical path. The hourly rate limit remains a separate preceding check (it's a quota, not a security lock).

5. **Configuration:** Add `ENROLLMENTS_LOCKOUT_TTL_SECONDS` env var (default 900 = 15 min) and `ENROLLMENTS_MAX_VERIFY_ATTEMPTS` (existing, default 5).

6. **Error responses:** Both locked send and locked verify return the same generic `OTP_RATE_LIMIT_EXCEEDED` / `OTP_VERIFICATION_FAILED` messages as existing rate-limit/verification failures, so attackers cannot distinguish lockout from other limits.

### Reasons for Selecting This Approach

- **Atomicity:** Lockout is set and checked within the same Lua scripts that modify the OTP/attempts state — no race window.
- **Independent semantics:** Lockout TTL (security window) is independent of OTP TTL (issuance window). The attempts counter aligns with lockout, not OTP.
- **Defense-in-depth:** Success path clears lockout; lockout check in verify doesn't increment counter (prevents DoS extension).
- **Minimal API change:** Reuses existing error codes and generic messages; clients see no new error types.
- **Rate limit preserved:** The hourly per-phone quota (5/hour) remains as a complementary spam control.

### Alternatives Considered

#### 1. Only extend attempts key TTL (no lockout key)

Extend attempts TTL to e.g. 15 min. After max attempts, the attempts counter is ≥ max, so any new verify immediately fails (attempts ≥ max → UNLINK OTP). This gives 1 guess per new OTP, not 5. But:

- The success path still doesn't check attempts → correct guess after max attempts succeeds.
- No way to distinguish "locked" from "rate limited" in send path without a lockout key.
- Less explicit semantics; harder to reason about.

#### 2. Only add lockout check in verify (not in send)

Verify would reject during lockout, but send could still issue new OTPs (wasting rate-limit quota, creating unverifiable OTPs). The race between send's rate-limit check + SET NX EX and verify's lockout set is small but non-zero.

#### 3. Make lockout TTL = OTP TTL (120s)

Defeats the purpose — the lockout would expire with the OTP, allowing immediate re-attempt. The lockout must exceed the OTP window to be effective.

#### 4. IP-based lockout instead of per-phone

The existing per-IP throttler handles IP-level abuse. A per-phone lockout is necessary because the attacker targets a specific victim's phone number, potentially from many IPs (distributed attack).

#### 5. Progressive backoff (increasing lockout duration)

More complex; not justified for the current threat model. A fixed configurable window is simpler and auditable.

### Consequences

**Positive**

- Maximum incorrect OTP attempts is now a hard boundary that cannot be bypassed by requesting new OTPs.
- Attackers get exactly `maxVerifyAttempts` (default 5) guesses per lockout window (default 15 min), regardless of OTP regeneration.
- The per-phone rate limit (5/hour) and lockout (5 per 15 min) are complementary: rate limit prevents spam issuance, lockout prevents verification brute force.
- Atomic Lua scripts ensure no race conditions between concurrent send/verify operations.
- Generic error responses maintain indistinguishability of failure modes.

**Negative**

- Legitimate user who fails 5 times must wait the lockout window (15 min) before trying again. This is a UX trade-off for security; the window is configurable.
- A DoS attacker could intentionally trigger lockouts for known phone numbers. However, the lockout is per-phone and requires 5 failed verifications (which the attacker must initiate). The rate limit (5 sends/hour) and per-IP throttle (2/120s) make mass lockout triggering costly.
- Additional Redis key per phone during lockout (negligible memory).

### Implementation Notes

- **New key function** in `enrollments.keys.ts`: `challengeLockoutKey(phoneNumber)`.
- **New env var** in `enrollments.env.ts`: `ENROLLMENTS_LOCKOUT_TTL_SECONDS` (default 900).
- **Updated Lua scripts** in `redis.service.ts`:
  - `VERIFY_OTP_ATTEMPTS_SCRIPT` → add lockout check at start, set lockout on max attempts, clear lockout on success.
  - New `ISSUE_OTP_SCRIPT` for atomic lockout check + SET NX EX.
- **Updated `RedisService` methods**: `verifyOtpAndCountAttempts`, new `issueOtp` (or similar), `checkOtpRateLimit` remains for hourly quota.
- **Updated `EnrollmentsService`**: use new `issueOtp` method (lockout check + SET NX EX), pass lockout TTL to verify.
- **Configuration**: add lockout TTL to `EnrollmentsConfig`.
- **Tests**: add redis-spec and e2e tests for lockout behavior (bypass attempts, concurrent send/verify, lockout expiry, success clears lockout).

### Attack Probability Assessment (Quantitative)

**Parameters:**

- OTP space: 900,000 (6 digits, 100000–999999)
- Max attempts per lockout window: 5
- Lockout window: 900s (15 min)
- Rate limit: 5 OTP sends/hour per phone
- Per-IP verify throttle: 5/120s (not the binding constraint for distributed attacks)

**Single lockout window (15 min):**

- Attacker gets exactly 5 guesses (maxAttempts) before lockout.
- Probability of success in one window: `P = 1 - (1 - 1/900000)^5 ≈ 5.56e-6` (0.000556%)

**Per hour (4 lockout windows × 5 attempts = 20 guesses max, but rate limit caps at 5 OTPs/hour = 5 windows max if spaced):**

- Effective: 5 guesses per hour (rate limit 5 sends, each send allows up to 5 attempts but lockout stops after first 5).
- Actually: first OTP gives 5 attempts → lockout. Subsequent sends during lockout are rejected. After lockout expires (15 min), attacker can send 1 OTP (if rate limit allows), get 5 attempts, lockout again. In 60 min: 60/15 = 4 lockout cycles → 4 × 5 = 20 attempts, but rate limit 5/hour caps at 5 OTPs = 5 × 5 = 25 attempts IF lockout expires before rate limit window ends... wait, rate limit is rolling 60 min. With lockout 15 min, the attacker can at most get 5 OTPs/hour. Each OTP before lockout gives 5 attempts? No — after first OTP's 5 attempts, lockout triggers. Next OTP request during lockout is rejected by lockout check. So only 1 OTP per lockout window = 5 attempts per 15 min = 20 attempts/hour max, but rate limit 5/hour means at most 5 OTPs = 25 attempts if lockout didn't block sends. With lockout blocking sends, it's 4 windows × 5 = 20 attempts/hour. But the lockout prevents the send, so rate limit isn't the binding constraint — the lockout is.

**Worst-case per hour (lockout blocks sends, 4 lockout cycles/hour):**

- 4 × 5 = 20 guesses/hour
- `P = 1 - (1 - 1/900000)^20 ≈ 2.22e-5` (0.00222%)

**Comparison to pre-fix (no lockout, 25 guesses/hour max):**

- Pre-fix: `P = 1 - (1 - 1/900000)^25 ≈ 2.78e-5` (0.00278%)
- Fix reduces hourly success probability by ~20% and more importantly makes the bound **predictable and non-bypassable** (exactly maxAttempts per lockout window, not per OTP).

**Assumptions:**

- OTP is uniformly random (cryptographically secure `randomInt`).
- Attacker cannot observe OTP values (no SMS delivery yet).
- Attacker cannot bypass rate limits (5 sends/hour per phone, 2/120s per IP).
- Lockout TTL is exactly enforced (Redis TTL accuracy ±1s).
- Distributed attack from many IPs: per-IP throttle not binding; per-phone rate limit and lockout are the only constraints.

### References

- OWASP Authentication Cheat Sheet: Brute Force Protection
- NIST SP 800-63B: Authentication and Lifecycle Management
- ADR-013 (Redis module), ADR-015 (Rate limiting), ADR-016 (Testcontainers)
- `prompts/_023-production-ready-otp-enrollment-flow.md`, `prompts/_025-otp-slow-harassment-prevention.md`

---

## ADR-018: HMAC-SHA-256 Digest Storage for Enrollment OTPs

- **Status:** Accepted
- **Date:** 2026-11-10

### Context

The enrollment OTP flow stores OTP values in Redis as plaintext under `neo-bank:enrollments:challenge:otp:<phone>` with a 120s TTL. A Redis read-only compromise (unencrypted snapshot or backup leak, replication tap, accidental exposure via `GET`/logging tooling) therefore exposes every active OTP as a directly usable credential.

The OTP itself has only ~19.8 bits of entropy (`log2(900000)` for six digits in 100000–999999). Any storage form that lets an attacker _verify a candidate offline_ — plaintext, plain SHA-256, or salted SHA-256 — allows exhaustive enumeration of the space once the stored value is in hand. The existing defenses (5 attempts per 900s lockout window, 5 sends/phone/hour, per-IP throttles) constrain only _online_ guessing; they do not apply to an attacker working offline from leaked Redis data. This item was tracked as mandatory deferred work (`DEFERRED.md`, item 1).

### Decision

Replace plaintext OTP storage with keyed digests, keeping the Redis key structure, TTLs, rate limits, lockout semantics, and HTTP contracts unchanged:

1. **New required env var `ENROLLMENTS_OTP_HMAC_SECRET`** — a dedicated cryptographic secret, validated by the Zod environment layer at startup: exactly 64 hexadecimal characters, i.e. 32 decoded bytes (`openssl rand -hex 32`). No default, no fallback, never logged, never stored in Redis, must be identical across all API instances, and must not be reused from other credentials (JWT/session secrets). It is decoded to its 32 key bytes before use — the encoded string length is never mistaken for the key length.

2. **Digest generation in Node.js:** the stored value is `HMAC-SHA-256(key, "<phone>:<otp>")` using `node:crypto` `createHmac`. The phone number is bound into the HMAC input: it is validated digits-only by the request schema, so `:` is an unambiguous separator, and binding it prevents digest substitution between challenges (an attacker with Redis _write_ access cannot copy the digest of an OTP they legitimately received for their own phone onto a victim's phone key).

3. **Issuance:** `requestChallenge` computes the digest and passes it to the existing atomic `ISSUE_OTP_SCRIPT` (lockout check + `SET NX EX`). The script performs no comparison; only the stored value changes from six digits to 64 hex characters. Key, TTL, and NX semantics are untouched.

4. **Verification — comparison entirely in Node.js with `crypto.timingSafeEqual`:**
   - Read the stored value with a plain `GET`.
   - Compute the HMAC digest of the submitted OTP and compare it against the stored digest over equal-length 32-byte buffers. A missing or malformed stored value (wrong length, non-hex) results in a failed verification — never an exception, never a fallback comparison of raw values. No plaintext `===`/`==` comparison exists anywhere.
   - Atomically resolve through a Lua script that performs **no digest comparison**: it receives the Node-side `matched` result and either (a) rejects because the lockout key exists (without counting an attempt), (b) consumes — `UNLINK` of otp/attempts/lockout — when matched and the OTP key still exists, or (c) counts the failed attempt (`INCR` + lockout set at max).

   **Why the Lua script does no digest comparison (deliberate deviation from "compare inside the atomic script"):** ordinary Lua string equality is not a timing-safe comparison, and the project forbids hand-rolling constant-time comparison inside Redis. The comparison therefore happens in Node with `crypto.timingSafeEqual`. The match decision is computed against a `GET` snapshot, and the resolve script re-checks both the lockout key and the OTP key's existence authoritatively at resolve time, so the attempt limit remains non-bypassable: any resolve executed after the lockout is set is rejected, exactly as in the fully-atomic variant. `WATCH/MULTI/EXEC` is not required because the resolve script alone provides the necessary atomicity.

   **Documented residual window (stale match after rotation):** between the `GET` and the resolve, the OTP key can expire and — since `SET NX` only guards an existing key — a new challenge can re-create it with a _different_ digest. In that sub-millisecond window, a `matched` decision (which always required a genuinely valid OTP for that phone) consumes the newly issued OTP without it being verified. This is not an authentication bypass — knowledge of a valid OTP for the same phone is still required, and phone binding prevents cross-phone substitution — and the old fully-atomic comparison would instead have counted the attempt. **Superseded by ADR-019:** consumption is now bound to a per-issuance challenge ID verified atomically at resolve time, closing this window; this paragraph is retained as decision history.

   **Documented micro-difference:** none — enforced semantics are identical to the previous fully-atomic script. The resolve script implements the same three outcomes (lockout present → reject without counting; matched and the OTP key still exists → consume; anything else → count the attempt), so a matched decision whose OTP key disappeared between the `GET` and the resolve falls through to attempt counting exactly as the old script counted a verify against a missing key. The comparison is merely computed against a snapshot instead of inside the script; every state transition remains atomic.

5. **No migration, no plaintext fallback:** OTPs issued before deployment fail verification under the new mechanism and expire naturally within ≤120s; users re-request a code. Verification of a plaintext value against a digest can never succeed, so no compatibility path is offered.

### Alternatives Considered

- **Plaintext storage (status quo):** simplest and directly verifiable, but a Redis read-only leak exposes usable OTPs. Rejected — this is the problem being solved.
- **Plain SHA-256:** one-way, but with only ~19.8 bits of search space, an attacker holding the digest enumerates all 900,000 candidates in seconds on commodity hardware. Rejected.
- **Salted SHA-256:** defeats precomputation, but the salt sits next to the digest in Redis; exhaustive enumeration of the small space per-salt remains trivial. Rejected.
- **HMAC-SHA-256 (selected):** keyed verification — without the independently protected secret, stored digests cannot be matched against candidate OTPs at all. No new dependency (`node:crypto`), microseconds per verify.
- **Encryption (e.g. AES-GCM):** reversible; requires key management _and_ decryption on every inspection, while verification only needs a digest comparison. Provides no benefit over HMAC here and keeps usable ciphertext in Redis. Rejected.
- **Argon2id/bcrypt:** password hashing is the wrong tool class: designed for human-memorable low-entropy passwords without rate limiting, costing tens to hundreds of milliseconds per verification on a hot endpoint, while the actual enforcement of bounded guessing already comes from the attempt limit and lockout. HMAC achieves the keyed-verification goal at negligible cost. Rejected.
- **Comparison inside the atomic Lua script (digest-vs-digest):** preserves single-round-trip atomicity, but relies on Lua string equality — a timing-sensitive comparison of secret-derived values, which the decision explicitly excludes. The two-phase Node-compare + atomic resolve achieves equivalent enforced semantics.

### Consequences

**Positive**

- Redis read-only compromise no longer yields usable OTPs: digests without the HMAC secret cannot be matched against candidate codes offline.
- Digest substitution between phone numbers is blocked by phone binding.
- Digest comparison is timing-safe (`crypto.timingSafeEqual` over fixed-length buffers).
- OTP lifecycle, Redis keys, TTLs, rate limits, lockout semantics, and HTTP contracts are unchanged; no new dependencies.

**Negative / limitations (stated plainly)**

- HMAC does **not** increase OTP entropy. If an attacker obtains _both_ Redis data and the HMAC secret, offline brute-force of a single digest is limited only by the ~19.8-bit OTP space — computationally trivial. The scheme's security therefore rests on the secret being protected independently of Redis.
- Online guessing resistance is **unchanged**: it continues to depend on the attempt limit, lockout, rate limits, and TTL, none of which this decision modifies.
- Redis _write_ access is not mitigated beyond phone binding: an attacker who can write can delete OTPs or attempt to poison state as before.
- `timingSafeEqual` protects the byte comparison only, not every conceivable timing side channel of the endpoint.
- Rotating the secret invalidates all pending digests instantly (at most 120s of in-flight codes fail); operators must deploy rotation with that expectation.

### Operational Implications

- **Provisioning:** the secret is generated once per environment (`openssl rand -hex 32`) and provided through the existing env-file workflow (`ENROLLMENTS_OTP_HMAC_SECRET`); startup fails fast when it is missing, malformed, or not 32 decoded bytes.
- **Consistency:** all API instances verifying the same OTPs must share the identical secret — same requirement class as any shared signing credential.
- **Rotation:** restart all instances with the new value; pending OTPs issued under the old key fail verification and users re-request. No automatic dual-key window is provided (YAGNI for a 120s validity window).
- **Migration:** none; no dual-read of plaintext.

### References

- `docs/security-otp-enrollment.md` (threat model, updated alongside this ADR)
- ADR-013 (Redis module), ADR-017 (OTP verification attempt lockout)
- `apps/api/src/modules/enrollments/` (digest module, service), `apps/api/src/shared/redis/redis.service.ts` (resolve script)
- `DEFERRED.md` item 1 (resolved by this ADR; approach adapted from the suggested Argon2id to HMAC-SHA-256, see Alternatives)

---

## ADR-019: OTP Verification Hardening — Conditional Attempt Counting and Challenge Identity

- **Status:** Accepted
- **Date:** 2026-11-10

### Context

Two findings from the judge review of ADR-018 (tracked with full investigation results in `docs/judge-findings.md`, F1/F2):

1. **Lockout without a challenge (F1, Medium):** the resolve script counts attempts whenever the OTP key is missing — expired, consumed, or never issued. Because `ISSUE_OTP_SCRIPT` refuses issuance while a lockout exists, an unauthenticated attacker can lock any phone out of issuance entirely with garbage verify requests, without the victim ever requesting a challenge. The per-IP throttle (5 req/120 s) bounds single-source abuse but not distributed per-phone abuse. This behavior predates ADR-018 (ADR-017's script had the same fall-through) and was a documented trade-off; this ADR now resolves it.

2. **Stale match consumes a replaced challenge (F2, Low):** ADR-018's verification compares the digest against a `GET` snapshot in Node and the resolve script consumes on `matched && EXISTS otpKey`. In the sub-millisecond gap the key can expire and be re-issued with a different digest, so a matched decision consumes a challenge that was never verified. No authentication bypass (a genuinely valid OTP for the same phone is still required), but consumption and verification can diverge.

### Decision

**F1 — attempt counting is conditional on a live challenge.** The resolve script increments `attemptsKey` (and can set the lockout) only when `EXISTS otpKey == 1`. Verification against a missing, expired, or consumed challenge is rejected without touching any state. Consequences, verified against the full lifecycle:

- Every path that can create `lockoutKey` now requires a live challenge, so the no-challenge lockout DoS is impossible. Triggering a lockout now costs the attacker a real issuance (per-phone 5 sends/hour) plus max wrong guesses against that live challenge — the bounded §2.5 scenario.
- Brute-force protection is unchanged: guesses only matter against a stored OTP, attempts still count while it is live, the OTP cannot be extended (`SET NX`, fixed 120 s TTL), and the attempts counter persists across challenge replacement within the lockout window (ADR-017).
- No new enumeration or error surface: the resolve still returns a single boolean and every failure remains one generic response.

**F2 — challenge identity binds consumption to the verified snapshot.** Every issuance generates a `crypto.randomUUID()` challenge ID and stores `<challengeId>:<digest>` under the existing key. Verification parses the stored value; the digest comparison stays in Node with `crypto.timingSafeEqual`; the observed challenge ID is passed to the resolve script, which consumes the challenge only when the currently stored value's ID prefix still equals the observed one. A replaced challenge (ID mismatch) falls to the attempt branch instead of being consumed.

The challenge ID is a random identifier, not secret-derived material; comparing it inside Lua does not reintroduce the timing-sensitive comparison of secret digests that ADR-018 excluded. `crypto.timingSafeEqual` remains the only comparison of secret-derived values. The ID is internal — it is never returned to, or accepted from, clients, so the API contract is unchanged and the API-level `challengeId` deferral (`DEFERRED.md` item 2) remains deferred.

### Alternatives Considered

**F1:**

- _Gate on OTP existence (selected):_ script-only change; removes every lockout-without-challenge path while keeping enforced attempt semantics identical for live challenges.
- _Gate + independent per-phone verify rate limiter (new sorted-set key and script):_ rejected as YAGNI — after gating, stateless garbage verifies have no security effect and no state cost; the global throttler bounds volume. Revisit if abuse patterns appear.
- _Separate verification lock from issuance lock (two lockout keys):_ rejected — a larger redesign of ADR-017's semantics without additional protection.

**F2:**

- _Challenge ID + atomic compare-and-consume (selected):_ one script, one round trip, no new concurrency pattern; consumption is provably bound to the verified snapshot.
- _`WATCH`/`MULTI`/`EXEC` optimistic transactions:_ equivalent guarantees but the match decision happens outside the transaction, all three keys must be watched, a bounded retry loop is required, and transactions are a pattern that does not exist in this codebase — more machinery for the same outcome. Rejected.
- _Script returns the current value for Node re-comparison:_ re-creates the fetch-then-compare race or pushes the digest comparison into Lua. Rejected.

### Consequences

**Positive**

- A phone can no longer be locked out of issuance without a live challenge; the remaining lockout path requires a real issuance.
- Consumption and verification are snapshot-consistent: an expired or replaced challenge is never consumed through a stale match; the previous residual window (documented in ADR-018) is closed.
- Enforced attempt semantics for live challenges are unchanged; all Lua state transitions remain single-script atomic.

**Negative**

- Verification against an expired OTP no longer counts an attempt (previously counted). This is the intended behavior: attempts exist to bound guessing of a _live_ code.
- The stored value grows from 64 to 101 characters (UUID + separator + digest); a UUIDv4 is generated per issuance.
- Parsing adds one strict-format step; a malformed stored value is fail-closed (failed verification, no consumption, no exception), same as ADR-018's malformed-digest handling.

### References

- `docs/judge-findings.md` (F1/F2 investigation record), ADR-017, ADR-018
- `apps/api/src/modules/enrollments/enrollments.otp-digest.ts` (challenge value compose/parse), `apps/api/src/shared/redis/redis.service.ts` (resolve script)
- `docs/security-otp-enrollment.md` (threat model, updated alongside)

---

## ADR-020: Migrate the Development Redis Service to Redis Stack with Bundled Redis Insight

- **Status:** Accepted
- **Date:** 2026-11-10

### Context

The Docker development stack (`compose.dev.yml`) runs a standalone `redis:8.2-alpine` server. Developing and debugging the enrollment OTP flow, the rate-limiting Lua scripts, and future Redis-backed features requires inspecting live keys, TTLs, and script behavior. Redis Insight is the official GUI for this, but running it as a separately managed Compose service would add another image, port mapping, healthcheck, and connection configuration — extra infrastructure for a developer-only tool.

Redis Stack bundles the Redis server, the Redis Stack modules, and Redis Insight in a single image (`redis/redis-stack`): Redis serves on port 6379 exactly as before, and Redis Insight listens on port 8001 inside the same container. Swapping the image makes Insight available automatically whenever the local stack starts, with no additional service to manage.

### Decision

- **Development stack only:** the `compose.dev.yml` `redis` service uses `redis/redis-stack:latest`. The standalone Redis connectivity contract is preserved unchanged: same service name (`redis`), same internal port (6379), same authentication (`--requirepass` via the image's `REDIS_ARGS`), same ephemeral persistence settings (`--save '' --appendonly no`), same healthcheck mechanism, same networks and dependency wiring.
- **Redis Insight is exposed only in development** through the host mapping `${REDIS_INSIGHT_PORT:-8001}:8001` and is reachable at `http://localhost:8001`. The production stack (`compose.prod.yml`) keeps the version-pinned standalone `redis:8.2-alpine` image and exposes no Redis ports; production gains nothing from a developer GUI and does not carry an unpinned `latest` image.
- **The API logs the Redis Insight URL at startup** — `Redis Insight: http://localhost:8001` — through the existing Pino startup logging (`main.ts` / `startup-url.ts`). The URL comes from a new optional `REDIS_INSIGHT_URL` environment variable, set only by the development Compose stack. When the variable is unset (local non-Docker development, production), the line is not logged, so the API never advertises an address it cannot know exists.

### Alternatives Considered

- _Keep the standalone Redis server without Redis Insight:_ no infrastructure change, but developers keep inspecting Redis through raw `redis-cli` commands; rejected as a worse development experience for zero cost saving.
- _Keep Redis Server and run Redis Insight as a separate Compose service:_ decouples the images and keeps the server minimal, but adds a second container to configure, expose, healthcheck, and wire to the same network — exactly the separately managed service this migration avoids. Rejected.
- _Use the Redis Stack image with bundled Redis Insight (selected):_ one image, one container, one port mapping; Insight appears automatically with the dev stack. Cost: the image is larger and carries modules the application does not use yet.

### Consequences and Trade-offs

**Positive**

- Redis Insight is available without managing a separate service; it starts with the stack it inspects.
- Developers discover the Insight URL directly from the API startup log.
- The dev server gains Redis Stack capabilities (JSON, search, time series, bloom filters) should a future feature need them.

**Negative**

- `redis/redis-stack:latest` is unpinned, diverging from the repo's version-pinned image convention; the trade-off is accepted for the developer tooling image only. Revisit pinning when a Stack version is chosen for production use.
- The dev container consumes more memory than the standalone server (bundled modules + the Insight web UI).
- The Insight interface must stay restricted to the local development environment; it must never be exposed in production or on public networks. The production stack's Redis remains isolated on the internal network.

### References

- `docker/compose.app.dev.yml` (redis service), `docker/env/.env.docker.example` (REDIS_INSIGHT_PORT), `apps/api/src/shared/http/startup-url.ts` and `apps/api/src/main.ts` (startup logging), `apps/api/src/shared/config/env/schema/server.env.ts` (optional REDIS_INSIGHT_URL)
- `docs/docker.md` (ports table, Insight access)

---

## ADR-021: Bilingual Internationalization (en/fa) via the Official @nestjs/i18n

- **Status:** Accepted
- **Date:** 2026-11-10

### Context

The API is English-only. Every user-facing message — the success envelope's `message`, Problem Details `title`/`detail`, OTP service error details, and Zod validation messages — is a hardcoded English string constant. The application must support English (`en`) and Persian (`fa`), resolved per request from `Accept-Language` only, without changing any API contract. Clients already rely on machine-readable fields (`code`, `status`, `type`, envelope shape) as the stable contract; human-readable fields (`title`, `detail`, `message`) are documented as non-contractual.

The existing architecture has three message-producing paths: the `ResponseEnvelopeInterceptor` (success `message`), the `ProblemDetailsFilter` (exception `title`/`detail`, including Zod message arrays joined from `BadRequestException`), and the `ZodValidationPipe` (Zod issue strings). Zod 4 is a Standard Schema implementer.

### Decision

Introduce the official **`@nestjs/i18n`** (NestJS org, first-party, zero runtime dependencies, peer deps `@nestjs/common|core ^12.1.0`, `@standard-schema/spec ^1.0.0`) as the single i18n foundation:

- **Locale configuration:** `defaultLocale: 'en'`, `supportedLocales: ['en', 'fa']` pinned explicitly (loaded catalog directories never widen the set), `fallbacks: { 'fa-IR': 'fa', 'en-US': 'en' }`. English is the default and the catalog source of truth.
- **Locale resolution:** `AcceptLanguageLocaleResolver` as the only active resolver, registered in one centralized `I18nModule.forRootAsync` call with an in-place comment block documenting exactly how to add further resolvers (import source, registration point, input configuration, ordering = precedence, supported-locale requirement, tests to add). Missing header, unsupported languages, and `q` values resolve per the library's documented behavior; regional identifiers fall back to their base language.
- **Request isolation:** the library's middleware + AsyncLocalStorage context. No mutable global locale state; concurrent requests cannot interfere.
- **Response headers:** `responseHeaders: true` (library default) sets `Content-Language` and `Vary: Accept-Language`.
- **Catalogs:** JSON, per locale, namespaced files (`common`, `validation`, `errors`, `otp`) under `apps/api/src/i18n/{en,fa}/`, shipped to production through `nest-cli.json` `compilerOptions.assets` → `dist/i18n/**` (covered by turbo `outputs: dist/**` and the production image's `COPY dist`), loaded via `JsonI18nLoader({ path: join(import.meta.dirname, 'i18n'), watch: <development only> })`.
- **Missing-key policy:** `'throw'` in development and test (fail visibly), `'fallback'` (to English, with diagnostics) in production.
- **Type safety:** the English catalog is type-imported and augmented into `I18nTypes`, making unknown keys a compile error.
- **Integration by adaptation, not replacement:** the existing `ZodValidationPipe`, `AppHttpException`, `ProblemDetailsFilter`, and `ResponseEnvelopeInterceptor` keep their responsibilities and output shapes. Only message production is localized: Zod schema messages reference catalog keys (`i18nIssueMessage`), the pipe translates issues before formatting; services throw `AppHttpException(code, t(key, args), status)`; the filter translates `title` and generic fallback details at response time; the envelope translates only `message`. HTTP statuses, `ErrorCode` values, and envelope/error structures are unchanged.
- **Non-goals:** no locale other than `en`/`fa`; no additional resolvers activated; no translation of JSON property names, error codes, enum identifiers, health machine fields, ioredis error passthrough, env-schema operator messages, or logs; the Fastify-level request-ID rejection stays English (it runs before the i18n middleware).

### Reasons

- First-party package: guaranteed NestJS 12 alignment, maintained by the Nest team; peers match the installed Nest 12.2.0 exactly.
- Native Standard Schema support fits Zod 4 without a wrapper.
- AsyncLocalStorage context resolves locale per request with no scoped proxies and works from singleton services.
- All behaviors the task requires — q-value parsing, regional fallback, plural categories via `Intl.PluralRules`, missing-key policy, response headers, typed keys — are built in.

### Alternatives Considered

- _`nestjs-i18n` (toonvanstrijp) 10.8.5:_ mature and widely used, but lacks a Standard Schema validation pipe, declares `peerDependencies: "*"` (no Nest 12 contract), and is community-owned. Rejected in favor of the first-party package.
- _Custom minimal i18n (~200 lines):_ feasible, but re-implements Accept-Language negotiation, plural rules, fallback chains, and cache headers — worse than using the platform's official module.
- _Translate centrally in the exception filter only:_ would couple the filter to every throw site's keys and lose throw-time interpolation arguments; rejected.

### Consequences and Trade-offs

**Positive**

- A single, typed catalog source of truth; adding a language is a new directory plus a `supportedLocales` entry.
- Validation, error, and success message localization with no change to wire contracts.
- Dev/test failures on missing keys keep catalogs honest; production degrades to English with diagnostics.

**Negative**

- `@nestjs/i18n` is young (first releases, 0.x). Maturity risk accepted in exchange for first-party stewardship; bugs found in the package are reported upstream (and contributed back where practical) rather than worked around silently.
- JSON catalogs must be manually kept structurally consistent; catalog-consistency tests enforce this.
- Error message text becomes locale-dependent; consumers must keep relying on `code`/`status`/`type` (already the documented contract).

### References

- `apps/api/src/shared/i18n/` (module registration), `apps/api/src/i18n/{en,fa}/` (catalogs), `apps/api/src/shared/pipes/zod-validation.pipe.ts`, `apps/api/src/shared/filters/problem-details.filter.ts`, `apps/api/src/shared/interceptors/response-envelope.interceptor.ts`
- Official documentation: `https://docs.nestjs.com/application/i18n`

---

---

## ADR-022: Centralized Logging with Grafana Alloy, Loki, and Grafana

- **Status:** Accepted
- **Date:** 2026-11-11

### Context

The API logs structured JSON through the existing Pino pipeline (ADR-008/009) to stdout, and every other container logs to stdout/stderr as well. Investigating behavior across containers today means `docker logs` per container: no cross-service search, no persistence beyond the Docker json-file rotation, no level filtering, no request-ID correlation across services, and nothing survives container recreation. The project needs a beginner-friendly, self-hosted centralized logging environment that (a) integrates into the existing Docker infrastructure without redesigning it, (b) preserves the existing application logger untouched, and (c) doubles as a practical learning environment for the observability ecosystem (metrics and tracing are explicitly out of scope for this phase).

### Decision

Introduce an independently managed **monitoring Compose stack** (`compose.monitoring.yml`, project `neo-bank-monitoring`) with three version-pinned services on an isolated network, alongside a documentation set (`docs/observability/`) including a Persian learning guide:

- **Grafana Alloy** (`monitoring/alloy/config.alloy`) collects logs through the Docker daemon socket: `discovery.docker` discovers only running containers of the `neo-bank-dev`/`neo-bank-prod` Compose projects, `discovery.relabel` derives low-cardinality labels (`env`, `service`, `container`) from the container name (guarded by a `keep` rule), `loki.source.docker` tails container stdout/stderr with a persisted positions file, `loki.process` parses pino JSON (numeric `level` → label, `time` → timestamp), and `loki.relabel` maps pino level numbers to names. High-cardinality values (request IDs, user IDs) stay in the log body and are never labels.
- **Grafana Loki** (`monitoring/loki/loki.yml`) runs as a single binary with filesystem storage on a named volume, TSDB schema v13, and 7-day retention enforced by the compactor — sized for a local learning environment.
- **Grafana** (`monitoring/grafana/`) provisions the Loki data source and one practical investigation dashboard as code (loopback-only port, admin credentials via the monitoring env file, no self-signup, telemetry disabled).
- **Independence:** the monitoring stack has its own project name and network; no application service joins it and no application depends on it. Stopping monitoring never stops the applications; Alloy buffers and retries pushes while Loki is unavailable. The socket mount is the single privileged surface (`:ro` mount, `no-new-privileges`, supplemental docker GID instead of root) and is documented as local-only.
- **Logger preservation:** the existing Pino logger and its contract are unchanged. One optional env variable, `LOG_PRETTY` (exact strings `true`/`false`), overrides the pretty-print default; the development Compose stack sets `LOG_PRETTY: 'false'` so the containerized API emits structured JSON for collection, while host-side development keeps `pino-pretty`. Unset behavior is exactly as before.
- **Log rotation:** all Compose services (dev, prod, monitoring) get bounded json-file logging (`max-size: 10m`, `max-file: 3`) so host-side container logs can no longer grow without limit.

### Alternatives Considered

- _Promtail instead of Alloy:_ the legacy collector is in maintenance mode (LTS only until 2026-03-01); its successor Alloy implements the same `loki.*` pipeline stages in the River language. Rejected to avoid adopting a deprecated component on day one.
- _OpenTelemetry Collector:_ the general-purpose telemetry collector would require application instrumentation changes (the task forbids replacing the logger) and adds concept overhead before the basics are learned. Deferred to the observability roadmap (tracing phase).
- _Collection via mounted json-file log directories:_ binds Alloy to the host filesystem layout and Docker's log format, and breaks where `local` or journald drivers apply. Docker API tailing is format-stable and container-dynamic. Rejected.
- _Embedding monitoring services into `compose.dev.yml`/`compose.prod.yml`:_ couples application startup to monitoring, contradicts the independence requirement, and makes `down` of one stack affect the other. Rejected in favor of a separate file.
- _Keeping dev on pino-pretty and parsing pretty lines in Alloy:_ fragile (ANSI color codes, level names embedded in prose) and defeats the structured pipeline. Rejected in favor of the `LOG_PRETTY` override.

### Consequences and Trade-offs

**Positive**

- Every container's logs are searchable in one place within minutes of starting the stack: filter by service/env, find errors, correlate by request ID — with zero application-code change beyond the optional `LOG_PRETTY`.
- The learning objective is served by a deliberately small, fully documented pipeline where each configuration line maps to a guide chapter.
- Log collection, storage, and visualization can be stopped, restarted, and upgraded independently of the applications.

**Negative**

- The Alloy container holds full Docker daemon control through the socket (mount read-only, `no-new-privileges`, non-root + supplemental GID). Acceptable locally; a production deployment must front the socket with a restricted read-only API proxy or move collection into the platform.
- Single-replica Loki on local disk: no high availability, no backup — a learning configuration, explicitly not production-grade.
- Loki's index model (label-based) rewards low cardinality; adding per-request labels would degrade it. The guide and comments teach the boundary.
- Three additional pinned images on the machine (Loki 211 MB, Grafana ~2 GB, Alloy 945 MB uncompressed).

### References

- `docker/compose.monitoring.yml`, `docker/env/.env.monitoring.example`, `monitoring/alloy/config.alloy`, `monitoring/loki/loki.yml`, `monitoring/grafana/provisioning/`, `monitoring/grafana/dashboards/api-logs.json`
- `docker/compose.app.dev.yml` (`LOG_PRETTY`, log rotation anchors), `docker/compose.app.prod.yml` (log rotation), `apps/api/src/shared/config/env/schema/log.env.ts`, `apps/api/src/shared/config/log.config.ts`
- `docs/observability/README.md` (operations), `docs/observability/manual-testing.md` (verification scenarios), `docs/docker.md` (ports, rotation)
- Official documentation: https://grafana.com/docs/loki/latest/ · https://grafana.com/docs/alloy/latest/ · https://grafana.com/docs/grafana/latest/

---

---

## ADR-023: Project-Level Multi-Agent Development Workflow (ZCode + Claude Code)

- **Status:** Accepted
- **Date:** 2026-11-11

### Context

Development sessions currently rely on a single agent performing exploration, code review, security analysis, and documentation serially. The repository's mandatory context-blind judge requirement (root `AGENTS.md`) is handled ad hoc per task, with no version-controlled review workflow. The project needs a repeatable, project-level multi-agent system that works natively with both ZCode (3.17.2) and Claude Code (2.1.316), enforces tool restrictions through platform mechanisms rather than prompt instructions alone, keeps agent behavior identical across platforms, and is fully version-controlled — while remaining extensible to future agent platforms and introducing no new dependencies or application-code changes.

Verified platform facts driving the decision: ZCode supports subagents only through plugins (no workspace-scope custom subagents); its plugin manifest is `.zcode-plugin/plugin.json` with `.claude-plugin/plugin.json` recognized as a compatibility fallback; plugins are installed manually per developer from a local marketplace directory and are never auto-enabled from a repository clone. Claude Code discovers project-level subagents natively from `.claude/agents/*.md` (same markdown + YAML frontmatter format) and supports project-level hooks in `.claude/settings.json`; both platforms support SessionStart hooks that inject `additionalContext` into the conversation, and neither a hook nor any native mechanism is guaranteed to expose subagent identity to `PreToolUse` hooks.

### Decision

Adopt a **platform-neutral canonical agent-definition layer** as the single source of truth, synchronized by a dependency-free Node script into native platform artifacts:

- **Canonical definitions** (`.agents/definitions/`): four subagents — `project-explorer`, `code-reviewer`, `code-security-analyzer`, `documentation-writer` — each with YAML frontmatter (identity, description, tool allowlist) and a structured body (responsibilities, input expectations, output contract, restrictions, review criteria). Reviewer independence and change-based context-delivery rules are embedded in the definitions so both platforms inherit them identically.
- **Synchronization** (`scripts/agents/sync.mjs`): reads canonical definitions and generates (a) ZCode plugin agents under `.agents/plugins/monorepo-workflow/agents/` and (b) Claude Code project agents under `.claude/agents/`, applying per-platform frontmatter adaptations (ZCode `thoughtLevel`/`color`; `model` omitted on both so each platform uses its session model). Generated files are committed to Git; `sync.mjs --check` is a non-mutating drift check. No new dependency is introduced.
- **ZCode integration**: a local plugin `.agents/plugins/monorepo-workflow/` with manifest `.claude-plugin/plugin.json` — the one manifest path both platforms recognize — plus both marketplace manifest locations (`.agents/plugins/marketplace.json` for ZCode, `.agents/plugins/.claude-plugin/marketplace.json` for Claude Code). Installation is a documented one-time manual step per developer (add marketplace directory in Settings → Plugin Management, install, enable).
- **Claude Code integration**: native project-level `.claude/agents/` (works from a fresh clone with zero install) and `.claude/settings.json` hooks.
- **Session initialization**: SessionStart hooks on both platforms (ZCode plugin `hooks/hooks.json`, Claude Code `.claude/settings.json`) run `session-start.mjs`, which emits `additionalContext` instructing the primary agent to invoke `project-explorer` before substantive work. A hook injects instruction only; the primary agent performs the actual delegation. The explicit root `AGENTS.md` instruction remains as documented fallback.
- **Permission enforcement (native, not prompt-only)**: `project-explorer`, `code-reviewer`, and `code-security-analyzer` are strictly read-only via native tool allowlists (`Read`, `Grep`, `Glob`); no subagent receives `Bash`, so no subagent can execute tests. Documentation-writer write enforcement is verification-driven: if runtime verification confirms hook-input subagent identity, a `PreToolUse` path-guard hook enforces documentation-only writes; otherwise both platforms use the sanctioned fallback — a read-only Documentation Writer producing ready-to-apply patches that the primary agent applies. The verified outcome is recorded in the feature record.
- **Workflow codification**: the mandatory development workflow (session init → implementation → code review → security review → parallel documentation/testing → reconciliation → final validation → completion) and review-loop controls (max 3 fix/re-review iterations per phase, finding-ID persistence, `OPEN`/`FIXED`/`DISPUTED` tracking, escalation to the developer) are codified in `.agents/workflows/development-workflow.md`; report contracts (Project Context, Code Review, Security Review, Documentation Change) live in `.agents/schemas/`. Root `AGENTS.md` carries a concise multi-agent section referencing the canonical definitions; root `CLAUDE.md` imports it via `@AGENTS.md`.

### Alternatives Considered

- _User-level ZCode subagents_ (`~/.zcode/agents/`): not project-distributable, contradicts the version-control requirement. Rejected.
- _Two independently maintained prompt sets per platform_: guarantees drift and violates the single-source-of-truth requirement. Rejected in favor of generated adapters.
- _Workspace `.zcode/config.json` hooks for SessionStart instead of a plugin_: configuration-file hooks require per-developer `hooks.enabled: true` and the configuration cannot carry the plugin agents; plugin hooks auto-enable the hook runner. Rejected for the primary mechanism.
- _An agent-orchestration framework dependency_: YAGNI — both platforms provide native delegation; a framework adds supply-chain surface without concrete value. Rejected.
- _Granting Documentation Writer unconditional write access_: violates the enforcement requirement; the verification-driven guard-or-fallback approach preserves safety at the cost of one verification step. Chosen.

### Consequences and Trade-offs

**Positive**

- Identical agent behavior, review criteria, and report contracts across platforms from one canonical source.
- Generated files are committed: Claude Code works from a fresh clone with zero setup; ZCode needs one documented manual install.
- Reviewer independence and read-only restriction are enforced by platform tool allowlists, not prompts; no subagent can execute commands or tests.
- Change-based context delivery (git diffs + targeted file lists) bounds token consumption; parallel documentation/testing shortens cycles.

**Negative**

- ZCode requires a one-time manual plugin install/enable per developer; the in-repo plugin is silently inert until then.
- Generated agent files exist twice in Git (plugin + `.claude/`); drift is mitigated by `sync.mjs --check` but is a real duplication.
- SessionStart hooks inject instructions only — delegation itself is enforced by instruction and convention, not by the platform.
- Documentation-writer write enforcement may degrade to the patch-producer fallback if hook identity verification fails, making doc updates slightly more indirect.
- Two marketplace manifest files are maintained for two platforms; contained by the sync script but an accepted duplication.

### References

- `.agents/definitions/` (canonical subagent definitions), `.agents/workflows/development-workflow.md`, `.agents/schemas/`, `.agents/plugins/` (ZCode plugin + marketplaces), `scripts/agents/sync.mjs`, `.claude/agents/`, `.claude/settings.json`, root `AGENTS.md`, root `CLAUDE.md`
- Verified platform documentation: ZCode configuration-guide and plugin-creator skills (installed client 3.17.2), Claude Code 2.1.316 CLI (`claude plugin validate`, project agents, hooks)

---

## ADR-024: Use MockServer for Development-Time Resilience Testing

- **Status:** Accepted
- **Date:** 2026-11-12

### Context

The API is about to gain outbound HTTP integrations (the SMS provider is the first planned dependency), and resilience patterns around those integrations — bounded timeouts, capped retries, failure handling, recovery — only prove their value under abnormal downstream conditions: timeouts, HTTP 5xx responses, delayed responses, consecutive failures followed by success, and recovery after temporary outages. Ordinary successful responses cannot exercise any of these paths, and there is currently no repeatable way to simulate a misbehaving downstream service. No outbound HTTP client exists yet, so this infrastructure must be in place before the first integration lands — without it becoming a production dependency or leaking into any non-development environment.

### Decision

Adopt **MockServer** (`mockserver/mockserver:9.2.0`, version-pinned) as the development-time HTTP mocking service for simulating downstream HTTP service behavior:

- **Development stack only:** the service is defined exclusively in `docker/compose.app.dev.yml` (`mockserver` service); the production Compose files cannot inherit it. It maps host port `${MOCKSERVER_PORT:-1080}` — explicitly bound to `127.0.0.1`, since the control API is unauthenticated and capable of forwarding requests — to the image default port 1080 and uses the shared `x-logging` anchor. No volumes: expectations are ephemeral, so every container restart starts from a clean state.
- **Image-native healthchecking:** the 9.2.0 default image is distroless (no shell, no curl/wget) and ships a built-in `HEALTHCHECK` probing `PUT /mockserver/status`; no custom healthcheck is added.
- **No startup coupling:** no `depends_on` relationship with the API. MockServer must never be a mandatory startup dependency; the API merely logs its addresses.
- **Startup visibility through the existing pattern:** the dev Compose stack injects two optional environment variables — `MOCKSERVER_HOST_URL` (host access) and `MOCKSERVER_DOCKER_URL` (compose network) — and the API startup log prints them in development only, following the `REDIS_INSIGHT_URL` precedent (ADR-020): unset everywhere else, nothing logged, no fabricated addresses.
- **Single-port control surface:** the control API, mocked endpoints, and dashboard share port 1080 (`PUT /mockserver/expectation`, `PUT /mockserver/clear`, `PUT /mockserver/reset`, `PUT /mockserver/status`, `/mockserver/dashboard`).
- **Not a test dependency:** Testcontainers-based tests (ADR-016) never use the dev Compose stack; MockServer exists for manual and interactive resilience verification. Running MockServer does not redirect any API traffic — an application dependency must be explicitly configured to target it.

### Alternatives Considered

- _WireMock:_ equally capable JVM-based HTTP mock, but its primary distribution and tooling are Java-centric, while MockServer offers a language-neutral REST control API, a live dashboard, and built-in chaos features out of the box; the Docker-first workflow fits this repository better. Rejected.
- _Toxiproxy:_ operates at the network layer (latency, bandwidth, connection drops) but cannot shape HTTP responses (status codes, bodies, sequences). It complements rather than replaces an HTTP mock; network-level fault testing is a separate future concern. Rejected for this purpose.
- _Custom mock HTTP service:_ a small home-grown mock would need continuous maintenance to cover matching, sequencing, and delays — a solved problem in MockServer. Rejected (YAGNI).
- _Manually simulating failures (unreachable hosts, ad-hoc scripts):_ not repeatable, not observable, and cannot produce precise 5xx/delay/sequence scenarios. Rejected.

### Consequences and Trade-offs

**Positive**

- Repeatable, observable resilience scenarios (timeouts, 5xx bursts, delays, failure-then-recovery) against a real HTTP endpoint.
- The live dashboard and request log make downstream interaction visible during development.
- Strictly development-only: production startup, configuration, and logs are unchanged; the image runs as non-root and carries no credentials.
- Alloy (ADR-022) collects the container's stdout automatically — no extra wiring.

**Negative**

- One additional development container consuming memory (~JVM footprint).
- Application dependencies must be explicitly configured to target MockServer; nothing is redirected implicitly, so resilience tests require deliberate wiring.
- Application-level HTTP mocking does not replace network-level fault testing (connection resets, bandwidth starvation) — Toxiproxy or similar remains a possible future addition.
- Expectations are stateful: scenarios must reset (`PUT /mockserver/reset`) between tests to stay isolated.

### References

- `docker/compose.app.dev.yml` (mockserver service, api environment), `docker/env/.env.docker.example` (MOCKSERVER_PORT), `apps/api/src/shared/http/startup-url.ts`, `apps/api/src/main.ts`, `apps/api/src/shared/config/env/schema/server.env.ts` (optional MockServer URLs)
- `docs/docker.md` (MockServer section, ports table)
- Official documentation: https://www.mock-server.com/, image: https://hub.docker.com/r/mockserver/mockserver

---

## ADR-025: Manage the E2E Redis with Testcontainers

- **Status:** Accepted
- **Date:** 2026-11-13

### Context

The e2e suite (`pnpm test:e2e`, 14 `*.e2e-spec.ts` files) requires a reachable Redis: guarded routes (rate limiting, OTP) fail closed without one. The suite currently depends on the **development Compose stack being up** — `apps/api/env/.env.test` points `REDIS_URL` at the dev stack's host-published Redis (`127.0.0.1:6380`), so a developer must manually start a long-running stack before every e2e run, and leftover state (rate-limit keys, OTP lockouts) leaks between runs. This also contradicts the repository's own documentation, which already claims e2e tests use Testcontainers. The Redis integration tier (`pnpm test:redis`) has managed its own Redis with Testcontainers per test file since ADR-016, proving the pattern works in this repository.

### Decision

The e2e suite manages its own Redis with Testcontainers: **one shared container per test execution**, started by a Vitest `globalSetup` file and stopped by its teardown.

- **Reuse, don't replace:** the existing `TestRedis` helper (`apps/api/test/testcontainers.ts` — `GenericContainer('redis:8.2-alpine')`, dynamic mapped port, `REDIS_PASSWORD`, log wait strategy) is used unchanged; the `test:redis` tier keeps its per-file container model untouched.
- **No env mutation, no fixed ports:** the container's connection config is passed from the global setup to the test workers through Vitest's native `provide`/`inject` channel (verified against the installed vitest 5.0.5). `create-test-app.ts` builds a client from the injected config via the existing `createRedisClient` helper and overrides the `REDIS_CLIENT` provider — the mechanism the `test:redis` tier already uses. Overriding the `REDIS_CONFIG` token alone does not work: `@nestjs/config`'s `ConfigService` holds the `registerAs` factory result and does not observe provider overrides on the namespace token (proven by the validation run). `RedisService` still owns the connection lifecycle; the app-side wiring stays exercised. No per-spec changes.
- **Failure-safe cleanup:** the global setup's teardown stops the container after the run, including failing runs; Testcontainers' default resource reaper (ryuk) reaps orphans after a crashed process.
- **`.env.test` placeholders:** `REDIS_URL`/`REDIS_USERNAME`/`REDIS_PASSWORD` remain present (the Zod schema validates at import) but become documented validation-only placeholders; the connection comes exclusively from the container config.
- **Docker becomes an e2e requirement:** `pnpm test:e2e` now needs a running Docker daemon — it already needs one for `pnpm test:redis`; `turbo.json` already passes `DOCKER_HOST`/`DOCKER_CONTEXT` to test tasks. No new dependency: the container lifecycle uses the already-installed core `testcontainers` package. The never-imported `@testcontainers/redis` and `@testcontainers/postgresql` wrapper sub-packages are removed (developer-approved: core functionality covers both suites; the Redis helper deliberately uses `GenericContainer` because `RedisContainer` lacks `withUsername()`, and the Postgres wrapper can be re-added when a database integration actually lands).

### Alternatives Considered

- _Keep the manual dev-stack dependency:_ the stated problem — manual work and non-reproducibility — remains. Rejected.
- _One container per test file (the `test:redis` model):_ 14× container starts and lifecycle boilerplate for isolation the e2e suite does not need — its specs are HTTP-contract tests that already share one Redis server (the dev stack's) today. Rejected for e2e; per-file remains correct for the redis tier, whose specs exercise Lua/TTL/atomicity semantics directly.
- _One container per test:_ disqualifying startup overhead. Rejected.
- _In-process fake (e.g. ioredis-mock) or embedded server:_ not real Redis behavior; the guarded routes depend on real throttler and OTP semantics. Rejected.

### Consequences and Trade-offs

**Positive**

- `pnpm test:e2e` is self-sufficient: no manually started containers, no dev stack, no fixed host port (dynamic allocation removes the 6380 workaround for the busy 6379).
- Fresh Redis per run eliminates cross-run state leakage — strictly more reproducible than the long-lived compose Redis.
- Documentation and implementation stop contradicting each other.
- One container per run keeps startup overhead at ~1–2 seconds (image cached after first pull).

**Negative**

- The Docker daemon is now required to run the e2e suite (previously optional for it).
- The e2e suite runs against `redis:8.2-alpine` instead of the dev stack's `redis-stack` image; the API uses only core Redis commands and the redis tier already validates against the same image, but the server software differs from the dev environment.
- State is shared across the run inside one container — identical to today's shared compose Redis, so no isolation regression, but suite-level key hygiene remains each spec's responsibility.

### References

- `apps/api/test/e2e.global-setup.ts` (new), `apps/api/test/vitest-e2e.config.ts`, `apps/api/test/create-test-app.ts`, `apps/api/test/testcontainers.ts` (reused unchanged), `apps/api/env/.env.test`
- ADR-016 (Testcontainers for the Redis integration tier), `docs/current-state.md` (testing section), `apps/api/AGENTS.md` / `apps/api/ONBOARDING.md` (test commands)
- `prompts/_038-e2e-testcontainers.md`

---

## ADR-026: Memory-Based Load Shedding and Health-Aware Readiness

- **Status:** Accepted
- **Date:** 2026-11-13

### Context

The API is a single Node.js process. Under severe memory pressure it keeps accepting new requests until the kernel's OOM killer (or the runtime) terminates it: there is no protection state, no signal to an orchestrator, and no graceful degradation. The health endpoint (`GET /health`, Terminus) has exactly one indicator (Redis PING) that reports `degraded` with HTTP 200 — the 503 path is unreachable — and there is no readiness/liveness distinction. No orchestrator is in use today (Docker Compose stacks), but Kubernetes compatibility is a design goal, and the Compose healthcheck probes `/health` — so `/health`'s "process is alive" semantics must be preserved.

### Decision

Introduce **memory-based load shedding**: a centralized, configuration-driven protection state driven by the process's own RSS, exposed through request rejection and a readiness endpoint.

1. **Signal — RSS, sampled in-process.** `process.memoryUsage().rss`, sampled by a dedicated `MemoryProtectionService` (`src/shared/memory-protection/`) on a fixed interval (default 5 s, lifecycle-bound to the application via bootstrap/shutdown hooks). RSS is the footprint the kernel, cgroups, and the OOM killer act on; heap-only metrics miss Buffers, external, and native memory. Sampling costs microseconds — negligible.
2. **State machine with hysteresis.** `Ok → Protected` when a single sample crosses the activation threshold (`MEMORY_PROTECTION_MAX_RSS_MB`) — fail-fast protection. `Protected → Ok` only after RSS stays below the lower recovery threshold (`MEMORY_PROTECTION_RECOVERY_RSS_MB`) for `MEMORY_PROTECTION_STABLE_SAMPLES` consecutive samples — sustained improvement, no flapping, no arbitrary fixed cooldown. Transitions are logged (warn on protecting, info on recovery) through the existing Pino logger.
3. **Request rejection — a global admission guard.** `MemoryProtectionGuard`, registered as `APP_GUARD` **before** `RedisThrottlerGuard` (cheapest rejection first, no Redis dependency on the rejection path). While `Protected`, non-exempt requests receive **HTTP 503 Problem Details** through the existing `ProblemDetailsFilter`: stable `code: SERVICE_UNAVAILABLE`, the application-error Problem Type, localized title/detail (bilingual), and a `Retry-After` header set to the seconds until the next sample. Exemptions via a `@SkipMemoryProtection()` metadata decorator on the health endpoints and the Problem-Type docs page.
4. **Readiness/liveness split.** `/health` remains byte-identical (process liveness; degraded Redis still → HTTP 200, so the Compose healthcheck can never restart a pressured container). New `GET /health/ready` (version-neutral, prefix-excluded, unthrottled, memory-exempt) runs Terminus over Redis (strict: reports `down` on ping failure) and memory (reports `down` while `Protected`) — any `down` yields HTTP 503, otherwise 200.
5. **Guard and readiness are combined deliberately.** Failing readiness alone does **not** stop direct traffic: control-plane propagation lags, non-orchestrated environments (Compose today) have no orchestrator to react, and NodePort/direct traffic bypasses load-balancer routing entirely. The guard closes those windows locally; readiness handles orchestrated routing.
6. **Configuration.** New `MEMORY_PROTECTION` namespace (Zod schema + `registerAs` symbol token, existing conventions): `MEMORY_PROTECTION_ENABLED` (default `true`), `MEMORY_PROTECTION_MAX_RSS_MB` (default `1024`), `MEMORY_PROTECTION_RECOVERY_RSS_MB` (default `768`, cross-field-validated below the activation threshold), `MEMORY_PROTECTION_SAMPLE_INTERVAL_MS` (default `5000`), `MEMORY_PROTECTION_STABLE_SAMPLES` (default `3`). No new dependency — Node built-ins only.

### Alternatives Considered

- _Fastify `onRequest` hook / middleware:_ earliest and cheapest, but bypasses the exception filter and i18n — it would hand-build a second copy of the Problem Details contract and exempt routes by URL string matching. Rejected (DRY/KISS).
- _Interceptor:_ runs after guards; the guard is the semantically correct admission layer and composes with metadata exemptions. Rejected.
- _Readiness-only (no local rejection):_ does not stop direct traffic and fails the stated requirement ("new incoming requests receive an appropriate HTTP response"). Rejected as the sole mechanism; adopted in combination.
- _heapUsed / heapTotal / cgroup-derived fraction:_ heap metrics miss non-heap memory; deriving thresholds from cgroup limits couples the application to Linux filesystem details and deployment internals. Rejected in favor of explicit absolute MB thresholds.
- _Sampling in a separate worker/process:_ over-engineering for a single microsecond-scale metric in a single-process application (YAGNI). Rejected.
- _External/infrastructure-level shedding (load balancer checks):_ no in-process memory signal exists for them to act on. Rejected.

### Consequences and Trade-offs

**Positive**

- Graceful degradation: under memory pressure the service sheds load with a standard, localized 503 + `Retry-After` instead of dying mid-request.
- Orchestrator-compatible signals: readiness (503) and liveness (unchanged 200) are distinct, matching Kubernetes probe semantics exactly.
- Health and docs endpoints stay reachable during protection; recovery is automatic and hysteresis-stabilized.
- Zero dependencies; uses the existing error, i18n, health, and logging conventions end to end.

**Negative**

- Thresholds must match the deployment's real memory limit: too high never sheds (OOM kill remains possible), too low causes false 503s.
- Pressure between samples is invisible for up to one interval; requests already accepted are not shed.
- RSS is a practical proxy for container memory, not an exact cgroup mapping.
- Event-loop starvation delays sampling (acceptable: a blocked loop cannot serve requests anyway).
- The mechanism sheds load; it does not reclaim memory or fix leaks.

### Operational Implications

- **Kubernetes:** `readinessProbe → GET /health/ready`, `livenessProbe → GET /health`. Under pressure the pod leaves the Service endpoints (no new routed traffic), in-flight requests finish, liveness never fails on memory (no restart loops making pressure worse), and the guard covers direct/NodePort traffic plus the control-plane reaction window. Recovery returns the pod to rotation automatically.
- **Docker Compose:** the guard is the only shedding layer (no orchestrator); the container healthcheck (`/health`) intentionally stays healthy during protection.

### References

- `apps/api/src/shared/memory-protection/` (service, guard, indicator, decorator, config), `apps/api/src/shared/config/env/schema/memory-protection.env.ts`, `apps/api/src/modules/app/health.controller.ts` (`/health/ready`), `apps/api/src/modules/app/app.module.ts` (guard registration order), `apps/api/src/shared/errors/error.code.ts` (`ServiceUnavailable`)
- `prompts/_039-memory-load-shedding.md`

---

## ADR-027: Use MikroORM v7 with PostgreSQL for Persistence

- **Status:** Accepted
- **Date:** 2026-11-14

### Context

The API's core domain — enrollments today, banking features that follow — needs durable relational persistence. PostgreSQL is already provisioned in both Compose stacks (pinned `postgres:17.6-alpine`, named volumes, `pg_isready` healthchecks, service-healthy startup ordering) but nothing connects to it. The persistence layer must fit the established architecture: NestJS 12 on Fastify, ESM with `#` subpath import aliases, Zod-validated configuration exposed only through `ConfigService` (ADR-004), global infrastructure modules owning their connection lifecycle behind an application-level abstraction (ADR-012/013), Terminus health reporting with degraded-liveness versus strict-readiness semantics (ADR-026), Testcontainers-based testing (ADR-016/025), and explicit SQL migrations — never schema synchronization. Type safety is strict end to end (`strict` TypeScript, no `any`, no unsafe assertions), and TypeScript is pinned to 6.0.3 because the Nest CLI requires the 6.x compiler API.

An ORM is appropriate here rather than a raw client: the domain needs entity modeling, transactional integrity across related rows, and a migration workflow a team can review. The requirements are: decorator/entity-class modeling compatible with the existing SWC + `tsc` pipeline, per-request isolation for a shared `EntityManager` (identity map) without making every service request-scoped, first-class TypeScript typing, a NestJS integration that consumes configuration through `ConfigService`, explicit migrations, and ESM/NodeNext compatibility.

### Decision

Adopt **MikroORM v7** with the `@mikro-orm/postgresql` driver as the only database access layer, integrated through `@mikro-orm/nestjs`'s `MikroOrmModule.forRootAsync()` with the driver supplied beside `useFactory`, `autoLoadEntities: true`, and an explicit `ReflectMetadataProvider` (v7 moved decorators to `@mikro-orm/decorators/legacy` and no longer defaults to reflection metadata; the existing SWC `decoratorMetadata` + `emitDecoratorMetadata` pipeline already emits the metadata it reads — no compiler change).

- **Data Mapper + Unit of Work + Identity Map:** entities are plain classes; change tracking happens in the unit of work and persistence is explicit (`em.flush()`, `em.transactional()`), giving reviewable transaction boundaries — the property a banking domain most needs.
- **NestJS integration:** `forRootAsync` reads `DATABASE_URL` from the existing `ConfigService` (a new `DATABASE_CONFIG` namespace follows ADR-004; no parallel configuration mechanism). `registerRequestContext` middleware establishes a per-request forked `EntityManager` under the default singleton DI scope — the same consumption model as Redis (global module, injected services, no request-scoped cascade). Background/non-HTTP execution uses `@CreateRequestContext()` (from `@mikro-orm/decorators/legacy`) or an explicit `em.fork()`; this convention is documented for future features, and no background jobs are introduced by this decision.
- **Startup semantics: bounded-retry initial connection at bootstrap** (amended 2026-11-14, see the Amendment below). The initial connection is established during bootstrap with a bounded retry; startup fails when the database cannot be reached. After a successful boot, an unreachable PostgreSQL degrades `/health` (HTTP 200) and fails `/health/ready` (503) through the bounded health probe (amended 2026-11-17, see the second Amendment below; originally MikroORM's `checkConnection()`, superseded by ADR-036). The database URL itself is mandatory configuration and fails env validation at boot when missing or malformed (ADR-004).
- **Migrations:** `@mikro-orm/migrations` with a single shared options builder used by both the NestJS runtime factory and the standalone CLI configuration (`MIKRO_ORM_CLI_CONFIG`; the CLI cannot use Nest DI, so its config loads the URL through the existing env-validation layer and Node `--env-file`). Migration paths live inside the database module (`src/shared/database/migrations/`), with `path` (compiled) and `pathTs` (source) matching the build output. Migration creation and execution stay explicit developer commands (`db:migration:create`, `db:migration:up`, `db:migration:down`); `schema:update`, schema synchronization, and generated schema commands are never introduced, and generated migrations are reviewed before execution.
- **Explicit v7 precedence behavior:** explicit configuration values have precedence over environment variables in MikroORM v7, so the URL is always passed explicitly by the caller (ConfigService in the runtime, the validated env in the CLI) — deployment overrides never silently alter explicitly configured values.
- **Scope of this change:** infrastructure only — the database module, configuration, health indicator, and migration plumbing. No entities, repositories, or business logic; the first entity lands with the feature that needs it.

### Alternatives Considered

- _TypeORM:_ the most established NestJS pairing and the largest community. Rejected: maintenance cadence has been slow for years, relation typing relies on `design:*` reflection that degrades under this project's SWC pipeline, and it lacks a comparable Unit of Work — change tracking is weaker exactly where a banking domain needs it strongest.
- _Prisma:_ excellent type safety and schema workflow, actively maintained. Rejected: the schema-first `.prisma` DSL instead of entity classes conflicts with the decorator/`forFeature` module model this codebase is built around; no Identity Map or Unit of Work; the client's engine/runtime adds supply-chain surface; its NestJS integration is no longer official.
- _Drizzle ORM:_ lightweight, SQL-adjacent, great typing. Rejected for this purpose: it is a query builder first, with no Unit of Work, no Identity Map, and no NestJS integration — change tracking, transactional aggregates, and relational lifecycle behavior would be hand-built (more code, more risk), violating the repository's simplicity rules in the opposite direction.
- _Raw `pg` client or an internal micro-ORM:_ a hand-rolled data layer within the 200–300 line dependency-evaluation threshold is unrealistic for change tracking, transactions, and migration diffing; it would duplicate a solved problem and take ownership of connection pooling and injection risks ourselves. Rejected.

### Consequences and Trade-offs

**Positive**

- Explicit persistence boundaries (`flush`, `transactional`) with per-request identity maps; typed entities without codegen; reviewable SQL migration artifacts.
- A global `DatabaseModule` shaped like `RedisModule` — one mental model for all infrastructure; health/readiness semantics stay consistent with ADR-026.
- `ReflectMetadataProvider` works with the existing SWC pipeline — no build or compiler change.

**Negative**

- A new dependency family (six `@mikro-orm/*` packages) with its own upgrade cadence; v7 is recent, so ecosystem references skew v6 and must be checked against v7 documentation.
- `@mikro-orm/nestjs` is maintained by the MikroORM organization, not the Nest core team; integration-version alignment is our responsibility.
- Reflection-based metadata has known ESM circular-import pitfalls (relation types must use `Rel<T>`/`Ref<T>`); future entities carry this rule.
- The identity map makes out-of-HTTP contexts a documented convention (`@CreateRequestContext()` / `em.fork()`) rather than something the framework enforces.
- An outage at boot delays startup by the bounded retry window (worst case ≈ 15 s of backoff plus per-attempt timeouts) before failing with a clear error; an outage after a successful boot surfaces only through health/readiness.

### Security Assessment

Dependency evaluation (per the dependency-evaluation skill) is completed at install time: the exact v7 dependency tree is reviewed from the lockfile (v7 no longer uses knex), lifecycle install scripts are checked, `pnpm audit` is run, and the latest stable v7 release is selected against Node 24, TypeScript 6.0.3, and NestJS 12. Results are reported with the implementation; anything unverifiable is stated there. No credentials are committed: `DATABASE_URL` values stay in gitignored env files and Compose interpolation files, and the health indicator passes through only host:port-class error text, never the URL.

### Operational Implications

- Compose healthchecks may keep using `/health`: a PostgreSQL outage **after a successful boot** degrades but never fails liveness, so a database outage cannot restart-loop the container. A database that is unavailable at boot prevents startup (bounded retry, then failure) — the Compose `depends_on: service_healthy` ordering plus the retry window absorbs ordinary startup races.
- Orchestrators (future Kubernetes) should probe `/health/ready`; readiness fails while the database is unreachable.
- Migration commands are operator actions against the Compose PostgreSQL service; the application never runs migrations at startup.

### Amendment 2026-11-14: Initial Connection at Startup

The non-blocking startup semantics from the original decision were amended during the graceful-shutdown and connection-resilience task (`prompts/_041`), with explicit developer approval: PostgreSQL is architecture-required for this API, so the application now establishes the initial connection during bootstrap and fails startup when it cannot.

- `DatabaseConnectionInitializer` (`OnApplicationBootstrap`) calls `orm.connect()` — the supported API; no second ORM instance and no bypass of the database module. Retries are bounded: 5 attempts including the first, exponential backoff 1 s → 2 s → 4 s → 8 s (capped), and a 5 s per-attempt timeout so a silently dropping host cannot stall the loop. No new environment variables; the limits are named constants.
- Permanent configuration and authentication failures (PostgreSQL SQLSTATE `28P01` invalid password, `28000` invalid authorization, `3D000` invalid catalog) are not retried — startup fails immediately with a meaningful error.
- If all attempts fail, startup fails: the application never serves HTTP without its required database, and no infinite retry loop exists.
- After a successful boot, runtime behavior is unchanged: a later PostgreSQL outage degrades `/health` (HTTP 200) and fails `/health/ready` (503); the pg pool re-establishes per-acquisition connections on its own.
- The root "an external service must not become a mandatory startup dependency" rule remains in force for every other service — Redis keeps its non-blocking connect — with PostgreSQL as the explicit, architecture-required exception decided here.

### Amendment 2026-11-17: Bounded, Coalesced Health Probe (ADR-036)

The post-boot health contract (degraded `/health` HTTP 200, `/health/ready` 503) is unchanged, but the probe mechanism described above ("via MikroORM's `checkConnection()`") was superseded by [ADR-036](#adr-036-bounded-coalesced-database-health-probes-and-explicit-postgresql-pool-configuration): the `DatabaseHealthIndicator` no longer runs `orm.connect()` + `orm.checkConnection()` per request. It delegates to `DatabaseHealthProbe`, which borrows one client from the ORM's pg pool under a 3 s deadline with a 2 s server-enforced `statement_timeout`, guarantees exactly-once client release (an errored release evicts the client locally), and single-flights concurrent probes behind a short TTL cache. Pool sizing and deadlines are explicit (`DATABASE_POOL_MAX`, default 10; 5 s connect timeout; 10 s idle timeout; keepalive; 30 s runtime `statement_timeout`, off for CLI migrations). See ADR-036 for the rationale and the refuted alternatives.

### References

- `apps/api/src/shared/database/` (module, options builder, CLI config, health indicator, migrations), `apps/api/src/shared/config/env/schema/db.env.ts`, `apps/api/src/shared/config/database.config.ts`, `apps/api/src/modules/app/health.controller.ts`, `apps/api/package.json` (`db:migration:*`, `test:db`), `apps/api/env/.env.example` (`DATABASE_URL`), `docker/compose.app.dev.yml` / `docker/compose.app.prod.yml` (API `DATABASE_URL` override)
- DECISIONS.md ADR-004 (env validation), ADR-012/013 (Redis integration model), ADR-016/025 (Testcontainers), ADR-026 (health semantics)
- Official documentation: https://mikro-orm.io/docs, https://mikro-orm.io/docs/usage-with-nestjs, https://docs.nestjs.com/data/mikroorm
- `prompts/_040-mikroorm-postgres-integration.md`

---

## ADR-028: Use pgAdmin 4 as the Development-Only PostgreSQL Web UI

- **Status:** Accepted
- **Date:** 2026-11-15

### Context

PostgreSQL is now a first-class part of the stack (ADR-027) and schema work happens through explicit migrations reviewed by developers. Redis already has a development web UI (Redis Insight, bundled in the dev Stack image, ADR-020); PostgreSQL has no equivalent — developers inspect and exercise the database through raw `psql` and the host port. As entities and migrations arrive, a browser-based PostgreSQL client (browsing schemas, running exploratory queries, following migration results) becomes the natural companion tool. The tool must follow the same pattern as the existing development-only services: defined exclusively in the dev Compose stack, loopback-bound, version-pinned, and completely absent from production. It must reuse the existing PostgreSQL service — never a second database instance — and register it automatically so a fresh setup needs no manual server registration in the UI.

### Decision

Adopt **pgAdmin 4** (`dpage/pgadmin4:9.19`, version-pinned; the latest stable release at adoption time, digest `sha256:3591b3d02910dcd817dec6fcaa681c278ba6966945283dd0ea0042731c330c83`, identical to `latest`/`9.19.0`/`2026-10-27-2` on Docker Hub) as the development-only PostgreSQL web UI:

- **Development stack only:** the service is defined exclusively in `docker/compose.app.dev.yml` (`pgadmin` service); the production Compose files cannot inherit it. Host port `${PGADMIN_PORT:-5050}` maps to the image-default internal port 80 and is explicitly bound to `127.0.0.1` (SEC-03 convention: dev infrastructure stays off the LAN). The shared `x-logging` anchor applies.
- **Reuses the existing PostgreSQL:** the registered server points at the compose service name `postgres:5432` with `POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` from the same interpolation source the `postgres` service uses — one source of truth, no duplicated credentials. No second PostgreSQL instance exists.
- **Automatic server registration via a rendered `servers.json`:** pgAdmin does not substitute environment variables in `servers.json` (upstream gap, pgadmin-org/pgadmin4#8663), so the container entrypoint is prepended with a minimal Python render step (`docker/pgadmin/render_servers.py`, mounted read-only) that replaces `${VAR}` placeholders in `docker/pgadmin/servers.json.template` (mounted read-only) with the container's environment variables, validates the resulting JSON, and then execs the image's original entrypoint. A missing variable or invalid JSON aborts startup with a clear error. This is the only justified deviation from "no custom entrypoints": the official mechanism cannot inject the password.
- **No master-password prompt:** `PGADMIN_CONFIG_MASTER_PASSWORD_REQUIRED=False` suppresses the master-password dialog so the flow after login is prompt-free; the server password comes from the rendered definition.
- **Persistence:** a named volume `pgadmin_data` mounted at `/var/lib/pgadmin` (the image's documented data directory) stores pgAdmin's configuration database, so the registration and any user-created UI state survive container recreation. Server definitions load from `servers.json` on first launch (no `PGADMIN_REPLACE_SERVERS_ON_STARTUP`), so manual UI changes persist afterwards.
- **Startup ordering:** `depends_on.postgres.condition: service_healthy` reuses the existing `pg_isready` healthcheck — PostgreSQL healthy → pgAdmin starts. Nothing depends on pgAdmin: like Redis Insight (ADR-020) and MockServer (ADR-024), it is a manual development tool, and no application traffic flows through it.
- **Credentials:** the initial pgAdmin administrator (`PGADMIN_DEFAULT_EMAIL` / `PGADMIN_DEFAULT_PASSWORD`) is required interpolation configuration (`:?` error syntax) documented in `docker/env/.env.docker.example` and populated only in the gitignored `docker/env/.env.docker.dev`; nothing is hardcoded in tracked files.
- **Not a test dependency:** Testcontainers-based tests (ADR-016/025) never use the dev Compose stack; pgAdmin has no role in any test tier.

### Alternatives Considered

- _Redis Insight–style zero-config bundled UI:_ not available for PostgreSQL in this stack; a separate image is required. Rejected (non-option).
- _Postgres-compatible lightweight web clients (Adminer, pgweb, dbgate):_ smaller images, but pgAdmin is the reference PostgreSQL client with the deepest schema/migration/internals support, official container documentation, and dedicated maintenance from the PostgreSQL project; the alternatives trade capability and documentation quality for footprint. Rejected.
- _Plain `servers.json` without the render step (manual password entry):_ registration would still be automatic, but the user must type the password once per fresh volume and the credentials would not flow from the single interpolation source. Rejected — the render step is two lines of entrypoint and removes the manual step without adding dependencies.
- _Declarative replacement on every start (`PGADMIN_REPLACE_SERVERS_ON_STARTUP=True`):_ would overwrite manual UI edits on every recreation. Rejected: user-created state must survive recreations.

### Consequences and Trade-offs

**Positive**

- Zero-manual-step PostgreSQL access after `pnpm docker:app:dev`: login → the "Neo Bank Development PostgreSQL" server is registered and connects.
- Strictly development-only: production Compose files, images, and configuration are unchanged; the UI is loopback-only.
- One credential source: the registered server uses the exact `POSTGRES_*` values the `postgres` service runs with.
- Alloy (ADR-022) collects the container's stdout automatically — no extra wiring.

**Negative**

- One additional development container (~500 MB image, moderate Python memory footprint).
- The entrypoint override and the two mounted files are custom surface to maintain across pgAdmin upgrades.
- If `POSTGRES_PASSWORD` rotates, pgAdmin's stored connection password goes stale until the definition is re-rendered or re-entered (documented troubleshooting).
- `PGADMIN_CONFIG_MASTER_PASSWORD_REQUIRED=False` matters only on fresh setups: switching the setting later clears saved passwords (pgAdmin semantics).

### Security Assessment

Development-only exposure: the UI is bound to `127.0.0.1` and never defined in production Compose files; the initial administrator credentials are required interpolation values kept out of tracked files, and no real credential literals are committed anywhere. Authentication stays enabled (no `PGADMIN_CONFIG_*` bypass of login). The rendered `servers.json` is transient container-local scratch (`/tmp`) and never reaches tracked files; pgAdmin persists the imported connection password inside its configuration database on the `pgadmin_data` volume by design (development-only credentials; deleting the volume purges them). No privileged mode, no added capabilities, both mounts read-only. PostgreSQL reachability is unchanged: containers already share the compose network, and the host-side port binding is untouched.

### Operational Implications

- Start/stop with the existing dev-stack commands (`pnpm docker:app:dev` / `docker:app:dev:down`); pgAdmin is reachable at `http://localhost:5050` (default `PGADMIN_PORT`).
- Troubleshooting: a failed render (missing `POSTGRES_*` variable) aborts startup with an explicit error; a stale password after a `POSTGRES_PASSWORD` change is fixed by recreating the container (fresh definitions only load on a fresh volume) or re-entering the password in the UI.
- The dev orchestrator (`docker/compose.yml`) includes the dev app stack unchanged, so `pnpm docker:dev` brings pgAdmin up as well.

### References

- `docker/compose.app.dev.yml` (pgadmin service, pgadmin_data volume), `docker/pgadmin/` (servers.json.template, render_servers.py), `docker/env/.env.docker.example` (PGADMIN_PORT, PGADMIN_DEFAULT_EMAIL, PGADMIN_DEFAULT_PASSWORD)
- `docs/docker.md` (pgAdmin section, ports table), `docs/current-state.md` (infrastructure list)
- Related ADRs: ADR-020 (Redis Insight precedent), ADR-022 (Alloy log collection), ADR-024 (development-only service precedent), ADR-027 (PostgreSQL in the stack)
- Official documentation: https://www.pgadmin.org/docs/pgadmin4/latest/container_deployment.html, image: https://hub.docker.com/r/dpage/pgadmin4, upstream env-substitution gap: https://github.com/pgadmin-org/pgadmin4/issues/8663
- `prompts/_044-pgadmin-dev-infrastructure.md`

---

## ADR-029: Shared MikroORM BaseEntity with Actor Audit Context and Native Optimistic Locking

- **Status:** Accepted
- **Date:** 2026-11-15

### Context

ADR-027 established the MikroORM v7 + PostgreSQL persistence layer as infrastructure only: zero entities, zero migrations, zero tables. Every future entity needs the same shared persistence columns — primary key, creation/update timestamps, audit attribution, a concurrency version, and a future soft-delete timestamp — before the first table exists. Establishing the convention now means the first feature migration is born consistent; retrofitting later would require data backfill and destructive schema surgery. Additionally, no request-context or actor-identity mechanism exists (no authentication has landed), so audit attribution needs an isolated, minimal mechanism that yields `NULL` (system semantics) until identity arrives. All required ORM capabilities were verified against the exact installed sources (core/decorators/postgresql/sql 7.2.9, nestjs 7.1.0) before this decision: `@MappedSuperclass` no longer exists in v7 (the equivalent is `@Entity({ abstract: true })` — abstract entities are inlined into children during discovery), `BigIntType` syncs its runtime mode from the declared TypeScript `string` type, single numeric primary keys default to autoincrement (`bigserial`), `onCreate`/`onUpdate` property callbacks run exactly on create/real-update changesets, `@Property({ version: true })` atoms `version = version + 1` into the UPDATE SQL with the old version in the WHERE clause, `em.lock(entity, LockMode.OPTIMISTIC, { lockVersion })` implements client-provided expected-version checks, and `defineBaseEntityProperties` propagates base-class checks/indexes/uniques to every concrete entity.

### Decision

Every API entity extends a shared abstract `BaseEntity` (`apps/api/src/shared/database/base.entity.ts`, decorated `@Entity({ abstract: true })` so it generates no table); feature entities never redefine its properties.

- **Primary key:** `id` is PostgreSQL `bigint` via `bigserial` (the verified v7 native default for a single numeric PK), typed as TypeScript `string` (`BigIntType` mode `'string'` — values beyond `Number.MAX_SAFE_INTEGER` stay exact). PostgreSQL has no unsigned integers; a propagated class-level `@Check` constraint (`id > 0`) preserves the positive-identifier invariant on every concrete table.
- **Timestamps:** `createdAt` (`@Property` with `onCreate` and a field initializer) is non-nullable and immutable through normal updates; `updatedAt` (`@Property({ onUpdate })`, initializer `null`) starts `NULL` and is bumped by the ORM only when a real update changeset exists — never initialized to `createdAt`, never manually assigned. All timestamps are `timestamptz(3)` (ADR-030).
- **Audit attribution:** `createdBy`/`updatedBy` are nullable `bigint` scalars (TypeScript `string | null`) with **no foreign keys and no ORM relations** — no Users table exists, and the columns must not imply one. Values are resolved centrally from an AsyncLocalStorage actor context (`apps/api/src/shared/actor-context/`): `createdBy` via the property `onCreate` callback (`getActorId()`), `updatedBy` via `onUpdate` (`NULL` means the system performed the operation). A global NestJS middleware opens the context per request; the actor-extraction seam returns `null` until authentication lands and will then read only the verified principal attached by the auth layer — never client-supplied DTO fields or raw request headers. Background work and system operations run without a context and produce `NULL` attribution by design.
- **Optimistic locking:** `version` uses `@Property({ version: true })` (initializer `1`) — MikroORM owns the increment (`version = version + 1` in the UPDATE statement, old version in the WHERE clause, `OptimisticLockError` on row-count mismatch). Application services never increment versions manually and never write a client's expected version onto the entity. When a feature's update workflow receives the client's expected version (a dedicated DTO field), it calls `await em.lock(entity, LockMode.OPTIMISTIC, { lockVersion: expectedVersion })` before mutating, and maps `OptimisticLockError` to the shared conflict response through `apps/api/src/shared/errors/optimistic-lock.mapper.ts` (`ErrorCode.VersionConflict`, HTTP 409, bilingual Problem Details per ADR-021).
- **Soft delete surface:** `deletedAt` is a nullable `timestamptz(3)` column only — no filters, subscribers, repository overrides, or restore flows (explicitly out of scope).
- **Scope:** all ordinary writes go through MikroORM's EntityManager/UnitOfWork; raw SQL write paths and bulk updates are out of scope for lifecycle guarantees. Test-only fixture entities may exist under `apps/api/test/` and are never registered in production discovery.

### Alternatives Considered

- _Per-entity field duplication:_ every feature declares its own `id`/timestamps/audit columns. Rejected: guaranteed drift, exactly what a shared base prevents.
- _UUID primary keys:_ rejected — the requirement mandates BIGINT identifiers; no existing tables constrain the choice.
- _A `MappedSuperclass` decorator shim:_ does not exist in v7; `@Entity({ abstract: true })` is the verified equivalent.
- _Subscriber-based audit (global `subscribers` with `beforeCreate`/`beforeUpdate`):_ equally verified, but property-level `onCreate`/`onUpdate` callbacks achieve identical semantics with less machinery and stay co-located with the fields.
- _`GENERATED BY DEFAULT AS IDENTITY` instead of `bigserial`:_ PostgreSQL-modern, but in 7.2.9 it is reachable only through the column-metadata `generated` option used for computed columns — undocumented as an entity-level PK API. `bigserial` is the platform's verified native path.
- _Database triggers for auditing/versioning:_ rejected — duplicates ORM responsibilities the prompt and ADR-027 delegate to the Unit of Work.
- _`@nestjs/cls` dependency:_ rejected — a ~15-line `AsyncLocalStorage` module covers the need; no extra dependency for the same behavior.

### Consequences and Trade-offs

**Positive**

- Every table is born with consistent PK, timestamp, audit, version, and soft-delete-surface columns; the first feature migration carries them at birth.
- Concurrent updates cannot silently overwrite each other; conflicts surface as a stable, bilingual 409 contract.
- Actor context is request-isolated, works for system/background operations (NULL attribution), and is ready for authentication to fill the seam.
- No new dependency; no new environment variables; no schema synchronization.

**Negative**

- BIGINT identifiers surface as strings in serialization (deliberate, matches the BIGINT requirement).
- Audit columns are unenforced scalar values (no FK, no Users table) — correctness rests on the actor-context convention, not the database.
- Property lifecycle callbacks fire only through the standard Unit of Work: raw SQL and bulk-update write paths bypass them (documented out of scope).
- No-op updates skip `updatedAt`/`updatedBy` entirely (no changeset — verified ORM behavior; acceptable).
- Test-only fixture entities require the base entity listed explicitly when the `entities` option is used in test overrides.

### Security Assessment

Actor IDs never originate from client input: the extraction seam resolves only the verified principal once authentication exists, and until then everything is attributed to the system (`NULL`). Version conflicts are surfaced through the centralized exception architecture with a generic, localized message — the response distinguishes only "conflict", never internal state (current version is not disclosed beyond the 409 code). The `id > 0` check documents the positive-identifier invariant without exposing attack surface. No secrets, credentials, or internal identifiers appear in the new response paths.

### Operational Implications

- No startup-behavior change: the database module, connection resilience, and health semantics are untouched.
- The first real feature entity generates the first migration carrying all base columns; migrations remain the only schema path (ADR-027).
- `discovery.warnWhenNoEntities: false` stays until the first production entity lands (runtime still discovers zero entities; test fixtures are supplied explicitly through test overrides).

### References

- `apps/api/src/shared/database/base.entity.ts`, `apps/api/src/shared/actor-context/`, `apps/api/src/shared/errors/optimistic-lock.mapper.ts`, `apps/api/src/shared/errors/error.code.ts`, `apps/api/src/shared/database/mikro-orm.options.ts`, `apps/api/src/modules/app/app.module.ts`
- `docs/utc-datetime.md` (UTC policy details), DECISIONS.md ADR-021 (bilingual errors), ADR-027 (persistence layer)
- Verified installed sources: `@mikro-orm/core` 7.2.9 `MetadataDiscovery.js` (abstract inlining, BigIntType mode sync, base property/check propagation, version defaults), `unit-of-work/ChangeSetComputer.js` (`onCreate`/`onUpdate`), `unit-of-work/ChangeSetPersister.js` (versioned WHERE + `OptimisticLockError`), `@mikro-orm/sql` `AbstractSqlDriver.js` (atomic `version + 1`)
- Official documentation: https://mikro-orm.io/docs/defining-entities, https://mikro-orm.io/docs/transactions#optimistic-locking, https://mikro-orm.io/docs/usage-with-nestjs
- `prompts/_047-shared-base-entity.md`

---

## ADR-030: UTC-First TIMESTAMPTZ Storage Policy

- **Status:** Accepted
- **Date:** 2026-11-15

### Context

The API has no timezone policy anywhere — no `TZ`/`PGTZ`/`timezone` configuration exists in the Compose stacks, the environment files, the ORM configuration, or the documentation. The API serves users across two locales and arbitrary user timezones (Persian-speaking users primarily in `Asia/Tehran`, +03:30). Timestamps stored without an absolute-instant policy invite the classic failure class: local-time-as-UTC writes, ambiguous range queries across DST transitions, and display code that silently shifts instants. PostgreSQL `timestamptz` stores absolute instants (UTC internally) regardless of the client-supplied offset, which makes it the correct column type; the session timezone only affects rendering, so pinning the server container to UTC makes stored values, logs, and driver round-trips consistent. Verified installed-version facts: MikroORM 7.2.9 maps `Date` properties to `timestamptz` by default (precision 6 = microseconds) and `forceUtcTimezone` (default `true`) affects only timezone-less columns (`timestamp`) by forcing UTC serialization; the `pg` driver returns timestamp values as raw strings which the ORM hydrates using the platform timezone; the driver issues no session `SET TIME ZONE`, so the server's `TimeZone` setting governs.

### Decision

The application follows a UTC-first storage policy, documented in `docs/utc-datetime.md`:

- **Storage:** every application timestamp column uses PostgreSQL `timestamptz` with precision 3 (`timestamptz(3)`) wherever JavaScript `Date` is the canonical representation — `Date` carries exactly millisecond resolution, so higher precision is dead weight. `timestamp` (without timezone) is never introduced.
- **ORM configuration:** `forceUtcTimezone: true` is set explicitly in the shared MikroORM options (verified supported in 7.2.9; it also documents intent — the setting is the installed default).
- **Docker:** the PostgreSQL containers (dev, prod, and the Testcontainers test image) run pinned to UTC via `TZ: UTC`, so `initdb` writes `TimeZone = UTC` and `SHOW TimeZone` returns UTC. The API container sets no `TZ` — JavaScript `Date` is an absolute instant and Node's local zone must not influence persistence.
- **Application handling:** timestamps are `Date` instances treated as absolute instants; serialization uses ISO-8601 UTC representations; no code constructs shifted "local" dates or stores offsets in place of timezone identifiers.
- **Presentation boundary:** conversion to a user's timezone happens outside the persistence layer, using IANA identifiers (`Asia/Tehran`), via `Intl.DateTimeFormat` (no new date dependency). Calendar-day and range queries must derive UTC instants from the user's IANA zone boundaries — a local calendar day is not always 24 hours (DST), so `apps/api/src/shared/datetime/utc-datetime.ts` provides `calendarDayUtcRange(localDate, timeZone)` computing the exact UTC start/end instants from zone offsets, never fixed hour math.

### Alternatives Considered

- _`timestamp` (without timezone) + application-level UTC normalization:_ rejected — loses instant semantics at the database level and relies on every writer being perpetually correct.
- _Storing offsets alongside timestamps:_ rejected — an offset is not a timezone; DST transitions make static offsets wrong within the same zone.
- _A date/time library (Luxon, dayjs, date-fns-tz):_ rejected — `Intl.DateTimeFormat` covers zone-offset resolution natively; no dependency for the same behavior (the dependency-evaluation threshold applies).
- _Pinning the API container's `TZ` instead of PostgreSQL's:_ rejected per the verified behavior — the API's local zone does not affect `Date` instants; the server's `TimeZone` is the lever that actually controls rendering and driver round-trips.

### Consequences and Trade-offs

**Positive**

- Stored values are unambiguous absolute instants; range queries, ordering, and comparisons are correct by construction.
- One pinned timezone across dev/prod/test makes behavior and logs identical everywhere; `SHOW TimeZone` is verifiable in integration tests.
- Presentation conversion stays a per-feature concern with a documented, dependency-free pattern.

**Negative**

- `timestamptz` discards the original submission offset (by design — the absolute instant is the record of truth).
- Presentation code must correctly use the IANA-zone boundary helper; nothing in the type system enforces it (documented + reviewed).
- `calendarDayUtcRange` resolves offsets via `Intl`, so zones with gaps at local midnight (rare DST transitions) resolve to the next existing local instant — documented behavior.

### Security Assessment

No security-relevant surface: no secrets, no user input in the boundary math beyond a validated IANA identifier (invalid zone identifiers throw from `Intl` rather than silently shifting). Storing absolute instants prevents timestamp-based ambiguity attacks against audit and rate-limiting windows.

### Performance Implications

`timestamptz(3)` occupies the same 8 bytes as `timestamptz(6)`; `Intl.DateTimeFormat` instantiation in the boundary helper is confined to presentation-time range computations, not the persistence hot path.

### Operational Implications

- `TZ: UTC` applies to both Compose stacks and the test image; existing named volumes predate the pin but were already UTC (the image default), so no re-initialization is needed — the `SHOW TimeZone` integration test verifies the effective value.
- No new environment variables; no changes to connection resilience or health checks.

### References

- `docs/utc-datetime.md`, `apps/api/src/shared/database/mikro-orm.options.ts` (`forceUtcTimezone`), `apps/api/src/shared/datetime/utc-datetime.ts`, `docker/compose.app.dev.yml` / `docker/compose.app.prod.yml` (postgres `TZ`), `apps/api/test/testcontainers.ts`
- DECISIONS.md ADR-027 (persistence layer), ADR-029 (BaseEntity timestamps)
- Verified installed sources: `@mikro-orm/core` 7.2.9 `utils/Configuration.js` (`forceUtcTimezone` default), `platforms/Platform.js` (timezone → `'Z'`), `@mikro-orm/sql` `BasePostgreSqlPlatform.js` (`timestamptz` declaration, precision), `dialects/postgresql/typeOverrides.js` (raw-string timestamp handling)
- PostgreSQL documentation: https://www.postgresql.org/docs/17/datatype-datetime.html
- `prompts/_047-shared-base-entity.md`

---

## ADR-031: Use nestjs-cls for the Application Actor Context

- **Status:** Accepted
- **Date:** 2026-11-15

### Context

ADR-029 introduced a per-request actor context for audit attribution: a module-level `AsyncLocalStorage` singleton in `src/shared/actor-context/`, opened by a bespoke global Nest middleware, read by the BaseEntity audit callbacks through a plain exported function. The design deviated deliberately from the officially documented NestJS AsyncLocalStorage pattern (docs.nestjs.com/recipes/async-local-storage), which registers the ALS instance as a provider in a dedicated module and initializes the context with `AsyncLocalStorage.run()` in middleware — because the ORM's property lifecycle callbacks run inside the Unit of Work with no DI container access. That deviation costs DI-integration: store consumers cannot inject the store, unit tests cannot substitute it through the testing module, and the non-DI seam is bespoke. The official recipe explicitly names `nestjs-cls` as the ready-made alternative ("typed store, `cls.get()`/`cls.set()`, … easy testing"), and the developer directs its adoption for better ALS integration.

The constraint that drove the deviation still holds, so the selected library must serve both worlds: DI consumers and non-DI ORM callbacks. Verified against the released package (7.0.2, inspected): `ClsService` wraps a plain `AsyncLocalStorage` with `run()`-based initialization by default; `ClsMiddleware` is a standard Nest middleware (the same adapter-agnostic pipeline this repository already proves under Fastify — `MikroOrmMiddleware` and the bespoke actor middleware run through it); `ClsServiceManager.getClsService()` is a public, documented API for retrieving the `ClsService` outside Nest's DI — the exact seam the ORM callbacks need. MikroORM's own `RequestContext` (enabled by default via `@mikro-orm/nestjs`, verified in the installed source: `MikroOrmCoreModule.configure` registers `MikroOrmMiddleware` unless `registerRequestContext === false`; `RequestContext.create` forks a per-request `EntityManager` through its own ALS) is a separate mechanism with a separate responsibility — EM/Identity-Map isolation — and is not touched by this decision.

### Decision

Adopt **`nestjs-cls` 7.0.2** as the application's request-context ALS layer (dependency-evaluation skill completed: MIT, zero runtime dependencies, peer deps `@nestjs/core|common >= 10 < 13` covering Nest 12 on Node 24 with an ESM build, OSV query clean for 7.0.2, no consumer-side install scripts, active maintenance — released 2026-09-24).

- `src/shared/actor-context/` becomes a thin typed facade over the CLS service: the store stays `{ actorId: string | null }` (no God object — the NestJS docs' caution about implicit-context breadth applies), exposed through `ActorContextModule` which configures `ClsModule.forRoot` with `ClsMiddleware` (global, mounted, `run()`-based) and a `setup` hook that populates the store from the same actor-extraction seam (returns `null` until authentication lands; actor IDs never come from client input — ADR-029's trust boundary is unchanged).
- `getActorId()`/`getActorContext()` remain the single read surface; internally they bridge to `ClsServiceManager.getClsService()` so non-DI consumers (BaseEntity audit callbacks, background jobs) keep working unchanged. `runWithActorContext` delegates to the CLS service's `run()` for tests and background work.
- The bespoke `ActorContextMiddleware` is deleted; the library middleware replaces it.
- **MikroORM RequestContext stays separate and enabled:** the application ALS propagates application-level request metadata (actor attribution); MikroORM's automatic per-request fork isolates the EntityManager and Identity Map. Neither replaces the other, no EntityManager is stored in the application store, and no manual `RequestContext.create()` is added for ordinary HTTP requests.
- Fastify participates unchanged: `ClsMiddleware` runs through the Nest middleware pipeline ahead of guards/interceptors/handlers, exactly like the middleware it replaces; the Fastify adapter and bootstrap configuration are untouched.

### Options Considered

- _Keep the bespoke module-level ALS singleton (status quo):_ works and passed both review gates, but outside the documented DI pattern, with a bespoke non-DI seam and no typed-store/test ergonomics.
- _Native NestJS DIY pattern (recipe verbatim):_ DI-integrated, but every ergonomics feature (typed store plumbing, runWith test helper, non-DI manager) would be hand-maintained — duplicating what `nestjs-cls` ships; the recipe itself defers to ready-made options when a store is needed outside HTTP-only middleware scope.
- _`@nestjs/observe` TracerService:_ requires the Observe instrumentation setup; not a fit for a minimal typed actor store.

### Rationale

Developer direction plus the official recipe's endorsement of `nestjs-cls` for exactly this role; DI integration for future store consumers; upstream-maintained non-DI seam replacing our bespoke singleton; zero transitive dependencies; peers covering the installed stack. The library's further features (proxy providers, plugins) are unused now (YAGNI) and remain the growth path if request-context needs expand.

### Security Assessment

OSV query for `nestjs-cls@7.0.2`: 0 advisories. Package ships no consumer-side install scripts and has no runtime dependencies (no transitive supply-chain surface). License MIT. Verified by inspecting the published package contents (ESM/CJS builds, `ClsService` over native `AsyncLocalStorage`). The trust boundary is unchanged: the store is populated only from the actor-extraction seam (constant `null` until authentication); `saveReq`/`saveRes` stay off so raw request/response objects are not retained in the store. `pnpm audit` re-runs as part of the implementation. Not verifiable at decision time: upstream documentation makes no Fastify-specific compatibility statement — the mechanism relies on the adapter-agnostic Nest middleware pipeline, which this repository already exercises under Fastify.

### Consequences and Trade-offs

**Positive**

- Conforms to the documented NestJS pattern (module-owned ALS, middleware `run()` initialization, injectable store access).
- Typed store with injected access for future consumers; mockable `ClsService` and `runWith` in unit tests.
- Removes bespoke middleware and the bespoke non-DI manager in favor of maintained upstream APIs.

**Negative**

- One more dependency with its own release cadence; peer range `@nestjs/* >= 10 < 13` means a future Nest 13 upgrade needs a compatible `nestjs-cls` release.
- `getActorId()` now transitively depends on the library's global service manager.

**Limitations**

- Actor attribution stays `NULL` (system) until authentication lands.
- The store must stay minimal — only genuinely useful request metadata may enter (implicit-context God-object caution from the official docs).

### References

- `apps/api/src/shared/actor-context/` (module, bridge), `apps/api/src/modules/app/app.module.ts`, `apps/api/package.json`
- DECISIONS.md ADR-029 (actor context architecture — refined by this decision, mechanism only), ADR-027 (MikroORM RequestContext separation)
- Official documentation: https://docs.nestjs.com/recipes/async-local-storage, https://papooch.github.io/nestjs-cls/, https://mikro-orm.io/docs/identity-map, https://mikro-orm.io/docs/usage-with-nestjs
- Verified installed sources: `@mikro-orm/nestjs` 7.1.0 `mikro-orm-core.module.js` (automatic middleware registration), `mikro-orm.middleware.js` (`RequestContext.create`), `@mikro-orm/core` 7.2.9 `utils/RequestContext.js` (ALS run + per-request fork)
- `prompts/_048-nestjs-cls-actor-context.md`

---

## ADR-032: Migrate the API HTTP Platform from Fastify to the NestJS NodeAdapter

- **Status:** Accepted
- **Date:** 2026-11-15

### Context

ADR-002 adopted Fastify as the NestJS HTTP platform when NestJS offered no alternative beyond Express. NestJS 12.3 introduced the official `NodeAdapter` (`@nestjs/platform-node`): a first-party HTTP adapter built directly on `node:http`/`node:https` with no framework in between, becoming the default platform in NestJS 13. The API runs `@nestjs/core`/`common` 12.5.0, so the adapter is available without a major-version upgrade. Continuing on Fastify means carrying a framework dependency that upstream no longer treats as the strategic default, while `NodeAdapter` shrinks the dependency surface to the Node standard library and aligns the stack with the direction of the framework.

The migration is constrained by observable-behavior preservation: the API's contracts (ADR-005 URI versioning, ADR-006 body limit, ADR-007 global prefix, ADR-010 request IDs, ADR-011 response envelope, ADR-014 Swagger, ADR-015 throttling, ADR-021 i18n, ADR-031 actor context) must survive the adapter swap, and every deviation must be a recorded decision, not a silent test relaxation.

### Decision

Replace `@nestjs/platform-fastify` with `@nestjs/platform-node` 12.5.0 (`NodeAdapter`, `NestNodeApplication`) in the production bootstrap (`apps/api/src/main.ts`) and in every test application factory (`apps/api/test/create-test-app.ts` and the db-spec factories), which always pass the adapter explicitly so no test tier can silently initialize on a different platform. Remove `fastify` (dev dependency, types only) and `@fastify/static` (present solely for the Swagger UI on Fastify) once nothing imports them. Establish platform independence as a permanent architectural rule in the root `AGENTS.md` (the Platform-Agnostic Architecture section), and confine platform-specific code to the bootstrap boundary: every `src/` import of a Fastify type is replaced with Nest abstractions (`ExecutionContext`, `ArgumentsHost`) or app-owned minimal contracts, and platform-specific operations are isolated in the HTTP layer.

Behavior-critical mappings, verified against the installed adapter source and published type definitions:

- **Trust proxy:** `NodeAdapterOptions.trustProxy` accepts the same values as Fastify's option and compiles them with the same `proxy-addr` semantics; `req.ip`, `req.ips`, `req.protocol`, `req.hostname` resolve express-style from `X-Forwarded-*` for trusted proxies. `TRUST_PROXY` env configuration and the ADR-015 throttler tracker (`req.ip`) carry over unchanged.
- **Body limit:** the adapter's default body-parser limit is 100 KB, not Fastify's 1 MiB. Bootstrap registers `json` and `urlencoded` parsers explicitly through `useBodyParser` with `limit` taken from `BODY_LIMIT`, preserving ADR-006.
- **Request IDs (ADR-010):** Fastify's `genReqId` and raw `onRequest` lifecycle hook are replaced by the adapter's `setOnRequestHook` (runs as the first middleware; the adapter also runs it for the requests its router rejects before any middleware, as Fastify does for its own router errors). The hook assigns the request ID onto the request object, echoes `x-request-id` on every response, and rejects a present-but-invalid inbound header with 400 Problem Details exactly as before.
- **Root-level not-found fallback:** Nest core mounts its not-found handler only under the global prefix, so unmatched paths outside it (e.g. `GET /healthz`) would receive the adapter's plain-text 404 instead of the Problem Details contract that Fastify served instance-wide. The developer directed that the Problem Details contract be kept everywhere; the bootstrap therefore registers an additional prefix-less not-found fallback after init (implementation recorded in `docs/ai-decisions.md` §13), reusing the same shared building blocks as the Problem Details filter.
- **Swagger UI:** `SwaggerModule.serveStatic` checks the adapter type; for `node` it falls through to `app.useStaticAssets`, which `NodeAdapter` implements natively. `/docs`, `/docs/json`, `/docs/yaml` paths are unchanged, and `@fastify/static` is removable.
- **Actor context (ADR-031):** `nestjs-cls` detects the adapter by constructor name; non-Fastify resolves to the Express path, mounting `ClsMiddleware` at `/`. `NodeAdapter` supports connect-style middleware, so the CLS middleware runs in the same pipeline position. Correctness is verified by the existing actor-context e2e/db suites before sign-off.

**Accepted behavior changes** (Fastify-only behaviors the adapter does not reproduce; both are invisible to the current test suite and to clients of the current API):

- **No automatic ETag/304 support (restored in-task, 2026-11-15).** Fastify emits ETags on JSON responses and answers `If-None-Match` with 304; `NodeAdapter` does neither by default. The loss was accepted at migration time and recorded in `DEFERRED.md`; the developer then directed restoring it in the same task: a global `ConditionalRequestInterceptor` plus shared helpers tag every JSON-serializable response with a WEAK entity tag over the application payload (`W/"<sha256>"` — the response envelope adds per-response metadata, so byte-identity of the wire body is not claimed; `If-None-Match` compares weakly per RFC 9110 §13.1.2) and answer matching `If-None-Match` on GET/HEAD with 304 (the adapter ends 304s body-less natively). Problem Details responses and the two bootstrap error paths are tagged through the filter/helpers; their fresh timestamp/request IDs mean they never revalidate, matching the Fastify-era behavior.

A notable asymmetry in the other direction: Fastify's tags were STRONG and covered the full response envelope, whose fresh timestamp and per-request request ID changed the body on every response — so under Fastify, `If-None-Match` revalidation could never succeed for enveloped responses. The feature existed but had no usable effect. The weak payload validator restored here is the first implementation of this contract on the API where conditional revalidation actually works: "unchanged" means _same application data_ (the envelope's per-response metadata is deliberately excluded), which is the semantics clients caching representations want.

- **Keep-alive timeout explicitly set to 20 seconds** (`keepAliveTimeout = 20_000`, a named bootstrap constant). Fastify's default is 72 s, the raw Node default is 5 s; the developer chose 20 s as a deliberate middle ground. With no reverse proxy in front of the API today, neither value creates a compatibility problem; if a connection-pooling proxy lands, this is a one-constant change. The request timeout is accepted at the adapter's (Node's) 300 s default — Fastify disabled it entirely; nothing today serves a 5-minute response (2026-11-15, developer decision).
- **Proxy trust allowlist:** `TRUST_PROXY` keeps its boolean semantics and the new optional `TRUST_PROXY_PROXIES` variable (comma-separated proxy addresses or CIDR ranges) narrows trust to the listed proxies when `TRUST_PROXY=true`, removing the trust-all footgun for XFF-appending proxies (2026-11-15, developer decision — Wave 18 SEC-01).

### Alternatives Considered

- _Stay on Fastify (status quo):_ zero migration cost, but keeps a heavier dependency surface and diverges from the platform NestJS 13 makes the default; the platform-agnosticism rule would land regardless.
- _Express adapter (`@nestjs/platform-express`):_ the long-standing alternative, but a larger dependency tree, not the upstream default going forward, and its API surface invites Express-coupled code; explicitly rejected by the developer.
- _Defer to NestJS 13:_ bundles the platform swap into a major-version upgrade — a bigger, riskier change; rejected in favor of decoupling the two upgrades.

### Rationale

Developer direction. `NodeAdapter` is the official first-party adapter, eliminates the Fastify dependency from the runtime tree, and its option surface covers everything this API actually uses (trust proxy, body parsing, request hooks, static assets, CORS, middleware). The platform-agnosticism rule turns the migration's refactoring into a permanent constraint, so the next platform change is a bootstrap-file edit rather than a codebase sweep.

### Security Assessment

Trust-proxy semantics are identical (same `proxy-addr` compilation), so no new `X-Forwarded-*` spoofing surface. The 1 MiB body limit is enforced explicitly rather than inherited from Fastify defaults. Both Fastify's and the adapter's JSON parsers reject prototype-pollution keys (`__proto__`, `constructor.prototype`) with 400 by default. Error responses keep their generic Problem Details shape (existing filters unchanged in semantics). The supply-chain surface shrinks: `@nestjs/platform-fastify`, `fastify` (with its transitive tree), and `@fastify/static` are removed; `@nestjs/platform-node` brings `light-my-request` (test-injection) as its notable dependency. `pnpm audit` re-runs as part of implementation; OSV/advisory results are recorded there.

### Performance Implications

The radix-tree router and `node:http` serving are comparable to Fastify in throughput for this workload. The main regression: Fastify compiles response serializers (`fast-json-stringify`) while the adapter serializes with `JSON.stringify` — a constant-factor cost irrelevant at the current scale. No ETag generation also removes a per-response hash computation Fastify performed.

### Operational Implications

Docker images, Compose stacks, health checks, and the observability pipeline are adapter-agnostic and unchanged. Graceful shutdown carries over: the adapter tracks open connections and drains them on `close()` behind the existing `enableShutdownHooks()` path. Keep-alive is now explicit (20 s) instead of a framework default. Logging (`nestjs-pino`) already types against `IncomingMessage`/`ServerResponse`, so log shape and redaction are unchanged.

### Consequences and Trade-offs

**Positive**

- Runtime dependency on Fastify and its plugin tree removed; HTTP platform is the Node standard library plus first-party Nest code.
- Aligns with the NestJS 13 default platform, reducing future upgrade risk.
- Platform-agnosticism rule (`AGENTS.md`) makes reusable components adapter-neutral by construction.

**Negative**

- Lost framework conveniences: compiled JSON serialization, automatic ETags (deferred to `DEFERRED.md`), Fastify's strict header validation edge cases.
- Keep-alive is now an application-owned constant that must be revisited if a proxy with idle pooling is introduced.

**Limitations**

- `nestjs-cls` and `@nestjs/swagger` resolve the adapter by detection heuristics (`constructor.name`, `getType()`); a future adapter change must re-verify both.
- The adapter is young (12.3+); behavioral edge cases may surface that Fastify hardened over years — regression tests added in this migration are the guard.

### Testing and Migration Implications

- Baseline checks are recorded before any code change (build, lint, typecheck, unit, e2e, redis, db tiers).
- `test/create-test-app.ts` and the db-spec factories pass `new NodeAdapter()` explicitly; e2e assertions preserved semantically — `http-config` (body limit, trust-proxy identity), `envelope` (HEAD semantics), `request-id`, `rate-limit` — with Fastify-specific mechanics replaced.
- Regression tests are added for the two accepted behavior changes (no ETag; 20 s keep-alive) and for body-limit enforcement on the new parser chain.
- The GitNexus graph index re-analyzed after the migration to keep impact analysis accurate.

### References

- `apps/api/src/main.ts`, `apps/api/test/create-test-app.ts`, `apps/api/package.json`
- DECISIONS.md ADR-002 (superseded), ADR-005, ADR-006, ADR-007, ADR-010, ADR-011, ADR-014, ADR-015, ADR-021, ADR-025, ADR-031
- Official documentation: https://docs.nestjs.com/http/performance (NodeAdapter), https://docs.nestjs.com/fundamentals/platform-agnosticism
- Verified package sources: `@nestjs/platform-node` 12.5.0 published tarball (adapter, options, body parser, router), `@nestjs/swagger` 12.1.0 `swagger-module.js` (serve-static branch), `nestjs-cls` 7.0.2 `feature-detection.utils.js` (adapter detection, mount point)
- `DEFERRED.md` (ETag/304 conditional-request support), `prompts/_049-fastify-to-node-adapter.md`

---

## ADR-033: Immutable Migration Policy and Dedicated Migration Reviewer

- **Status:** Accepted
- **Date:** 2026-11-16

### Context

ADR-027 mandates that all PostgreSQL schema changes go exclusively through explicit SQL migrations generated with the MikroORM CLI (`pnpm db:migration:*`), never `schema:update` or `synchronize`. The generated migrations are reviewed before execution, but the review is ad hoc: no policy states whether an existing migration file may ever be modified, and no dedicated reviewer owns migration quality. Agent-driven development makes both gaps real risks — a later agent can "fix" a generated migration in place, silently diverging from what any applied environment recorded (MikroORM tracks executed migrations by name in `mikro_orm_migrations`), and nothing enforces the schema-level conventions (snake_case identifiers, no unexpected foreign keys, no data-loss operations) on every future migration.

### Decision

Two permanent governance rules, documented in the root `AGENTS.md`:

1. **Migrations are immutable.** An existing migration file is never edited, deleted, renamed, squashed, or rewritten — regardless of whether it has been executed. Every schema change, and every correction to an earlier migration's effects, is implemented as a **new forward migration** with an appropriate `down()` operation. A migration that needs correcting is never corrected in place.
2. **Dedicated migration reviewer.** A persistent, read-only `migration-reviewer` subagent joins the `.agents/` framework (canonical definition in `.agents/definitions/`, generated for ZCode and Claude Code by `scripts/agents/sync.mjs`, like `code-reviewer`). Every newly generated migration must pass its structured review (verdict `APPROVED` or `CHANGES REQUIRED`, with schema-change inventory, data-loss risks, naming/type violations, and required corrections) before the task is considered complete. Corrections required by the reviewer are made through new forward migrations, never by editing the reviewed file, and corrective migrations go through the same review.

### Options Considered

- _Status quo (ADR-027 only, ad hoc review):_ works for a hand-reviewed codebase, but gives agents no enforceable boundary and leaves history integrity to discipline.
- _Editable migrations until first production release:_ tempting pre-1.0, but MikroORM's migration bookkeeping makes edited files silently inconsistent with any environment that already ran them, and the "we have not shipped yet" exception erodes the moment the first dev database exists.
- _CI-only checksum guard (fail the build when a tracked migration changes):_ useful hardening later, but purely reactive — it detects the drift after the fact instead of preventing it, and does not review semantics (naming, data loss, unexpected constraints).

### Rationale

Forward-only history is the only mode consistent with MikroORM's name-based bookkeeping and with auditability requirements for a banking product. A dedicated reviewer (rather than extending `code-reviewer`) gives migrations their own SQL-focused checklist — inherited-column propagation, entity/table mapping, `up()`/`down()` symmetry — independent of general code quality review, and keeps the two review gates from blurring.

### Security Assessment

The immutability rule prevents an attack/mistake class where a migration is rewritten after review to introduce different SQL than what was audited. The reviewer explicitly screens for data-loss operations (`DROP`, destructive `ALTER`), unauthorized foreign keys, and schema changes outside the entity that motivated the migration. No secrets or credentials may appear in migration files (connection details come from the environment, never hardcoded).

### Performance Implications

None. Forward-only history grows linearly with real schema changes; the correction-on-top pattern adds occasional no-op migrations whose cost is negligible.

### Operational Implications

Environments apply migrations exclusively forward (`db:migration:up`); rollback uses the generated `down()` of the latest migration for development incidents, never file edits. Migration files and the Migrator snapshot are source-controlled artifacts and part of review scope.

### Testing and Migration Implications

Every migration is inspected line-by-line (`up()` and `down()`) before execution and reviewed by the `migration-reviewer` subagent. The migration is verified against the entity metadata (column names, types, nullability, constraints) and executed only against controlled development databases.

### References

- Root `AGENTS.md` (Database Governance section), `apps/api/AGENTS.md` (Database Rules)
- `.agents/definitions/migration-reviewer.md`, `.agents/README.md`, `scripts/agents/sync.mjs`
- DECISIONS.md ADR-027 (migration workflow this policy governs), ADR-023 (multi-agent framework the reviewer joins)
- `prompts/_051-mikroorm-database-lifecycle-enrollment-migration-governance.md`

---

## ADR-034: Database Connection Lifecycle Logging via the pg Pool

- **Status:** Accepted
- **Date:** 2026-11-16

### Context

PostgreSQL is the architecture-required startup dependency (ADR-027 amendment): the initial connection is established during bootstrap with bounded retries, and its success/failure is logged by `DatabaseConnectionInitializer`. After boot, connection-level events are invisible to the application's Pino logs. Verified against the installed MikroORM 7.2.9 sources: MikroORM exposes **no connection lifecycle event API** — no disconnect or reconnect events exist. The PostgreSQL driver's `PostgreSqlConnection` does expose the underlying `pg` Pool through the public, documented `getNativeClient()` accessor, and the driver internally registers pool/client `'error'` handlers through MikroORM's own logger (`handlePoolErrors` in `PostgreSqlConnection.js`) — a crash guard whose output is silent at the default (non-debug) logging configuration. The result: a server-dropped idle connection or a pool error degrades the service with nothing in the operator's log stream beyond the health indicators flipping.

### Decision

Add a `DatabaseLifecycleLogger` provider to `src/shared/database/`:

- Registered after `DatabaseConnectionInitializer` through a constructor dependency edge: Nest instantiates the initializer first, and because same-level bootstrap hooks run concurrently (a plain providers-array order is not sequencing), the DI edge is what makes the logger's `onApplicationBootstrap` run strictly after the bounded-retry boot connect has succeeded (plus an `orm.isConnected()` guard — the public `getNativeClient()` awaits `ensureConnection()` and must never be the caller that dials the database). _(Mechanism sentence amended 2026-11-16 during implementation — the decision itself is unchanged; see `docs/judge-findings.md` Wave 21 CR-01.)_
- Obtains the `pg` Pool through the public documented accessor (`orm.em.getConnection().getNativeClient()`) and attaches **pool-level** node-postgres events: `'connect'` (new physical connection; info) and `'error'` (idle-client/pool error; warn). `'acquire'`/`'release'` are skipped (per-query noise) and client-level events are left to the driver's internal handlers.
- Listeners log through the existing Pino-backed NestJS `Logger`, with no credentials, URLs, or connection parameters in messages.
- Registration is guarded against duplicates; listeners are removed via `pool.off(...)` in `beforeApplicationShutdown` — before `@mikro-orm/nestjs` closes the ORM in `onApplicationShutdown` — idempotently, so repeated shutdowns are safe and no handler outlives its owner.

No MikroORM configuration changes: the ORM keeps sole ownership of the connection lifecycle (no manual `close()`, no `reconnect()`). Known limitations, accepted: boot-time physical connections are not observed (the initializer already logs boot success explicitly), a pool `'error'` line may duplicate the driver's internal log when debug logging is enabled, and the pool instance is assumed stable for the process lifetime (true unless `orm.reconnect()` is called, which the application never does).

### Options Considered

- _Typed configuration hooks `onCreateConnection` / `onReserveConnection` (`Configuration.d.ts:153/159`):_ supported and typed, but the callback argument is `unknown` and `onReserveConnection` fires per acquisition (noise); neither surfaces pool-level errors.
- _`driverOptions.onPoolCreated` (consumed by `createKyselyDialect` in the installed driver):_ fires at pool creation (before boot connections), but is an untyped `Dictionary` pass-through — rejected in favor of the fully typed public accessor.
- _Health-indicator polling only (status quo):_ reports reachability but never the event detail (which connection failed, when the pool grew).
- _Do nothing:_ connection degradation stays invisible in logs; rejected — the operator surface is Pino/Loki, and the health endpoint alone does not explain degradation.

### Rationale

The pool-event approach uses only documented, public APIs — MikroORM's `getNativeClient()` contract ("for vendor APIs MikroORM does not wrap") plus node-postgres' own EventEmitter events — with full typing inferred from the accessor, no new dependency, no configuration surface, and no second logging mechanism. It fills precisely the gap the internal handlers leave: crash protection exists; operator visibility did not.

### Security Assessment

No credentials or connection URLs are logged — messages carry event names and pool counters only, and pg error messages (e.g. "Connection terminated unexpectedly") do not contain secrets. No new trust boundary: listeners observe events, never touch queries or transactions. No new dependency and no configuration change, so no new supply-chain surface.

### Performance Implications

Two listeners on an EventEmitter; `'connect'` fires only when the pool grows a physical connection and `'error'` only on failures — both rare, log emission cost negligible. No added queries, round trips, or allocations on the request path.

### Operational Implications

Connection growth and degradation become visible in the Pino stream (and therefore Loki, ADR-022). Graceful shutdown ordering is explicit: detach (`beforeApplicationShutdown`) precedes ORM close (`onApplicationShutdown`), so no handler fires during pool teardown.

### Testing and Migration Implications

Unit tests cover: listener registration after connect, `'connect'`/`'error'` log levels, duplicate-registration prevention, and idempotent cleanup (safe repeated shutdown). No migration impact (infrastructure-only change, no schema effect).

### References

- `apps/api/src/shared/database/database.lifecycle.ts`, `apps/api/src/shared/database/database.module.ts`
- Verified installed sources: `@mikro-orm/core` 7.2.9 `connections/Connection.d.ts` (`getNativeClient` contract), `@mikro-orm/postgresql` 7.2.9 `PostgreSqlConnection.js` (`handlePoolErrors`, dialect/pool creation), `@mikro-orm/core` `utils/Configuration.d.ts` (typed hook alternatives), `@mikro-orm/nestjs` 7.1.0 `mikro-orm-core.module.js` (close in `onApplicationShutdown`)
- node-postgres Pool events documentation: https://node-postgres.com/apis/pool#events
- DECISIONS.md ADR-027 (database integration ownership), ADR-008/009 (Pino logging)
- `prompts/_051-mikroorm-database-lifecycle-enrollment-migration-governance.md`

---

## ADR-035: Centralized Monorepo Test Orchestration, Parallel Execution, and Vitest Coverage via Turborepo

- **Status:** Accepted
- **Date:** 2026-11-17

### Context

`apps/api` maintains four disjoint Vitest tiers (`test` unit, `test:e2e`, `test:redis`, `test:db` — isolated by file suffix, per-tier env files, and Testcontainers containers with dynamic ports), but the orchestration around them covers only part of that surface. The root `test` script runs `turbo test test:e2e`, so the Husky `pre-push` hook (`pnpm test`) gates pushes on unit + e2e only; the Redis and database integration tiers are manual-only. No coverage tooling exists anywhere in the monorepo (no provider installed, no configuration, no thresholds), and nothing records how a future application joins the test pipeline. Turborepo 2.11.10 is already the task runner for every other workflow (`dev`, `build`, `lint`, `typecheck`) and auto-discovers tasks from workspace `package.json` scripts.

### Decision

1. **Turborepo-native orchestration, no custom scripts.** Root commands stay thin `turbo` invocations: `test` = `turbo test test:e2e test:redis test:db` (all four tiers), plus root `test:e2e`, `test:redis`, `test:db`, and `test:coverage` pass-throughs. `turbo.json` declares `test:redis` and `test:db` tasks and marks every Docker-backed tier (`test:e2e`, `test:redis`, `test:db`) `cache: false` — their results depend on external mutable state (Docker daemon, containers), so cached passes would be meaningless. The `test` (unit) and `test:coverage` tasks stay cacheable (deterministic over turbo-hashed inputs); `test:coverage` declares `outputs: ["coverage/**"]`.
2. **Coverage on the unit tier, via `@vitest/coverage-v8`.** The provider is pinned to the exact installed Vitest version and lives in `apps/api`'s devDependencies. `apps/api/vitest.config.ts` configures coverage (`text`, `html`, `lcov` reporters; sources under `src/`; generated migrations and spec files excluded); the reports land in `apps/api/coverage/` (already git- and docker-ignored). Integration tiers are deliberately coverage-free in v1: they assert behavior against real infrastructure and attaching coverage multiplies runtime for marginal signal. No thresholds in v1 — the measured baseline is reported and an incremental ratchet strategy is recommended instead of arbitrary gates.
3. **Pre-push inherits the widened definition.** `.husky/pre-push` stays `pnpm test`; the widened root script makes pushes fail on any of the four tiers, concurrently, with turbo's grouped per-task output. Coverage stays out of pre-push.
4. **Future applications join by convention.** Any workspace exposing conventional `test` / `test:coverage` scripts is picked up automatically by the root commands through turbo's discovery; workspaces without them (web, admin today) are skipped harmlessly. No central list of application names is maintained; `turbo.json` Package Configurations (`<pkg>#test`) remain the escape hatch for special cases.

Cross-tier parallelism is turbo's default scheduling (all runnable tasks concurrently); tier-internal isolation is unchanged (unit: vitest worker parallelism; e2e: file-parallel against one shared container pair per run; redis/db: sequential files, each owning a container).

### Options Considered

- _Custom root orchestrator script (shell/Node):_ rejected — duplicates Turborepo's scheduling, discovery, and output grouping for no capability gain; violates the "prefer native tooling" constraint.
- _Nx or a new task runner:_ rejected — new toolchain and dependency surface for a need Turborepo already covers.
- _Single merged Vitest run across all tiers:_ rejected — the tier split (suffixes, env files, container isolation, `fileParallelism: false` where containers are per-file) is a deliberate correctness boundary, not an inconvenience.
- _Coverage across all four tiers:_ rejected for v1 — roughly 4× runtime for marginal signal; revisit on explicit demand.
- _Coverage thresholds on day one:_ rejected — no measured baseline yet; arbitrary thresholds either break workflows or are too loose to mean anything. Incremental ratchet recommended after the baseline is recorded.

### Rationale

Turborepo already owns every other monorepo workflow and auto-discovers workspace scripts, so it is the smallest complete mechanism for the same job. Marking Docker-backed tiers `cache: false` also fixes a latent pre-existing issue: `test` and `test:e2e` were implicitly cacheable before this ADR, and a cached integration pass would silently skip real Docker verification.

### Security Assessment

Coverage reports contain source paths and code content; they stay local in `coverage/`, which `.gitignore` and the Docker ignores already exclude, and are never published (no CI exists). No new network surface, no new runtime dependency — `@vitest/coverage-v8` is a devDependency matching the installed Vitest version. Pre-push keeps gating the full integration surface, which raises the bar against pushes that break database or Redis behavior.

### Performance Implications

The four API tiers run concurrently under turbo (bounded by CPU; 12 cores on the development machine); total wall clock approaches the slowest tier instead of the sum. Nested parallelism is bounded by design: only the unit tier is CPU-parallel, integration tiers are I/O-bound and (for redis/db) file-sequential. Before/after measurements are recorded in the task's prompt record (at acceptance time the unit baseline is measured; the integration-tier measurements are pending an environment fix — see the prompt record's Validation section). Coverage overhead is confined to the explicit `test:coverage` command and never runs in pre-push.

### Operational Implications

A full `pnpm test` requires Docker running (already true for any integration work); the hook now blocks pushes on redis/db regressions — the intended contract change. Developers can still run single tiers through the new root pass-throughs. `turbo run --force` bypasses the unit-tier cache when a cached pass is distrusted. Future apps need nothing beyond exposing the conventional scripts; the convention is documented in `README.md` and `apps/api/ONBOARDING.md`.

### Testing and Migration Implications

Verification covers: all four suites through the centralized command, actual (timestamp-proven) cross-tier concurrency, coverage report generation and source inclusion, HTML/LCOV artifacts, and a safe controlled-failure scenario proving pre-push fails non-zero. Of these, coverage generation and source inclusion, the unit baseline, and the task-graph cache semantics were verified during acceptance; the integration-tier runs, the concurrency proof, and the pre-push failure scenario were pending at acceptance (Docker Hub `registry-1.docker.io` unreachable from the host) and are tracked in the task's prompt record (`prompts/_052-*.md`, Validation). No schema or runtime-code impact.

### References

- Root `package.json`, `turbo.json`, `.husky/pre-push`, `apps/api/package.json`, `apps/api/vitest.config.ts`
- Verified bundled Turborepo 2.11.10 docs (`node_modules/turbo/docs/`): configuring-tasks (discovery, `dependsOn`, outputs, caching)
- Vitest 5.0.5 coverage (`@vitest/coverage-v8`) documentation: https://vitest.dev/guide/coverage.html
- DECISIONS.md ADR-023 (multi-agent workflow), ADR-025 (Testcontainers e2e Redis), ADR-027 (database integration)
- `prompts/_052-monorepo-test-orchestration-parallel-execution-coverage.md`

---

## ADR-036: Bounded, Coalesced Database Health Probes and Explicit PostgreSQL Pool Configuration

- **Status:** Accepted
- **Date:** 2026-11-17

### Context

A security audit of `/health` and `/health/ready` (both unauthenticated and deliberately exempt from the global throttler and memory-protection guards, per ADR-015/ADR-026) identified a denial-of-service exposure: each request executes a PostgreSQL probe (`orm.connect()` + `orm.checkConnection()` — a `select 1` through the shared pool) wrapped in a 3 s `Promise.race` deadline (`withTimeout`). The race bounds only the caller's wait; it never cancels the underlying database operation. Under a network black hole on an **established** connection (packets silently dropped after the handshake), the probe's query never settles, the borrowed pool client is never released, and repeated requests hold pool slots indefinitely — exhausting the pool (default capacity 10), leaving the endpoints degraded forever, and pinning sockets and PostgreSQL backend sessions until process restart.

The behavior of the installed stack was verified against source, not documentation, and three natural assumptions were refuted:

1. **pg `query_timeout` does not reclaim the connection** (pg 8.23.1 `client.js:702-737`): in the default (non-pipeline) mode it rejects the query's JavaScript promise but leaves the socket untouched; the client stays busy until the server eventually answers — which, under a black hole, is never. (It destroys the stream only in the opt-in `pipeline` mode this application does not use.)
2. **Kysely never releases a client with an error** (kysely 0.29.8 `postgres-driver.js:185-187`): release takes a boolean `destroy` flag and only failed _rollbacks_ mark a client for discard; a query that hangs keeps its client checked out indefinitely, and a client whose socket died is returned to the idle list, not evicted.
3. **MikroORM's query-abort API does not reclaim the client either** (`signal` + `inflightQueryAbortStrategy`, `@mikro-orm/core` `Connection.d.ts:173-181`): the default strategy (`'ignore query'`) is race-only; `'cancel query'`/`'kill session'` issue `pg_cancel_backend`/`pg_terminate_backend` through a **separate control connection** — which in the black-hole scenario is itself unreachable — and the executor defers the pool release until the original query promise settles (`query-executor-base.js:74-81`), i.e. never.

The only mechanism that deterministically reclaims a hung client is a **local socket close**: pg's public `client.end()` handles the hung-query case explicitly ("a hung query could block end forever — force disconnect", `client.js:822-824`) by destroying the stream, the connection `'end'` event rejects every pending query (`client.js:203-207`), and releasing the client with an error makes pg-pool remove it (`_release` → `_remove`, `pg-pool/index.js:392-397`) and dial a replacement on demand. Separately, every incoming request started its own probe (no single-flight, no caching), so request rate translated 1:1 into pool pressure, and the pool's `max` was an implicit library default (only `connectionTimeoutMillis: 5000` was configured, ADR-027/SEC-02).

### Decision

1. **Health probes borrow a client from the existing ORM pool through public APIs and are bounded end-to-end.** A new `DatabaseHealthProbe` provider in `src/shared/database/` obtains the pg Pool via the public accessor used by ADR-034 (`orm.em.getConnection()` → `instanceof PostgreSqlConnection` → `getNativeClient()` — no direct `pg` import, type inferred), runs one probe, and guarantees the client is always released exactly once. The 3 s deadline covers acquisition **and** execution (worst-case liveness latency unchanged, still below the 5 s Compose healthcheck timeout). On deadline: if a client was acquired, it is released with the timeout error (pg-pool removes and locally force-disconnects it); if acquisition is still pending, the pool's own 5 s `connectionTimeoutMillis` evicts the queued item. Timeout hierarchy: probe `statement_timeout` 2000 ms < probe deadline 3000 ms < pool dial/acquisition 5000 ms ≤ Compose healthcheck timeout 5000 ms.
2. **The probe statement carries a PostgreSQL-enforced deadline.** The probe is a single simple-protocol statement batch — `BEGIN; SET LOCAL statement_timeout = <2000>; SELECT 1; COMMIT` — so the server itself aborts a hung statement after 2 s when the server is reachable. `SET LOCAL` scope ends at `COMMIT`, so no session state leaks into the next borrower of that client. A client whose statement the server aborted is released with the error and removed; the pool replaces it on demand.
3. **Single-flight plus a bounded in-memory result cache.** Concurrent health requests share one in-flight probe; results are cached process-locally with a 5000 ms success TTL and a 3000 ms failure cooldown. Failures are never cached beyond the TTL; expiry triggers a fresh probe. This bounds the database probe frequency per instance (≈1 per 5 s healthy / 1 per 3 s during an outage) regardless of request rate, while the orchestrator-facing liveness/readiness HTTP contracts (degraded → 200, down → 503, ADR-026/ADR-027) and the guard exemptions stay untouched. The cache is not HTTP caching: the health controller additionally sends `Cache-Control: no-store` so intermediaries never cache health responses.
4. **Explicit PostgreSQL pool configuration.** `buildMikroOrmOptions` configures, through `driverOptions` (reaching both the pg Pool and each client): `max` from the new optional `DATABASE_POOL_MAX` environment variable (Zod-validated, default 10 — preserving today's effective capacity), `connectionTimeoutMillis: 5000` (existing), `idleTimeoutMillis: 10_000` (explicit, = former implicit default), `keepAlive: true` with `keepAliveInitialDelayMillis: 10_000`, and a runtime `statement_timeout` of 30_000 ms as a server-side safety net so lock-wait or runaway statements cannot hold pool sessions forever when the network is healthy. The CLI migration configuration explicitly sets `statement_timeout: 0` (off) — migrations may legitimately run long DDL. The connection budget rule: replicas × `DATABASE_POOL_MAX` plus administrative and operational clients must stay below PostgreSQL `max_connections` with headroom reserved for administration.
5. **Deliberately not adopted:** `query_timeout` (refuted above), MikroORM query-abort options (refuted above), and a dedicated second health-probe pool (rejected for simplicity — see Options Considered).

### Options Considered

- _Dedicated, tightly bounded health-probe pool (separate pg Pool, `max: 1`):_ fully isolates probe traffic and needs no transaction-scoped `statement_timeout`, but requires importing `pg` directly (currently only a transitive dependency), a second lifecycle-managed resource, +1 connection per instance, and an exception to ADR-027's single-database-access-layer rule — rejected as unnecessary once borrowing with a hard deadline and forced eviction is proven sufficient.
- _Keep `orm.checkConnection()` and pass MikroORM abort options:_ refuted by source — cancellation rides a control connection that the attack scenario itself black-holes, and release stays deferred until the hung query settles.
- _`query_timeout` on the pool:_ refuted by source — promise-only rejection in default mode; the client stays checked out.
- _Pool-wide short `statement_timeout`:_ rejected — a short server-side deadline on every application statement changes query semantics indiscriminately; the adopted runtime value (30 s) is a generous hang safety net, and migrations run through the CLI configuration with it explicitly off.
- _Single-flight/cache at the controller or HTTP layer:_ rejected — the probe engine owns the database cost, so the bound belongs with it; the controller stays a thin Terminus aggregator.

### Rationale

The adopted design uses exclusively public, documented APIs (`pool.connect`, `client.query`, `client.end` semantics documented for hung queries, `client.release(err)`, `getNativeClient()`) to guarantee the property the vulnerability lacked: **no health-check database operation can keep a pool client indefinitely, regardless of network behavior**, because the reclamation path (local socket close) does not depend on any packet reaching the database. Single-flight and the TTL cache remove the request-rate amplification while preserving every existing contract. Explicit pool settings turn an invisible library default into a documented, configurable decision.

### Security Assessment

The unauthenticated `/health` endpoints can no longer amplify into unbounded database work: probe concurrency is 1 per instance and frequency is TTL-bounded. Client-facing failure messages remain the generic localized text (SEC-01, Wave 14); raw reasons stay server-side. `Cache-Control: no-store` prevents intermediary caching of health state. No new dependency, no new network surface, no new trust boundary; the probe observes and reclaims only clients it borrowed itself. The remaining denial-of-service surface on `/health` is ordinary request-handling cost (Terminus, i18n, envelope), which is the same surface every unauthenticated endpoint has.

### Performance Implications

The probe path adds one pool acquisition + one trivial statement per TTL window instead of per request. `TCP keepalive` adds negligible per-socket overhead. The 30 s runtime `statement_timeout` adds one startup-packet parameter per new connection. Single-flight collapses bursts; the cached result also removes repeated `select 1` round trips under orchestrator polling.

### Operational Implications

`DATABASE_POOL_MAX` is deployment configuration: operators must keep replicas × `DATABASE_POOL_MAX` (plus admin/operational clients) below PostgreSQL `max_connections`. A black-holed **application** (non-probe) client still hangs until the OS TCP retransmission timeout (~15–30 minutes) or until the 30 s server-side `statement_timeout` aborts the statement when the server is reachable; TCP keepalive shortens detection for idle connections only (OS-dependent). Pool exhaustion now surfaces through the health endpoints as "database unavailable" (degraded/503) — a deliberate conflation: an instance whose pool is exhausted must not receive traffic. Shutdown drains within the 3 s probe deadline at worst; no new shutdown hook is introduced because no new resource is created.

### Testing and Migration Implications

No schema change and no migration. Verification: unit tests for the probe engine (deadline eviction with a never-settling query, exactly-once release, single-flight, TTL cache/cooldown, deadline-during-acquisition), reworked indicator unit tests, db-tier integration tests against a real PostgreSQL (statement_timeout mechanism, forced-failure recovery), and a Toxiproxy-backed deterministic test that reproduces the established-connection black hole (timeout toxics on both stream directions), asserting bounded latency, client eviction, and recovery after the fault is removed. e2e health specs run unchanged as contract regression. The black-hole test is the proof that the reclaim path does not depend on network reachability of the database.

### References

- `apps/api/src/shared/database/database.probe.ts`, `database.health.ts`, `database.module.ts`, `mikro-orm.options.ts`, `mikro-orm.config.ts`
- Verified installed sources: pg 8.23.1 `lib/client.js` (`query_timeout` 702-737; `'end'` handler 203-229; `end()` 799-836), pg-pool 3.14.0 `index.js` (queue eviction 206-232, dial timeout 250-262, `_release`/`_remove` 384-397), kysely 0.29.8 `dialect/postgres/postgres-driver.js` + `query-executor/query-executor-base.js`, `@mikro-orm/core` 7.2.9 `Connection.d.ts` (abort options), `@mikro-orm/sql` 7.2.9 `AbstractSqlConnection.js` (`checkConnection`, `extractAbortOptions`)
- DECISIONS.md ADR-015 (throttling; health exempt), ADR-026 (memory protection + readiness), ADR-027 (PostgreSQL integration, degraded/503 contract), ADR-034 (native pool access precedent)
- `prompts/_053-database-health-probe-dos-hardening.md`

---

## ADR-037: Bounded Redis Commands, Black-Hole Recovery, and Coalesced Redis Health Probes

- **Status:** Accepted
- **Date:** 2026-11-17

### Context

A reliability/DoS audit of the Redis integration (the follow-up to the PostgreSQL health-probe audit, ADR-036) verified against the installed ioredis 6.0.0 sources that the caller boundary is already bounded — `commandTimeout` (5000 ms) rejects every command's promise within its deadline, `enableOfflineQueue: false` rejects commands issued in any non-writable state immediately, `autoResendUnfulfilledCommands: false` plus the absence of any application-level retry means ambiguous failures are never re-executed, reconnection uses capped exponential backoff with jitter, and graceful shutdown is complete and idempotent. Three verified gaps remain, all concentrated on **established-connection black holes** (packets silently dropped after the handshake; no FIN/RST ever arrives):

1. **`commandTimeout` is rejection-only.** On expiry it rejects the caller's promise ("Command timed out", `Command.js:203-211`) but does not remove the command from the FIFO `commandQueue`, does not touch the socket, and leaves `client.status === "ready"` (`Redis.js:368-370,449-453`; verified queue-mutation inventory: only replies, close-time pipeline aborts, and flush boundaries drain it).
2. **Unbounded in-flight accumulation.** With responses never arriving, `shiftCommand` never runs and the queue grows by one entry per command — under a flood of the unauthenticated health routes (or any traffic), memory grows at the full request rate.
3. **The dead epoch is long.** TCP keepalive is enabled by default in ioredis 6 (`keepAlive: 30000` — verified in `RedisOptions.js`, contrary to older-ioredis assumptions), but Linux defaults (probe interval ≈ 75 s × 9 probes) put silent-peer detection ≈ **11–12 minutes** after the last traffic. Meanwhile every new command pays the full 5 s: no fast-fail, HTTP pileup on the guard-exempt health routes, and per-request Redis amplification (the Redis health indicator ran one PING per request — the DB probe's coalescing had no Redis counterpart, deferred from _053 as SEC-INFO-01).

ioredis ships exactly one built-in mechanism that proactively ends such an epoch: **`socketTimeout`** (`Redis.js:516-531`) — armed when a command is written, it destroys the stream after N ms of received-data silence (armed once, cleared/re-armed per data chunk, only while commands are in flight), which triggers the normal close → bounded-retry reconnect cycle. It was not configured.

### Decision

1. **Black-hole recovery via `socketTimeout`.** A new optional environment variable `REDIS_SOCKET_TIMEOUT_MS` (default **6000**) is mapped into the client options. The value deliberately sits 1 s above `commandTimeout` (5000): commands reject first as clean per-command failures, then the silent socket is destroyed, `closeHandler` runs, the bounded `retryStrategy` (200 ms→30 s cap + jitter) reconnects, and — because the offline queue is disabled — every command during `"close"`/`"reconnecting"` fails **immediately**. Net: a black-holed epoch is bounded to ~6 s of slow commands; the `commandQueue` residue (whose promises already settled) is dropped on the next ready or rejected at a `MaxRetriesPerRequest` flush boundary; recovery is automatic without restart.
2. **No undocumented library defaults.** `enableReadyCheck: true` and `keepAlive: 30000` are set explicitly. The keepalive reality is documented: it detects dead _peers on idle connections_ only after OS-scale delays (minutes), and it cannot detect black-holed **in-flight** traffic — the socket deadline is the only fast detector for that class. The deadline hierarchy is explicit: health-probe deadline 3000 < `commandTimeout` 5000 < `socketTimeout` 6000 ≤ Compose API healthcheck timeout 5000 (the HTTP boundary; worst-case liveness latency ≈ 3 s fits).
3. **Coalesced, cached Redis health probes.** A `RedisHealthProbe` provider (mirror of the ADR-036 `DatabaseHealthProbe`) gives the Redis indicator the same treatment: single-flight over `RedisService.ping()`, a process-local TTL cache (5 s success / 3 s failure cooldown — failures never outlive it), and a 3 s probe deadline. Concurrent liveness/readiness requests share one probe; a flood can no longer produce one PING per request; worst-case liveness latency (~3 s) fits the outer 5 s Compose window. The losing PING of a deadline race is _not_ cancelled — it settles via `commandTimeout` and its queue residue is bounded by `socketTimeout` — the ADR-036 distinction between caller rejection, command abandonment, connection destruction, and recovery applies verbatim.
4. **No circuit breaker.** Rejected: with `socketTimeout` bounding the slow window to ~6 s and the disabled offline queue already fast-failing during reconnection, a breaker would duplicate ioredis' own lifecycle (status transitions, reconnect budget, fast-fail) as a hand-rolled state machine with abandonment edge cases (open-state storms, half-open probe bursts, permanently-open via abandoned promises) and no failure mode it fixes that the above does not. Revisit only if a concrete workload appears that the current bounds demonstrably fail.
5. **Idempotency and retry posture (verified, documented).** No application-level retries exist; ambiguous `commandTimeout` outcomes (the command may have executed server-side) are never re-executed. Per-command audit: `SET NX EX` (OTP issuance) is overwrite-safe; the rate-limit `ZADD` member carries a random suffix (a replay would double-count — but nothing replays it); `INCR` counters — never retried. Exactly-once execution is **not** claimed: Redis/TCP semantics cannot guarantee it, and the design never performs the retry that would make it matter.
6. **Connection budget.** Exactly one ioredis client per API instance, shared by enrollments, the throttler, and the health probe (a dedicated probe client is rejected: a PING is trivial, and sharing keeps the budget at 1×replicas). No pub/sub, no blocking commands, no BullMQ, no duplicate clients (verified). Shutdown behavior is unchanged and verified (status-based `quit()`/`disconnect()`, 2 s bounded race, idempotent, reconnect-timer cleared on `disconnect()`).

### Options Considered

- _Circuit breaker at the RedisService boundary:_ rejected (rationale in Decision 4) — duplicates the client's own lifecycle; the existing bounds already deliver fast-fail and controlled recovery.
- _Dedicated health-probe client:_ rejected — an extra connection per replica for a trivial PING; sharing the primary client keeps the budget minimal and the probe exercises the exact connection real traffic uses.
- _Rely on TCP keepalive only:_ rejected as the primary mechanism — minutes-scale detection (OS defaults), OS-tunable but not from the application, and blind to in-flight black holes.
- _`maxRetriesPerRequest: null` or re-enabling the offline queue:_ rejected — unbounded waiting / unbounded accumulation, the exact failure modes this ADR eliminates.
- _Aggressive reconnect loops instead of the capped backoff:_ rejected — retry storms under sustained outages.

### Rationale

The design uses only documented ioredis options and the module's existing shape, converts the one unbounded failure mode (queue growth over a minutes-long dead epoch) into a bounded one (~6 s of slow commands, then destroy → bounded reconnect → fast-fail → automatic recovery), and closes the health-amplification asymmetry left by ADR-036 — while preserving every existing contract (degraded-200 liveness, 503 readiness, guard exemptions, fail-closed rate limiting, no-retry semantics).

### Security Assessment

The unauthenticated health endpoints can no longer amplify into unbounded Redis work: at most one PING per TTL window per instance, bounded by the 3 s probe deadline. Raw driver reasons stay in server logs (SEC-01 posture unchanged). Known residual: failure _classes_ remain coarsely distinguishable by response latency (~RTT vs ~3 s) — inherent to timeout-based checks and capped by the failure cache; subsystem-level health status remains exposed by design with network placement as the control (both recorded in `DEFERRED.md`/`docs/judge-findings.md` as informational notes). `Cache-Control: no-store` on the health routes prevents intermediary caching of health state.

### Performance Implications

`socketTimeout` arms only while commands are in flight and re-arms per data chunk — negligible overhead on healthy connections. The probe cache removes repeated PINGs under orchestrator polling and floods. Worst-case per-command latency during a black hole is unchanged (5 s) but the _epoch_ shrinks from ~11–12 minutes to ~6 s, after which commands fail in microseconds.

### Operational Implications

`REDIS_SOCKET_TIMEOUT_MS` must stay above `REDIS_COMMAND_TIMEOUT_MS` so per-command failures surface before socket destruction; both are deployment-tunable with defaults encoding that relationship. During reconnection windows Redis-backed routes fail fast (enrollments 500s, throttler fail-closed 500s) while non-Redis traffic is unaffected — the existing degraded/503 health contract tells orchestrators what to do. Idle-connection dead peers are detected by keepalive in minutes, not seconds — an accepted residual.

### Testing and Migration Implications

No schema or migration impact. Verification: unit tests for the probe (single-flight, TTL reuse/expiry, failure cooldown, deadline paths); a real-Redis + Toxiproxy fault-injection suite reproducing the established-connection black hole (timeout toxics on both stream directions), asserting bounded command rejection, the verified `"ready"`-status persistence, socket destruction at the socket deadline, fast-fail during reconnection, and recovery after the fault clears, plus a server-side INCR ambiguity test proving no duplicate execution; the existing four redis-tier specs and the e2e health/enrollments suites pass unchanged as regression.

### References

- `apps/api/src/shared/redis/redis.probe.ts`, `redis.health.ts`, `redis-options.ts`, `redis.module.ts`, `redis.env.ts`
- Verified installed sources: ioredis 6.0.0 `built/Redis.js` (`sendCommand` 354-463, `setSocketTimeout` 516-531, quit/disconnect 241-269), `built/Command.js` (`setTimeout` 203-211), `built/redis/event_handler.js` (`closeHandler` 294-343, ready-handler resend/drop 415-430), `built/redis/RedisOptions.js` (defaults incl. `keepAlive: 30000`)
- DECISIONS.md ADR-012 (raw ioredis, no wrapper), ADR-013 (global module, single client), ADR-015/026 (health exemptions, degraded/503), ADR-016/020/025 (test containers), ADR-036 (the PostgreSQL counterpart this ADR mirrors)
- `prompts/_054-redis-reliability-black-hole-dos-protection.md`; `DEFERRED.md` SEC-INFO-01 entry (closed by this ADR)

## ADR-038: Opt-In Conditional GET with RFC 9110 If-None-Match, Hardened ETag Generation, and a 304-Aware Response Envelope

- **Status:** Accepted
- **Date:** 2026-11-17

### Context

ADR-032 restored conditional-request support after the Fastify→NodeAdapter migration as a global mechanism: `ConditionalRequestInterceptor` tags every JSON-serializable response with a weak entity tag over the application payload (`W/"<sha256>"`) and answers a matching `If-None-Match` on GET/HEAD with `304` (Wave 20 verified the interceptor ordering, the weak-validator rationale, and the adapter's native bodyless-304 ending against the installed `@nestjs/platform-node` 12.5.0 sources). The developer then commissioned a production-grade hardening pass with three mandated phases: audit and harden the existing generation, centralize Swagger documentation for `If-None-Match`/`304`, and make conditional processing opt-in through a single route decorator with RFC 9110-compliant comparison.

The pre-implementation audit (installed NestJS 12.5.0 sources read directly) verified the pipeline facts the design rests on: the route status (`@HttpCode` or method default) is applied to the response before the interceptor pipeline runs (`router-execution-context.js:78`) and the terminal `reply()` call does not re-set it, so `reply.statusCode` read inside an interceptor `map` is authoritative; the adapter ends `304` responses body-less natively (`node-adapter.js` `writeBody` → `endWithoutBody`); a route-level redirect status is applied after the interceptor pipeline, overriding any interceptor-set status. Audit findings: the response envelope still serializes a discarded 304 body; no 2xx eligibility gate exists (an error-status route with a record body could be revalidated); the `If-None-Match` parser is a naive `split(',')` (fails safe, but breaks on commas inside quoted tags and has no input bound); primitive payloads are enveloped without a tag; the tag is locale-independent while the envelope message and Problem Details titles are localized per request (the i18n middleware already sends `Vary: Accept-Language`, keeping caches per-locale correct, but two representations share one validator).

### Decision

1. **Tag generation stays global; the validator becomes representation-exact.** Weak SHA-256 entity tags over the serialized application payload remain (ADR-032 rationale: the envelope adds per-response metadata, so the tag validates payload equivalence, and `If-None-Match` compares weakly). The resolved request locale now participates in the hash for every locale-variant body — the enveloped payload tag (`I18nContext.locale`, the per-request AsyncLocalStorage locale) and the localized Problem Details bodies (Problem Details filter, root not-found fallback). The pre-i18n request-ID rejection carries **no entity tag**: its body embeds the client-supplied (validated, normalized) inbound request ID, and a validator whose input a client can influence — for a tag that can never revalidate anyway (fresh timestamp per response) — is exposure without caching value (Wave 25 SEC-04; the project security gate enforces this). Composition uses a shared helper with an injective separator; the tag format is unchanged (`W/"<64-hex>"`).
2. **Revalidation eligibility is explicit and narrow.** Revalidation applies only to successful (2xx) selected representations — an explicit status gate protects error responses. Redirects are test-pinned: the adapter's redirect status wins over any interceptor-set 304, so a redirect is never broken. From Phase 2, revalidation additionally requires the opt-in decorator and applies to GET only.
3. **Conditional GET becomes opt-in via a single route decorator (`@ConditionalGet()`).** The decorator carries runtime metadata and the OpenAPI extension `x-conditional-get` in one developer-facing annotation. Undecorated routes keep emitting entity tags but no longer revalidate — this partially supersedes ADR-032's global revalidation. No `@Res()`, no manual `If-None-Match` extraction, no envelope handling in controllers.
4. **Strict RFC 9110 `If-None-Match` parsing with safe failure.** The naive split is replaced by a grammar-aware list parser: `*`, weak (`W/"…"`) and strong (`"…"`) entity tags, optional whitespace, commas inside quoted opaque tags, multiple header values, case-sensitive opaque-tag comparison, weak comparison for GET (weak-prefix-insensitive), malformed members ignored — a malformed header can never produce a false 304 — and a bounded input size (named constant). No dependency is introduced.
5. **A matched condition produces a genuinely bodyless 304.** The envelope interceptor bypasses wrapping whenever the outgoing status is 304/204 at map time; the conditional interceptor emits nothing for serialization after deciding 304; the adapter ends the response natively (Content-Type stripped, no payload). Revalidatable responses carry an explicit `Cache-Control: private, no-cache` — shared intermediaries never store, private caches revalidate before every reuse — set where the tag is set (never overwriting an explicit per-route declaration, e.g. the health routes' `no-store`) and echoed by the 304 per RFC 9110 §15.4.5. The current `ETag` and these directives are the only cache-relevant headers the mechanism touches.
6. **Swagger documentation is centralized and per-phase accurate.** A document transform on the generated OpenAPI document adds an optional `If-None-Match` header parameter and a `304` response (description, `ETag` header schema, no content) to eligible GET operations only — never HEAD/POST/PUT/PATCH/DELETE — with case-insensitive duplicate detection (operation-level, path-level inherited, and one-level `$ref` resolution) and preservation of manually documented 304s. During Phase 1 (global runtime) it documents every GET; from Phase 2 it keys off the decorator's `x-conditional-get` extension. The transform is idempotent. `DocumentBuilder.addGlobalParameters` is rejected for this header — it stamps the parameter onto every method.
7. **HEAD is excluded from the new Conditional GET feature (developer decision).** HEAD responses keep their entity tag (RFC 9110 §9.3.2 metadata mirroring) but never revalidate; the existing global HEAD revalidation path is removed with the Phase 2 narrowing. This consciously deviates from §13.1.2's application of `If-None-Match` to HEAD and supersedes Wave 20 CR-05's HEAD-revalidation pinning.
8. **Primitive payloads are tagged.** Any payload that serializes to JSON (records, arrays, strings, numbers, booleans) carries a tag; payloads with no JSON representation (functions, symbols) remain untagged. Tag coverage now matches envelope coverage.
9. **No new dependencies, no caching layer, no platform coupling.** The double payload serialization (tag hash + envelope serialization) is an accepted constant-factor cost; all HTTP manipulation stays on the `HttpRequestLike`/`HttpResponseLike` boundary.

### Options Considered

- _Strong tags over the wire envelope:_ rejected — the fresh timestamp/request ID per response means revalidation never succeeds (the exact Fastify-era defect ADR-032 fixed).
- _Keeping revalidation global:_ rejected — the developer mandate requires opt-in with a single decorator.
- _Payload-only tags (locale-independent):_ rejected by developer decision — two representations sharing one validator is representation-inexact; the locale-composed hash costs one string concat.
- _Keeping HEAD revalidation on decorated routes:_ rejected by developer decision — RFC §13.1.2 permits it, but exclusion matches the commissioned acceptance criteria verbatim.
- _`addGlobalParameters` for `If-None-Match`:_ rejected — it appears on every HTTP method.
- _Per-controller `If-None-Match` handling with `@Res()`:_ rejected — boilerplate, platform coupling, envelope-breaking.
- _A separate conditional-request interceptor or guard pipeline:_ rejected — an unnecessary second response-processing pipeline; the existing innermost interceptor position is load-bearing (Wave 20 CR-01).

### Rationale

The design preserves every contract ADR-032 established (global tag emission, weak validators over the payload, envelope shape, error-path tagging) while fixing the audit findings and converting the revalidation scope to an explicit, documented, per-route decision. Every load-bearing framework fact is verified against installed sources, not assumed; each phase's Swagger output describes the runtime that phase ships.

### Security Assessment

The parser's bounded input and ignore-malformed posture remove a client-controlled parsing surface (no false 304s, no amplification — one pass over a bounded string). Entity tags hash payload content only — no secrets, no internal state, and no timing channel beyond the standard SHA-256 over the response. A 304 discloses nothing beyond validator equality, which is inherent to conditional HTTP. Error responses keep their advisory (never-revalidating) tags; no conditional processing is added to error paths.

### Performance Implications

One extra payload serialization for the tag hash and the locale-composed hash input (constant factor, unchanged from ADR-032). The 304 path stops serializing the discarded envelope body. The parser is a single bounded pass. No caching layer, no new connections, no timers.

### Operational Implications

Swagger remains development-only (ADR-014). Client-visible tag values change once (locale composition); no persisted state depends on tag values. Undecorated GET routes stop answering `If-None-Match` with 304 after Phase 2 — a behavior change clients observe as full 200 responses, documented in `docs/current-state.md` and `docs/api.md`.

### Testing and Migration Implications

No schema or migration impact. Unit: locale-composed tags, the parser matrix (valid/invalid lists, wildcards, weak/strong pairs, commas inside quotes, multi-value headers, oversized input), the envelope 304/204 map-time bypass, decorator metadata. E2E: scenarios A–E (initial 200 + tag; match → bodyless 304; non-match → 200; weak comparison; wildcard), decorated versus undecorated routes, HEAD exclusion, other methods, error statuses, 204, redirects, locale-dependent tags, envelope intactness; existing envelope/conditional suites are updated to the Phase 2 contract (a documented contract change, never a weakening).

### References

- `apps/api/src/shared/http/etag.ts`, `if-none-match.ts`, `conditional-get.decorator.ts`, `conditional-request.interceptor.ts`; `apps/api/src/shared/interceptors/response-envelope.interceptor.ts`; `apps/api/src/shared/swagger/swagger.setup.ts` and the conditional-GET OpenAPI transform
- Verified installed sources: `@nestjs/core` 12.5.0 `router/router-execution-context.js` (status timing), `@nestjs/platform-node` 12.5.0 `adapters/node-adapter.js` (`reply`, `writeBody`/`endWithoutBody`), `@nestjs/i18n` `i18n.service.js` (`currentLocale`)
- DECISIONS.md ADR-032 (the partially superseded global revalidation scope), ADR-021 (locale resolution), ADR-011 (envelope exclusions), ADR-014 (dev-only Swagger)
- `docs/judge-findings.md` Wave 20 (the prior conditional-request review); `prompts/_055-etag-conditional-get.md`

## ADR-039: Redis-Backed Idempotency for the Enrollment Challenge with a Deferred Rate-Limit Enforcement Layer

- **Status:** Accepted
- **Date:** 2026-11-20

### Context

`POST /enrollments/challenge` issues an OTP before any registration exists: there is no authenticated user, no account, and no session. A client whose request response is lost (network drop, timeout, process death) has no way to distinguish "the challenge was issued" from "nothing happened", so it retries — and today a retry generates a fresh OTP, consumes rate-limit and per-phone quota again, and can race a concurrent retry into double issuance. The deferred registry (DEFERRED.md entry 3, superseded by this ADR) sketched a hand-rolled Redis record; the developer commissioned the official `@nestjs/idempotency` 0.0.4 package with a custom Redis-backed store instead, plus an explicit product requirement: replays and in-flight duplicates must not consume rate-limit quota, and a `429` must never become a replayable idempotency result.

Two framework facts shape the design (verified against installed sources, not assumed). First, NestJS guards always run before interceptors, and the rate limiter is an `APP_GUARD` (ADR-015) — so `@Idempotent()` alone cannot spare a replay the throttler. Second, the idempotency interceptor runs before pipes, so the scope and fingerprint functions see the raw request body and must reuse the existing phone normalization (`toNationalMobile`, `enrollments.schema.ts`) themselves.

The endpoint is called pre-registration, so no `userId` exists to scope keys; the client IP is equally unusable — companies and households share public IPs, and IP scoping would incorrectly group unrelated operations and let one party interfere with another's retries.

### Decision

1. **Official `@nestjs/idempotency` with a custom Redis-backed store.** `IdempotencyModule.forRoot({})` registers the global interceptor once; a singleton `RedisIdempotencyStore` implements the four-method `IdempotencyStore` contract and registers itself with `IdempotencyStorage` in its constructor (the package locks the registry at module init). Each operation is one Lua script touching exactly one key (Redis Cluster compatible): `acquire` creates an in-flight hash record or atomically returns/ takes over an expired one; `complete`, `release`, and `extend` are compare-and-sets on the package-supplied `owner` fencing token executed only against a live in-flight record. Records serialize the package's JSON-safe payload; a completed record whose stored response is unreadable fails the request closed (500) — re-executing an operation the record proves happened is never allowed. No in-memory store, no `allowInMemoryStorage`, no second Redis connection: the store injects the shared client through `@InjectRedis()` (the established escape hatch for custom-Lua consumers, per the throttler storage precedent) and all commands stay bounded by the ADR-037 `commandTimeout` under the package's `storeTimeout`.
2. **Record keys are hashed and namespaced: `neo-bank:idempotency:store:record:<sha256hex>`** over the package record key (`<scope>:<client key>`). Fixed-length, cluster-safe, no client-controlled content, and no plain phone number anywhere in a Redis key. This key namespace is owned by `src/shared/idempotency/` (co-located keys file) and cannot collide with OTP, throttler, lockout, or any other feature's keys.
3. **The scope is `HMAC-SHA256(IDEMPOTENCY_SCOPE_SECRET, normalizedPhone)`** (hex), computed from the raw request body through the existing `toNationalMobile` (exported from `enrollments.schema.ts` — the single normalization implementation, semantics unchanged). Equivalent accepted spellings (`0912…`, `+98912…`, `0098…`, missing leading zero) produce the same scope. The HMAC is pseudonymization, not encryption, and the scope is a namespace, not authentication: it prevents cross-caller key collisions, it does not prove phone ownership, and all existing enrollment validation and security controls remain in force. The secret is a dedicated, required, 64-hex-character environment variable (32 decoded bytes, `openssl rand -hex 32`), independent of `ENROLLMENTS_OTP_HMAC_SECRET`, never logged, never returned, identical across instances sharing the store. Rotation: the previous secret must remain deployed until every record minted under it has expired (record TTL plus the client retry window); old records are unreachable — not corrupt — under a changed scope. No multi-secret rotation machinery is built (YAGNI until a demonstrated requirement).
4. **The fingerprint is the normalized phone.** The default whole-payload fingerprint would treat `+98912…` and `0912…` as different requests under one key (spurious 422 key-reuse); the custom fingerprint hashes the normalized logical request, and the challenge body carries no other semantically relevant data.
5. **Rate-limit enforcement for this route is deferred below the idempotency gate (ADR-015 amendment, this route only).** A `@DeferredRateLimit()` decorator marks the route; `DeferredRateLimitGuard` (the new `APP_GUARD`, subclassing `RedisThrottlerGuard`) returns early for deferred routes and otherwise behaves exactly as before; a route-level `DeferredRateLimitInterceptor` (shared throttler infrastructure, not feature-module code) enforces the quota after the idempotency acquire gate by delegating to the official `ThrottlerGuard.canActivate` of a `RedisThrottlerGuard` exported by `ThrottlerEnforcementModule` — same storage instance, same key generation, same named policies, same `Retry-After`/`X-RateLimit-*` headers, same `ThrottlerException` and Problem Details mapping. Quotas, windows, and keys are unchanged (`short` 2/120s route override + `long` global; the `long` policy remains in force for the route). No rate-limiting algorithm is duplicated. Replays and in-flight `409 IDEMPOTENCY_KEY_IN_USE` responses therefore never reach the rate limiter; a new key is throttled normally; the memory-protection guard (ADR-026) stays upstream untouched.
6. **`storeIf` is explicit: `status < 500 && status !== 429`.** Success (`202`) and deterministic business 4xx (validation, per-phone quota/lockout 400s) are stored and replayed; the HTTP throttler's `429` is never stored — the key is released so a retry after the rate-limit window re-executes; 5xx is never stored (side-effect-ambiguous outcomes rerun). The package's own in-flight `409` is thrown before acquire and never reaches `storeIf`; business `409`s are unaffected.
7. **The endpoint returns `202 Accepted` with an empty body** (`@HttpCode(HttpStatus.ACCEPTED)`, handler returns `void`; the envelope's undefined-data pass-through yields a genuinely bodyless response both on first execution and on replay). The nesting that makes this work is verified against the framework, not assumed: root-module `APP_INTERCEPTOR`s register before imported modules' ones, so the global order is [envelope, conditional-request, idempotency] — the idempotency interceptor is innermost, and the value it captures under the lock is the raw pre-envelope handler result; a replay passes outward through the envelope, whose undefined-data pass-through keeps it bodyless. The package's startup warning that these interceptors "run inside" the idempotency gate is therefore expected and benign under this order — reordering to silence it would store envelope-wrapped bodies and replay stale timestamps/request IDs (the hazard rejected below). No phone number, no OTP, no placeholder payload. Swagger documents `202` with no body, the required `Idempotency-Key` header, and the 400/409/422/429/500 responses; the client contract (new key per logical operation, identical key for retries of that operation) is documented on the operation.
8. **Package rejections are mapped into the application's bilingual Problem Details contract.** New `ErrorCode` members (`IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_INVALID`, `IDEMPOTENCY_KEY_IN_USE`, `IDEMPOTENCY_KEY_REUSED`) carry the package's code strings verbatim so clients observe exactly `409 IDEMPOTENCY_KEY_IN_USE`; `ProblemDetailsFilter` maps them and both i18n catalogs localize title and detail. Error codes remain machine-readable and untranslated (ADR-021).
9. **Fail-closed reliability, no silent fallback.** Redis unavailability during a store operation fails the request (bounded by the ADR-037 timeouts) with a generic 500 — never an in-memory substitute, never a masked outage. `lock-lost` visibility comes from the package's own warning logs and events (no additional monitoring stack is introduced in Phase 1). The deployment Redis must run `maxmemory-policy noeviction` (record eviction before TTL would break replay guarantees); because the recordspace persists for the record TTL and is attacker-mintable at a quota-capped rate, the Compose stacks also enforce an explicit `--maxmemory` bound (`1gb` production, `256mb` development — sized to the deployment; security gate SEC-01) so growth has a fixed, alertable ceiling, and exhaustion fails closed by design rather than consuming host RAM.
10. **CORS exposes replay metadata**: `exposedHeaders: ['Idempotent-Replayed', 'Retry-After']` when CORS is enabled. `allowedHeaders` stays unset — the CORS layer echoes preflight-requested headers, which already admits `Idempotency-Key` without restricting future headers (pinned by an e2e preflight test).
11. **TTLs are named constants, not environment variables**: completed-record `ttl` 24h, in-flight `lockTtl` 60s (renewed every `lockTtl/3`, `maxLockHold` 1h), `retryAfter` 1s — the package defaults, chosen to exceed any plausible client retry window and recorded here as an assumption; the idempotency TTL is deliberately decoupled from the OTP's 120 s. They become environment configuration only when a concrete tuning requirement appears.

### Options Considered

- _Hand-rolled Redis idempotency (the DEFERRED.md sketch):_ rejected — the package owns the concurrency protocol, header semantics, fingerprinting, and a runnable store-contract suite; reimplementing it is cost without benefit.
- _Throttler guard consults the idempotency store before consuming quota:_ rejected — it keeps enforcement upstream of the idempotency gate for new operations (violating the required order), couples the throttler to idempotency internals, and adds a Redis round trip to every request.
- _IP-based scope:_ rejected — shared public IPs incorrectly group unrelated callers.
- _Raw phone number as scope or key:_ rejected — unnecessary personal-data exposure; the HMAC scope and hashed key pseudonymize it.
- _Environment-variable TTLs:_ deferred — no concrete tuning requirement exists (YAGNI); named constants with ADR rationale now.
- _In-memory store or `allowInMemoryStorage`:_ rejected outright — multi-instance correctness and restart survival are required.
- _Storing the envelope-wrapped body:_ rejected — replays must not serve stale timestamps/request IDs; the verified interceptor ordering (idempotency innermost of the globals — the envelope and conditional-request interceptors run outside it) keeps the stored body the raw handler result by construction.

### Rationale

The package provides the retry protocol; the store provides durability; the defer mechanism provides the quota semantics the product requires without duplicating any rate-limiting logic or changing any quota. Every framework fact the design rests on (guard/interceptor order, interceptor registration order for imported modules, capture/replay of bodyless responses, `storeIf` reachability of the throttler's 429) was verified against the installed package and framework sources. The HMAC scope reuses the one normalization implementation and isolates the new secret from existing secrets, keeping the blast radius of any single-secret compromise bounded.

### Security Assessment

The raw phone number appears in no Redis key, scope value, log, or event payload (scope values are HMAC digests; record keys are SHA-256 digests; client keys are bounded 1–255 printable ASCII by the package's own validation). The scope secret is validated at startup (fail-fast), generated per environment with a CSPRNG, never logged, and independent from other application secrets. A reused key with a different request is rejected (422) rather than replayed; a completed record that cannot be read fails closed; a request that is rejected before the new-operation path (missing/invalid key, in-flight, reuse) consumes no quota. Idempotency keys are not identity: authorization-free endpoints keep their existing validation, and the OTP issuance path retains its per-phone quota and lockout controls (business-level rate limiting is deliberately not replaced by idempotency).

### Performance Implications

One Redis round trip per idempotency operation on the happy path (acquire + complete/release), bounded by the existing command timeout; the deferred rate-limit layer adds no extra Redis round trip (the same single increment script as before, one fewer guard-level evaluation for the deferred route). Lock renewal timers are unref'd and bounded. The 429-then-retry path re-executes rather than replaying — the intended cost of not caching rejections.

### Operational Implications

Deployment prerequisites: `noeviction` plus the enforced `--maxmemory` bound on the shared Redis (Decision 9), production running with `NODE_ENV=production` so the package's in-memory-store guard is active, and the scope secret present and identical across all API instances sharing the store. Secret rotation follows the overlap rule in Decision 3. `lock-lost` warnings (package logging) indicate an outcome may not have been recorded and a retry may re-execute — the operator signal for store availability problems. The `Retry-After` on in-flight 409s and the `Idempotent-Replayed` marker are the client-visible protocol.

### Testing and Migration Implications

No schema or migration impact. Redis tier: the package's `idempotencyStoreContract` with concurrency enabled against a real Redis container, plus takeover/serialization/malformed-record cases and Toxiproxy black-hole failure behavior. E2E: first request, completed replay (no handler, no quota — throttler keys asserted unchanged), in-flight duplicate (409 + `Retry-After`, no quota), replay under exhausted quota, 429 not stored and retried successfully after cooldown, key independence, key-reuse 422, phone-normalization equivalence, distinct phone scopes, missing/invalid keys, bodyless-202 raw-byte assertions, and CORS preflight exposure. Existing enrollments/envelope/swagger suites update to the new endpoint contract (a documented contract change, never a weakening).

### References

- `apps/api/src/shared/idempotency/` (module, store, keys); `apps/api/src/shared/throttler/` (defer decorator, guard, enforcement interceptor, enforcement module); `apps/api/src/modules/enrollments/enrollments.idempotency.ts` (scope/fingerprint/storeIf options)
- Installed package sources verified: `@nestjs/idempotency` 0.4 `idempotency.interceptor.js`, `http.context.js`, `result.util.js`, `idempotency.storage.js`, `idempotency-store.interface.d.ts`, `@nestjs/idempotency/testing` contract suite; official docs https://docs.nestjs.com/reliability/idempotency
- DECISIONS.md ADR-015 (global Redis-backed throttling — amended for this route), ADR-018/019 (OTP HMAC and challenge identity — the scope secret is deliberately separate), ADR-026 (guard order preserved), ADR-037 (bounded Redis commands), ADR-021 (bilingual contract)
- `DEFERRED.md` entry 3 (superseded by this ADR; Phase 2 — the SMS provider boundary — remains deferred); `prompts/_057-redis-idempotency-challenge.md`

## ADR-040: PostgreSQL 18 Upgrade for Native UUIDv7 Generation

- **Status:** Accepted
- **Date:** 2026-11-22

### Context

The Enrollment master prompt requires every Enrollment to carry a `publicId`: a PostgreSQL `uuid` generated by a native database default `uuidv7()`, unique, required, never client-supplied, and the only client-visible Enrollment identifier (the inherited BIGINT `id` stays internal). The business requires UUIDv7 specifically: its embedded Unix-millisecond timestamp makes values time-ordered, improving B-tree insertion locality and index health compared with random UUIDv4. PostgreSQL 17 — the previously pinned version (`postgres:17.6-alpine` in `docker/compose.app.dev.yml`, `docker/compose.app.prod.yml`, and `apps/api/test/testcontainers.ts`) — cannot generate UUIDv7 natively; its only built-in UUID generator is `gen_random_uuid()` (v4). The developer approved upgrading PostgreSQL so UUIDv7 is generated by the database itself; application-side generation is explicitly not the default solution.

Supported-version research (verified against official sources, 2026-11-22): PostgreSQL 18.7 is the latest point release (2026-11-12), a cumulative update fixing 52 security vulnerabilities and 140+ bugs; PostgreSQL 18 (released 2025-09-25, supported until late 2031) ships native `uuidv7()`, `uuid_extract_version()`, and a v7-aware `uuid_extract_timestamp()`. The official `postgres` Docker image publishes 18.x alpine tags. The persistence stack is MikroORM 7.2.9 (`@mikro-orm/postgresql`) over node-postgres — wire-protocol compatible with PostgreSQL 18, no driver or ORM change required. The dev stack holds a real `postgres_dev_data` volume with applied migrations; the prod stack's `postgres_prod_data` volume uses the same layout; Testcontainers instances are ephemeral.

### Decision

1. **Target PostgreSQL 18.7, pinned as `postgres:18.7-alpine`** in dev Compose, prod Compose, and Testcontainers. The alpine variant is retained for image-size parity with the previous pin. PostgreSQL 18+ official images store database data in major-version-specific subdirectories under `/var/lib/postgresql` (docker-library/postgres#1259) and refuse to start with a mount at the legacy `/var/lib/postgresql/data`; the Compose volume mount points therefore move to `/var/lib/postgresql` (amendment discovered during Phase 1 implementation, no alternative path exists), which additionally enables `pg_upgrade --link` without mount-boundary issues in future major upgrades. Testcontainers is unaffected (it passes `PGDATA`-style environment configuration to a fresh container without volume mounts).
2. **`publicId` defaults come from the database.** The Phase 2 migration declares the column default `uuidv7()`; the application never generates Enrollment public identifiers, and no ORM mapping bypasses or shadows the database default. MikroORM must read the database-generated value back after insertion.
3. **Upgrade mechanism: controlled `pg_dumpall` backup → fresh PG 18 cluster → restore — not `pg_upgrade`.** The dataset is small (pre-launch, one feature table), dump/restore is driver- and volume-layout-agnostic, produces a portable backup file as a side effect, and avoids `pg_upgrade`'s old/new-data-directory juggling inside Docker named volumes. Restore tolerates the duplicate `CREATE ROLE`/`CREATE DATABASE` output for objects the fresh cluster's `POSTGRES_*` initialization already created; the auto-initialized application database is dropped before the restore replays it.
4. **Persistent-volume safety (all environments):** never `docker compose down -v`; never delete a volume before a verified backup exists. The old PG 17 volume is renamed (kept, not deleted) and a fresh volume takes its Compose name, so the stack returns on a clean 18 data directory with the old data recoverable by renaming back. The dump file is retained on the host (outside the repository, restrictive permissions) until verification passes and the developer approves disposal. A major-version upgrade is never performed by pointing the new image at the old data directory.
5. **Testcontainers needs only the pin change:** integration/E2E containers are ephemeral (no volumes), so each run boots a fresh PG 18.7 instance and the change carries no data-migration surface.
6. **Backup and recovery posture:** backups are `pg_dumpall` archives produced by the matching client tools; after the switchover the 18.7 client tools produce them. Point-in-time replication is out of scope for this stage; the archive-plus-archive-volume pair is the rollback path for the upgrade window.
7. **Documentation is updated in the same phase:** every PostgreSQL version reference moves from 17.6 to 18.7 (`docs/docker.md`, `docs/current-state.md`, `apps/api/AGENTS.md`, `apps/api/ONBOARDING.md`, `PROJECT_CONTEXT.md`, the Testcontainers docstring). Point-in-time review records (`docs/judge-findings.md`) keep their historical pins — they describe the state at review time and are corrected through dated annotations, not rewrites.

### Options Considered

- **Application-side UUIDv7 generation (e.g. the `uuid` npm package):** rejected — the master prompt mandates database-native generation as the default; a column default is the single source of truth that survives every write path (ORM, raw SQL, future background workers), while application generation silently diverges the moment any non-ORM writer appears.
- **PostgreSQL 17 with a third-party UUIDv7 extension (`pg_uuidv7` etc.):** rejected — requires a custom image build, extension lifecycle maintenance, and supply-chain surface that the native server function eliminates.
- **`pg_upgrade --link` in-place upgrade:** rejected for now — faster but operationally riskier inside Docker volumes (old/new data-directory pairing, hard-link counts across the overlay boundary); unnecessary at pre-launch scale. Revisit only if a future dataset makes the dump/restore window unacceptable.
- **Stay on PostgreSQL 17 and use UUIDv4:** rejected — the business requires UUIDv7's time-ordered identifiers, and 17.6 lacks the 52 CVE fixes included in the 18.7 cumulative release.

### Rationale

The upgrade buys exactly one capability the business needs (native `uuidv7()`), keeps the operational delta minimal (three pin changes plus one documented one-time data move per environment), and lands on a fully supported, security-current release. Dump/restore is the boring, reversible choice at a scale where its downtime cost is measured in seconds.

### Security Assessment

Moving to 18.7 absorbs the 2026-11-12 cumulative security release (52 CVE fixes); staying on 17.6 leaves known vulnerabilities unpatched in the dev and prod images. The dump file contains PII (phone numbers): it is written to the host with restrictive permissions, never committed, never logged, and deleted only after verified restore and developer approval. No new ports, roles, or trust changes; the authentication posture (`scram-sha-256`, loopback-only host bindings per SEC-03) is unchanged.

### Performance Implications

Neutral-to-positive for the application path: UUIDv7's time ordering improves index locality for the `public_id` unique index introduced in Phase 2, and PostgreSQL 18's asynchronous I/O improvements apply transparently. No query-plan or driver-behavior changes are expected from the application's perspective.

### Operational Implications

One-time procedure per environment: stop the stack (volumes preserved) → dump via a one-off `postgres:17.6-alpine` container → verify the dump → rename the old volume to a `*_pg17_archive` rollback volume and create a fresh volume under the original name → boot the 18.7 image (fresh cluster initialization) → restore → verify → dispose of the archive only after verification and developer approval. Estimated minutes per environment. The prod stack (currently not deployed) follows the same procedure; the prod volume swap must not run against a live production database without the developer's explicit go-ahead.

### Testing and Migration Implications

No migration changes; existing migrations remain immutable (ADR-033). Verification plan: (1) `SELECT version();` reports 18.7; (2) `SELECT uuid_extract_version(uuidv7());` returns `7` (master prompt §6.4); (3) table list and row counts match the pre-upgrade snapshot, including migration bookkeeping; (4) API health checks behave correctly (degraded without the database, healthy with it); (5) the db/redis/e2e Vitest tiers pass against the new Testcontainers pin; (6) the MikroORM migration history remains fully applied.

### References

- Master prompt §6 (PostgreSQL Upgrade and UUIDv7) and Phase 1; prompt record `_058` (Phase 0)
- [PostgreSQL 18.7, 17.12, 16.16, 15.20, 14.25, and 19 RC 2 Released](https://www.postgresql.org/about/news/postgresql-187-1712-1616-1520-1425-and-19-rc-2-released-3442); [PostgreSQL 18 release notes](https://www.postgresql.org/docs/current/release-18.html); [UUID functions](https://www.postgresql.org/docs/current/functions-uuid.html)
- Pins: `docker/compose.app.dev.yml`, `docker/compose.app.prod.yml`, `apps/api/test/testcontainers.ts`; `prompts/_059-...md` (Phase 1 record)

## ADR-041: Enrollment Core Data Model — Canonical Phone Storage, the One-Active-Per-Phone Invariant, and a Database-Native UUIDv7 Public Identifier

- **Status:** Accepted
- **Date:** 2026-11-22

### Context

Phase 2 of the Enrollment master prompt adds the Enrollment lifecycle fields (`publicId`, `expiresAt`, `status`, `currentStep`) and the phone-number invariant to the existing `enrollments` table (currently `BaseEntity` columns + `phone_number varchar(255)` with no write path). Two facts force explicit decisions before the schema lands. First, the stored phone representation was inconsistent: the entity documentation claimed E.164 while the HTTP layer (`toNationalMobile`, `enrollments.schema.ts`) normalizes Iranian mobile numbers to `09XXXXXXXXX` — and that normalized form is already the keying basis for the OTP storage, rate limiting, and the ADR-039 idempotency scope. Second, the master prompt supersedes the 2026-11-16 developer rejection of phone-number uniqueness with the one-non-expired-Enrollment-per-phone invariant (recorded in root `AGENTS.md`, Phase 0), which PostgreSQL must enforce for concurrent requests. PostgreSQL 18.7 (ADR-040) provides native `uuidv7()`. Legacy data: the table holds 0 rows (verified before and after the Phase 1 upgrade), so no duplicate classification exists.

### Decision

1. **Canonical phone storage is the national format `09XXXXXXXXX`** — `varchar(11)` with `CHECK (phone_number ~ '^09[0-9]{9}$')`. Every accepted request spelling is normalized to this one persisted representation by the single seam (`toNationalMobile`); E.164 is a presentation/formatting concern at any future SMS-provider boundary, never storage. The entity's stale E.164 documentation is corrected.
2. **The one-active invariant is enforced by a partial unique index**: `CREATE UNIQUE INDEX ... ON enrollments (phone_number) WHERE status <> 'EXPIRED'`. The predicate references only persisted lifecycle status — never `now()` or `expires_at`; `EXPIRED` records release the phone number by transitioning status, and the transition is persisted before any replacement insert.
3. **`public_id` is `uuid NOT NULL DEFAULT uuidv7()`, UNIQUE**, with `CHECK (uuid_extract_version(public_id) = 7)` defending the version-7 invariant against any writer that bypasses the ORM. The application never generates Enrollment public identifiers, and MikroORM must read the database-generated value back after insertion (verified by integration test).
4. **Lifecycle columns are `text` + CHECK constraints** (amended 2026-11-22 per developer direction from the originally proposed plain `varchar` — the two are physically identical in PostgreSQL, and `text` is the idiomatic spelling when a length limit is deliberately not part of the contract): `status text CHECK (status in (...6 values...)) DEFAULT 'INITIAL'`; `current_step text CHECK (current_step in (...9 values in master-prompt §7.4 order...)) DEFAULT 'NATIONAL_CODE'`. `phone_number` keeps its exact `varchar(11)` bound — for a fixed-format identifier the length is the contract, independent of the format CHECK. Native PostgreSQL enum types are deliberately avoided — value-set changes stay ordinary forward migrations. The check expressions are composed from the exported `ENROLLMENT_STATUSES` / `ENROLLMENT_STEPS` constants (single source of truth; no duplicated value lists).
5. **`expires_at` is `timestamptz(3) NOT NULL` with no database default**: the application sets it as `createdAt + 24 hours` from the same clock reading that produces `createdAt` (the subclass field initializer reads the already-initialized inherited `createdAt`), satisfying the master prompt's one-clock-reading rule (§7.2). A database `now() + interval` default would pair a second clock with the app-clock creation instant. Existing rows backfill as `expires_at = created_at + interval '24 hours'`.
6. **Field-constraint matrix (approved 2026-11-22):** inherited `BaseEntity` columns unchanged; `public_id` (uuid, not null, default `uuidv7()`, unique, v7 CHECK), `phone_number` (varchar(11), not null, format CHECK, partial unique), `status` (text, not null, default `INITIAL`, CHECK), `current_step` (text, not null, default `NATIONAL_CODE`, CHECK), `expires_at` (timestamptz(3), not null, app-set). Step-data fields (`nationalCode`, names, `birthDate`, `referralCode`, `username`, `passwordHash`, `occupation`, `videoKey`) are Phase 3 scope and are not added here.
7. **Migration discipline (ADR-033):** one new forward migration adds the columns and constraints (adding `expires_at` nullable, backfilling from `created_at`, then `SET NOT NULL` — the standard non-blocking pattern); `down()` is the exact reverse including restoring `phone_number varchar(255)`. The migration passes the `migration-reviewer` subagent before completion; the existing `Migration20261116181139` is untouched.

### Options Considered

- **E.164 storage (`+989XXXXXXXXX`):** rejected — every existing consumer (OTP Redis keys, rate-limit keys, idempotency scope/fingerprint, request validation) normalizes to `09XXXXXXXXX`; E.164 storage would force a conversion at every boundary or a re-keying of live storage, with no consumer that wants it today.
- **Storing both representations:** rejected — two sources of truth for the same identity; guarantees eventual divergence.
- **Native PostgreSQL enum types for status/step:** rejected — `ALTER TYPE` friction for value-set changes and cross-migration coupling; `varchar` + CHECK keeps the contract a table-level, forward-migration-friendly fact.
- **Database default for `expires_at` (`now() + interval '24 hours'`):** rejected — introduces a second clock reading relative to the application-set `createdAt`, exactly the inconsistency the master prompt forbids.
- **No uuidv7 CHECK on `public_id`:** rejected — the CHECK is the only column-wide defense against a non-ORM writer persisting a v4; cost is negligible.

### Rationale

The decisions keep exactly one persisted representation per identity concept, put every cross-request invariant in the database rather than application lookups, and leave every future change an ordinary forward migration. The clock-reading rule removes a class of silent lifecycle inconsistency (an Enrollment expiring at a different instant than "creation + 24 h").

### Security Assessment

The phone CHECK bounds the persisted domain to valid national mobile numbers, so the partial unique index operates on a canonical value (equivalent spellings can never bypass uniqueness). `public_id` remains an identifier, not an authorization mechanism — the master prompt's BOLA deferral (§13.5/§13.6) is unchanged. The plaintext-PII posture is unchanged: retention/backup/encryption decisions stay open in `DEFERRED.md` (_051 entry) and must be resolved before the first write path exposes data.

### Performance Implications

UUIDv7's time ordering improves insertion locality for the `public_id` unique index and any future foreign keys referencing it. The partial unique index excludes `EXPIRED` rows, keeping it small as historical records accumulate. The `uuid_extract_version` CHECK evaluates a cheap immutable function on insert/update of the column only.

### Operational Implications

No runtime configuration. The migration is online-safe at the current scale (0 rows); the `expires_at` backfill-then-`SET NOT NULL` pattern avoids a full-table rewrite failure on any future replay against non-empty data. Rollback via `down()` restores the exact previous schema shape.

### Testing and Migration Implications

PostgreSQL integration tests (Testcontainers, ADR-016) must prove: two active enrollments cannot share a phone; an `EXPIRED` enrollment releases the phone and multiple historical `EXPIRED` records may share it; `PENDING_REVIEW`, `REJECTED`, and `APPROVED` each block a new enrollment; `public_id` is version 7 and read back after insert; defaults apply (`INITIAL` / `NATIONAL_CODE`); CHECK violations reject bad phone formats and unknown status/step values; `expiresAt` equals `createdAt` + 24 h. Entity metadata tests cover the mapping (types, defaults, index, checks). No existing migration is modified.

### References

- Master prompt §3.1/3.2/3.4/§7.1–7.4/§8.1/§8.5, Phase 2; Phase 0 supersession (root `AGENTS.md` → "Neo Bank Business Domain")
- ADR-040 (PostgreSQL 18.7 native `uuidv7()`), ADR-033 (migration immutability), ADR-039 (idempotency scope built on the same normalization seam)
- `DEFERRED.md` _051 entry (PII protection decisions — still open, unchanged by this ADR); `prompts/_060-...md` (Phase 2 record)

## ADR-042: Enrollment Step Data Model — Canonical Identity Columns, Uniqueness with Expired Release, and Type Contracts

- **Status:** Accepted
- **Date:** 2026-11-22

### Context

Phase 3 of the Enrollment master prompt adds the onboarding step-data fields to `enrollments`: `nationalCode`, `firstName`, `lastName`, `birthDate`, `referralCode`, `username`, `passwordHash`, `occupation`, `videoKey`. All remain nullable while the enrollment is incomplete (fields land as collected; the lifecycle never backfills). The master prompt requires explicit developer decisions before the uniqueness indexes exist: national-code validation semantics (§8.2), username case-sensitivity and canonicalization (§8.3), confirmation of the proposed field lengths (§7.5), and whether occupation is free text or a controlled enumeration (§14.7). An expired enrollment must release its `national_code` and `username` exactly as it releases its phone number. Legacy data: the table still holds 0 rows. The type-contract precedent comes from ADR-041 (fixed-format identifiers get exact `varchar(n)`; prose got `text` after the developer directed `text` over plain `varchar`).

### Decision

1. **National code (`کد ملی`) is `varchar(10)` + `CHECK (national_code ~ '^[0-9]{10}$')`** (developer-approved: format-only DB CHECK). The Iranian weighted-mod-11 checksum algorithm validates at the application layer (Zod, Phase 6 step submission) — a DB-side checksum CHECK would be an opaque SQL expression out of scale for a pre-launch table. Uniqueness: partial unique index `WHERE national_code IS NOT NULL AND status <> 'EXPIRED'` — a national code cannot be assigned to another non-expired enrollment; `EXPIRED` releases it; `PENDING_REVIEW`, `REJECTED`, and `APPROVED` still occupy it.
2. **Usernames are stored lowercase-normalized** (developer-approved): `text` + `CHECK (username ~ '^[a-z0-9._-]{3,30}$')` — one canonical form, mirroring the phone decision. The application normalizes to lowercase before persisting (Phase 6); no `citext`, no `lower()` expression index — the uniqueness is a plain partial unique index `WHERE username IS NOT NULL AND status <> 'EXPIRED'`. Mixed-case or out-of-charset input is rejected by the CHECK rather than silently folded.
3. **Type contracts** (developer-approved): fixed-format identifiers get exact `varchar(n)` (`national_code` varchar(10)); free-text/prose fields get `text` + `CHECK (char_length(...) <= n)` — `first_name` 50, `last_name` 50, `referral_code` 20, `occupation` 100, `video_key` 500; `birth_date` is PostgreSQL `date` (native validity, application representation `YYYY-MM-DD`); `password_hash` is `text` with no length CHECK (application-generated only — it never receives unvalidated client input, so no speculative cap). All nine columns nullable; no database defaults; no backfill needed.
4. **Constraint names extend the single source** in `enrollments.enums.ts` (`ENROLLMENT_SCHEMA_CONSTRAINT_NAMES` gains the national-code format, username format, five length checks, and the two active-unique index names); the entity decorators and both verification specs reference the constants, and the applied migration carries identical literals (immutability respected).
5. **Migration discipline (ADR-033):** one new forward migration adds the columns, CHECKs, and the two partial unique indexes; `down()` is the exact reverse (drop indexes/constraints, drop columns). Every nullable column makes the migration online-safe regardless of row count; the migration passes the migration-review gate before execution.

### Options Considered

- **DB-side national-code checksum CHECK:** rejected — an opaque expression in the migration for a check the application must own anyway (user-facing error messaging belongs to Zod); the format CHECK still bounds the domain.
- **Case-sensitive usernames with a `lower(username)` expression index:** rejected — preserves two spellings of one username alive in the table; the lowercase-normalized store gives one canonical form and a plain index.
- **`citext` extension:** rejected — adds an extension dependency the stack deliberately avoids (native PostgreSQL only, ADR-040/041).
- **`varchar(n)` for every bounded field:** rejected — arbitrary type-level limits on prose; `text` + length CHECK is the idiom chosen in Phase 2 for prose (and carried further here per developer direction).
- **Unbounded `text` for all prose (no length CHECKs):** rejected — the master prompt's constraint discipline requires an intentional contract per field; the approved lengths become CHECKs.
- **Controlled occupation enumeration:** rejected (developer decision) — no business source for the value set exists yet; free text up to 100 chars; revisit when the review workflow defines categories.

### Rationale

Every identity concept gets one canonical persisted form and a database-enforced uniqueness bound that expires on exactly the same predicate as the phone number; every prose field gets an explicit length contract without speculative structure. The decisions keep Phase 6 (step submission APIs) free of any new storage-layer surprises: the CHECKs mirror what Zod will enforce.

### Security Assessment

The national-code and username CHECKs bound the stored domain, so the partial unique indexes operate on canonical values only. `password_hash` stays nullable, unbounded, and application-generated — plaintext passwords are never stored (the hashing implementation belongs to the Phase 6 PASSWORD step). The plaintext-PII posture is unchanged: `national_code` is sensitive PII and its retention/backup/encryption decisions remain open in `DEFERRED.md` (_051 entry), to be resolved with the first write path. No new trust boundary is introduced; no endpoint changes.

### Performance Implications

Two additional partial unique indexes (small — they exclude `EXPIRED` rows and NULL-NULL columns); `date` and `text` columns add negligible storage. The `char_length` CHECKs evaluate only on writes to the column.

### Operational Implications

No runtime configuration. All columns nullable → the migration is safe at any row count; the exact-reverse `down()` restores the Phase-2 shape. The uniqueness release semantics (`EXPIRED` frees `national_code`/`username`) are the same lifecycle behavior the phone number already follows.

### Testing and Migration Implications

PostgreSQL integration tests must prove: two active enrollments cannot share a `national_code` or `username`; an expired enrollment releases both (a replacement may claim them; multiple historical EXPIRED rows may share); `PENDING_REVIEW`/`REJECTED`/`APPROVED` still occupy; CHECK violations reject non-10-digit national codes, out-of-charset or out-of-range usernames; `char_length` CHECKs reject over-length prose; `birth_date` round-trips as `YYYY-MM-DD`; nullable defaults hold for a minimal create; and the full-column metadata contract. A Migrator-based parity smoke test (DEFERRED _060 entry 1) is implemented in this phase: migrations replayed from zero on a fresh Testcontainers PostgreSQL must produce the same schema shape the metadata tier asserts.

### References

- Master prompt §7.5 (step data), §8.2/8.3 (uniqueness), §8.5 (legacy), §12 Phase 3, §14.5–7 (approval gates); prompt record `_061`
- ADR-041 (type-contract precedent, constraint-name single source), ADR-040 (PG 18.7), ADR-033 (migration immutability)
- `DEFERRED.md` _051 (national code is PII — protection decisions still open); `DEFERRED.md` _060 entries 1–2 (implemented in this phase)

#### Amendment 2026-11-30: username charset tightened (Phase 4 of the Enrollment Validation Refactor)

Statement 2's `CHECK (username ~ '^[a-z0-9._-]{3,30}$')` is superseded by `CHECK (username ~ '^[a-z0-9_]{3,30}$' AND username !~ '__')`: dots and hyphens are no longer allowed, and doubled underscores are rejected. The application contract adds a reserved-name list matched after removing all underscores (exact equality only). The lowercase-normalized storage and the partial unique index semantics are unchanged. The replacement lands as a new forward migration in Phase 4 (ADR-033); the old CHECK stays in place until then.

---

## ADR-043: Adopt Argon2id for Password Hashing

- **Status:** Accepted
- **Date:** 2026-11-25

### Context

The Neo Bank API's Enrollment module (Phase 6) collects a user-provided password during the multi-step onboarding form. The password must be hashed before persistence — plaintext passwords are never stored. The original implementation used bcrypt with a cost factor of 12 (OWASP minimum at the time of implementation). The project is in active development with no production users, no existing password hashes, and no backward-compatibility requirements.

Bcrypt remains a widely deployed and well-understood adaptive hashing algorithm. However, Argon2id — the winner of the 2015 Password Hashing Competition and standardized in RFC 9106 — offers a memory-hard design that provides stronger resistance against large-scale parallel password-guessing attacks using specialized hardware (GPUs, ASICs, FPGAs). For a new banking application establishing its security baseline, Argon2id is the recommended choice per the OWASP Password Storage Cheat Sheet.

### Problem Statement

Establish the password hashing algorithm for the Enrollment module's PASSWORD step (and any future authentication flows) using a modern, memory-hard adaptive hashing algorithm with no legacy migration burden.

### Decision

Use **Argon2id** via the official `argon2` npm package (node-argon2) with the following OWASP-recommended minimum parameters:

| Parameter   |              Value | Rationale                                                                      |
| ----------- | -----------------: | ------------------------------------------------------------------------------ |
| Algorithm   |           Argon2id | Hybrid of Argon2i and Argon2d; resists both side-channel and trade-off attacks |
| Memory cost | 19456 KiB (19 MiB) | OWASP minimum; forces significant memory allocation per guess                  |
| Time cost   |                  2 | OWASP minimum; 2 passes over memory                                            |
| Parallelism |                  1 | OWASP minimum; single-threaded to maximize memory cost per operation           |

All parameters are set explicitly in `enrollments.enums.ts` as named constants (`ARGON2_MEMORY_COST`, `ARGON2_TIME_COST`, `ARGON2_PARALLELISM`) — never relying on library defaults. The complete PHC-formatted hash string is stored in the `password_hash` column (`text`, CHECK `char_length <= 255`).

### Alternatives Considered

| Alternative                        | Assessment                                                                                                                                                                                                  |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **bcrypt (cost 12)**               | Battle-tested, widely deployed. Rejected for new code: lacks memory-hardness; GPU/ASIC cracking is significantly more efficient than against Argon2id at equivalent CPU time.                               |
| **scrypt**                         | Memory-hard predecessor. Rejected: Argon2id improves on scrypt's design (better memory-hardness tuning, native parallelism support, side-channel resistance).                                               |
| **PBKDF2**                         | Not memory-hard; vulnerable to GPU/ASIC acceleration. Rejected.                                                                                                                                             |
| **Native Node.js `crypto.argon2`** | See ADR-044 for detailed comparison. Rejected: low-level KDF API requiring hand-rolled PHC serialization, salt generation, verification, and rehash detection — introducing security-sensitive custom code. |
| **Argon2i**                        | Side-channel resistant but vulnerable to trade-off attacks. Rejected: Argon2id is the hybrid that resists both.                                                                                             |

### Security Considerations

**Why adaptive password hashing (not encryption or general-purpose hashing):**

- Encryption is reversible — if the key is compromised, all passwords are exposed.
- General-purpose hashes (SHA-256, BLAKE3) are fast by design — an attacker can compute billions of guesses per second.
- Adaptive hashing (bcrypt, scrypt, Argon2) is intentionally slow and (for Argon2/scrypt) memory-hard, raising the cost of each guess.

**Why Argon2id for new password hashes:**

- **Memory-hard design**: The attacker must allocate ~19 MiB per concurrent guess, severely limiting parallelism on GPUs/ASICs where memory is expensive.
- **Resistance to large-scale parallel guessing**: At the OWASP minimum (19 MiB, 2 passes, 1 lane), a single hash takes ~50–100 ms on a modern CPU core. An attacker with 1000 GPU cores would need ~19 GiB of VRAM to attack at full parallelism — cost-prohibitive for large dictionaries.
- **Parameter roles**: Memory cost (KiB) dominates ASIC/GPU resistance; time cost (passes) adds sequential latency; parallelism (lanes) can increase throughput for legitimate multi-core servers but reduces per-lane memory, so we set it to 1 to maximize the memory cost per operation.

**Why the chosen parameters satisfy OWASP minimum:**

- OWASP Password Storage Cheat Sheet (2024) recommends: Argon2id, `m=19456`, `t=2`, `p=1` — exactly our configuration.
- This is a **minimum**; the application can increase parameters via a forward migration (using `argon2.needsRehash`) as hardware improves, without a breaking change.

**Resource consumption & DoS considerations:**

- Each hash allocates ~19 MiB. A **global concurrency semaphore** (`MAX_CONCURRENT_HASHES = 10`) in `EnrollmentsService` bounds peak memory to ~190 MiB regardless of IP diversity or rate-limit bypass (SEC-01 mitigation, 2026-11-25 security review).
- The rate limit (20 req/120s per IP) and existing throttler remain the first line of defense; the semaphore is the hard backstop.

**Password length policy:** The Zod validation schema (`passwordStepSchema`) limits passwords to **72 characters** (NIST SP 800-63B), reduced from 128 in response to SEC-02 (2026-11-25 security review). This aligns with bcrypt's effective limit and eliminates unnecessary DoS surface per request.

**Future parameter upgrades:**

- `argon2.needsRehash()` is used to detect when stored hashes need upgrading. A future migration can increase parameters; the next login/verification will rehash transparently.

**Explicitly: no legacy hashes to migrate.** This is a new application with zero production password hashes. No backward-compatibility mechanism, no opportunistic rehashing, no dual-algorithm support — clean break.

### Performance and Resource Considerations

- Hash time: ~50–100 ms per operation on modern CPUs (single-threaded).
- Memory: ~19 MiB per concurrent hash.
- At 20 req/120s sustained: peak ~380 MiB, average well below.
- No database migration for existing hashes (none exist).

### Consequences and Trade-offs

**Positive:**

- Stronger brute-force resistance than bcrypt at equivalent CPU time.
- Industry standard (RFC 9106, OWASP recommended).
- Future-proof: parameters can be increased via `needsRehash` without breaking changes.
- Clean implementation: single abstraction (`EnrollmentsService.hashPassword()`), centralized constants, no custom crypto code.

**Negative:**

- Native dependency (`node-argon2` via `node-gyp-build`) complicates Docker builds slightly (requires build tools in the image).
- Slower than bcrypt for legitimate users (mitigated: PASSWORD step is infrequent; rate-limited; async).

### Future Considerations

- Monitor hardware advances; increase memory/time cost via forward migration when OWASP recommendations shift.
- When authentication lands (Phase 7+), add `verifyPassword()` using `argon2.verify()` and `needsRehash()` on successful verification.

### References

- OWASP Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- RFC 9106 — Argon2: https://www.rfc-editor.org/rfc/rfc9106
- `argon2` npm package: https://github.com/ranisalt/node-argon2

---

## ADR-044: Choose node-argon2 Instead of Node.js Native Argon2

- **Status:** Accepted
- **Date:** 2026-11-25

### Context

Node.js 24.20.0 (the project's minimum supported runtime, per `engines.node >=24.15 <25` and `.nvmrc`) exposes a native `crypto.argon2` API (added in Node 20.0.0, stabilized in 22.x). This API provides a low-level Argon2 key derivation function. The project must decide whether to use this built-in API directly or depend on the higher-level `argon2` npm package (node-argon2) which wraps the native C library via Node-API.

### Decision

Use the **`argon2` npm package (node-argon2)** for password hashing. Do not implement password storage directly on top of Node.js native `crypto.argon2`.

### Alternatives Considered

| Alternative                                                | Assessment                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Native `crypto.argon2` + custom PHC/verify/needsRehash** | Technically possible but requires writing ~200 lines of security-sensitive code: PHC string serialization/parsing, cryptographically secure salt generation, constant-time verification, `needsRehash` logic, malformed-hash handling, version negotiation. High risk of subtle bugs. |
| **`argon2` npm package**                                   | Provides complete password-storage API: `hash()`, `verify()`, `needsRehash()`, automatic salt generation, PHC string I/O, typed errors, TypeScript definitions. Battle-tested (10M+ weekly downloads), maintained by the node-argon2 team, used by major frameworks.                  |

### Technical Rationale

**Node.js native `crypto.argon2` (as of Node 24.x) is a KDF primitive, not a password storage solution:**

| Capability                                      | Native `crypto.argon2` | `argon2` npm package                           |
| ----------------------------------------------- | ---------------------- | ---------------------------------------------- |
| Raw derived bytes output                        | ✅                     | ❌ (returns PHC string)                        |
| Accepts explicit `nonce` (salt)                 | ✅ required            | ✅ auto-generates                              |
| Accepts `memory`, `passes`, `parallelism`       | ✅                     | ✅                                             |
| **PHC string serialization**                    | ❌ manual              | ✅ built-in (`$argon2id$v=19$m=...$salt$hash`) |
| **Cryptographically secure salt generation**    | ❌ caller must supply  | ✅ built-in (random per hash)                  |
| **Password verification (`verify(hash, pwd)`)** | ❌ manual              | ✅ built-in (timing-safe)                      |
| **Rehash detection (`needsRehash`)**            | ❌ manual              | ✅ built-in                                    |
| **Hash format validation / parsing**            | ❌ manual              | ✅ built-in (throws on malformed)              |
| **Algorithm negotiation (argon2d/i/id)**        | ✅ string parameter    | ✅ enum constant                               |

**Building a complete password storage layer on the native API requires implementing:**

1. PHC string format: `$argon2id$v=19$m=19456,t=2,p=1$<base64-salt>$<base64-hash>`
2. Secure random salt generation per hash (16+ bytes, base64-encoded in PHC)
3. Constant-time verification: parse stored PHC → extract params/salt/hash → derive key from submitted password → `timingSafeEqual` against stored hash
4. `needsRehash`: parse stored PHC → compare parameters against current policy
5. Error handling for malformed/truncated/non-PHC stored values

**Each of these is security-sensitive code.** A bug in salt generation, verification, or PHC parsing can silently weaken or break authentication. The `argon2` package has already solved these problems correctly across millions of deployments.

### Deployment and Operational Trade-offs

| Factor                    | Native `crypto.argon2` | `argon2` npm                                                                                   |
| ------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------- |
| **Native dependency**     | None (built into Node) | Yes — `node-gyp-build` fetches prebuilt binaries or compiles via `node-addon-api`              |
| **Docker (alpine) build** | No extra tools         | Requires `python3 make g++` in build stage (prebuilds usually avoid compile)                   |
| **Supply chain**          | Zero extra deps        | One extra direct dep (`argon2`), transitive: `@phc/format`, `node-addon-api`, `node-gyp-build` |
| **Runtime compatibility** | Node ≥20.0.0           | Node ≥16.17.0 (our min: 24.15 ✅)                                                              |
| **API stability**         | Stable (Node core)     | Stable (semver, widely used)                                                                   |

The `argon2` package uses `node-gyp-build` which downloads prebuilt binaries for common platforms (linux/arm64, linux/x64, darwin/arm64, darwin/x64, win32/x64). The project's Docker images (`node:24-alpine`) will need build tools in the build stage — a one-time Dockerfile addition. This is an acceptable operational cost for the security and correctness guarantees.

### Consequences

**Positive:**

- Zero hand-rolled cryptographic code in the application.
- Complete, tested password storage API (hash/verify/needsRehash/PHC).
- Centralized configuration via `enrollments.enums.ts` constants.
- Future-proof: library handles PHC version/parameter evolution.

**Negative:**

- Extra native dependency in the supply chain (mitigated: pinned version, `pnpm-workspace.yaml` `allowBuilds` approval, prebuilt binaries for target platforms).
- Slightly more complex Docker build (one-time `apk add python3 make g++` in build stage).

### Future Reconsideration Criteria

This decision should be revisited if and only if **Node.js native crypto exposes an equivalent high-level password hashing API** — specifically:

- A function `crypto.createPasswordHasher('argon2id', options)` returning an object with `.hash(password)`, `.verify(hash, password)`, `.needsRehash(hash)`, and PHC string I/O.
- OR the project adopts a shared, independently audited internal library that implements the above on top of the native API (and that library passes the same security review bar as `argon2`).

Until then, the higher-level package API remains the correct architectural fit for a banking application.

### References

- Node.js Crypto Documentation — `crypto.argon2`: https://nodejs.org/api/crypto.html#cryptoargon2algorithm-parameters-callback
- `argon2` (node-argon2) Documentation: https://github.com/ranisalt/node-argon2
- OWASP Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- ADR-043 (Adopt Argon2id for Password Hashing)
- ADR-044 (Choose node-argon2 Instead of Node.js Native Argon2)

---

## ADR-045: Opaque Enrollment Access Tokens Instead of JWT

- **Status:** Accepted
- **Date:** 2026-11-26

### Context

The enrollment workflow requires a mechanism for users who have successfully verified their phone number via OTP to access and operate on their own enrollment. Two endpoints must be protected:

- `GET /enrollments/:publicId/progress` — retrieve current enrollment progress
- `POST /enrollments/:publicId/step/:stepName` — submit information to advance the enrollment

Both endpoints expose the enrollment's public UUID v7 (`publicId`). This identifier is public and must never be treated as proof of ownership or authorization.

The requirement is a narrowly scoped authorization context for **one specific Enrollment** — not a general-purpose user authentication system. We must not introduce a general authentication platform, SSO, or an Identity Provider.

### Decision

Use **opaque Bearer tokens** with server-side state in Redis, instead of JWT-based authentication or an external Identity Provider.

### Token Design

- **Generation**: 32 cryptographically secure random bytes (`node:crypto` `randomBytes(32)`), Base64URL encoded without padding. 256 bits of entropy. No predictable or user-derived material.
- **Storage**: Only the SHA-256 digest is stored in Redis (`createHash('sha256').update(token).digest('hex')`). The raw token is never persisted.
- **Redis Record** (hash): `enrollmentId` (internal BIGINT), `scopes` (granted permissions), `issuedAt`, `expiresAt` (absolute).
- **Session Index**: Sorted set per enrollment (`neo-bank:enrollments:sessions:<enrollmentId>`) with token digests as members and absolute expiration timestamps as scores.
- **No claims inside the token** — enrollment binding is purely server-side.

### Why Not JWT

| Factor                              | JWT                                                           | Opaque Token (Chosen)                      |
| ----------------------------------- | ------------------------------------------------------------- | ------------------------------------------ |
| Authorization boundary              | Requires parsing/validation on every request; claims embedded | Server-side lookup; naturally narrow scope |
| Revocation / immediate invalidation | Requires blocklist or short expiry + refresh                  | Immediate via Redis key deletion / TTL     |
| Session capacity enforcement        | Complex (distributed state)                                   | Atomic in Redis (single Lua script)        |
| Token size in HTTP header           | Larger (claims + signature)                                   | Fixed small size (43 chars Base64URL)      |
| External IdP / SSO dependency       | Often implied                                                 | None — fully self-contained                |
| Operational complexity              | Key rotation, JWKS, algorithm agility                         | Simple Redis operations                    |

JWT introduces unnecessary complexity for a single-enrollment authorization boundary:

- The token does not represent a general authenticated user identity — it represents **access to one enrollment**.
- An external IdP/SSO would require infrastructure, configuration, and maintenance that far exceeds the current requirement.
- Server-side state in Redis gives us immediate validity control through Redis expiration, which aligns with the enrollment's own 24-hour expiration boundary.

### Token Expiration

- Maximum lifetime: **24 hours** (absolute, no sliding, no refresh).
- Effective expiration: `min(issuedAt + 24h, enrollment.expiresAt)`.
- A token must never outlive its enrollment.
- Redis TTL is set to the calculated absolute expiration (floored to seconds).
- The stored `expiresAt` is checked during authentication as defense in depth.
- If the enrollment has no remaining validity period, no token is issued.

### Security Implications

- **Redis dependency**: Every authenticated request requires a Redis lookup. This is an accepted operational trade-off — Redis is already a required dependency for OTP storage, rate limiting, and idempotency.
- **Failure behavior**: Redis unavailable → fail closed (HTTP 503). No token is ever accepted without Redis confirmation.
- **Token leakage**: Raw tokens are never logged. Only digests appear in Redis keys/logs.
- **Cross-enrollment access**: Prevented by binding token to internal `enrollmentId` and validating `publicId` ownership in the service layer.

### Alternatives Considered

#### JWT with Short Expiry + Refresh Tokens

Rejected: Introduces refresh-token infrastructure, token rotation, and an IdP-like architecture for a single-enrollment scope. The enrollment itself expires in 24h, making long-lived access unnecessary.

#### External Identity Provider (Keycloak, Auth0, etc.)

Rejected: Massive over-engineering. The enrollment flow is a temporary onboarding credential, not a persistent user identity. No SSO, federation, or social login is required.

#### Signed Token (JWS) Without Server-Side State

Rejected: Cannot enforce the five-session limit atomically. Revocation requires a blocklist (defeating statelessness) or accepting stale tokens until expiry.

### Consequences

**Positive:**

- Simple, auditable implementation using existing Redis infrastructure.
- Atomic session capacity enforcement via Redis Lua script.
- Immediate expiration control aligned with enrollment lifecycle.
- No cryptographic key management (no JWKS, no rotation).
- Clear separation from future general user authentication.

**Negative:**

- Every authenticated request hits Redis (mitigated: Redis is already on the critical path for OTP/rate-limit/idempotency).
- No offline validation (not needed — enrollment is an online workflow).

### Implementation Notes

- Token generation: `src/modules/enrollments/enrollments.token.ts`
- Redis keys: `src/modules/enrollments/enrollments.token.keys.ts`
- Lua scripts for atomic issue/validate: `src/shared/redis/redis.service.ts`
- Integration point: `EnrollmentsService.verifyChallenge` issues token after successful OTP verification and `ensureEnrollment`.
- Guard: `EnrollmentAuthGuard` protects progress + step endpoints.
- Scope metadata: `@RequireEnrollmentScope(['enrollment:progress'])` / `['enrollment:advance']`.

### References

- Root AGENTS.md: "Neo Bank Business Domain" — enrollment is not an authenticated banking identity.
- DEFERRED.md _064 #1 — BOLA exposure on step endpoints (this ADR resolves it).
- ADR-018/019 — HMAC-SHA-256 for OTP digests (same pattern for token digest).
- ADR-037 — Bounded Redis commands, atomic Lua scripts.

---

## ADR-046: No Logout Endpoint for the Initial Enrollment Flow

- **Status:** Accepted
- **Date:** 2026-11-26

### Context

The enrollment flow issues opaque access tokens after OTP verification. The specification explicitly requires documenting the decision **not to implement Logout** from the multi-step enrollment form in the current scope.

### Decision

**No logout endpoint, no manual session revocation, no refresh-token flow** will be implemented in the initial enrollment flow. Token validity ends exclusively through:

1. Absolute Redis TTL (24-hour maximum, bounded by enrollment expiration).
2. Enrollment expiration (enrollment `expiresAt`).
3. Enrollment status transitions to `EXPIRED`, `REJECTED`, or `APPROVED` (terminal states).

### Rationale

The enrollment is a **short-lived onboarding credential** (maximum 24 hours), not a persistent user session. The user completes a multi-step form once; there is no "signed-in" state that persists across days or requires explicit termination.

Automatic expiration is sufficient because:

- The enrollment itself expires in 24 hours from creation (fixed, never extended by user activity).
- The token's maximum lifetime is 24 hours, capped by the enrollment's `expiresAt`.
- A user who abandons the form simply lets it expire.
- A user who completes the form transitions the enrollment to `PENDING_REVIEW` — the token's `enrollment:advance` scope becomes irrelevant as no further steps are submittable.

### Consequences of No User-Controlled Termination

| Scenario                             | Behavior                                                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| User closes browser / clears storage | Token remains valid in Redis until natural expiration.                                         |
| User switches devices                | New device must re-verify OTP to obtain a new token (subject to 5-session limit).              |
| Token compromised (XSS, log leakage) | Attacker can access enrollment until token/enrollment expires (max 24h). No manual revocation. |
| User wants to "log out"              | Not possible; wait for expiration or complete the enrollment.                                  |

### Future Possibilities (Deferred)

When general user authentication lands, the following may be considered:

1. **Logout from current device** — delete the current token from Redis.
2. **Logout from all devices** — delete all tokens for the enrollment (or user).
3. **Per-device session management** — list active sessions, revoke individually.

These are explicitly **not** part of the current scope. The absence of Logout is **intentional**, not an implementation omission.

### Alternatives Considered

#### Implement Logout Endpoint Now

Rejected: Adds API surface, token revocation logic, and client-side token management for a flow that lasts at most 24 hours. The security benefit (revoking a compromised token) is marginal given the short lifetime.

#### Short-Lived Access Tokens + Refresh Tokens

Rejected: Introduces refresh-token storage, rotation, and revocation — equivalent complexity to Logout with no benefit for a 24-hour workflow.

### Consequences

**Positive:**

- Simpler implementation: no revocation API, no token blacklist, no client-side logout flow.
- No refresh-token infrastructure.
- Aligned with enrollment's fixed 24-hour lifetime.

**Negative:**

- Compromised tokens remain usable until natural expiration (max 24h).
- Users cannot explicitly end their session.
- Five-session limit may block legitimate users if tokens accumulate (mitigated: tokens expire in 24h; user can wait).

### References

- ADR-045 — Opaque token design (24h max lifetime, enrollment-bound expiration).
- ADR-047 — Five-session limit (tokens accumulate without logout).
- DEFERRED.md — Future logout/revocation entries.

---

## ADR-047: Multiple Active Enrollment Tokens With a Five-Session Limit

- **Status:** Accepted
- **Date:** 2026-11-26

### Context

A user may verify their OTP from multiple devices or browsers (e.g., start on mobile, continue on desktop). The enrollment flow must support this while preventing unbounded token accumulation.

### Decision

- **Multiple simultaneous tokens are allowed** for the same enrollment.
- Each token is an independent credential (different device/browser = different token).
- **Maximum 5 active tokens per enrollment** (`MAX_ACTIVE_ENROLLMENT_TOKENS = 5`).
- A sixth issuance attempt **must be rejected** with a clear error.
- **Policy: `REJECT_NEW`** — existing active tokens are **never** automatically revoked or evicted to make room.
- Expired token records **must not count** toward the active-session limit.
- The limit **must be enforced atomically in Redis**.
- The user may have to wait for an existing token to expire before obtaining another one (since Logout is not implemented — ADR-046).

### Atomic Enforcement in Redis

A single Lua script atomically:

1. Removes expired entries from the enrollment's session sorted set (score < now).
2. Counts currently active tokens (ZCARD).
3. If count >= 5 → returns `REJECT_CAPACITY`.
4. Persists the new token record with its TTL.
5. Adds the token digest to the session sorted set (score = absolute expiration epoch ms).
6. Maintains bounded index lifecycle (expired entries cleaned on each issuance).

This prevents TOCTOU races where separate COUNT + INSERT operations could allow more than 5 concurrent tokens.

### Capacity Error

When the limit is reached after OTP consumption:

- Return a dedicated **capacity error** (HTTP 409 Conflict, `ErrorCode.EnrollmentSessionLimitExceeded`).
- Do **not** return a token.
- Do **not** disguise as OTP verification failure.
- Do **not** create an additional session.
- Do **not** automatically invalidate other sessions.
- Document that the successful OTP has already been consumed. A new OTP does not bypass the five-session limit while all five sessions remain valid.

### Operational Trade-offs

| Benefit                               | Cost                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| Multi-device continuation supported   | User may hit limit if they verify from 5+ devices without completing         |
| No automatic revocation (predictable) | Legitimate user blocked until token expires (max 24h)                        |
| Simple atomic enforcement             | Must handle capacity error in client UX                                      |
| No logout needed to free slots        | Response loss after OTP verification can "leak" a slot (accepted limitation) |

### Response-Loss Scenario (Accepted Limitation)

The OTP consumption, enrollment creation, and token issuance are not a single distributed transaction:

1. OTP is consumed.
2. Enrollment is created/retrieved.
3. Token is stored in Redis.
4. HTTP connection fails before client receives response.

The token remains active in Redis even though its raw value never reached the client. This can occupy a session slot until natural expiration. Because Verify is not idempotent and Logout is not implemented, repeated response-loss scenarios can consume available slots.

**This is an accepted limitation** of the initial design. Do not introduce token replay storage, refresh mechanisms, automatic session replacement, or additional endpoints to silently solve this. Record in `DEFERRED.md` for future recovery/reconciliation design.

### Alternatives Considered

#### Single Active Token (Revoke on New Issuance)

Rejected: Breaks legitimate multi-device use. User starting on mobile and continuing on desktop would lose mobile session.

#### Unlimited Tokens

Rejected: Unbounded Redis growth; no protection against token accumulation from response-loss scenarios or malicious verification loops.

#### Evict Oldest on Limit (LRU)

Rejected: Unpredictable UX — user's active session could be silently terminated. `REJECT_NEW` is explicit and predictable.

### References

- ADR-045 — Token design and Redis storage.
- ADR-046 — No logout (tokens only expire naturally).
- ADR-037 — Atomic Lua scripts in Redis.
- DEFERRED.md — Cross-store atomicity (Redis + PostgreSQL) and response-loss recovery.

---

## ADR-048: Enrollment Access Context Using AsyncLocalStorage / CLS

- **Status:** Accepted
- **Date:** 2026-11-26

### Context

The Enrollment Authentication Guard validates an opaque token and establishes the authorized enrollment. This enrollment information (internal ID, public ID, granted scopes) must be available to controllers and application services without passing it through every method signature.

The project already uses `nestjs-cls` for the Actor Context (audit attribution) via `ClsModule.forRoot` with global middleware (ADR-031).

### Decision

**Reuse the existing `nestjs-cls` infrastructure** for a dedicated **Enrollment Access Context**, separate from the Actor Context.

### Context Design

```typescript
interface EnrollmentAccessContext {
  readonly enrollmentId: string; // internal BIGINT id (string)
  readonly publicId: string; // uuidv7
  readonly scopes: readonly EnrollmentScope[];
}
```

- **CLS Key**: `Symbol('enrollmentAccess')` — separate from `ACTOR_ID = Symbol('actorId')`.
- **Population**: `EnrollmentAuthGuard` sets the context **after successful token validation**.
- **Consumption**: Typed helper `getEnrollmentAccess()` reads from CLS; services fail closed if context is missing.
- **Immutability**: Context is set once per request; never mutated after guard.

### Why Reuse nestjs-cls

- **Already integrated**: `ClsModule.forRoot` global, `ClsMiddleware` mounted for every route.
- **Request isolation**: `ClsService.runWith` creates a fresh shadowing context per request; concurrent requests cannot access each other's context.
- **DI integration**: `ClsService` injectable anywhere; non-DI bridge via `ClsServiceManager.getClsService()`.
- **Platform-agnostic**: Works with NodeAdapter (ADR-032) through Nest middleware pipeline.
- **No new dependencies**: Avoids introducing a second AsyncLocalStorage instance or CLS library.

### Why Separate from Actor Context

| Aspect        | Actor Context                                | Enrollment Access Context                                         |
| ------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| **Purpose**   | Audit attribution (who performed the action) | Authorization boundary (which enrollment the request operates on) |
| **Content**   | `actorId: string \| null` (BIGINT as string) | `enrollmentId`, `publicId`, `scopes`                              |
| **Source**    | Authentication guard (verified principal)    | Enrollment token validation (enrollment-bound credential)         |
| **Lifecycle** | Entire request (including unauthenticated)   | Only after successful token validation                            |
| **Consumers** | BaseEntity audit callbacks (ORM)             | Enrollment services, controllers                                  |

**The Actor Context must retain its current meaning.** `actorId` is for audit trails — it represents the acting principal (user or system). The enrollment ID is **not** an actor and must never replace `actorId`.

### Guard Population Flow

1. `ClsMiddleware` opens request context (runs before guards).
2. `EnrollmentAuthGuard` validates token.
3. On success: `cls.set(ENROLLMENT_ACCESS_KEY, { enrollmentId, publicId, scopes })`.
4. Controllers/services consume via `getEnrollmentAccess()`.

### Service Consumption Pattern

```typescript
async submitStep(publicId: string, step: EnrollmentStep, ...) {
  const access = getEnrollmentAccessOrFail(); // throws if missing
  if (publicId !== access.publicId) throw FORBIDDEN;

  // Use internal enrollmentId for pessimistic lock (bypasses publicId lookup)
  const enrollment = await this.em.findOneOrFail(Enrollment, { id: access.enrollmentId }, { lockMode: LockMode.PESSIMISTIC_WRITE });
  ...
}
```

### Strict Rules

1. **Raw token never stored in context** — only digest used for Redis lookup; context holds enrollment identifiers and scopes.
2. **Phone number, OTP, password never in either context**.
3. **Full Enrollment entity never in context** — only identifiers.
4. **Missing context fails closed** — `getEnrollmentAccessOrFail()` throws; no silent fallback to client-controlled identity.
5. **Background jobs must not assume HTTP context** — receive inputs explicitly.
6. **Actor ID never replaced by Enrollment ID** — this is explicitly prohibited.

### Lifecycle and Isolation

- Request starts → `ClsMiddleware` opens store → Actor Context initialized (system/default).
- Guard runs → on success, Enrollment Access Context populated.
- Controller → services → all read same CLS store (isolated per request).
- Request ends → `ClsMiddleware` closes store.

### Alternatives Considered

#### Pass Enrollment ID Through Every Method Signature

Rejected: Pervasive parameter threading through controllers, services, repositories. Error-prone (caller could pass wrong ID). CLS is the established pattern for request-scoped context in this project.

#### Request-Scoped Provider (`@Injectable({ scope: Scope.REQUEST })`)

Rejected: Unnecessary provider overhead; CLS already provides the required lifecycle with less ceremony. NestJS request-scoped providers have known performance and debugging drawbacks.

#### New AsyncLocalStorage Instance

Rejected: Duplicate infrastructure. `nestjs-cls` already manages the ALS instance, middleware mounting, and DI integration. Adding a second ALS adds complexity without benefit.

### Consequences

**Positive:**

- Clean separation of concerns: audit (Actor) vs authorization (Enrollment).
- No parameter threading; services read verified context directly.
- Leverages existing, tested CLS infrastructure.
- Request isolation guaranteed by `nestjs-cls`.

**Negative:**

- Implicit dependency on CLS (mitigated: typed helpers, fail-closed on missing context).
- Background jobs cannot use it (by design — they receive explicit inputs).

### References

- ADR-031 — Use nestjs-cls for the Application Actor Context.
- ADR-045 — Token validation establishes enrollment binding.
- ADR-029 — Actor Context for audit attribution (must not be overwritten).
- `src/shared/actor-context/actor-context.ts` — existing CLS pattern to follow.

---

## ADR-049: Enrollment Full Name Canonicalization — Pure Normalizer Before Validation

- **Status:** Accepted
- **Date:** 2026-11-30
- **Scope:** Phase 1 (full name) and Phase 2 (national code digit normalization + mod-11 checksum) of the Enrollment Validation Refactor. Birth date, referral code, username, password, occupation, and video verification remain at their pre-refactor validation.

### Context

The full name step accepted any string of at most 50 code points, with no canonicalization. The task "Enrollment Validation Refactor & Database Query Governance" (§4) confirms a strict target contract for the name fields. Installed-source facts shape the design:

1. Zod 4.6.7 `z.string().min()`/`.max()` count Unicode code points (`v4/core/checks.js:272`).
2. `String.prototype.trim()` also removes U+FEFF, which the contract classifies as a rejected format character.
3. No test covers `submitStep` or any `/step/*` route; only `test/swagger.e2e-spec.ts` mentions the step paths.

### Decision

1. **One pure validation module.** All canonicalization and rule checks are exported pure functions in `enrollments.input-validation.ts`. Zod schemas compose them as transform-then-pipe, so controllers and services receive canonical values and persistence code is unchanged. Constants stay in `enrollments.enums.ts`. No dependency is added.
2. **Outer whitespace trim.** One helper trims Unicode `White_Space` at both ends. Format and control characters are rejected, never trimmed away.
3. **Full name** (one shared normalizer):
   - NFC, then the letter map (أ إ آ ٱ to ا, ؤ to و, ئ ي to ی, ء removed, ك to ک), then Arabic harakat removed.
   - Trim, then collapse inter-word spaces (ASCII space and Unicode space separators) to one ASCII space.
   - One regex over the 34-letter allowlist: `^[L]+(?:\u200C[L]+| [L]+)*$`. ZWNJ may appear only between two letters.
   - At most 50 code points, measured after canonicalization.
   - Inner tabs, line breaks, and format characters are rejected.
   - Only the canonical value is stored. The database is unchanged: the `char_length ≤ 50` CHECK stays and no alphabet CHECK is added.
4. **Strict objects.** Every Enrollment request schema keeps `.strict()`, with a regression test over all ten.
5. **Messages and Swagger.** Every new or changed message exists in both locales; wording is reviewed before writing. Swagger request schemas stay derived from Zod and show the canonical form.

### Options Considered

- **Normalizing in controllers or services:** rejected — two representations would reach persistence and rules would be duplicated across endpoints.
- **A new validation/Unicode dependency, or class-validator DTOs:** rejected — native capabilities cover every rule; the repository standard is Zod 4.
- **A database CHECK for the name alphabet:** rejected — the SQL would carry invisible ZWNJ and mirror a normalization product.
- **`String.prototype.trim()` for the shared trim:** rejected — it silently removes U+FEFF.

### Rationale

One canonical representation per field is decided in one place and reaches the database already validated. Each rule is a pure function testable with vectors. Nothing is added beyond the confirmed contract.

### Security Assessment

- Canonical names remove look-alike variants (Arabic `ي`/`ك` vs Persian `ی`/`ک`), so one person cannot be stored under different spellings.
- No OTP, password, or national code is logged.

### Performance Implications

Per-request CPU only: a few regex passes over strings of at most about 200 code points. No database or Redis round trip is added.

### Operational Implications

- No configuration.
- No migration in Phase 1. The database CHECKs stay unchanged.

### Testing and Migration Implications

- **Unit:** vector tests for every rule — letter mappings, hamza removal, diacritics, NFC, `ة` and `ى` preservation, whitespace, ZWNJ placement, length before and after, idempotency.
- **E2E:** the full-name step endpoint through an authenticated enrollment token, including unknown-key rejection in both locales.
- **Swagger:** document assertions updated.

### References

- Task "Enrollment Validation Refactor & Database Query Governance" §4; prompt record `_069`.
- ADR-041, ADR-030, ADR-033, ADR-021.

---

## ADR-050: Enrollment Birth Date, Referral Code, Password Canonicalization — Pure Normalizers Before Validation

- **Status:** Accepted
- **Date:** 2026-12-01
- **Scope:** Phase 3 of the Enrollment Validation Refactor (birth date, referral code, password). Phase 1 (full name) and Phase 2 (national code) are covered by ADR-049. Username, occupation, and video verification remain at their pre-refactor validation.

### Context

The birth date, referral code, and password steps accepted loosely validated input. The task "Enrollment Validation Refactor & Database Query Governance" (§4) confirms strict target contracts for these fields. Installed-source facts shape the design:

1. Zod 4.6.7 `z.string().min()`/`.max()` count Unicode code points (`v4/core/checks.js:272`).
2. `String.prototype.trim()` also removes U+FEFF, which the contract classifies as a rejected format character.
3. The `birth_date` column is a native PostgreSQL `date` type (application representation `YYYY-MM-DD`).

### Decision

1. **One pure validation module.** All canonicalization and rule checks are exported pure functions in `enrollments.input-validation.ts`. Zod schemas compose them as transform-then-pipe, so controllers and services receive canonical values and persistence code is unchanged. Constants stay in `enrollments.enums.ts`. No dependency is added.

2. **Birth Date:**
   - `parseBirthDateLocal`: validates strict `YYYY-MM-DD` format, parses year/month/day as integers, rejects years `< 100`, validates real calendar date by constructing UTC `Date` and checking round-trip (including leap years). Returns canonical `YYYY-MM-DD` string on success, original input on failure for schema to reject.
   - `isBirthDateInFuture`: compares calendar date (not timestamp) against current date in `Asia/Tehran` IANA timezone using `Intl.DateTimeFormat('en-CA', ...)` — correctly handles DST transitions. Returns `true` if birth date is in the future (invalid).
   - Schema: `transform(parseBirthDateLocal).pipe(superRefine(format + future check))` with single i18n key `validation.birthDate`.

3. **Referral Code:**
   - `normalizeReferralCode`: outer Unicode whitespace trim; empty/whitespace → `null`; max 20 code points enforced by schema's `.max(20)`. Never throws — returns trimmed value (or `null`) for schema to validate.
   - Schema: `transform(normalizeReferralCode).pipe(z.string().max(20).nullable())` with `.optional()` on the field.

4. **Password:**
   - `PASSWORD_ALLOWED_RE`: `^[\p{L}\p{Nd}!"#$%&'()*+,\-./:;<=>?@[\\\]^_\`{|}~ ]+$`(Unicode letters, decimal digits, ASCII punctuation/symbols, internal ASCII space). Outer whitespace trimmed by`normalizePassword`(delegates to`trimOuterWhitespace`).
   - Length: 8–128 code points (measured after trim), validated in `superRefine` with distinct i18n keys for min (`validation.password.min`), max (`validation.password.max`), charset (`validation.password.charset`).
   - No complexity rules (no required upper/lower/digit/symbol).
   - Schema: `transform(normalizePassword).pipe(superRefine(length + charset))`.
   - Service hashes with Argon2id (ADR-043: memory 19456 KiB, time cost 2, parallelism 1) before persistence; plaintext never reaches `password_hash` column.

5. **Strict objects.** Every Enrollment request schema keeps `.strict()`, with a regression test over all ten.

6. **Messages and Swagger.** Every new or changed message exists in both locales; wording is reviewed before writing. Swagger request schemas stay derived from Zod and show the canonical form.

### Options Considered

- **Normalizing in controllers or services:** rejected — two representations would reach persistence and rules would be duplicated across endpoints.
- **A new validation/Unicode dependency, or class-validator DTOs:** rejected — native capabilities cover every rule; the repository standard is Zod 4.
- **A database CHECK for the password charset/length:** rejected — the SQL would mirror a normalization product; Argon2id PHC strings have a predictable length (`<= 255` via `PASSWORD_HASH_MAX_LENGTH` CHECK, `Migration20261125220000`).
- **`String.prototype.trim()` for the shared trim:** rejected — it silently removes U+FEFF.
- **Age calculation in birth date validation:** rejected — deferred as business policy (`DEFERRED.md` item "Age Calculation Rules for Birth Date").

### Rationale

One canonical representation per field is decided in one place and reaches the database already validated. Each rule is a pure function testable with vectors. Nothing is added beyond the confirmed contract. The Asia/Tehran calendar-day comparison for future-date rejection is operationally correct for the Iranian market.

### Security Assessment

- Birth date canonicalization removes format ambiguity; future-date check prevents invalid data.
- Referral code accepts opaque strings; no semantics enforced (issuance/verification deferred per `DEFERRED.md`).
- Password charset allows Unicode letters/digits and ASCII symbols; no complexity requirements — Argon2id hashing (ADR-043) is the primary protection. Plaintext password never logged or stored.
- National code (Phase 2) stored as plaintext PII and checksum accepts trivial patterns — documented in `DEFERRED.md` (SEC-01, SEC-02).

### Performance Implications

Per-request CPU only: a few regex passes and date constructions over short strings. No database or Redis round trip is added. `Intl.DateTimeFormat` for timezone-aware date comparison is negligible.

### Operational Implications

- No configuration.
- No migration in Phase 3. The database CHECKs stay unchanged (birth date is native `date`, referral code `varchar(20)`, password hash bounded by `PASSWORD_HASH_MAX_LENGTH`).

### Testing and Migration Implications

- **Unit:** vector tests for every rule — birth date format/leap-year/future-check/DST, referral code trim/null/length, password charset/length/trim/idempotency.
- **E2E:** step endpoints through authenticated enrollment token, including unknown-key rejection in both locales.
- **Swagger:** document assertions updated.

### References

- Task "Enrollment Validation Refactor & Database Query Governance" §4; prompt record `_070`.
- ADR-049, ADR-043, ADR-030, ADR-033, ADR-021.

---

## ADR-051: Enrollment Username Canonicalization — Pure Normalizer Before Validation

- **Status:** Accepted
- **Date:** 2026-12-01
- **Scope:** Phase 4 of the Enrollment Validation Refactor (username). Phase 1 (full name) and Phase 2 (national code) are covered by ADR-049. Phase 3 (birth date, referral code, password) is covered by ADR-050. Occupation and video verification remain at their pre-refactor validation.

### Context

The username step accepted a loosely validated string matching the database CHECK `^[a-z0-9._-]{3,30}$` (allowing dots, hyphens, and underscores). The task "Enrollment Validation Refactor & Database Query Governance" (§4.5) confirms a strict target contract for the username field: ASCII alphanumeric plus underscore only, 3–30 characters, lowercased, no consecutive underscores, and a reserved-name list. Installed-source facts shape the design:

1. Zod 4.6.7 `z.string().min()`/`.max()` count Unicode code points (`v4/core/checks.js:272`).
2. `String.prototype.trim()` also removes U+FEFF, which the contract classifies as a rejected format character.
3. The database CHECK constraints must be updated via a forward migration (ADR-033) to match the new application contract: `username ~ '^[a-z0-9_]{3,30}$'` and `username !~ '__'`.

### Decision

1. **One pure validation module.** All canonicalization and rule checks are exported pure functions in `enrollments.input-validation.ts`. Zod schemas compose them as transform-then-pipe, so controllers and services receive canonical values and persistence code is unchanged. Constants stay in `enrollments.enums.ts`. No dependency is added.

2. **Username Normalization (`normalizeUsername`):**
   - Outer Unicode whitespace trim (shared `trimOuterWhitespace`).
   - Lowercase the trimmed value.
   - ASCII alphanumeric + underscore charset check (3–30 characters) — if the original input fails this, return the lowercased value for the schema regex to reject.
   - No consecutive underscores (`__`) — if found, return the lowercased value for the schema regex to reject.
   - Reserved names: remove all underscores from the lowercased value, exact match against the canonical `RESERVED_USERNAMES` list (38 entries). If matched, return the lowercased value for the schema regex to reject.
   - On success, return the lowercase canonical form.

3. **Reserved Username Check (`isReservedUsername`):**
   - Pure function used by the schema's `superRefine` for a clear error message path.
   - Lowercases input, removes all underscores, checks exact membership in `RESERVED_USERNAMES`.

4. **Constants (`enrollments.enums.ts`):**
   - `ENROLLMENT_USERNAME_FORMAT = '^[a-z0-9_]{3,30}$'` (replaces the old `^[a-z0-9._-]{3,30}$`).
   - `ENROLLMENT_USERNAME_NO_DOUBLE_UNDERSCORE = "!~ '__'"` (SQL fragment for the consecutive-underscore CHECK).
   - `RESERVED_USERNAMES`: 38 canonical lowercase entries, deduplicated. Checked by exact equality after removing all underscores from the submitted username (e.g., `a_d_m_i_n` → `admin`).

5. **Database Migration (`Migration20261201023443`):**
   - Drops the old `username ~ '^[a-z0-9._-]{3,30}$'` CHECK.
   - Adds the new `username ~ '^[a-z0-9_]{3,30}$'` CHECK.
   - Adds the `username !~ '__'` CHECK for no consecutive underscores.
   - The `ENROLLMENT_SCHEMA_CONSTRAINT_NAMES` object carries the constraint names (`usernameFormat`, `usernameNoDoubleUnderscore`) — single source for entity decorators, migration SQL, and verification specs.

6. **Zod Schema (`usernameStepSchema`):**
   - `transform(normalizeUsername).pipe(superRefine(charset → double underscore → reserved))` with a single i18n key `validation.username` for all three rejection paths (indistinguishable by design).

7. **Strict objects.** Every Enrollment request schema keeps `.strict()`, with a regression test over all ten.

8. **Messages and Swagger.** Every new or changed message exists in both locales; wording is reviewed before writing. Swagger request schemas stay derived from Zod and show the canonical form. The `SwaggerSubmitUsername` description is updated to reflect the new format (lowercase only, no dots/hyphens, no consecutive underscores, reserved names rejected).

### Options Considered

- **Normalizing in controllers or services:** rejected — two representations would reach persistence and rules would be duplicated across endpoints.
- **A new validation/Unicode dependency, or class-validator DTOs:** rejected — native capabilities cover every rule; the repository standard is Zod 4.
- **A database CHECK for the reserved list:** rejected — the list is a static constant in Phase 4; a dedicated table is deferred (`DEFERRED.md` item "Reserved Username Database Management").
- **Leetspeak normalization for reserved names:** rejected — explicitly deferred by developer decision (`DEFERRED.md` item "Leetspeak Username Detection").
- **`String.prototype.trim()` for the shared trim:** rejected — it silently removes U+FEFF.

### Rationale

One canonical representation per field is decided in one place and reaches the database already validated. Each rule is a pure function testable with vectors. The reserved-name list covers system-critical identifiers; exact matching after underscore removal is the approved baseline. Nothing is added beyond the confirmed contract.

### Security Assessment

- Canonical lowercase storage prevents case-variant confusion (e.g., `Admin` vs `admin`).
- Reserved-name blocking after underscore removal prevents impersonation via `a_d_m_i_n`, `_admin`, `admin_`, etc.
- No consecutive underscores prevents visual spoofing (`user__name` vs `user_name`).
- Single generic error message for all username validation failures prevents enumeration of which rule failed.
- Dots and hyphens removed from the allowed charset — they were a legacy permissiveness with no business justification.
- National code (Phase 2) stored as plaintext PII and checksum accepts trivial patterns — documented in `DEFERRED.md` (SEC-01, SEC-02).

### Performance Implications

Per-request CPU only: a few regex passes and string operations over strings of at most 30 characters. No database or Redis round trip is added.

### Operational Implications

- No configuration.
- Migration required: `Migration20261201023443` updates the CHECK constraints. The migration is immutable and reviewed by `migration-reviewer` (ADR-033). The `migrations-parity.db-spec.ts` parity tier includes this migration in its replay list.
- The reserved list is a static constant; dynamic management is deferred (`DEFERRED.md`).

### Testing and Migration Implications

- **Unit:** vector tests for every rule — valid lowercase, uppercase → lowercase, trim, consecutive underscore rejection, reserved name rejection (exact and underscore variations), charset rejection (dots, hyphens, spaces, Unicode), length boundaries (3 and 30), idempotency on valid and invalid input, non-string graceful handling. Separate tests for `isReservedUsername`.
- **DB:** `enrollment.db-spec.ts` includes tests for the new username CHECK constraints (charset, length, consecutive underscores, dots, hyphens) and the partial unique index with expired-release semantics.
- **Parity:** `migrations-parity.db-spec.ts` replays the new migration and asserts the same schema shape.
- **E2E:** the username step endpoint through an authenticated enrollment token, including unknown-key rejection in both locales.
- **Swagger:** document assertions updated.

### References

- Task "Enrollment Validation Refactor & Database Query Governance" §4.5; prompt record `_071`.
- ADR-049, ADR-050, ADR-033, ADR-021.

---

## ADR-052: Enrollment Occupation Catalog — Controlled Enumeration in PostgreSQL

- **Status:** Accepted
- **Date:** 2026-12-01

### Context

The Enrollment form includes an `occupation` step. Previously this was a free-text field (max 100 characters) with no controlled vocabulary. The developer has now approved a fixed catalog of 22 occupation titles grouped into 3 categories, backed by a PostgreSQL table. The catalog is the single source of truth; the application keeps no hardcoded copy.

### Decision

1. **New `occupations` table** seeded by `Migration20261201041249` with exactly 22 titles and their categories.
2. **Unique constraint** on `title` — the catalog is an enumeration, not a free-text list.
3. **Enrollment FK** `occupation_id` references `occupations.id` with `ON DELETE RESTRICT` (catalog rows are protected while referenced).
4. **Legacy `occupation` text column** is preserved alongside the FK for backwards compatibility during migration; it is backfilled from the legacy text by exact title match. Unmatched rows keep `NULL` FK and their original text.
5. **Public API contract** — the client sends the exact title from the catalog; the backend resolves it to the internal `occupation_id` FK. The catalog endpoint (`GET /enrollments/occupations`) returns only `title` and `category` — never the internal ID.
6. **Validation** — the schema validates the input is a non-empty string within the length contract (1–100 chars). Catalog membership is validated at the service layer by exact title lookup against the `occupations` table. Unknown titles are rejected with a generic `ENROLLMENT_STEP_NOT_ALLOWED` error.
7. **Dynamic management** (admin UI, additional categories, title lifecycle) is explicitly deferred.

### Options Considered

- **Keep free-text with application-side validation:** rejected — no controlled vocabulary, impossible to group or analyze occupations.
- **Separate `occupation_categories` table:** rejected — the 22 titles map to only 3 categories; a separate table adds unnecessary complexity (YAGNI). The category is a display attribute on the occupation row.
- **Expose `occupation_id` in the public API:** rejected — the internal BIGINT identifier is an implementation detail; the title is the stable business key.
- **Soft-delete on catalog rows:** rejected — `ON DELETE RESTRICT` prevents accidental deletion while referenced; lifecycle management is deferred.
- **Client-side catalog caching with stale-while-revalidate:** accepted for future optimization; current implementation reads from the database on every request (22 rows, negligible latency).

### Rationale

The catalog is a fixed business enumeration defined by the product team. PostgreSQL is the single source of truth. The FK with `RESTRICT` enforces referential integrity at the database level. The legacy text column ensures no data loss during migration. The service-layer lookup guarantees that only approved titles are accepted, even if the schema validation is bypassed.

### Security Assessment

- Exact title match prevents injection of arbitrary occupation strings.
- Generic error message (`ENROLLMENT_STEP_NOT_ALLOWED`) for unknown titles prevents enumeration of the catalog.
- `ON DELETE RESTRICT` prevents removal of catalog entries that are in use.
- The internal `occupation_id` is never exposed to the client.

### Performance Implications

- Catalog endpoint reads 22 rows from `occupations` table (ordered by title). Negligible latency; no caching needed at this scale.
- Service lookup uses indexed `title` column (unique constraint). Single-row lookup.
- No additional Redis or external service calls.

### Operational Implications

- Migration `Migration20261201041249` creates the table, seeds 22 rows, adds FK, and backfills. Reviewed by `migration-reviewer` (ADR-033).
- The legacy `occupation` text column is not dropped — it remains for historical data and backwards compatibility.
- Dynamic catalog management (add/edit/delete titles, categories) is deferred to a future task.

### Testing and Migration Implications

- **Unit:** schema accepts any non-empty string ≤100 chars; rejects empty, whitespace-only, over-length, unknown fields.
- **DB:** `enrollment.db-spec.ts` tests: 22 titles seeded, unique title constraint, FK RESTRICT, valid FK round-trip, legacy text preserved.
- **Parity:** `migrations-parity.db-spec.ts` replays the migration and verifies schema shape including `occupation_id` column.
- **E2E:** GET `/occupations` returns 22 titles; POST `/step/occupation` accepts valid title, rejects unknown title; auth required.
- **Swagger:** `SwaggerGetOccupationCatalog` and updated `SwaggerSubmitOccupation` reflect catalog contract.

### References

- Task "Enrollment Validation Refactor & Database Query Governance" §4.7; prompt record `_072`.
- ADR-033 (Migration Governance), ADR-029 (BaseEntity), ADR-041/042 (Enrollment Data Model).

## ADR-053: Enrollment Video Verification with Direct Silo Upload

- **Status:** Accepted
- **Date:** 2026-12-02

### Context

The Enrollment workflow currently exposes a video-verification step that can
complete the application with an empty body and no stored video. The approved
feature requires browser-to-storage upload while keeping untrusted media out of
the API request body, validating media before acceptance, and ensuring that
only a verified final object can complete the Enrollment.

### Decision

1. **Development storage:** Use PGSTY Silo only in the development Compose
   stack. Pin the approved image tag
   `RELEASE.2026-11-12T00-00-00Z`, verify its digest and architecture before
   integration, use a dedicated named volume, bind ports 9000 and 9001 to
   loopback, and keep API startup independent of Silo availability. Do not add
   Silo to production Compose.
2. **Bucket and access boundary:** Use one private Bucket,
   `neo-bank-enrollment-videos`, with `staging/` for unverified objects and
   `videos/YYYY/MM/DD/` for verified objects. Backend-generated keys contain
   no PII and remain stable per Intent. Browser credentials can write only to
   staging. NestJS uses a dedicated Service Account with only the approved
   staging and final object actions; root and reconciliation credentials stay
   separate.
3. **Direct upload:** The browser uploads camera-recorded media to Silo using
   a short-lived, size-bounded Presigned POST. The API does not proxy video
   bytes. Keep independent internal and browser-facing S3 clients so the
   signed Host is the Host used by the browser. Silo Bucket CORS is restricted
   to `http://localhost:3000`, `POST`, and `Content-Type`, with no credentials
   or wildcard origins.
4. **Persistence:** Add Enrollment-owned `EnrollmentVideoChallenge` and
   `EnrollmentVideoUploadIntent` entities using `BaseEntity`, the approved
   PostgreSQL field contracts, relations, indexes, and checks from prompt
   `_073`. Use forward-only migrations and preserve historical rows. Enforce
   challenge and Intent quotas transactionally while holding the Enrollment
   row lock.
5. **Media acceptance:** Treat client metadata as untrusted. Inspect Silo
   objects server-side, download through a bounded stream to a controlled
   temporary file, and use FFprobe metadata checks only. Promote accepted
   content with an ETag-conditioned copy and verify the destination.
6. **Authoritative completion:** Claim work with a two-minute, UUID-token-fenced
   Processing Lease; do not hold a database transaction during Storage or
   FFprobe operations. In one final PostgreSQL transaction, verify Lease
   ownership, set `Enrollment.videoKey`, mark the Intent `VERIFIED`, and use
   the existing Enrollment State Machine to complete the video step. The
   successful transaction is the acceptance point. The empty-body placeholder
   must no longer complete an Enrollment.
7. **Recovery and cleanup:** Infrastructure errors remain retryable. Finalize
   retries recover prior work using a stable final key and an Intent-bound
   object marker, subject to the marker and Silo behavior being verified.
   Delete staging only after the database commit; failed deletion is logged
   without undoing verification. Configure a seven-day lifecycle expiry for
   `staging/`. Provide a dry-run-by-default operator reconciliation command
   with separate privileged credentials.
8. **Web integration:** Add live camera/microphone recording and direct upload
   to the existing Enrollment flow only after API and Storage contracts are
   stable. Do not allow file selection or local-only completion.

### Options Considered

- **Proxy video through NestJS:** rejected — it routes large untrusted bodies
  through the API and conflicts with the approved direct-upload architecture.
- **Public object access or browser writes to final keys:** rejected — final
  objects must remain private and backend-verified.
- **Two Buckets in version one:** rejected — the approved deployment uses one
  Bucket and prefix separation; migration to a quarantine and final Bucket is
  deferred.
- **Mandatory Silo startup dependency:** rejected — unrelated API operations
  must remain available while optional Storage is unavailable.
- **Full decode or transcoding:** deferred — version one uses FFprobe metadata
  only.

### Rationale

Direct Presigned POST keeps video transfer out of NestJS. Separate prefixes,
least-privilege credentials, server-side media checks, conditional promotion,
and a token-fenced database commit make the final database reference the
authoritative proof of acceptance. The Enrollment row lock and transactional
quotas preserve concurrency behavior in PostgreSQL without a second quota
store.

### Security and Operational Assessment

- Uploaded media, declared MIME type, and browser behavior are untrusted.
- Never log challenge codes, credentials, signed fields, or raw FFprobe output.
- Use fixed FFprobe arguments, bounded runtime/output, a 15-second timeout, and
  cleanup temporary files on every path.
- Use 30-second per-operation Storage deadlines. Do not retry ambiguous
  database writes or copy operations without checking persisted/object state.
- The spoken code is a manual review marker, not liveness detection.
- Silo is development-only; AGPL-3.0 implications must be reviewed before any
  production adoption.
- The developer approved the evaluated SDKs, FFmpeg 9.1 source runtime, and
  pinned Silo release on 2026-12-02. FFmpeg's signature and key fingerprint
  were verified. Docker Hub currently returns HTTP 403 for the approved image,
  so Silo behavior and storage compatibility remain unverified.

### Consequences

- The feature adds two PostgreSQL entities, API routes, S3 integration,
  metadata validation, frontend recording, and development Silo operations.
- Staging objects expire after seven days; verified `videos/` objects have no
  automatic expiration.
- Production deployment, retention, encryption-at-rest, backup, disaster
  recovery, automated liveness, full media decoding, background workers, and
  the two-Bucket architecture remain deferred.

### Approved Lifecycle and Recovery Contracts

The developer approved these choices on 2026-12-02:

- While an Intent is `PENDING` or `PROCESSING`, requesting a new Challenge
  returns HTTP 409. An expired Presigned POST for a still-valid `PENDING`
  Intent is refreshed for the same key without consuming another attempt.
- Finalization verifies Silo `LastModified` precision and rejects timestamps
  that fall within a measured safety margin around policy expiry. The copied
  final object carries server-set `x-amz-meta-enrollment-video-intent-id`
  metadata to identify the Intent during recovery. Do not rely on either
  behavior until verified against the pinned image.
- Permanently invalid media transitions to `FAILED`; the API makes a bounded
  staging-delete attempt, and the seven-day staging lifecycle rule covers
  failed deletion. The API does not provision storage; operator-only setup
  uses credentials separate from the API Service Account.
- The confirmed development browser origin is `http://localhost:3000`.

No additional database constraints or indexes are approved. Silo timestamp
precision, conditional copy, metadata replacement, policy behavior, and
provisioning commands remain implementation verification gates because the
approved image pull returned HTTP 403.

### References

- Master prompt and Phase 0 record: `prompts/_073-enrollment-video-verification.md`.
- ADR-027 (PostgreSQL), ADR-029 (BaseEntity), ADR-030 (UTC timestamps),
  ADR-033 (migration governance), ADR-039 (idempotency), ADR-041/042
  (Enrollment data model), ADR-045/048 (Enrollment authentication context).
- `DEFERRED.md`, "Mandated by Enrollment Video Verification (prompt `_073`)".

## ADR-054: Enrollment Video Dependencies and FFprobe Runtime

- **Status:** Accepted
- **Date:** 2026-12-02

### Context

ADR-053 approves the direct-to-Silo Enrollment video flow. Phase 1 evaluated
the SDK packages, media-probing runtime, and exact development Silo image
before integration.

### Decision

1. **S3 client:** use `@aws-sdk/client-s3` at the latest verified stable
   release, `3.1182.0` as of 2026-12-02. It is the official modular SDK client,
   declares Apache-2.0, supports Node.js `>=20`, and fits this Node 24 API.
   Snyk reports no direct vulnerability for this release; that check does not
   cover its resolved transitive dependencies.
2. **Presigned POST:** use `@aws-sdk/s3-presigned-post` at `3.1149.0`, the
   latest release confirmed by registry search on 2026-12-02. It is the
   official AWS SDK v3 helper and Apache-2.0. The newest package-specific
   vulnerability result available during evaluation covered an older release.
   The installed lockfile tree was audited: registry returned six advisories,
   all through pre-existing API dependencies and none through the AWS SDK
   packages. This result is point-in-time and is not proof of a clean graph.
3. **FFprobe:** prefer the official FFmpeg `9.1` source release, with its
   upstream signature verified and a minimal metadata-only build, over the
   Debian Bookworm/Trixie `ffmpeg` packages. Debian's packaged branches are
   older than 9.1, and Debian's tracker currently lists parser and resource
   exhaustion advisories affecting FFmpeg versions through 9.0.2. FFmpeg source
   is LGPL-2.1-or-later by default, with optional GPL components; keep GPL and
   nonfree options disabled. The 9.1 tarball signature verified against the
   FFmpeg release key fingerprint
   `FCF986EA15E6E293A5644F10B4322F04D67658D8`; SHA-256 is
   `1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433`.
   Build flags, supported demuxers/codecs, and post-build advisory status
   remain to be verified before relying on this runtime. Treat media as
   hostile and bound the child process even with a reduced build.
4. **Development Silo:** use the explicitly approved
   `docker.io/pgsty/silo:RELEASE.2026-11-12T00-00-00Z` image. The release page
   publishes a multi-architecture `linux/amd64` and `linux/arm64` manifest
   digest `sha256:c20d112390b9a9ce8c11b8af95ad35bcaa62f4759663c09c936cd8d2b511f329`.
   Silo is AGPL-3.0-or-later. Keep it development-only; production adoption
   needs a separate license review. The approved tag and digest were verified
   against the publisher's release notes. Pulling it from Docker Hub returned
   HTTP 403, so local runtime behavior remains unverified and integration is
   blocked until the approved image is reachable.

### Security and Supply-Chain Limits

- The SDK adds a material transitive tree. `pnpm audit --prod` reported six
  advisories in pre-existing API dependencies, including a Critical
  `cross-spawn` advisory through `argon2 > cross-env`; the AWS SDK packages do
  not appear in any advisory path. The full API dependency graph is not
  vulnerability-free.
- FFmpeg's upstream release signature and key fingerprint were verified.
  The minimal build recipe and supported demuxers/codecs are still unverified.
- The Silo release includes recent security fixes, but its AGPL license and
  release provenance remain relevant; use its published digest rather than a
  floating tag and do not modify the image.

### Implementation Gate

The developer approved these evaluated choices on 2026-12-02. The SDK
packages are installed, and FFmpeg 9.1's signature is verified. Complete and
verify the minimal FFprobe build before relying on it. Silo integration
remains blocked by the registry's HTTP 403; do not substitute an unapproved
image. Do not treat point-in-time package checks as proof that the resolved
graph is vulnerability-free.

### References

- AWS SDK S3 packages and releases: <https://github.com/aws/aws-sdk-js-v3>,
  <https://www.npmjs.com/package/@aws-sdk/client-s3>,
  <https://www.npmjs.com/package/@aws-sdk/s3-presigned-post>.
- AWS SDK Node.js compatibility:
  <https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/setting-up.html>.
- FFmpeg release, licensing, and security pages: <https://ffmpeg.org/download.html>,
  <https://ffmpeg.org/legal.html>, <https://ffmpeg.org/security.html>.
- Debian FFmpeg status: <https://tracker.debian.org/pkg/ffmpeg>.
- Silo release and license: <https://github.com/pgsty/silo/releases>,
  <https://github.com/pgsty/silo/blob/main/COMPLIANCE.md>.
