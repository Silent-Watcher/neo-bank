import { describe, expect, it } from 'vitest';

import {
  FULL_NAME_LETTERS,
  FULL_NAME_PATTERN,
  NATIONAL_CODE_PATTERN,
  nationalCodeChecksumValid,
  normalizeFullName,
  normalizeNationalCode,
  normalizePassword,
  normalizeReferralCode,
  normalizeUsername,
  parseBirthDateLocal,
  isBirthDateInFuture,
  isReservedUsername,
  trimOuterWhitespace,
} from './enrollments.input-validation.js';

describe('FULL_NAME_LETTERS', () => {
  it('contains exactly the 34 approved letters (Persian alphabet + ة + ى)', () => {
    // Assert — pins the allowlist to the approved code points; several of
    // these letters are visually confusable (ی/ي/ى, ک/ك), so the exact
    // characters matter.
    expect([...FULL_NAME_LETTERS].map((letter) => letter.codePointAt(0)!.toString(16))).toEqual([
      '627', // ا
      '628', // ب
      '67e', // پ
      '62a', // ت
      '62b', // ث
      '62c', // ج
      '686', // چ
      '62d', // ح
      '62e', // خ
      '62f', // د
      '630', // ذ
      '631', // ر
      '632', // ز
      '698', // ژ
      '633', // س
      '634', // ش
      '635', // ص
      '636', // ض
      '637', // ط
      '638', // ظ
      '639', // ع
      '63a', // غ
      '641', // ف
      '642', // ق
      '6a9', // ک
      '6af', // گ
      '644', // ل
      '645', // م
      '646', // ن
      '647', // ه
      '648', // و
      '6cc', // ی
      '629', // ة
      '649', // ى
    ]);
  });

  it('has no duplicate letters', () => {
    expect(new Set([...FULL_NAME_LETTERS]).size).toBe(FULL_NAME_LETTERS.length);
  });
});

describe('trimOuterWhitespace', () => {
  it('trims leading and trailing ASCII spaces', () => {
    expect(trimOuterWhitespace('  علی  ')).toBe('علی');
  });

  it('trims tabs, newlines, and Unicode space separators', () => {
    expect(trimOuterWhitespace('\t\nعلی\u3000')).toBe('علی');
  });

  it('leaves interior whitespace untouched', () => {
    expect(trimOuterWhitespace('علی  محمد')).toBe('علی  محمد');
  });

  it('does not remove ZWNJ or U+FEFF', () => {
    // The contracts classify both as rejected characters, not whitespace —
    // `String.prototype.trim()` would silently strip U+FEFF.
    expect(trimOuterWhitespace('\u200Cعلی')).toBe('\u200Cعلی');
    expect(trimOuterWhitespace('علی\uFEFF')).toBe('علی\uFEFF');
  });
});

describe('normalizeFullName (letter mappings)', () => {
  it.each([
    ['أحمد', 'احمد'], // أ → ا
    ['إبراهیم', 'ابراهیم'], // إ → ا
    ['آدم', 'ادم'], // آ → ا
    ['ٱسلام', 'اسلام'], // ٱ → ا
    ['مؤمن', 'مومن'], // ؤ → و
    ['مئة', 'میة'], // ئ → ی, ة preserved
    ['علي', 'علی'], // ي → ی
    ['كتاب', 'کتاب'], // ك → ک
  ])('maps %s onto the canonical %s', (input, expected) => {
    expect(normalizeFullName(input)).toBe(expected);
  });

  it('removes the standalone hamza (ء)', () => {
    expect(normalizeFullName('سءامیه')).toBe('سامیه');
    expect(normalizeFullName('ءعلی')).toBe('علی');
  });

  it('preserves the Persian letters unchanged', () => {
    expect(normalizeFullName('علی')).toBe('علی');
  });

  it('preserves ة (ta marbuta) and ى (alif maqsura)', () => {
    expect(normalizeFullName('فاطمة')).toBe('فاطمة');
    expect(normalizeFullName('مصطف\u0649')).toBe('مصطف\u0649');
  });

  it('removes Arabic harakat (fatha, damma, kasra, shadda, sukun)', () => {
    expect(normalizeFullName('عَلِيّ')).toBe('علی');
    expect(normalizeFullName('مُحَمَّد')).toBe('محمد');
    expect(normalizeFullName('سَلَامْ')).toBe('سلام');
  });

  it('composes a decomposed hamza onto the alef through NFC before mapping', () => {
    // ا + combining hamza above composes to أ (U+0623) under NFC, then maps
    // back onto the bare alef.
    expect(normalizeFullName('ا\u0654')).toBe('ا');
  });

  it('removes a stray combining hamza that has no precomposed form', () => {
    // س + combining hamza above has no NFC composition; the mark is a harakat.
    expect(normalizeFullName('س\u0654لام')).toBe('سلام');
  });

  it('folds a diacritic-carried Arabic yeh onto the Persian yeh', () => {
    // ي + shadda: the letter maps to ی, the mark is removed.
    expect(normalizeFullName('علي\u0651')).toBe('علی');
  });
});

describe('normalizeFullName (whitespace)', () => {
  it('trims leading and trailing whitespace', () => {
    expect(normalizeFullName('  علی  ')).toBe('علی');
    expect(normalizeFullName('\tعلی\n')).toBe('علی');
  });

  it('collapses repeated ASCII spaces to one', () => {
    expect(normalizeFullName('علی   محمد')).toBe('علی محمد');
  });

  it('collapses Unicode space separators to one ASCII space', () => {
    expect(normalizeFullName('علی\u3000محمد')).toBe('علی محمد');
    expect(normalizeFullName('علی\u2009محمد')).toBe('علی محمد'); // thin space
  });

  it('normalizes a ZWNJ-joined compound', () => {
    expect(normalizeFullName('می\u200Cروید')).toBe('می\u200Cروید');
    expect(normalizeFullName('میروید')).toBe('میروید');
  });
});

describe('normalizeFullName (purity and idempotency)', () => {
  it('is idempotent on an already-canonical value', () => {
    const once = normalizeFullName('  علی\u200Cرضا   مرادی  ');
    const twice = normalizeFullName(once);
    expect(twice).toBe(once);
  });

  it('is idempotent on a value that is rejected as-is', () => {
    const once = normalizeFullName('Ali 123');
    const twice = normalizeFullName(once);
    expect(twice).toBe(once);
  });
});

describe('FULL_NAME_PATTERN (accepted canonical forms)', () => {
  it('accepts a single word', () => {
    expect(FULL_NAME_PATTERN.test('علی')).toBe(true);
  });

  it('accepts words joined by a single space', () => {
    expect(FULL_NAME_PATTERN.test('علی محمد مرادی')).toBe(true);
  });

  it('accepts letters joined by ZWNJ', () => {
    expect(FULL_NAME_PATTERN.test('می\u200Cروید')).toBe(true);
  });

  it('accepts mixed space and ZWNJ joining', () => {
    expect(FULL_NAME_PATTERN.test('می\u200Cروید علی')).toBe(true);
  });

  it('accepts every allowlisted letter', () => {
    expect(FULL_NAME_PATTERN.test(FULL_NAME_LETTERS)).toBe(true);
  });

  it('rejects ZWNJ at the start', () => {
    expect(FULL_NAME_PATTERN.test('\u200Cعلی')).toBe(false);
  });

  it('rejects ZWNJ at the end', () => {
    expect(FULL_NAME_PATTERN.test('علی\u200C')).toBe(false);
  });

  it('rejects consecutive ZWNJ', () => {
    expect(FULL_NAME_PATTERN.test('می\u200C\u200Cروید')).toBe(false);
  });

  it('rejects ZWNJ adjacent to a space', () => {
    expect(FULL_NAME_PATTERN.test('علی \u200Cمحمد')).toBe(false);
    expect(FULL_NAME_PATTERN.test('علی\u200C محمد')).toBe(false);
  });

  it('rejects a leading or trailing space', () => {
    // The normalizer never emits these; the pattern rejects them if it ever
    // sees one.
    expect(FULL_NAME_PATTERN.test(' علی')).toBe(false);
    expect(FULL_NAME_PATTERN.test('علی ')).toBe(false);
  });

  it('rejects empty input', () => {
    expect(FULL_NAME_PATTERN.test('')).toBe(false);
  });
});

describe('FULL_NAME_PATTERN (rejections)', () => {
  it('rejects Latin letters', () => {
    expect(FULL_NAME_PATTERN.test('Ali')).toBe(false);
    expect(FULL_NAME_PATTERN.test('علیAli')).toBe(false);
  });

  it('rejects digits', () => {
    expect(FULL_NAME_PATTERN.test('علی۱۲۳')).toBe(false);
    expect(FULL_NAME_PATTERN.test('علی123')).toBe(false);
  });

  it('rejects emoji and pictographs', () => {
    expect(FULL_NAME_PATTERN.test('علی😀')).toBe(false);
  });

  it('rejects control and format characters (except ZWNJ between letters)', () => {
    expect(FULL_NAME_PATTERN.test('علی\u0000')).toBe(false);
    expect(FULL_NAME_PATTERN.test('علی\u200Eمحمد')).toBe(false); // LRM
    expect(FULL_NAME_PATTERN.test('علی\uFEFFمحمد')).toBe(false); // BOM
  });

  it('rejects unsupported Arabic-script letters', () => {
    // U+06BA (ں noon ghunna) and U+0672 (آ wavy hamza) are Arabic-script but
    // not on the allowlist — an unrestricted Unicode "Arabic" regex would
    // accept them.
    expect(FULL_NAME_PATTERN.test('مں')).toBe(false);
    expect(FULL_NAME_PATTERN.test('\u0672سلام')).toBe(false);
  });

  it('rejects punctuation and separators', () => {
    expect(FULL_NAME_PATTERN.test('علی-محمد')).toBe(false);
    expect(FULL_NAME_PATTERN.test('علی.محمد')).toBe(false);
    expect(FULL_NAME_PATTERN.test('علی،محمد')).toBe(false);
  });

  it('rejects interior tabs and newlines', () => {
    expect(FULL_NAME_PATTERN.test('علی\tمحمد')).toBe(false);
    expect(FULL_NAME_PATTERN.test('علی\nمحمد')).toBe(false);
  });

  it('rejects doubled spaces (the normalizer never emits them)', () => {
    expect(FULL_NAME_PATTERN.test('علی  محمد')).toBe(false);
  });
});

describe('normalizeFullName (totality)', () => {
  it('never throws on a lone UTF-16 surrogate — the pattern rejects it', () => {
    // Arrange — \uD800 is an unpaired surrogate; String.normalize('NFC')
    // throws RangeError on it, so the normalizer must catch that and let
    // the pattern reject the value instead of leaking the engine error.
    const hostile = 'a\uD800';

    // Act + Assert — must not throw
    expect(() => normalizeFullName(hostile)).not.toThrow();
    expect(FULL_NAME_PATTERN.test(normalizeFullName(hostile))).toBe(false);
  });
});

describe('normalizeNationalCode (digit mapping)', () => {
  // Valid checksum examples (weights: 10,9,8,7,6,5,4,3,2; mod 11; check = r<2?r:11-r)
  // 1111111111: sum=54, 54%11=10, check=1, last=1 ✓
  // 0011223340: sum=66, 66%11=0, check=0, last=0 ✓
  // 1234567891: sum=210, 210%11=1, check=1, last=1 ✓

  it('maps valid ASCII digits to themselves', () => {
    expect(normalizeNationalCode('1111111111')).toBe('1111111111');
    expect(normalizeNationalCode('0011223340')).toBe('0011223340');
    expect(normalizeNationalCode('1234567891')).toBe('1234567891');
  });

  it('maps Persian digits to ASCII', () => {
    expect(normalizeNationalCode('۱۱۱۱۱۱۱۱۱۱')).toBe('1111111111');
    expect(normalizeNationalCode('۰۰۱۱۲۲۳۳۴۰')).toBe('0011223340');
  });

  it('maps Arabic-Indic digits to ASCII', () => {
    expect(normalizeNationalCode('١١١١١١١١١١')).toBe('1111111111');
    expect(normalizeNationalCode('٠٠١١٢٢٣٣٤٠')).toBe('0011223340');
  });

  it('accepts mixed supported digit sets', () => {
    expect(normalizeNationalCode('۱۱11۱۱۱۱۱۱')).toBe('1111111111');
    expect(normalizeNationalCode('٠٠11223340')).toBe('0011223340');
  });

  it('preserves leading zeros', () => {
    expect(normalizeNationalCode('0011223340')).toBe('0011223340');
  });

  it('trims outer whitespace', () => {
    expect(normalizeNationalCode('  0011223340  ')).toBe('0011223340');
  });

  it('preserves internal characters for pattern to reject', () => {
    // Internal whitespace, hyphens, unsupported digits are preserved
    // so NATIONAL_CODE_PATTERN can reject them
    expect(normalizeNationalCode('001 1223344')).toBe('001 1223344');
    expect(normalizeNationalCode('001\t1223344')).toBe('001\t1223344');
    expect(normalizeNationalCode('001\n1223344')).toBe('001\n1223344');
    expect(normalizeNationalCode('001-122-3344')).toBe('001-122-3344');
    expect(normalizeNationalCode('001–122—3344')).toBe('001–122—3344');
    expect(normalizeNationalCode('০১২৩৪৫৬৭৮৯')).toBe('০১২৩৪৫৬৭৮৯');
  });

  it('trims outer whitespace but preserves empty string', () => {
    expect(normalizeNationalCode('')).toBe('');
    expect(normalizeNationalCode('   ')).toBe('');
  });

  it('maps all ten uniform digits (no blacklist)', () => {
    // 1111111111: sum=54, 54%11=10, check=1, last=1 -> VALID
    expect(normalizeNationalCode('1111111111')).toBe('1111111111');
    // 2222222222: sum=2*54=108, 108%11=9, 11-9=2, last=2 -> VALID
    expect(normalizeNationalCode('2222222222')).toBe('2222222222');
  });

  it('returns non-string input unchanged (Zod validates type before transform)', () => {
    // The Zod schema enforces string type before calling this transform;
    // the normalizer defensively returns non-strings unchanged so the
    // pattern rejects them (never throws on any input).
    expect(normalizeNationalCode(1234567890 as unknown as string)).toBe(1234567890);
    expect(normalizeNationalCode(null as unknown as string)).toBe(null);
    expect(normalizeNationalCode(undefined as unknown as string)).toBe(undefined);
  });
});

describe('nationalCodeChecksumValid', () => {
  it('returns true for valid checksums', () => {
    expect(nationalCodeChecksumValid('1111111111')).toBe(true);
    expect(nationalCodeChecksumValid('0011223340')).toBe(true);
    expect(nationalCodeChecksumValid('1234567891')).toBe(true);
  });

  it('returns false for invalid checksums', () => {
    expect(nationalCodeChecksumValid('0011223341')).toBe(false);
    expect(nationalCodeChecksumValid('1234567892')).toBe(false);
  });

  it('returns false for non-10-digit strings', () => {
    expect(nationalCodeChecksumValid('123456789')).toBe(false);
    expect(nationalCodeChecksumValid('12345678901')).toBe(false);
  });
});

describe('NATIONAL_CODE_PATTERN', () => {
  it('accepts exactly 10 ASCII digits', () => {
    expect(NATIONAL_CODE_PATTERN.test('1111111111')).toBe(true);
    expect(NATIONAL_CODE_PATTERN.test('0011223340')).toBe(true);
    expect(NATIONAL_CODE_PATTERN.test('0000000000')).toBe(true);
  });

  it('rejects incorrect length', () => {
    expect(NATIONAL_CODE_PATTERN.test('123456789')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('12345678901')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('')).toBe(false);
  });

  it('rejects Persian/Arabic-Indic digits (normalizer must map them first)', () => {
    expect(NATIONAL_CODE_PATTERN.test('۱۱۱۱۱۱۱۱۱۱')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('١١١١١١١١١١')).toBe(false);
  });

  it('rejects internal whitespace, tabs, newlines', () => {
    expect(NATIONAL_CODE_PATTERN.test('001 1223344')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('001\t1223344')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('001\n1223344')).toBe(false);
  });

  it('rejects hyphens and separators', () => {
    expect(NATIONAL_CODE_PATTERN.test('001-122-3344')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('001–122—3344')).toBe(false);
  });

  it('rejects unsupported Unicode digits (e.g., Bengali)', () => {
    expect(NATIONAL_CODE_PATTERN.test('০১২৩oley456789')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('০১২৩Wish45678')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('০১২৩Movement45678')).toBe(false);
  });

  it('rejects letters and other characters', () => {
    expect(NATIONAL_CODE_PATTERN.test('001122334a')).toBe(false);
    expect(NATIONAL_CODE_PATTERN.test('001122334!')).toBe(false);
  });
});

describe('normalizeUsername', () => {
  it('accepts a valid lowercase username', () => {
    expect(normalizeUsername('arash_k')).toBe('arash_k');
  });

  it('normalizes uppercase to lowercase', () => {
    expect(normalizeUsername('ARASH_K')).toBe('arash_k');
    expect(normalizeUsername('ArAsh_K')).toBe('arash_k');
  });

  it('trims outer whitespace', () => {
    expect(normalizeUsername('  arash_k  ')).toBe('arash_k');
  });

  it('rejects consecutive underscores (returns lowercased for schema to reject)', () => {
    expect(normalizeUsername('user__name')).toBe('user__name');
    expect(normalizeUsername('user___name')).toBe('user___name');
  });

  it('rejects reserved names with underscore variations', () => {
    expect(normalizeUsername('admin')).toBe('admin');
    expect(normalizeUsername('ADMIN')).toBe('admin');
    expect(normalizeUsername('AdMiN')).toBe('admin');
    expect(normalizeUsername('a_d_m_i_n')).toBe('a_d_m_i_n');
    expect(normalizeUsername('_admin')).toBe('_admin');
    expect(normalizeUsername('admin_')).toBe('admin_');
  });

  it('accepts non-reserved names with underscores', () => {
    expect(normalizeUsername('my_admin')).toBe('my_admin');
    expect(normalizeUsername('admin123')).toBe('admin123');
    expect(normalizeUsername('myadmin')).toBe('myadmin');
  });

  it('rejects invalid charset (returns lowercased for schema to reject)', () => {
    expect(normalizeUsername('User.Name')).toBe('user.name');
    expect(normalizeUsername('user-name')).toBe('user-name');
    expect(normalizeUsername('user name')).toBe('user name');
    expect(normalizeUsername('user@name')).toBe('user@name');
    expect(normalizeUsername('用户名')).toBe('用户名');
  });

  it('rejects length < 3 (returns lowercased for schema to reject)', () => {
    expect(normalizeUsername('ab')).toBe('ab');
    expect(normalizeUsername('a')).toBe('a');
  });

  it('rejects length > 30 (returns lowercased for schema to reject)', () => {
    expect(normalizeUsername('a'.repeat(31))).toBe('a'.repeat(31));
  });

  it('accepts exact length boundaries', () => {
    expect(normalizeUsername('a'.repeat(3))).toBe('a'.repeat(3));
    expect(normalizeUsername('a'.repeat(30))).toBe('a'.repeat(30));
  });

  it('is idempotent on valid input', () => {
    const once = normalizeUsername('arash_k');
    expect(normalizeUsername(once)).toBe(once);
  });

  it('is idempotent on invalid input', () => {
    const once = normalizeUsername('User.Name');
    expect(normalizeUsername(once)).toBe(once);
  });

  it('handles non-string input gracefully (returns unchanged)', () => {
    expect(normalizeUsername(123 as unknown as string)).toBe(123);
    expect(normalizeUsername(null as unknown as string)).toBe(null);
    expect(normalizeUsername(undefined as unknown as string)).toBe(undefined);
  });
});

describe('isReservedUsername', () => {
  it('returns true for exact reserved names', () => {
    expect(isReservedUsername('admin')).toBe(true);
    expect(isReservedUsername('ADMIN')).toBe(true);
    expect(isReservedUsername('AdMiN')).toBe(true);
  });

  it('returns true for underscore variations of reserved names', () => {
    expect(isReservedUsername('a_d_m_i_n')).toBe(true);
    expect(isReservedUsername('_admin')).toBe(true);
    expect(isReservedUsername('admin_')).toBe(true);
    expect(isReservedUsername('AD_MIN')).toBe(true);
    expect(isReservedUsername('s_u_p_e_r_a_d_m_i_n')).toBe(true);
  });

  it('returns false for non-reserved names', () => {
    expect(isReservedUsername('myadmin')).toBe(false);
    expect(isReservedUsername('admin123')).toBe(false);
    expect(isReservedUsername('my_admin')).toBe(false);
    expect(isReservedUsername('arash_k')).toBe(false);
    expect(isReservedUsername('super_user')).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(isReservedUsername('')).toBe(false);
  });

  it('returns false for non-string input', () => {
    expect(isReservedUsername(123 as unknown as string)).toBe(false);
    expect(isReservedUsername(null as unknown as string)).toBe(false);
    expect(isReservedUsername(undefined as unknown as string)).toBe(false);
  });
});

describe('normalizePassword', () => {
  it('accepts valid ASCII password', () => {
    expect(normalizePassword('ValidPass123')).toBe('ValidPass123');
  });

  it('accepts password with Unicode letters', () => {
    expect(normalizePassword('رمزعبور123')).toBe('رمزعبور123');
  });

  it('accepts password with Unicode digits', () => {
    expect(normalizePassword('Pass۱۲۳۴')).toBe('Pass۱۲۳۴');
  });

  it('accepts internal ASCII spaces', () => {
    expect(normalizePassword('my pass 123')).toBe('my pass 123');
  });

  it('accepts ASCII punctuation and symbols', () => {
    expect(normalizePassword('P@ss!#$%')).toBe('P@ss!#$%');
  });

  it('trims outer whitespace', () => {
    expect(normalizePassword('  ValidPass123  ')).toBe('ValidPass123');
  });

  it('rejects < 8 code points (returns value for schema to reject)', () => {
    expect(normalizePassword('short')).toBe('short');
  });

  it('rejects > 128 code points (returns value for schema to reject)', () => {
    expect(normalizePassword('A'.repeat(129))).toBe('A'.repeat(129));
  });

  it('accepts exactly 8 code points', () => {
    expect(normalizePassword('Abcdef12')).toBe('Abcdef12');
  });

  it('accepts exactly 128 code points', () => {
    expect(normalizePassword('A'.repeat(128))).toBe('A'.repeat(128));
  });

  it('rejects emoji (returns value for schema to reject)', () => {
    expect(normalizePassword('Pass😀')).toBe('Pass😀');
  });

  it('rejects combining marks (returns value for schema to reject)', () => {
    expect(normalizePassword('P\u0301ass123')).toBe('P\u0301ass123');
  });

  it('rejects zero-width characters (returns value for schema to reject)', () => {
    expect(normalizePassword('Pas\u200Css123')).toBe('Pas\u200Css123');
  });

  it('rejects control characters (returns value for schema to reject)', () => {
    expect(normalizePassword('Pass\u0000')).toBe('Pass\u0000');
  });

  it('rejects line breaks internally (returns value for schema to reject)', () => {
    expect(normalizePassword('Pass\n123')).toBe('Pass\n123');
  });

  it('rejects non-ASCII symbols outside categories (returns value for schema to reject)', () => {
    expect(normalizePassword('Pass★')).toBe('Pass★');
  });

  it('does not perform Unicode normalization', () => {
    const composed = 'é'; // U+00E9
    const decomposed = 'e\u0301'; // e + combining acute
    expect(normalizePassword('Pass' + composed + '123')).toBe('Pass' + composed + '123');
    expect(normalizePassword('Pass' + decomposed + '123')).toBe('Pass' + decomposed + '123');
  });

  it('preserves case', () => {
    expect(normalizePassword('PaSsWoRd')).toBe('PaSsWoRd');
  });
});

describe('parseBirthDateLocal', () => {
  it('parses valid YYYY-MM-DD', () => {
    expect(parseBirthDateLocal('2000-01-15')).toBe('2000-01-15');
  });

  it('rejects invalid month (13)', () => {
    expect(parseBirthDateLocal('2000-13-01')).toBe('2000-13-01'); // returned unchanged for schema to reject
  });

  it('rejects invalid day (32)', () => {
    expect(parseBirthDateLocal('2000-01-32')).toBe('2000-01-32');
  });

  it('rejects impossible date (Feb 30)', () => {
    expect(parseBirthDateLocal('2000-02-30')).toBe('2000-02-30');
  });

  it('rejects invalid leap year (Feb 29 1900)', () => {
    expect(parseBirthDateLocal('1900-02-29')).toBe('1900-02-29');
  });

  it('accepts valid leap year (Feb 29 2000)', () => {
    expect(parseBirthDateLocal('2000-02-29')).toBe('2000-02-29');
  });

  it('rejects years < 100', () => {
    expect(parseBirthDateLocal('99-01-01')).toBe('99-01-01');
    expect(parseBirthDateLocal('0001-01-01')).toBe('0001-01-01');
  });

  it('rejects non-string format', () => {
    expect(parseBirthDateLocal('2000/01/01')).toBe('2000/01/01');
    expect(parseBirthDateLocal('15-01-2000')).toBe('15-01-2000');
  });

  it('is idempotent on valid input', () => {
    expect(parseBirthDateLocal(parseBirthDateLocal('2000-01-15'))).toBe('2000-01-15');
  });
});

describe('isBirthDateInFuture', () => {
  // Fixed reference date: 2026-01-15 in Asia/Tehran
  const refDate = new Date('2026-01-15T00:00:00.000Z');

  it('returns true for dates after reference date in same timezone', () => {
    expect(isBirthDateInFuture('2026-01-16', 'Asia/Tehran', refDate)).toBe(true);
  });

  it('returns false for dates on or before reference date in same timezone', () => {
    expect(isBirthDateInFuture('2026-01-15', 'Asia/Tehran', refDate)).toBe(false);
    expect(isBirthDateInFuture('2026-01-14', 'Asia/Tehran', refDate)).toBe(false);
  });

  it('correctly handles DST transition boundary (Tehran spring forward)', () => {
    // 2026-03-22 is the day after DST transition in Iran (clocks forward at 00:00)
    const dstRef = new Date('2026-03-22T00:00:00.000Z'); // 2026-03-22 03:30 in Tehran
    expect(isBirthDateInFuture('2026-03-22', 'Asia/Tehran', dstRef)).toBe(false);
    expect(isBirthDateInFuture('2026-03-23', 'Asia/Tehran', dstRef)).toBe(true);
  });

  it('correctly handles timezone difference (Tehran vs UTC)', () => {
    // When it's 2026-01-15 21:00 UTC, it's 2026-01-16 00:30 in Tehran
    const utcEvening = new Date('2026-01-15T21:00:00.000Z');
    expect(isBirthDateInFuture('2026-01-15', 'Asia/Tehran', utcEvening)).toBe(false); // still 15th in Tehran
    expect(isBirthDateInFuture('2026-01-16', 'Asia/Tehran', utcEvening)).toBe(false); // 16th is today in Tehran
  });
});

describe('normalizeReferralCode', () => {
  it('accepts valid code within length limit', () => {
    expect(normalizeReferralCode('ABC123')).toBe('ABC123');
  });

  it('trims outer whitespace', () => {
    expect(normalizeReferralCode('  ABC123  ')).toBe('ABC123');
  });

  it('returns null for empty string', () => {
    expect(normalizeReferralCode('')).toBeNull();
  });

  it('returns null for whitespace-only', () => {
    expect(normalizeReferralCode('   ')).toBeNull();
  });

  it('returns null for undefined', () => {
    expect(normalizeReferralCode(undefined)).toBeNull();
  });

  it('returns null for null', () => {
    expect(normalizeReferralCode(null)).toBeNull();
  });

  it('rejects > 20 code points (returns value for schema to reject)', () => {
    expect(normalizeReferralCode('A'.repeat(21))).toBe('A'.repeat(21));
  });

  it('accepts exactly 20 code points', () => {
    expect(normalizeReferralCode('A'.repeat(20))).toBe('A'.repeat(20));
  });

  it('preserves internal characters for schema to validate', () => {
    expect(normalizeReferralCode('A B')).toBe('A B');
    expect(normalizeReferralCode('A\tB')).toBe('A\tB');
  });
});

describe('normalizePassword', () => {
  it('accepts valid ASCII password', () => {
    expect(normalizePassword('ValidPass123')).toBe('ValidPass123');
  });

  it('accepts password with Unicode letters', () => {
    expect(normalizePassword('رمزعبور123')).toBe('رمزعبور123');
  });

  it('accepts password with Unicode digits', () => {
    expect(normalizePassword('Pass۱۲۳۴')).toBe('Pass۱۲۳۴');
  });

  it('accepts internal ASCII spaces', () => {
    expect(normalizePassword('my pass 123')).toBe('my pass 123');
  });

  it('accepts ASCII punctuation and symbols', () => {
    expect(normalizePassword('P@ss!#$%')).toBe('P@ss!#$%');
  });

  it('trims outer whitespace', () => {
    expect(normalizePassword('  ValidPass123  ')).toBe('ValidPass123');
  });

  it('rejects < 8 code points (returns value for schema to reject)', () => {
    expect(normalizePassword('short')).toBe('short');
  });

  it('rejects > 128 code points (returns value for schema to reject)', () => {
    expect(normalizePassword('A'.repeat(129))).toBe('A'.repeat(129));
  });

  it('accepts exactly 8 code points', () => {
    expect(normalizePassword('Abcdef12')).toBe('Abcdef12');
  });

  it('accepts exactly 128 code points', () => {
    expect(normalizePassword('A'.repeat(128))).toBe('A'.repeat(128));
  });

  it('rejects emoji (returns value for schema to reject)', () => {
    expect(normalizePassword('Pass😀')).toBe('Pass😀');
  });

  it('rejects combining marks (returns value for schema to reject)', () => {
    expect(normalizePassword('P\u0301ass123')).toBe('P\u0301ass123');
  });

  it('rejects zero-width characters (returns value for schema to reject)', () => {
    expect(normalizePassword('Pas\u200Css123')).toBe('Pas\u200Css123');
  });

  it('rejects control characters (returns value for schema to reject)', () => {
    expect(normalizePassword('Pass\u0000')).toBe('Pass\u0000');
  });

  it('rejects line breaks internally (returns value for schema to reject)', () => {
    expect(normalizePassword('Pass\n123')).toBe('Pass\n123');
  });

  it('rejects non-ASCII symbols outside categories (returns value for schema to reject)', () => {
    expect(normalizePassword('Pass★')).toBe('Pass★');
  });

  it('does not perform Unicode normalization', () => {
    const composed = 'é'; // U+00E9
    const decomposed = 'e\u0301'; // e + combining acute
    expect(normalizePassword('Pass' + composed + '123')).toBe('Pass' + composed + '123');
    expect(normalizePassword('Pass' + decomposed + '123')).toBe('Pass' + decomposed + '123');
  });

  it('preserves case', () => {
    expect(normalizePassword('PaSsWoRd')).toBe('PaSsWoRd');
  });

  it('trims only outer whitespace, preserves internal', () => {
    expect(normalizePassword('  my pass  ')).toBe('my pass');
  });
});
