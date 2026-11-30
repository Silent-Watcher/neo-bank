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
