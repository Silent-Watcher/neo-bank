import { Injectable, Logger } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { I18nService } from '@nestjs/i18n';
import { ClsServiceManager } from 'nestjs-cls';
import { EntityManager } from '@mikro-orm/core';
import { Inject } from '@nestjs/common';

import { AppHttpException } from '#errors/app-http.exception.js';
import { ErrorCode } from '#errors/error.code.js';
import { RedisService } from '#redis/redis.service.js';
import { HttpStatus } from '@nestjs/common';

import {
  computeTokenDigest,
  isValidTokenFormat,
  type EnrollmentScope,
} from '#modules/enrollments/enrollments.token.js';
import { enrollmentTokenKey } from '#modules/enrollments/enrollments.token.keys.js';
import { ENROLLMENT_SCOPES_KEY } from '#modules/enrollments/decorators/require-enrollment-scope.decorator.js';
import {
  ENROLLMENT_ACCESS_KEY,
  type EnrollmentAccessContext,
} from '#modules/enrollments/context/enrollment-access.context.js';
import { Enrollment } from '#modules/enrollments/entities/enrollment.entity.js';
import { INCOMPLETE_ENROLLMENT_STATUSES } from '#modules/enrollments/enrollments.enums.js';

/**
 * Enrollment Authentication Guard (ADR-045, ADR-048).
 *
 * Protects enrollment endpoints by validating an opaque Bearer token.
 * Flow:
 * 1. Read Authorization header → require Bearer <token>
 * 2. Extract raw token → validate format → compute SHA-256 digest
 * 3. Redis: validateEnrollmentToken (atomic Lua)
 * 4. Check record structure, absolute expiration, required scope
 * 5. On success: populate Enrollment Access Context in CLS
 *
 * Never accepts tokens through query parameters, request body, or custom headers.
 * Only Authorization: Bearer <token> header is accepted.
 */
@Injectable()
export class EnrollmentAuthGuard implements CanActivate {
  private readonly logger = new Logger(EnrollmentAuthGuard.name);
  constructor(
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
    private readonly i18n: I18nService,
    private readonly reflector: Reflector,
    @Inject(EntityManager) private readonly em: EntityManager,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    // 1. Extract and validate Authorization header
    const authHeader = request.headers?.authorization;
    if (!authHeader || typeof authHeader !== 'string') {
      throw new AppHttpException(
        ErrorCode.Unauthorized,
        this.i18n.t('errors.details.unauthorized'),
        HttpStatus.UNAUTHORIZED,
      );
    }

    const [scheme, token] = authHeader.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new AppHttpException(
        ErrorCode.Unauthorized,
        this.i18n.t('errors.details.unauthorized'),
        HttpStatus.UNAUTHORIZED,
      );
    }

    // 2. Validate token format (defense in depth)
    if (!isValidTokenFormat(token)) {
      throw new AppHttpException(
        ErrorCode.EnrollmentTokenInvalid,
        this.i18n.t('errors.details.enrollmentTokenInvalid'),
        HttpStatus.UNAUTHORIZED,
      );
    }

    // 3. Compute SHA-256 digest for Redis lookup
    const tokenDigest = computeTokenDigest(token);
    const tokenKey = enrollmentTokenKey(tokenDigest);

    // 4. Get required scopes from route metadata
    const requiredScopes =
      this.reflector.get<string[]>(ENROLLMENT_SCOPES_KEY, context.getHandler()) ?? [];

    if (requiredScopes.length === 0) {
      // No scope required — this should not happen for protected endpoints
      throw new AppHttpException(
        ErrorCode.ApplicationError,
        this.i18n.t('errors.details.unexpected'),
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // 5. Validate token (checks existence, expiration, and first required scope)
    // The Lua script validates one scope; we check all required scopes in Node
    const primaryScope = requiredScopes[0];
    let validationResult;
    try {
      validationResult = await this.redisService.validateEnrollmentToken(tokenKey, primaryScope);
    } catch (error) {
      // ENR-SEC-003 fix: catch Redis errors explicitly, log internally,
      // throw AppHttpException(ServiceUnavailable) with localized detail.
      this.logger?.error?.({ err: error }, 'Redis error during token validation');
      throw new AppHttpException(
        ErrorCode.ServiceUnavailable,
        this.i18n.t('errors.details.serviceUnavailable'),
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    // 6. Handle validation results
    if (validationResult.status === 'redis_error') {
      throw new AppHttpException(
        ErrorCode.ServiceUnavailable,
        this.i18n.t('errors.details.serviceUnavailable'),
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    if (validationResult.status === 'not_found' || validationResult.status === 'expired') {
      throw new AppHttpException(
        ErrorCode.EnrollmentTokenExpired,
        this.i18n.t('errors.details.enrollmentTokenExpired'),
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (validationResult.status === 'insufficient_scope') {
      throw new AppHttpException(
        ErrorCode.EnrollmentScopeInsufficient,
        this.i18n.t('errors.details.enrollmentScopeInsufficient'),
        HttpStatus.FORBIDDEN,
      );
    }

    // 7. Verify all required scopes are present (defense in depth)
    const tokenScopes = validationResult.scopes as readonly EnrollmentScope[];
    for (const requiredScope of requiredScopes) {
      if (!tokenScopes.includes(requiredScope as EnrollmentScope)) {
        throw new AppHttpException(
          ErrorCode.EnrollmentScopeInsufficient,
          this.i18n.t('errors.details.enrollmentScopeInsufficient'),
          HttpStatus.FORBIDDEN,
        );
      }
    }

    // 8. Populate Enrollment Access Context in CLS
    // Fetch the enrollment's publicId for ownership verification
    const enrollment = await this.em.findOne(Enrollment, {
      id: validationResult.enrollmentId,
    });
    if (!enrollment) {
      // Token valid in Redis but enrollment row missing (e.g., manual DB cleanup,
      // cross-store inconsistency). Fail closed with 401 instead of 500.
      throw new AppHttpException(
        ErrorCode.EnrollmentTokenExpired,
        this.i18n.t('errors.details.enrollmentTokenExpired'),
        HttpStatus.UNAUTHORIZED,
      );
    }

    // ENR-SEC-004/008 fix: guard validates token in Redis but never checks
    // the enrollment's current DB status (EXPIRED/REJECTED/APPROVED). A token
    // for a terminal-state enrollment passes until its own TTL. Fail closed on
    // stale status so operations never map state-machine errors for callers
    // whose enrollment is no longer receptive.
    if (!INCOMPLETE_ENROLLMENT_STATUSES.has(enrollment.status)) {
      throw new AppHttpException(
        ErrorCode.EnrollmentTokenExpired,
        this.i18n.t('errors.details.enrollmentTokenExpired'),
        HttpStatus.UNAUTHORIZED,
      );
    }

    const enrollmentAccessContext: EnrollmentAccessContext & { publicId: string } = {
      enrollmentId: validationResult.enrollmentId,
      publicId: enrollment.publicId,
      scopes: tokenScopes,
    };

    // Set on the existing request context (not runWith) so it persists for the
    // rest of the request. Using runWith() with a sync callback creates a
    // nested context that exits before the controller runs.
    const cls = ClsServiceManager.getClsService();
    cls.set(ENROLLMENT_ACCESS_KEY, enrollmentAccessContext);

    return true;
  }
}
