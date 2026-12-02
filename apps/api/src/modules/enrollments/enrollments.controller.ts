import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Idempotent } from '@nestjs/idempotency';
import { seconds, Throttle } from '@nestjs/throttler';

import { DeferredRateLimit } from '#src/shared/throttler/deferred-rate-limit.decorator.js';
import { DeferredRateLimitInterceptor } from '#src/shared/throttler/deferred-rate-limit.interceptor.js';
import { ZodValidationPipe } from '#src/shared/pipes/zod-validation.pipe.js';

import { AppHttpException } from '#errors/app-http.exception.js';
import { ErrorCode } from '#errors/error.code.js';
import { I18nService } from '@nestjs/i18n';

import {
  challengeIdempotentOptions,
  videoChallengeIdempotentOptions,
  videoFinalizeIdempotentOptions,
  videoIntentIdempotentOptions,
} from './enrollments.idempotency.js';
import type { ChallengeRequestBody, VerifyRequestBody } from './enrollments.schema.js';
import {
  challengeRequestSchema,
  verifyRequestSchema,
  videoPublicIdSchema,
} from './enrollments.schema.js';
import {
  birthDateStepSchema,
  fullNameStepSchema,
  nationalCodeStepSchema,
  occupationStepSchema,
  passwordStepSchema,
  referralCodeStepSchema,
  usernameStepSchema,
  videoUploadIntentSchema,
} from './enrollments.schema.js';
import type {
  NationalCodeStepBody,
  FullNameStepBody,
  BirthDateStepBody,
  ReferralCodeStepBody,
  UsernameStepBody,
  PasswordStepBody,
  OccupationStepBody,
  VideoUploadIntentBody,
  StepSubmissionResponse,
} from './enrollments.schema.js';
import { EnrollmentsService } from './services/enrollments.service.js';
import { EnrollmentVideoService } from './services/enrollment-video.service.js';
import { EnrollmentVideoFinalizationService } from './services/enrollment-video-finalization.service.js';
import { EnrollmentAuthGuard } from './guards/enrollment-auth.guard.js';
import { RequireEnrollmentScope } from './decorators/require-enrollment-scope.decorator.js';
import { getEnrollmentId, getEnrollmentPublicId } from './context/enrollment-access.context.js';

import {
  SwaggerRequestEnrollmentChallenge,
  SwaggerVerifyEnrollmentChallenge,
  SwaggerSubmitNationalCode,
  SwaggerSubmitFullName,
  SwaggerSubmitBirthDate,
  SwaggerSubmitReferralCode,
  SwaggerSubmitUsername,
  SwaggerSubmitPassword,
  SwaggerSubmitOccupation,
  SwaggerCreateEnrollmentVideoChallenge,
  SwaggerCreateEnrollmentVideoUploadIntent,
  SwaggerFinalizeEnrollmentVideoUpload,
  SwaggerGetEnrollmentProgress,
  SwaggerGetOccupationCatalog,
} from './enrollments.swagger.js';

@ApiTags('enrollments')
@Controller('enrollments')
export class EnrollmentsController {
  constructor(
    private readonly enrollmentsService: EnrollmentsService,
    private readonly enrollmentVideoService: EnrollmentVideoService,
    private readonly enrollmentVideoFinalizationService: EnrollmentVideoFinalizationService,
    private readonly i18n: I18nService,
  ) {}

  /**
   * Verifies the request path's `publicId` matches the enrollment bound to the
   * verified opaque token (ENR-SEC-001): the path identifier is never proof of
   * authorization, so a mismatch throws a generic 403 `AppHttpException` —
   * never a plain `Error` that surfaces as a distinguishable 500.
   */
  private assertOwnership(publicId: string): string {
    const enrollmentId = getEnrollmentId();
    const authPublicId = getEnrollmentPublicId();
    if (!enrollmentId || !authPublicId || authPublicId !== publicId) {
      throw new AppHttpException(
        ErrorCode.Forbidden,
        this.i18n.t('errors.details.forbidden'),
        HttpStatus.FORBIDDEN,
      );
    }
    return enrollmentId;
  }

  @Post('challenge')
  @DeferredRateLimit()
  @Throttle({ short: { limit: 2, ttl: seconds(120) } })
  @UseInterceptors(DeferredRateLimitInterceptor)
  @Idempotent(challengeIdempotentOptions)
  @HttpCode(HttpStatus.ACCEPTED)
  @SwaggerRequestEnrollmentChallenge()
  requestChallenge(
    @Body(new ZodValidationPipe(challengeRequestSchema)) body: ChallengeRequestBody,
  ): Promise<void> {
    return this.enrollmentsService.requestChallenge(body.phoneNumber);
  }

  // SECURITY REVIEW [ENR-SEC-018]: verify endpoint has @Throttle but no
  // @DeferredRateLimit - the rate limit runs immediately, not after
  // idempotency (verify has no @Idempotent). This is intentional since verify
  // is not idempotent, but means each verify attempt consumes quota even on
  // replay (which shouldn't happen without idempotency). The per-IP throttle
  // (5/120s) is the primary DoS defense here.
  @Post('verify')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ short: { limit: 5, ttl: seconds(120) } })
  @Header('Cache-Control', 'no-store')
  @SwaggerVerifyEnrollmentChallenge()
  verify(
    @Body(new ZodValidationPipe(verifyRequestSchema)) { phoneNumber, otp }: VerifyRequestBody,
  ) {
    return this.enrollmentsService.verifyChallenge(phoneNumber, otp);
  }

  @Get(':publicId/progress')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:progress')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerGetEnrollmentProgress()
  async getProgress(@Param('publicId') publicId: string): Promise<StepSubmissionResponse> {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentsService.getProgress(enrollmentId) as Promise<StepSubmissionResponse>;
  }

  // ---- Step Submission Endpoints ----

  // Per-IP rate limit for step submission: 20 requests per 120 seconds.
  // This is intentionally generous to allow form completion while providing
  // basic DoS protection. The actual attempt limits for OTP verification are
  // enforced in Redis; step submission limits guard the HTTP surface.
  private static readonly STEP_RATE_LIMIT = { limit: 20, ttl: seconds(120) };

  @Post(':publicId/step/national-code')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerSubmitNationalCode()
  async submitNationalCode(
    @Param('publicId') publicId: string,
    @Body(new ZodValidationPipe(nationalCodeStepSchema)) body: NationalCodeStepBody,
  ): Promise<StepSubmissionResponse> {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentsService.submitStep(
      enrollmentId,
      'NATIONAL_CODE',
      new Date(),
      (enrollment) => {
        enrollment.nationalCode = body.nationalCode;
      },
    );
  }

  @Post(':publicId/step/full-name')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerSubmitFullName()
  async submitFullName(
    @Param('publicId') publicId: string,
    @Body(new ZodValidationPipe(fullNameStepSchema)) body: FullNameStepBody,
  ): Promise<StepSubmissionResponse> {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentsService.submitStep(
      enrollmentId,
      'FULL_NAME',
      new Date(),
      (enrollment) => {
        enrollment.firstName = body.firstName;
        enrollment.lastName = body.lastName;
      },
    );
  }

  @Post(':publicId/step/birth-date')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerSubmitBirthDate()
  async submitBirthDate(
    @Param('publicId') publicId: string,
    @Body(new ZodValidationPipe(birthDateStepSchema)) body: BirthDateStepBody,
  ): Promise<StepSubmissionResponse> {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentsService.submitStep(
      enrollmentId,
      'BIRTH_DATE',
      new Date(),
      (enrollment) => {
        enrollment.birthDate = body.birthDate;
      },
    );
  }

  @Post(':publicId/step/referral-code')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerSubmitReferralCode()
  async submitReferralCode(
    @Param('publicId') publicId: string,
    @Body(new ZodValidationPipe(referralCodeStepSchema)) body: ReferralCodeStepBody,
  ): Promise<StepSubmissionResponse> {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentsService.submitStep(
      enrollmentId,
      'REFERRAL_CODE',
      new Date(),
      (enrollment) => {
        enrollment.referralCode = body.referralCode ?? null;
      },
    );
  }

  @Post(':publicId/step/username')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerSubmitUsername()
  async submitUsername(
    @Param('publicId') publicId: string,
    @Body(new ZodValidationPipe(usernameStepSchema)) body: UsernameStepBody,
  ): Promise<StepSubmissionResponse> {
    // The Zod schema already normalizes to lowercase (ADR-042).
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentsService.submitStep(
      enrollmentId,
      'USERNAME',
      new Date(),
      (enrollment) => {
        enrollment.username = body.username;
      },
    );
  }

  @Post(':publicId/step/password')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerSubmitPassword()
  async submitPassword(
    @Param('publicId') publicId: string,
    @Body(new ZodValidationPipe(passwordStepSchema)) body: PasswordStepBody,
  ): Promise<StepSubmissionResponse> {
    // Hash the password before passing to the service (DEFERRED _061 #3: SEC-02,
    // CWE-20 — client input never reaches password_hash column verbatim).
    const passwordHash = await this.enrollmentsService.hashPassword(body.password);
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentsService.submitStep(
      enrollmentId,
      'PASSWORD',
      new Date(),
      (enrollment) => {
        enrollment.passwordHash = passwordHash;
      },
    );
  }

  @Post(':publicId/step/occupation')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerSubmitOccupation()
  async submitOccupation(
    @Param('publicId') publicId: string,
    @Body(new ZodValidationPipe(occupationStepSchema)) body: OccupationStepBody,
  ): Promise<StepSubmissionResponse> {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentsService.submitOccupation(enrollmentId, body.occupation);
  }

  @Get('occupations')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerGetOccupationCatalog()
  async getOccupationCatalog(): Promise<{ title: string; category: string }[]> {
    return this.enrollmentsService.getOccupationCatalog();
  }

  @Post(':publicId/video-verification/challenges')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @DeferredRateLimit()
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @UseInterceptors(DeferredRateLimitInterceptor)
  @Idempotent(videoChallengeIdempotentOptions)
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerCreateEnrollmentVideoChallenge()
  async createVideoVerificationChallenge(@Param('publicId') publicId: string) {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentVideoService.createChallenge(enrollmentId);
  }

  @Post(':publicId/video-verification/challenges/:challengePublicId/upload-intent')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @DeferredRateLimit()
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @UseInterceptors(DeferredRateLimitInterceptor)
  @Idempotent(videoIntentIdempotentOptions)
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerCreateEnrollmentVideoUploadIntent()
  async createVideoUploadIntent(
    @Param('publicId') publicId: string,
    @Param('challengePublicId', new ZodValidationPipe(videoPublicIdSchema))
    challengePublicId: string,
    @Body(new ZodValidationPipe(videoUploadIntentSchema)) body: VideoUploadIntentBody,
  ) {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentVideoService.createUploadIntent(
      enrollmentId,
      challengePublicId,
      body.contentType,
      body.sizeBytes,
    );
  }

  @Post(':publicId/video-verification/upload-intents/:uploadIntentPublicId/finalize')
  @UseGuards(EnrollmentAuthGuard)
  @RequireEnrollmentScope('enrollment:advance')
  @DeferredRateLimit()
  @Throttle({ short: EnrollmentsController.STEP_RATE_LIMIT })
  @UseInterceptors(DeferredRateLimitInterceptor)
  @Idempotent(videoFinalizeIdempotentOptions)
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  @SwaggerFinalizeEnrollmentVideoUpload()
  async finalizeVideoUpload(
    @Param('publicId') publicId: string,
    @Param('uploadIntentPublicId', new ZodValidationPipe(videoPublicIdSchema))
    uploadIntentPublicId: string,
  ) {
    const enrollmentId = this.assertOwnership(publicId);
    return this.enrollmentVideoFinalizationService.finalize(enrollmentId, uploadIntentPublicId);
  }
}
