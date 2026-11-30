/**
 * Canonicalization for Enrollment step input (ADR-049).
 *
 * Pure functions only: no I/O, no clock, and nothing thrown. A normalizer maps
 * whatever it is given onto one canonical string; the Zod schemas in
 * `enrollments.schema.ts` decide acceptance afterwards through
 * `transform → pipe(checks)`. A transform that throws would escape
 * `safeParse` as an exception and surface as a 500, while a failing check
 * becomes an issue the validation pipe translates.
 */

// `String.prototype.trim()` also strips U+FEFF, a format character the
// contracts reject rather than remove, so the trim is spelled out.
const LEADING_WHITESPACE = /^\p{White_Space}+/u;
const TRAILING_WHITESPACE = /\p{White_Space}+$/u;

/** Removes Unicode `White_Space` from both ends and nothing else. */
export function trimOuterWhitespace(value: string): string {
  return value.replace(LEADING_WHITESPACE, '').replace(TRAILING_WHITESPACE, '');
}

/**
 * The 34 letters a canonical name may contain: the Persian alphabet plus the
 * Arabic `ة` and `ى`, which are accepted and preserved. Exported so a test can
 * pin the exact code points — several of these letters look alike
 * (ی/ي/ى, ک/ك).
 */
export const FULL_NAME_LETTERS = 'ابپتثجچحخدذرزژسشصضطظعغفقکگلمنهویةى';

// Arabic spellings folded onto the Persian letter after NFC; the standalone
// hamza has no counterpart and is dropped.
const NAME_LETTER_MAP = new Map<string, string>([
  ['\u0623', '\u0627'], // أ → ا
  ['\u0625', '\u0627'], // إ → ا
  ['\u0622', '\u0627'], // آ → ا
  ['\u0671', '\u0627'], // ٱ → ا
  ['\u0624', '\u0648'], // ؤ → و
  ['\u0626', '\u06CC'], // ئ → ی
  ['\u0621', ''], // ء removed
  ['\u064A', '\u06CC'], // ي → ی
  ['\u0643', '\u06A9'], // ك → ک
]);
const NAME_LETTER_SOURCES = new RegExp([...NAME_LETTER_MAP.keys()].join('|'), 'gu');

/** Arabic harakat (U+064B–U+065F) and the superscript alef (U+0670). */
const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670]/gu;

/** Space separators accepted between words; collapsed to one ASCII space. */
const INTER_WORD_SPACES = /\p{Zs}+/gu;

const LETTER = `[${FULL_NAME_LETTERS}]`;

/**
 * A canonical name: letters, optionally joined by a single space or by a ZWNJ
 * (U+200C) that sits between two letters. Anything else fails — a ZWNJ at
 * either end, next to a space, or doubled, and every character outside the
 * alphabet.
 */
export const FULL_NAME_PATTERN = new RegExp(`^${LETTER}+(?:\\u200C${LETTER}+| ${LETTER}+)*$`, 'u');

/**
 * Maps a name onto its canonical form: NFC, Arabic spellings folded onto the
 * Persian letters, harakat removed, outer whitespace trimmed, and runs of
 * space separators collapsed to one ASCII space. Never throws and never
 * rejects: characters outside the alphabet pass through for
 * `FULL_NAME_PATTERN` to reject.
 * `String.prototype.normalize('NFC')` throws RangeError on unpaired UTF-16
 * surrogates; we catch that and return the original value so the pattern
 * rejects it instead of escaping an engine error as a 400 detail.
 */
export function normalizeFullName(value: string): string {
  let mapped: string;
  try {
    mapped = value.normalize('NFC');
  } catch {
    // Lone surrogate or other ill-formed sequence: let FULL_NAME_PATTERN reject it.
    mapped = value;
  }
  mapped = mapped
    .replace(NAME_LETTER_SOURCES, (letter) => NAME_LETTER_MAP.get(letter) ?? letter)
    .replace(ARABIC_DIACRITICS, '');

  return trimOuterWhitespace(mapped).replace(INTER_WORD_SPACES, ' ');
}

/**
 * Persian (Extended Arabic-Indic, U+06F0–U+06F9) and Arabic-Indic
 * (U+0660–U+0669) digits, mapped to ASCII. Mixed digit sets in one input are
 * allowed; every other Unicode digit set is left untouched so the piped
 * pattern rejects it.
 */
const DIGIT_MAP = new Map<string, string>([
  ['\u06F0', '0'],
  ['\u06F1', '1'],
  ['\u06F2', '2'],
  ['\u06F3', '3'],
  ['\u06F4', '4'],
  ['\u06F5', '5'],
  ['\u06F6', '6'],
  ['\u06F7', '7'],
  ['\u06F8', '8'],
  ['\u06F9', '9'],
  ['\u0660', '0'],
  ['\u0661', '1'],
  ['\u0662', '2'],
  ['\u0663', '3'],
  ['\u0664', '4'],
  ['\u0665', '5'],
  ['\u0666', '6'],
  ['\u0667', '7'],
  ['\u0668', '8'],
  ['\u0669', '9'],
]);
const DIGIT_SOURCES = new RegExp([...DIGIT_MAP.keys()].join('|'), 'gu');

/** ASCII digit class for the post-normalization pattern. */
const ASCII_DIGITS = '[0-9]';

/**
 * Exactly ten ASCII digits — the only shape accepted for a national code.
 * Leading zeros are significant and preserved.
 */
export const NATIONAL_CODE_PATTERN = new RegExp(`^${ASCII_DIGITS}{10}$`, 'u');

/**
 * Maps a national code onto its canonical 10-ASCII-digit form: outer
 * Unicode-whitespace trim, Persian/Arabic-Indic digits folded to ASCII.
 * Never throws and never rejects — anything the pattern does not accept
 * passes through for `NATIONAL_CODE_PATTERN` to reject.
 * Non-string input is rejected by the Zod schema before this transform;
 * here we defensively return the input unchanged so the pattern rejects it.
 */
export function normalizeNationalCode(value: string): string {
  if (typeof value !== 'string') return value;
  return trimOuterWhitespace(value).replace(
    DIGIT_SOURCES,
    (digit) => DIGIT_MAP.get(digit) ?? digit,
  );
}

/**
 * The Iranian national-code checksum: weights 10 down to 2 on the first nine
 * digits, sum mod 11; a remainder below 2 must equal the last digit, otherwise
 * 11 minus the remainder. Returns `true` when the check digit matches.
 */
export function nationalCodeChecksumValid(digits: string): boolean {
  if (digits.length !== 10) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += (digits.charCodeAt(i) - 48) * (10 - i);
  }
  const remainder = sum % 11;
  const expected = remainder < 2 ? remainder : 11 - remainder;
  return digits.charCodeAt(9) - 48 === expected;
}
