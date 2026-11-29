import { SetMetadata } from '@nestjs/common';

/**
 * Metadata key for required enrollment scopes.
 * Used by EnrollmentAuthGuard to validate token scopes.
 */
export const ENROLLMENT_SCOPES_KEY = 'enrollment:scopes';

/**
 * Decorator to declare the required enrollment scope(s) for an endpoint.
 * The EnrollmentAuthGuard reads this metadata and validates the token's scopes.
 *
 * @example
 * @RequireEnrollmentScope('enrollment:progress')
 * @Get(':publicId/progress')
 * async getProgress(...) { ... }
 *
 * @example
 * @RequireEnrollmentScope('enrollment:advance')
 * @Post(':publicId/step/:stepName')
 * async submitStep(...) { ... }
 */
export function RequireEnrollmentScope(...scopes: string[]) {
  return SetMetadata(ENROLLMENT_SCOPES_KEY, scopes);
}
