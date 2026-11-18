/**
 * Bulk paste: typed text -> question rows (issue 50c-bulk-question-parser).
 *
 * design.md section 6: a teacher types a mock test in Word or WhatsApp and
 * pastes the whole thing in, in the format
 *
 *     1. Who wrote Leviathan?
 *     (A) Locke (B) Hobbes (C) Rousseau (D) Mill
 *     Ans: B
 *     Exp: Hobbes, 1651.
 *     Topic: Western political thought
 *
 * A PURE function, no DB and no UI: issue 50d renders the preview table with
 * it and the save route re-runs it on the server, so the browser is never the
 * thing that decides a row is good.
 *
 * THREE RULES CARRY THIS FILE.
 *
 *  1. It never throws and it never drops a row. A row the teacher typed
 *     wrongly comes back with an error CODE and its raw text, because the
 *     only way to fix a 60-question paste is to be shown which block is bad.
 *     Codes, not sentences: the labels a teacher reads live in `i18n.ts` and
 *     a parser that returned English prose could not be shown in Hindi.
 *  2. An option marker is only believed when it CANNOT be prose. A bare
 *     `a.` counts at the start of a line, where a teacher puts it; in the
 *     middle of a line only the bracketed `(a)` form counts. That is why
 *     "Which of these is a. correct statement?" stays one stem, and why
 *     "Article 19(1)(a)" is not read as an option: a marker also has to
 *     follow whitespace.
 *  3. The 200 cap refuses the WHOLE paste (F-D2, the same number as
 *     `questions_number_check`). Taking the first 200 of 250 and dropping the
 *     rest silently is how a teacher publishes a test missing its last 50
 *     questions without ever being told.
 */
import type { Lang } from '@/lib/i18n';
import {
  MAX_EXPLANATION_LENGTH,
  MAX_OPTION_LENGTH,
  MAX_QUESTIONS_PER_PAPER,
  MAX_STEM_LENGTH,
  OPTION_COUNT,
} from './types';

/** F-D2: one paste can hold a whole paper, and not one question more. */
export const MAX_BULK_QUESTIONS = MAX_QUESTIONS_PER_PAPER;

/**
 * Why one row cannot be saved. The order they are reported in is the order of
 * the checks below: the most basic complaint first, so a teacher who typed a
 * block with nothing but an `Ans:` line is told the stem is missing rather
 * than being sent to count its options.
 */
export type BulkRowError =
  | 'empty-stem'
  | 'stem-too-long'
  | 'option-count'
  | 'option-empty'
  | 'option-too-long'
  | 'missing-answer'
  | 'unknown-answer'
  | 'explanation-too-long';

/** Why the whole paste is refused. One reason today: it is too long. */
export type BulkParseError = 'too-many';

/** One pasted block, good or bad. */
export interface ParsedQuestionRow {
  /** 1-based position in the paste. Stays put, so row 7 is row 7. */
  index: number;
  /** The number the teacher typed (`1.`), or null when there was none. */
  number: number | null;
  stem: string;
  /** As parsed, so a broken row still shows the teacher what was found. */
  options: string[];
  /** 0 to 3, or null when the answer is missing or not an option. */
  correctIdx: number | null;
  explanation: string | null;
  /**
   * The topic NAME as typed, never an id: this module knows nothing about
   * `topics`. Issue 50d matches it to the teacher's topic list.
   */
  topicName: string | null;
  lang: Lang;
  /** Null when the row can be saved. */
  error: BulkRowError | null;
  /** The block as pasted, for the preview to show beside the error. */
  raw: string;
}

export interface BulkParseResult {
  /** Empty when `error` is set: a refused paste accepts no row at all. */
  rows: ParsedQuestionRow[];
  error: BulkParseError | null;
  /** How many rows have no error. The Save button counts these. */
  validCount: number;
  /** How many blocks the paste held, even when it was refused whole. */
  seen: number;
}

// --------------------------------------------------------------------------
// Option markers
// --------------------------------------------------------------------------

/**
 * The letter families, in option order. Latin runs past D on purpose: a fifth
 * `(E)` has to be SEEN to be complained about, and a marker we refuse to read
 * would be glued onto option D's text instead and pass as a four-option row.
 */
const LATIN_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
/** Hindi papers use either (अ)(ब)(स)(द) or (क)(ख)(ग)(घ). */
const DEVANAGARI_VOWEL_LETTERS = ['अ', 'ब', 'स', 'द', 'इ'] as const;
const DEVANAGARI_KA_LETTERS = ['क', 'ख', 'ग', 'घ', 'ङ'] as const;

const FAMILIES: ReadonlyArray<readonly string[]> = [
  LATIN_LETTERS,
  DEVANAGARI_VOWEL_LETTERS,
  DEVANAGARI_KA_LETTERS,
];

/**
 * An optional opening bracket, a single letter, a closing `)`, `]`, `.` or
 * `:`. Whether a match is BELIEVED is decided in `scanOptions`, not here.
 */
const MARKER_RE = /([([])?\s*([A-Ha-h]|[अबसदइकखगघङ])\s*([)\].:])/g;

/** A question number at the start of a block: `1.`, `2)`, `(3)`, `Q4.`. */
const NUMBER_START = /^(?:q|प्रश्न)?\s*\(?\s*(\d{1,3})\s*[).\]:]\s*/i;

const DEVANAGARI_RE = /[ऀ-ॿ]/;

interface OptionScan {
  /** The text before the first believed marker: part of the stem. */
  lead: string;
  /** One string per believed marker, in order. */
  texts: string[];
  /** The family the markers came from, so the answer letter uses the same. */
  family: readonly string[] | null;
}

/**
 * Find the option markers on one line.
 *
 * `startCount` is how many options the block already has, because a marker is
 * only believed when it is the NEXT letter of the family. That single rule
 * does most of the work: it is why `(a)` inside "19(1)(a)" cannot start an
 * option list halfway through a block, and why a repeated letter out of a
 * sloppy paste is read as text instead of as a fifth option.
 */
function scanOptions(
  line: string,
  startCount: number,
  family: readonly string[] | null,
): OptionScan {
  const accepted: Array<{ start: number; end: number }> = [];
  let found = family;
  let count = startCount;

  MARKER_RE.lastIndex = 0;
  let match: RegExpExecArray | null = MARKER_RE.exec(line);
  while (match !== null) {
    const at = match.index;
    const bracketed =
      Boolean(match[1]) && (match[3] === ')' || match[3] === ']');
    const letter = match[2].toLowerCase();

    // A marker follows whitespace or starts the line. Without this,
    // "Article 19(1)(a)" would open an option list mid-sentence.
    // The match itself may begin with the whitespace it follows, because the
    // pattern allows a space between the bracket and the letter.
    const afterSpace =
      at === 0 || /\s/.test(line[at - 1]) || /^\s/.test(match[0]);
    // A bare `a.` is a marker only where a teacher puts one: at the start of
    // the line, or behind another marker on a one-line option list.
    const placed = bracketed || at === 0 || accepted.length > 0;

    if (afterSpace && placed) {
      let candidate = found;
      if (!candidate) {
        candidate = FAMILIES.find((one) => one[count] === letter) ?? null;
      }
      if (candidate && candidate[count] === letter) {
        found = candidate;
        accepted.push({ start: at, end: at + match[0].length });
        count += 1;
      }
    }
    match = MARKER_RE.exec(line);
  }

  const texts = accepted.map((one, i) =>
    line.slice(one.end, accepted[i + 1]?.start ?? line.length).trim(),
  );
  return {
    lead: accepted.length > 0 ? line.slice(0, accepted[0].start).trim() : line,
    texts,
    family: found,
  };
}

// --------------------------------------------------------------------------
// Labels
// --------------------------------------------------------------------------

type LabelKind = 'answer' | 'explanation' | 'topic';

/**
 * English and Hindi, longest spelling first so `answer` is not eaten by
 * `ans`. Both languages matter: a Hindi paper is typed with `उत्तर:`.
 */
const LABELS: ReadonlyArray<{ kind: LabelKind; words: readonly string[] }> = [
  {
    kind: 'answer',
    words: ['correct answer', 'answer', 'ans', 'सही उत्तर', 'उत्तर', 'जवाब'],
  },
  {
    kind: 'explanation',
    words: ['explanation', 'exp', 'reason', 'स्पष्टीकरण', 'व्याख्या', 'कारण'],
  },
  { kind: 'topic', words: ['topic', 'टॉपिक', 'विषय'] },
];

const SEPARATOR_RE = /^[ \t]*[:=.–-][ \t]*/;

/**
 * Read `Ans: B` / `Exp. ...` / `Topic - X` / `उत्तर: ख`, or null.
 *
 * A SEPARATOR IS REQUIRED, unless what follows is short enough to be a bare
 * answer letter (`Ans B`). That is the whole defence against a stem that
 * begins "Answer the following...", which a prefix match alone would swallow
 * and turn into an answer line.
 */
function readLabel(line: string): { kind: LabelKind; value: string } | null {
  const lower = line.toLowerCase();
  for (const label of LABELS) {
    for (const word of label.words) {
      if (!lower.startsWith(word)) continue;
      const rest = line.slice(word.length);
      const separator = SEPARATOR_RE.exec(rest);
      if (separator) {
        return { kind: label.kind, value: rest.slice(separator[0].length).trim() };
      }
      if (/^[ \t]+\S{1,3}$/.test(rest)) {
        return { kind: label.kind, value: rest.trim() };
      }
      if (rest.trim() === '') return { kind: label.kind, value: '' };
    }
  }
  return null;
}

// --------------------------------------------------------------------------
// Splitting the paste into blocks
// --------------------------------------------------------------------------

/**
 * True for a line that can only CONTINUE a question: an `Ans:`/`Exp:`/`Topic:`
 * line, or a line that is nothing but options.
 *
 * Needed because a blank line means "next question" in most pastes and
 * "I pressed Enter twice" in the rest. Splitting on the blank line and then
 * gluing continuations back on gets both right.
 */
function isContinuation(line: string): boolean {
  if (NUMBER_START.test(line)) return false;
  if (readLabel(line)) return true;
  const scan = scanOptions(line, 0, null);
  return scan.texts.length > 0 && scan.lead === '';
}

/** The paste as blocks of trimmed, non-empty lines. */
function splitBlocks(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: string[][] = [];
  let current: string[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      if (current.length > 0) blocks.push(current);
      current = [];
      continue;
    }
    // A new number starts a new question even with no blank line between.
    if (current.length > 0 && NUMBER_START.test(line)) {
      blocks.push(current);
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) blocks.push(current);

  const merged: string[][] = [];
  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (previous && isContinuation(block[0])) previous.push(...block);
    else merged.push([...block]);
  }
  return merged;
}

// --------------------------------------------------------------------------
// One block -> one row
// --------------------------------------------------------------------------

/** 'missing' when no answer was typed at all, null when it is not an option. */
function resolveAnswer(
  raw: string | null,
  options: readonly string[],
  family: readonly string[] | null,
): number | null | 'missing' {
  if (raw === null || raw.trim() === '') return 'missing';

  const cleaned = raw
    .replace(/^[([]\s*/, '')
    .replace(/\s*[)\].:,;।]\s*$/, '')
    .trim();
  const key = cleaned.toLowerCase();

  if (key.length === 1) {
    if (/^[1-9]$/.test(key)) {
      const fromNumber = Number(key) - 1;
      return fromNumber < options.length ? fromNumber : null;
    }
    for (const candidate of family ? [family, LATIN_LETTERS] : FAMILIES) {
      const idx = candidate.indexOf(key);
      if (idx >= 0 && idx < options.length) return idx;
    }
    return null;
  }

  const byText = options.findIndex((one) => one.toLowerCase() === key);
  return byText >= 0 ? byText : null;
}

function parseBlock(lines: readonly string[], index: number): ParsedQuestionRow {
  let number: number | null = null;
  const stemParts: string[] = [];
  const explanationParts: string[] = [];
  const options: string[] = [];
  let family: readonly string[] | null = null;
  let answerRaw: string | null = null;
  let topicName: string | null = null;
  // Plain prose joins the stem until an `Exp:` line, after which it is the
  // rest of the explanation: a two-line reason is normal in a typed paste.
  let plainTarget: 'stem' | 'explanation' = 'stem';

  lines.forEach((line, i) => {
    let rest = line;
    if (i === 0) {
      const start = NUMBER_START.exec(rest);
      if (start) {
        number = Number(start[1]);
        rest = rest.slice(start[0].length).trim();
      }
    }
    if (rest === '') return;

    const label = readLabel(rest);
    if (label) {
      if (label.kind === 'answer') {
        if (answerRaw === null) answerRaw = label.value;
      } else if (label.kind === 'explanation') {
        if (label.value !== '') explanationParts.push(label.value);
        plainTarget = 'explanation';
      } else if (topicName === null && label.value !== '') {
        topicName = label.value;
      }
      return;
    }

    const scan = scanOptions(rest, options.length, family);
    const prose = plainTarget === 'explanation' ? explanationParts : stemParts;
    if (scan.texts.length > 0) {
      family = scan.family;
      if (scan.lead !== '') prose.push(scan.lead);
      options.push(...scan.texts);
      return;
    }
    prose.push(rest);
  });

  const stem = stemParts.join(' ').trim();
  const explanationText = explanationParts.join(' ').trim();
  const explanation = explanationText === '' ? null : explanationText;
  const answer = resolveAnswer(answerRaw, options, family);
  const correctIdx = typeof answer === 'number' ? answer : null;

  let error: BulkRowError | null = null;
  if (stem === '') error = 'empty-stem';
  else if (stem.length > MAX_STEM_LENGTH) error = 'stem-too-long';
  else if (options.length !== OPTION_COUNT) error = 'option-count';
  else if (options.some((one) => one === '')) error = 'option-empty';
  else if (options.some((one) => one.length > MAX_OPTION_LENGTH))
    error = 'option-too-long';
  else if (answer === 'missing') error = 'missing-answer';
  else if (answer === null) error = 'unknown-answer';
  else if (explanation !== null && explanation.length > MAX_EXPLANATION_LENGTH)
    error = 'explanation-too-long';

  return {
    index,
    number,
    stem,
    options,
    correctIdx,
    explanation,
    topicName,
    // The question's own language, never the display mode: a question is
    // written in one language (`types.ts`). Any Devanagari makes it Hindi.
    lang: DEVANAGARI_RE.test(`${stem} ${options.join(' ')}`) ? 'hi' : 'en',
    error,
    raw: lines.join('\n'),
  };
}

/**
 * Parse a pasted block of questions. Never throws.
 *
 * Over the cap, NOTHING is accepted: `rows` is empty and `error` is
 * `'too-many'`, with `seen` saying how many blocks were counted so the
 * teacher can be told how many to take out.
 */
export function parseBulkQuestions(text: string): BulkParseResult {
  const blocks = typeof text === 'string' ? splitBlocks(text) : [];
  if (blocks.length > MAX_BULK_QUESTIONS) {
    return { rows: [], error: 'too-many', validCount: 0, seen: blocks.length };
  }

  const rows = blocks.map((block, i) => parseBlock(block, i + 1));
  return {
    rows,
    error: null,
    validCount: rows.filter((one) => one.error === null).length,
    seen: rows.length,
  };
}
