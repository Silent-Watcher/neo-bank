import { HttpStatus } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { ErrorCode } from '#errors/error.code.js';
import { Enrollment } from '#modules/enrollments/entities/enrollment.entity.js';
import {
  ENROLLMENT_INITIAL_STATUS,
  ENROLLMENT_INITIAL_STEP,
  ENROLLMENT_STATUS_EXPIRED,
  ENROLLMENT_STEP_COMPLETED,
  ENROLLMENT_TTL_MS,
  type EnrollmentStatus,
  type EnrollmentStep,
} from '#modules/enrollments/enrollments.enums.js';

import { EnrollmentStateMachineError } from './enrollment-state-machine.error.js';
import {
  ENROLLMENT_LEGAL_TRANSITIONS,
  EnrollmentStateMachine,
} from './enrollment-state-machine.service.js';

// Table-driven unit tests for the pure domain state machine: deterministic clock (NOW passed explicitly), no
// database, no Redis. The machine is constructed directly — it has no
// dependencies to inject.

const NOW = new Date('2026-01-01T00:00:00.000Z');

interface EnrollmentFixture {
  status: EnrollmentStatus;
  currentStep: EnrollmentStep;
  expiresAt: Date;
}

function makeEnrollment(fixture: Partial<EnrollmentFixture> = {}): Enrollment {
  const enrollment = new Enrollment();
  enrollment.phoneNumber = '09123456789';
  enrollment.status = fixture.status ?? ENROLLMENT_INITIAL_STATUS;
  enrollment.currentStep = fixture.currentStep ?? ENROLLMENT_INITIAL_STEP;
  enrollment.expiresAt = fixture.expiresAt ?? new Date(NOW.getTime() + ENROLLMENT_TTL_MS);
  return enrollment;
}

describe('Legal transition table', () => {
  it('declares exactly the approved transition table', () => {
    // Act & Assert — the table is the independent oracle: every status has
    // an entry, and every target not listed is illegal.
    // ENR-SEC-009 fix: INITIAL→PENDING_REVIEW is now legal (VIDEO_VERIFICATION
    // completion from INITIAL transitions directly to PENDING_REVIEW).
    expect(ENROLLMENT_LEGAL_TRANSITIONS).toEqual({
      INITIAL: ['IN_PROGRESS', 'PENDING_REVIEW', 'EXPIRED'],
      IN_PROGRESS: ['PENDING_REVIEW', 'EXPIRED'],
      PENDING_REVIEW: [],
      REJECTED: [],
      APPROVED: [],
      EXPIRED: [],
    });
  });
});

// ---- Security regression tests (ENR-SEC findings) ----

describe('Security regressions (ENR-SEC findings)', () => {
  describe('ENR-SEC-011: expired condition unified to single 410 status', () => {
    it('returns 410 for just-expired enrollment (expireIfDue transitions)', () => {
      const machine = new EnrollmentStateMachine();
      const enrollment = makeEnrollment({
        status: ENROLLMENT_INITIAL_STATUS,
        expiresAt: new Date(NOW.getTime() - 1000),
      });

      expect(() =>
        machine.executeStep(enrollment, ENROLLMENT_INITIAL_STEP, NOW, () => undefined),
      ).toThrowError(EnrollmentStateMachineError);
      let caughtError: Error | null = null;
      try {
        machine.executeStep(enrollment, ENROLLMENT_INITIAL_STEP, NOW, () => undefined);
      } catch (e) {
        caughtError = e as Error;
      }
      expect(caughtError).toBeInstanceOf(EnrollmentStateMachineError);
      expect((caughtError as EnrollmentStateMachineError).status).toBe(HttpStatus.GONE);
      expect((caughtError as EnrollmentStateMachineError).code).toBe(ErrorCode.EnrollmentExpired);
    });

    it('returns 410 for already-EXPIRED enrollment (lazy expiration already ran)', () => {
      const machine = new EnrollmentStateMachine();
      const enrollment = makeEnrollment({
        status: ENROLLMENT_STATUS_EXPIRED,
        currentStep: ENROLLMENT_STEP_COMPLETED,
      });

      expect(() =>
        machine.executeStep(enrollment, ENROLLMENT_INITIAL_STEP, NOW, () => undefined),
      ).toThrowError(EnrollmentStateMachineError);
      let caughtError: Error | null = null;
      try {
        machine.executeStep(enrollment, ENROLLMENT_INITIAL_STEP, NOW, () => undefined);
      } catch (e) {
        caughtError = e as Error;
      }
      expect(caughtError).toBeInstanceOf(EnrollmentStateMachineError);
      expect((caughtError as EnrollmentStateMachineError).status).toBe(HttpStatus.GONE);
      expect((caughtError as EnrollmentStateMachineError).code).toBe(ErrorCode.EnrollmentExpired);
    });
  });

  describe('ENR-SEC-012: COMPLETED step rejected with 409 before future-step check', () => {
    it('rejects submitting COMPLETED as a step with 409', () => {
      const machine = new EnrollmentStateMachine();
      const enrollment = makeEnrollment({
        status: ENROLLMENT_INITIAL_STATUS,
        currentStep: ENROLLMENT_INITIAL_STEP,
      });

      expect(() =>
        machine.executeStep(enrollment, ENROLLMENT_STEP_COMPLETED, NOW, () => undefined),
      ).toThrowError(EnrollmentStateMachineError);
      let caughtError: Error | null = null;
      try {
        machine.executeStep(enrollment, ENROLLMENT_STEP_COMPLETED, NOW, () => undefined);
      } catch (e) {
        caughtError = e as Error;
      }
      expect(caughtError).toBeInstanceOf(EnrollmentStateMachineError);
      expect((caughtError as EnrollmentStateMachineError).status).toBe(HttpStatus.CONFLICT);
      expect((caughtError as EnrollmentStateMachineError).code).toBe(
        ErrorCode.EnrollmentStepNotAllowed,
      );
    });
  });
});
