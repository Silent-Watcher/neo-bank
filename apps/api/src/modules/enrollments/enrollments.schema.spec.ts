import { describe, expect, it } from 'vitest';
import type { ZodType, z } from 'zod';
import {
  birthDateStepSchema,
  challengeRequestSchema,
  fullNameStepSchema,
  nationalCodeStepSchema,
  occupationStepSchema,
  passwordStepSchema,
  referralCodeStepSchema,
  usernameStepSchema,
  verifyRequestSchema,
  videoUploadIntentSchema,
  videoPublicIdSchema,
} from './enrollments.schema.js';

// Parses with the request schema, failing the test when the schema rejects.
function parseValid<S extends ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new Error(`Expected the schema to accept ${JSON.stringify(input)}.`);
  }
  return result.data;
}

// Expects the schema to reject the input and returns the issue messages.
function parseIssues(schema: ZodType, input: unknown): string[] {
  const result = schema.safeParse(input);
  if (result.success) {
    throw new Error(`Expected the schema to reject ${JSON.stringify(input)}.`);
  }
  return result.error.issues.map((issue) => issue.message);
}

describe('videoUploadIntentSchema', () => {
  it('accepts supported MIME types and bounded integer sizes only', () => {
    expect(
      parseValid(videoUploadIntentSchema, { contentType: 'video/webm', sizeBytes: 1 }),
    ).toEqual({
      contentType: 'video/webm',
      sizeBytes: 1,
    });
    expect(
      parseIssues(videoUploadIntentSchema, { contentType: 'video/quicktime', sizeBytes: 1 }),
    ).toHaveLength(1);
    expect(
      parseIssues(videoUploadIntentSchema, { contentType: 'video/mp4', sizeBytes: 0 }),
    ).toHaveLength(1);
    expect(
      parseIssues(videoUploadIntentSchema, {
        contentType: 'video/mp4',
        sizeBytes: 20 * 1024 * 1024 + 1,
      }),
    ).toHaveLength(1);
    expect(
      parseIssues(videoUploadIntentSchema, { contentType: 'video/mp4', sizeBytes: 1.5 }),
    ).toHaveLength(1);
  });
});

describe('videoPublicIdSchema', () => {
  it('accepts UUIDs and rejects malformed route identifiers', () => {
    expect(videoPublicIdSchema.safeParse('018f4b2e-7c0a-7d3f-a5b9-1e2c3d4f5a6b').success).toBe(
      true,
    );
    expect(videoPublicIdSchema.safeParse('not-a-uuid').success).toBe(false);
  });
});

describe('challengeRequestSchema', () => {
  it('accepts a canonical Iranian mobile number unchanged', () => {
    // Arrange
    const input = { phoneNumber: '09123456789' };

    // Act
    const result = parseValid(challengeRequestSchema, input);

    // Assert
    expect(result).toEqual(input);
  });

  it('normalizes a +98 country code to the national format', () => {
    // Arrange + Act
    const result = parseValid(challengeRequestSchema, { phoneNumber: '+989123456789' });

    // Assert
    expect(result.phoneNumber).toBe('09123456789');
  });

  it('normalizes a 0098 country code to the national format', () => {
    // Arrange + Act
    const result = parseValid(challengeRequestSchema, { phoneNumber: '00989123456789' });

    // Assert
    expect(result.phoneNumber).toBe('09123456789');
  });

  it('normalizes a bare 98 country code without the plus sign', () => {
    // Arrange + Act
    const result = parseValid(challengeRequestSchema, { phoneNumber: '989123456789' });

    // Assert
    expect(result.phoneNumber).toBe('09123456789');
  });

  it('normalizes a number with the leading zero omitted', () => {
    // Arrange + Act
    const result = parseValid(challengeRequestSchema, { phoneNumber: '9123456789' });

    // Assert
    expect(result.phoneNumber).toBe('09123456789');
  });

  it('trims surrounding whitespace before normalizing', () => {
    // Arrange + Act
    const result = parseValid(challengeRequestSchema, { phoneNumber: '  09123456789  ' });

    // Assert
    expect(result.phoneNumber).toBe('09123456789');
  });

  it('rejects landline numbers', () => {
    // Arrange + Act
    const issues = parseIssues(challengeRequestSchema, { phoneNumber: '02112345678' });

    // Assert
    expect(issues).toHaveLength(1);
  });

  it('rejects numbers that are the wrong length after normalization', () => {
    // Arrange
    const inputs = ['0912345678', '091234567890', '912345678'];

    // Act + Assert
    for (const phoneNumber of inputs) {
      expect(parseIssues(challengeRequestSchema, { phoneNumber })).toHaveLength(1);
    }
  });

  it('rejects letters, internal spaces and special characters', () => {
    // Arrange
    const inputs = ['0912abc6789', '0912 345 678', '09123456789!'];

    // Act + Assert
    for (const phoneNumber of inputs) {
      expect(parseIssues(challengeRequestSchema, { phoneNumber })).toHaveLength(1);
    }
  });

  it('rejects an empty or whitespace-only phone number', () => {
    // Arrange + Act + Assert
    expect(parseIssues(challengeRequestSchema, { phoneNumber: '' })).toHaveLength(1);
    expect(parseIssues(challengeRequestSchema, { phoneNumber: '   ' })).toHaveLength(1);
  });

  it('rejects a missing or non-string phone number', () => {
    // Arrange + Act + Assert
    expect(parseIssues(challengeRequestSchema, {})).toHaveLength(1);
    expect(parseIssues(challengeRequestSchema, { phoneNumber: 9123456789 })).toHaveLength(1);
  });

  it('reports a meaningful issue for an invalid phone number', () => {
    // Arrange + Act
    const issues = parseIssues(challengeRequestSchema, { phoneNumber: '0912345678' });

    // Assert — the message is a translation-key reference (resolved for the
    // request locale by ZodValidationPipe, asserted in e2e).
    expect(issues[0]).toContain('validation.phoneNumber');
  });
});

describe('verifyRequestSchema', () => {
  it('accepts a canonical phone number and six-digit OTP unchanged', () => {
    // Arrange
    const input = { phoneNumber: '09123456789', otp: '048391' };

    // Act
    const result = parseValid(verifyRequestSchema, input);

    // Assert
    expect(result).toEqual(input);
  });

  it('normalizes the phone number and preserves the OTP verbatim', () => {
    // Arrange & Act
    const result = parseValid(verifyRequestSchema, {
      phoneNumber: '+989123456789',
      otp: '000001',
    });

    // Assert
    expect(result.phoneNumber).toBe('09123456789');
    expect(result.otp).toBe('000001');
  });

  it('rejects OTPs that are not an exact six-digit numeric string', () => {
    // Arrange
    const invalidOtps = ['48391', '4839211', '48392a', '48 3921', '', 483_921];

    // Act + Assert
    for (const otp of invalidOtps) {
      expect(parseIssues(verifyRequestSchema, { phoneNumber: '09123456789', otp })).toHaveLength(1);
    }
  });

  it('rejects an invalid phone number', () => {
    // Arrange & Act
    const issues = parseIssues(verifyRequestSchema, { phoneNumber: '02112345678', otp: '483921' });

    // Assert
    expect(issues).toHaveLength(1);
  });

  it('rejects missing fields', () => {
    // Arrange & Act
    const missingPhone = parseIssues(verifyRequestSchema, { otp: '483921' });
    const missingOtp = parseIssues(verifyRequestSchema, { phoneNumber: '09123456789' });

    // Assert
    expect(missingPhone).toHaveLength(1);
    expect(missingOtp).toHaveLength(1);
  });
});

describe('fullNameStepSchema', () => {
  it('accepts a canonical name unchanged', () => {
    // Arrange
    const input = { firstName: 'علی', lastName: 'نظری' };

    // Act
    const result = parseValid(fullNameStepSchema, input);

    // Assert
    expect(result).toEqual(input);
  });

  it('trims surrounding whitespace', () => {
    // Arrange & Act
    const result = parseValid(fullNameStepSchema, {
      firstName: '  علی  ',
      lastName: '\tنظری\n',
    });

    // Assert
    expect(result).toEqual({ firstName: 'علی', lastName: 'نظری' });
  });

  it('collapses repeated spaces to one', () => {
    // Arrange & Act
    const result = parseValid(fullNameStepSchema, {
      firstName: 'علی   رضا',
      lastName: 'نظری\u3000مقدم',
    });

    // Assert
    expect(result).toEqual({ firstName: 'علی رضا', lastName: 'نظری مقدم' });
  });

  it('maps Arabic spellings onto the canonical Persian letters', () => {
    // Arrange & Act
    const result = parseValid(fullNameStepSchema, { firstName: 'أحمد', lastName: 'كريمي' });

    // Assert — أ→ا, ك→ک
    expect(result).toEqual({ firstName: 'احمد', lastName: 'کریمی' });
  });

  it('removes Arabic harakat before validation', () => {
    // Arrange & Act
    const result = parseValid(fullNameStepSchema, { firstName: 'عَلِيّ', lastName: 'مُحَمَّد' });

    // Assert
    expect(result).toEqual({ firstName: 'علی', lastName: 'محمد' });
  });

  it('preserves ZWNJ-joined compounds and ة / ى', () => {
    // Arrange
    const input = {
      firstName: 'می\u200Cروید',
      lastName: 'مصطف\u0649',
    };

    // Act
    const result = parseValid(fullNameStepSchema, input);

    // Assert
    expect(result).toEqual(input);
  });

  it('measures the length cap on the canonical value, not the raw input', () => {
    // Arrange — 50 letters + 30 harakat: 80 raw code points, exactly 50 after
    // normalization, so the cap must be applied after the transform.
    const rawFifty = 'ا'.repeat(50) + '\u064E'.repeat(30);

    // Act
    const accepted = parseValid(fullNameStepSchema, { firstName: rawFifty, lastName: 'نظری' });

    // Assert
    expect(accepted.firstName).toBe('ا'.repeat(50));
  });

  it('rejects an over-length canonical name', () => {
    // Arrange
    const input = { firstName: 'ا'.repeat(51), lastName: 'نظری' };

    // Act
    const issues = parseIssues(fullNameStepSchema, input);

    // Assert
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('validation.firstName');
  });

  it('rejects Latin letters, digits, and emoji with the translatable message', () => {
    // Arrange
    const inputs = [
      { firstName: 'Ali', lastName: 'نظری' },
      { firstName: 'علی123', lastName: 'نظری' },
      { firstName: 'علی😀', lastName: 'نظری' },
    ];

    // Act + Assert
    for (const input of inputs) {
      const issues = parseIssues(fullNameStepSchema, input);
      expect(issues).toHaveLength(1);
      expect(issues[0]).toContain('validation.firstName');
    }
  });

  it('rejects ZWNJ in boundary positions', () => {
    // Arrange
    const inputs = [
      { firstName: '\u200Cعلی', lastName: 'نظری' },
      { firstName: 'علی\u200C', lastName: 'نظری' },
      { firstName: 'می\u200C\u200Cروید', lastName: 'نظری' },
    ];

    // Act + Assert
    for (const input of inputs) {
      expect(parseIssues(fullNameStepSchema, input)).toHaveLength(1);
    }
  });

  it('never throws inside safeParse: a rejected value is an ordinary issue', () => {
    // Arrange — the normalizer maps whatever it receives and the piped checks
    // reject; a transform throwing a ZodError would escape safeParse and
    // surface as a 500 instead of a 400.
    const hostile = { firstName: 'Ali', lastName: 'Rezaei' };

    // Act + Assert — safeParse must return a failure result, never throw.
    const result = fullNameStepSchema.safeParse(hostile);
    expect(result.success).toBe(false);
    if (result.success) throw new Error('expected rejection');
    expect(result.error.issues.map((issue) => issue.message)).toEqual(
      expect.arrayContaining([expect.stringContaining('validation.firstName')]),
    );
  });

  it('reports a lastName rejection under its own message key', () => {
    // Arrange & Act
    const issues = parseIssues(fullNameStepSchema, { firstName: 'علی', lastName: 'Rezaei' });

    // Assert
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('validation.lastName');
  });

  it('rejects unknown fields', () => {
    // Arrange
    const input = { firstName: 'علی', lastName: 'نظری', isAdmin: true };

    // Act
    const issues = parseIssues(fullNameStepSchema, input);

    // Assert
    expect(issues.length).toBeGreaterThanOrEqual(1);
  });
});

describe('nationalCodeStepSchema', () => {
  // Valid checksum examples: 1111111111, 0011223340, 1234567891

  it('accepts a valid ASCII national code with correct checksum', () => {
    // Arrange
    const input = { nationalCode: '1111111111' };

    // Act
    const result = parseValid(nationalCodeStepSchema, input);

    // Assert
    expect(result).toEqual(input);
  });

  it('accepts valid Persian digits (mapped to ASCII)', () => {
    // Arrange & Act
    const result = parseValid(nationalCodeStepSchema, { nationalCode: '۱۱۱۱۱۱۱۱۱۱' });

    // Assert — mapped to ASCII
    expect(result).toEqual({ nationalCode: '1111111111' });
  });

  it('accepts valid Arabic-Indic digits (mapped to ASCII)', () => {
    // Arrange & Act
    const result = parseValid(nationalCodeStepSchema, { nationalCode: '١١١١١١١١١١' });

    // Assert — mapped to ASCII
    expect(result).toEqual({ nationalCode: '1111111111' });
  });

  it('accepts mixed supported digit sets', () => {
    // Arrange & Act
    const result = parseValid(nationalCodeStepSchema, { nationalCode: '۱۱11۱۱۱۱۱۱' });

    // Assert
    expect(result).toEqual({ nationalCode: '1111111111' });
  });

  it('preserves leading zeros after normalization', () => {
    // Arrange & Act
    const result = parseValid(nationalCodeStepSchema, { nationalCode: '۰۰۱۱۲۲۳۳۴۰' });

    // Assert
    expect(result).toEqual({ nationalCode: '0011223340' });
  });

  it('trims outer whitespace before normalization', () => {
    // Arrange & Act
    const result = parseValid(nationalCodeStepSchema, { nationalCode: '  0011223340  ' });

    // Assert
    expect(result).toEqual({ nationalCode: '0011223340' });
  });

  it('rejects incorrect length', () => {
    // Arrange + Act + Assert
    expect(parseIssues(nationalCodeStepSchema, { nationalCode: '123456789' })).toHaveLength(1);
    expect(parseIssues(nationalCodeStepSchema, { nationalCode: '12345678901' })).toHaveLength(1);
  });

  it('rejects incorrect check digit with the generic message', () => {
    // Arrange — 0011223340 is valid (check=0), so 0011223341 is invalid
    const input = { nationalCode: '0011223341' };

    // Act
    const issues = parseIssues(nationalCodeStepSchema, input);

    // Assert
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('validation.nationalCode');
  });

  it('rejects internal whitespace', () => {
    // Arrange & Act
    const issues = parseIssues(nationalCodeStepSchema, { nationalCode: '001 1223344' });

    // Assert
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('validation.nationalCode');
  });

  it('rejects internal tab and newline', () => {
    // Arrange + Act + Assert
    expect(parseIssues(nationalCodeStepSchema, { nationalCode: '001\t1223344' })).toHaveLength(1);
    expect(parseIssues(nationalCodeStepSchema, { nationalCode: '001\n1223344' })).toHaveLength(1);
  });

  it('rejects unsupported Unicode digits (e.g., Bengali)', () => {
    // Arrange & Act
    const issues = parseIssues(nationalCodeStepSchema, { nationalCode: '০১২৩৪৫৬৭৮৯' });

    // Assert
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('validation.nationalCode');
  });

  it('rejects hyphens and separators', () => {
    // Arrange + Act + Assert
    expect(parseIssues(nationalCodeStepSchema, { nationalCode: '001-122-3344' })).toHaveLength(1);
    expect(parseIssues(nationalCodeStepSchema, { nationalCode: '001–122—3344' })).toHaveLength(1);
  });

  it('rejects empty and whitespace-only', () => {
    // Arrange + Act + Assert
    expect(parseIssues(nationalCodeStepSchema, { nationalCode: '' })).toHaveLength(1);
    expect(parseIssues(nationalCodeStepSchema, { nationalCode: '   ' })).toHaveLength(1);
  });

  it('accepts all ten uniform digits (no blacklist)', () => {
    // 1111111111: sum=54, 54%11=10, check=1, last=1 -> VALID
    // 2222222222: sum=2*54=108, 108%11=9, 11-9=2, last=2 -> VALID
    expect(parseValid(nationalCodeStepSchema, { nationalCode: '1111111111' })).toEqual({
      nationalCode: '1111111111',
    });
    expect(parseValid(nationalCodeStepSchema, { nationalCode: '2222222222' })).toEqual({
      nationalCode: '2222222222',
    });
  });

  it('rejects non-string input (type check happens at Zod level)', () => {
    // The Zod schema enforces string type before calling the transform
    expect(() => nationalCodeStepSchema.parse({ nationalCode: 1234567890 as unknown })).toThrow(
      'expected string',
    );
  });

  it('rejects unknown fields', () => {
    // Arrange
    const input = { nationalCode: '1111111111', isAdmin: true };

    // Act
    const issues = parseIssues(nationalCodeStepSchema, input);

    // Assert
    expect(issues.length).toBeGreaterThanOrEqual(1);
    expect(issues).toEqual(expect.arrayContaining([expect.stringContaining('isAdmin')]));
  });
});

describe('occupationStepSchema', () => {
  it('accepts a valid occupation title from the catalog', () => {
    // Arrange — "دانشجو" is one of the 22 seeded titles
    const input = { occupation: 'دانشجو' };

    // Act
    const result = parseValid(occupationStepSchema, input);

    // Assert
    expect(result).toEqual(input);
  });

  it('accepts another valid occupation title from the catalog', () => {
    // Arrange — "برنامه‌نویس / متخصص فناوری اطلاعات (IT)" is a seeded title
    const input = { occupation: 'برنامه‌نویس / متخصص فناوری اطلاعات (IT)' };

    // Act
    const result = parseValid(occupationStepSchema, input);

    // Assert
    expect(result).toEqual(input);
  });

  it('accepts any non-empty string — catalog membership is validated at the service level (DB lookup)', () => {
    // Arrange — "مهندس نرم‌افزار" is NOT in the 22-title catalog, but the
    // schema does not duplicate the catalog; the service resolves the exact
    // title against the occupations table and rejects unknown titles.
    const input = { occupation: 'مهندس نرم‌افزار' };

    // Act
    const result = parseValid(occupationStepSchema, input);

    // Assert — schema passes any non-empty string; catalog check is in service
    expect(result).toEqual(input);
  });

  it('rejects an empty string', () => {
    // Arrange + Act
    const issues = parseIssues(occupationStepSchema, { occupation: '' });

    // Assert
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('validation.occupation');
  });

  it('rejects whitespace-only string', () => {
    // Arrange + Act
    const issues = parseIssues(occupationStepSchema, { occupation: '   ' });

    // Assert
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('validation.occupation');
  });

  it('rejects a title exceeding the maximum length', () => {
    // Arrange — 101 characters (max is 100)
    const input = { occupation: 'ا'.repeat(101) };

    // Act
    const issues = parseIssues(occupationStepSchema, input);

    // Assert
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('validation.occupation');
  });

  it('rejects non-string input (type check at Zod level)', () => {
    // Arrange + Act + Assert
    expect(() => occupationStepSchema.parse({ occupation: 123 as unknown })).toThrow(
      'expected string',
    );
  });

  it('rejects unknown fields', () => {
    // Arrange
    const input = { occupation: 'دانشجو', isAdmin: true };

    // Act
    const issues = parseIssues(occupationStepSchema, input);

    // Assert
    expect(issues.length).toBeGreaterThanOrEqual(1);
    expect(issues).toEqual(expect.arrayContaining([expect.stringContaining('isAdmin')]));
  });
});

describe('strict object contracts', () => {
  // An eight-character value that satisfies the current PASSWORD rules
  // (letter + digit) without embedding a credential-looking literal.
  const specPassword = 'a1'.repeat(4);
  const stepSchemas = [
    ['nationalCodeStepSchema', nationalCodeStepSchema, { nationalCode: '0011223340' }],
    ['fullNameStepSchema', fullNameStepSchema, { firstName: 'علی', lastName: 'نظری' }],
    ['birthDateStepSchema', birthDateStepSchema, { birthDate: '1990-01-31' }],
    ['referralCodeStepSchema', referralCodeStepSchema, { referralCode: 'welcome2026' }],
    ['usernameStepSchema', usernameStepSchema, { username: 'ali_reza' }],
    ['passwordStepSchema', passwordStepSchema, { password: specPassword }],
    ['occupationStepSchema', occupationStepSchema, { occupation: 'دانشجو' }],
  ] as const;

  it('every enrollment request schema rejects an unknown sibling field', () => {
    // Arrange + Act + Assert — the challenge/verify pair and all eight step
    // schemas share the strict-object contract; an unknown field is never
    // silently stripped.
    expect(
      parseIssues(challengeRequestSchema, { phoneNumber: '09123456789', otp: '123456' }),
    ).toHaveLength(1);
    expect(
      parseIssues(verifyRequestSchema, {
        phoneNumber: '09123456789',
        otp: '123456',
        remember: true,
      }),
    ).toHaveLength(1);
    for (const [, schema, base] of stepSchemas) {
      const issues = parseIssues(schema, { ...base, isAdmin: true });
      expect(issues).toEqual(expect.arrayContaining([expect.stringContaining('isAdmin')]));
      expect(issues).toEqual(expect.arrayContaining([expect.stringContaining('Unrecognized')]));
    }
  });
});
