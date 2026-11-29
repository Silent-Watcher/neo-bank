import { HttpStatus } from '@nestjs/common';
import { ClsServiceManager } from 'nestjs-cls';

import { AppHttpException } from '#errors/app-http.exception.js';
import { ErrorCode } from '#errors/error.code.js';

/**
 * The enrollment access context established after successful token validation.
 * Separate from ActorContext (audit attribution) — this represents the
 * authorization boundary for enrollment operations (ADR-048).
 */
export interface EnrollmentAccessContext {
  readonly enrollmentId: string; // internal BIGINT id as string
  readonly publicId: string; // uuidv7
  readonly scopes: readonly EnrollmentScope[];
}

export type EnrollmentScope = 'enrollment:progress' | 'enrollment:advance';

// Symbol store key (ADR-048): the enrollment access context rides the shared
// CLS service (nestjs-cls) under a symbol key instead of an untyped string
// key, so every read/write stays type-checked without assertions. Symbol keys
// are excluded from serialization and cannot collide with other store users.
const ENROLLMENT_ACCESS_KEY = Symbol('enrollmentAccess');
export { ENROLLMENT_ACCESS_KEY };

/**
 * Bridge to the shared CLS service for non-DI consumers.
 * The service exists from module load (`ClsServiceManager` backs it with a
 * globalThis ALS instance) and reads return `null`/`undefined` when no context
 * is open.
 */
function activeCls() {
  const cls = ClsServiceManager.getClsService();
  return cls.isActive() ? cls : null;
}

/**
 * Runs `callback` inside a fresh enrollment access context
 * (nested contexts shadow, not merge).
 */
export function runWithEnrollmentAccessContext<T>(
  context: EnrollmentAccessContext,
  callback: () => T,
): T {
  return ClsServiceManager.getClsService().runWith({ [ENROLLMENT_ACCESS_KEY]: context }, callback);
}

/**
 * Gets the current enrollment access context, or `undefined` when no context
 * is open or the context has not been populated by the authentication guard.
 */
export function getEnrollmentAccessContext(): EnrollmentAccessContext | undefined {
  const cls = activeCls();
  if (cls === null) {
    return undefined;
  }
  const context: unknown = cls.get(ENROLLMENT_ACCESS_KEY);
  if (context === undefined) {
    return undefined;
  }
  // Type narrowing: we trust the guard to populate correctly
  return context as EnrollmentAccessContext;
}

/**
 * Gets the current enrollment access context, throwing if missing.
 * Use this in services that require the authenticated enrollment context.
 * Throws AppHttpException(401) so the global filter maps it consistently
 * instead of a generic 500.
 */
export function getEnrollmentAccessOrFail(): EnrollmentAccessContext {
  const context = getEnrollmentAccessContext();
  if (context === undefined) {
    throw new AppHttpException(
      ErrorCode.Unauthorized,
      'Enrollment access context not available.',
      HttpStatus.UNAUTHORIZED,
    );
  }
  return context;
}

/**
 * Gets the authenticated enrollment's internal ID, or `null` if missing.
 */
export function getEnrollmentId(): string | null {
  return getEnrollmentAccessContext()?.enrollmentId ?? null;
}

/**
 * Gets the authenticated enrollment's public ID, or `null` if missing.
 */
export function getEnrollmentPublicId(): string | null {
  const context = getEnrollmentAccessContext();
  if (!context || typeof (context as { publicId?: string }).publicId !== 'string') {
    return null;
  }
  return (context as { publicId: string }).publicId;
}

/**
 * Checks if the current context has the required scope.
 */
export function hasEnrollmentScope(scope: EnrollmentScope): boolean {
  const context = getEnrollmentAccessContext();
  if (!context) {
    return false;
  }
  return context.scopes.includes(scope);
}
