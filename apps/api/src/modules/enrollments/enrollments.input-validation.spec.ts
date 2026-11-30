import { describe, expect, it } from 'vitest';

import {
  FULL_NAME_LETTERS,
  FULL_NAME_PATTERN,
  normalizeFullName,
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
