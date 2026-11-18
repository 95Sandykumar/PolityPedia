/**
 * The bulk paste parser (issue 50c-bulk-question-parser).
 *
 * A teacher pastes a whole set of typed questions out of Word or WhatsApp and
 * expects a preview table, not a silent failure. These tests pin the exact
 * shapes that arrive in real pastes: three option styles, options on one line
 * or on four, Hindi text with Hindi letters, a missing Exp or Topic, and the
 * four ways a row is broken.
 *
 * The parser NEVER throws and never drops a row: a broken row comes back with
 * an error code, so the preview can show the teacher which line to fix
 * (issue 50d renders them). The only whole-paste refusal is the 200 cap.
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_BULK_QUESTIONS,
  parseBulkQuestions,
  type ParsedQuestionRow,
} from '../bulk-paste';

/** The one row of a paste that should hold exactly one row. */
function onlyRow(text: string): ParsedQuestionRow {
  const result = parseBulkQuestions(text);
  expect(result.error).toBeNull();
  expect(result.rows).toHaveLength(1);
  return result.rows[0];
}

/** `count` questions in the canonical format, numbered from 1. */
function manyQuestions(count: number): string {
  const blocks: string[] = [];
  for (let n = 1; n <= count; n += 1) {
    blocks.push(`${n}. Question ${n}?\n(A) One (B) Two (C) Three (D) Four\nAns: C`);
  }
  return blocks.join('\n\n');
}

describe('parseBulkQuestions: the canonical format', () => {
  const CANONICAL = [
    '1. Who wrote Leviathan?',
    '(A) Locke (B) Hobbes (C) Rousseau (D) Mill',
    'Ans: B',
    'Exp: Hobbes, 1651.',
    'Topic: Western political thought',
  ].join('\n');

  it('reads every field of the design.md example', () => {
    const row = onlyRow(CANONICAL);

    expect(row.error).toBeNull();
    expect(row.index).toBe(1);
    expect(row.number).toBe(1);
    expect(row.stem).toBe('Who wrote Leviathan?');
    expect(row.options).toEqual(['Locke', 'Hobbes', 'Rousseau', 'Mill']);
    expect(row.correctIdx).toBe(1);
    expect(row.explanation).toBe('Hobbes, 1651.');
    expect(row.topicName).toBe('Western political thought');
    expect(row.lang).toBe('en');
  });

  it('counts the valid rows and keeps the raw block for the preview', () => {
    const result = parseBulkQuestions(CANONICAL);

    expect(result.validCount).toBe(1);
    expect(result.seen).toBe(1);
    expect(result.rows[0].raw).toContain('Who wrote Leviathan?');
  });

  it('survives Windows line endings and trailing spaces', () => {
    const row = onlyRow(
      '1. Who wrote Leviathan?  \r\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill \r\nAns: B\r\n',
    );

    expect(row.stem).toBe('Who wrote Leviathan?');
    expect(row.options).toEqual(['Locke', 'Hobbes', 'Rousseau', 'Mill']);
    expect(row.correctIdx).toBe(1);
  });

  it('returns no rows and no error for an empty paste', () => {
    const result = parseBulkQuestions('   \n\n  ');

    expect(result.rows).toEqual([]);
    expect(result.error).toBeNull();
    expect(result.validCount).toBe(0);
  });
});

describe('parseBulkQuestions: option styles', () => {
  it('accepts a) on four separate lines', () => {
    const row = onlyRow(
      ['2) Who wrote The Prince?', 'a) Plato', 'b) Machiavelli', 'c) Marx', 'd) Mill', 'Ans: b'].join(
        '\n',
      ),
    );

    expect(row.error).toBeNull();
    expect(row.number).toBe(2);
    expect(row.options).toEqual(['Plato', 'Machiavelli', 'Marx', 'Mill']);
    expect(row.correctIdx).toBe(1);
  });

  it('accepts A. on one line', () => {
    const row = onlyRow(
      ['1. Who wrote The Social Contract?', 'A. Locke B. Hobbes C. Rousseau D. Mill', 'Answer: C'].join(
        '\n',
      ),
    );

    expect(row.error).toBeNull();
    expect(row.options).toEqual(['Locke', 'Hobbes', 'Rousseau', 'Mill']);
    expect(row.correctIdx).toBe(2);
  });

  it('accepts lowercase (a) with the stem and the options on one line', () => {
    const row = onlyRow('1. Who wrote Utilitarianism? (a) Locke (b) Hobbes (c) Rousseau (d) Mill\nAns: D');

    expect(row.error).toBeNull();
    expect(row.stem).toBe('Who wrote Utilitarianism?');
    expect(row.options).toEqual(['Locke', 'Hobbes', 'Rousseau', 'Mill']);
    expect(row.correctIdx).toBe(3);
  });

  it('does not read a mid-sentence "a." as an option marker', () => {
    const row = onlyRow(
      [
        '1. Which of these is a. correct statement about sovereignty?',
        '(A) One (B) Two (C) Three (D) Four',
        'Ans: A',
      ].join('\n'),
    );

    expect(row.error).toBeNull();
    expect(row.stem).toBe('Which of these is a. correct statement about sovereignty?');
    expect(row.options).toEqual(['One', 'Two', 'Three', 'Four']);
  });

  it('does not read "Answer the following" as an answer line', () => {
    const row = onlyRow(
      [
        '1. Answer the following about the Preamble.',
        'Which word was added in 1976?',
        '(A) Socialist (B) Union (C) Republic (D) Justice',
        'Ans: A',
      ].join('\n'),
    );

    expect(row.error).toBeNull();
    expect(row.stem).toBe('Answer the following about the Preamble. Which word was added in 1976?');
    expect(row.correctIdx).toBe(0);
  });
});

describe('parseBulkQuestions: Hindi', () => {
  it('marks a Devanagari question as hi', () => {
    const row = onlyRow(
      [
        '1. भारत का संविधान कब लागू हुआ?',
        '(A) 1947 (B) 1949 (C) 1950 (D) 1952',
        'Ans: C',
        'Exp: 26 जनवरी 1950 को लागू हुआ।',
        'Topic: भारतीय संविधान',
      ].join('\n'),
    );

    expect(row.error).toBeNull();
    expect(row.lang).toBe('hi');
    expect(row.stem).toBe('भारत का संविधान कब लागू हुआ?');
    expect(row.correctIdx).toBe(2);
    expect(row.topicName).toBe('भारतीय संविधान');
  });

  it('accepts Hindi option letters and a Hindi उत्तर label', () => {
    const row = onlyRow(
      [
        '1. लेवियाथन किसने लिखा?',
        '(क) लॉक (ख) हॉब्स (ग) रूसो (घ) मिल',
        'उत्तर: ख',
        'व्याख्या: हॉब्स, 1651।',
      ].join('\n'),
    );

    expect(row.error).toBeNull();
    expect(row.lang).toBe('hi');
    expect(row.options).toEqual(['लॉक', 'हॉब्स', 'रूसो', 'मिल']);
    expect(row.correctIdx).toBe(1);
    expect(row.explanation).toBe('हॉब्स, 1651।');
  });
});

describe('parseBulkQuestions: what is optional', () => {
  it('accepts a question with no Exp and no Topic', () => {
    const row = onlyRow('1. Who wrote Leviathan?\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill\nAns: B');

    expect(row.error).toBeNull();
    expect(row.explanation).toBeNull();
    expect(row.topicName).toBeNull();
  });

  it('accepts a question with no number of its own', () => {
    const row = onlyRow('Who wrote Leviathan?\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill\nAns: B');

    expect(row.error).toBeNull();
    expect(row.number).toBeNull();
    expect(row.stem).toBe('Who wrote Leviathan?');
  });

  it('reads an answer given as the option text', () => {
    const row = onlyRow('1. Who wrote Leviathan?\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill\nAns: Hobbes');

    expect(row.error).toBeNull();
    expect(row.correctIdx).toBe(1);
  });

  it('joins a two-line explanation', () => {
    const row = onlyRow(
      [
        '1. Who wrote Leviathan?',
        '(A) Locke (B) Hobbes (C) Rousseau (D) Mill',
        'Ans: B',
        'Exp: Hobbes, 1651.',
        'He wrote it in exile in Paris.',
      ].join('\n'),
    );

    expect(row.error).toBeNull();
    expect(row.stem).toBe('Who wrote Leviathan?');
    expect(row.explanation).toBe('Hobbes, 1651. He wrote it in exile in Paris.');
  });
});

describe('parseBulkQuestions: splitting a paste', () => {
  it('splits on blank lines between questions', () => {
    const result = parseBulkQuestions(
      [
        '1. Who wrote Leviathan?',
        '(A) Locke (B) Hobbes (C) Rousseau (D) Mill',
        'Ans: B',
        '',
        '',
        '2. Who wrote The Prince?',
        '(A) Plato (B) Machiavelli (C) Marx (D) Mill',
        'Ans: B',
      ].join('\n'),
    );

    expect(result.error).toBeNull();
    expect(result.rows).toHaveLength(2);
    expect(result.validCount).toBe(2);
    expect(result.rows[1].number).toBe(2);
    expect(result.rows[1].stem).toBe('Who wrote The Prince?');
  });

  it('splits on the next number when there is no blank line', () => {
    const result = parseBulkQuestions(
      [
        '1. Who wrote Leviathan?',
        '(A) Locke (B) Hobbes (C) Rousseau (D) Mill',
        'Ans: B',
        '2. Who wrote The Prince?',
        '(A) Plato (B) Machiavelli (C) Marx (D) Mill',
        'Ans: B',
      ].join('\n'),
    );

    expect(result.rows).toHaveLength(2);
    expect(result.validCount).toBe(2);
  });

  it('keeps a blank line inside one question with the question it belongs to', () => {
    const result = parseBulkQuestions(
      ['1. Who wrote Leviathan?', '', '(A) Locke (B) Hobbes (C) Rousseau (D) Mill', '', 'Ans: B'].join(
        '\n',
      ),
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].error).toBeNull();
    expect(result.rows[0].correctIdx).toBe(1);
  });
});

describe('parseBulkQuestions: broken rows', () => {
  it('refuses three options with option-count', () => {
    const row = onlyRow('1. Who wrote Leviathan?\n(A) Locke (B) Hobbes (C) Rousseau\nAns: B');

    expect(row.error).toBe('option-count');
    expect(row.options).toHaveLength(3);
  });

  it('refuses five options with option-count', () => {
    const row = onlyRow(
      '1. Who wrote Leviathan?\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill (E) Kant\nAns: B',
    );

    expect(row.error).toBe('option-count');
  });

  it('refuses a missing answer with missing-answer', () => {
    const row = onlyRow('1. Who wrote Leviathan?\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill');

    expect(row.error).toBe('missing-answer');
    expect(row.correctIdx).toBeNull();
  });

  it('refuses an answer that is not one of the options with unknown-answer', () => {
    const row = onlyRow('1. Who wrote Leviathan?\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill\nAns: E');

    expect(row.error).toBe('unknown-answer');
    expect(row.correctIdx).toBeNull();
  });

  it('refuses an answer text that is not one of the options with unknown-answer', () => {
    const row = onlyRow('1. Who wrote Leviathan?\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill\nAns: Kant');

    expect(row.error).toBe('unknown-answer');
  });

  it('refuses an empty stem with empty-stem', () => {
    const row = onlyRow('1.\n(A) Locke (B) Hobbes (C) Rousseau (D) Mill\nAns: B');

    expect(row.error).toBe('empty-stem');
    expect(row.stem).toBe('');
  });

  it('keeps a broken row in place beside the good ones', () => {
    const result = parseBulkQuestions(
      [
        '1. Who wrote Leviathan?',
        '(A) Locke (B) Hobbes (C) Rousseau (D) Mill',
        'Ans: B',
        '',
        '2. Who wrote The Prince?',
        '(A) Plato (B) Machiavelli (C) Marx',
        'Ans: B',
        '',
        '3. Who wrote On Liberty?',
        '(A) Plato (B) Machiavelli (C) Marx (D) Mill',
        'Ans: D',
      ].join('\n'),
    );

    expect(result.rows).toHaveLength(3);
    expect(result.rows.map((one) => one.error)).toEqual([null, 'option-count', null]);
    expect(result.validCount).toBe(2);
    expect(result.rows[2].index).toBe(3);
  });
});

describe('parseBulkQuestions: the 200 cap', () => {
  it('accepts 200 questions', () => {
    const result = parseBulkQuestions(manyQuestions(MAX_BULK_QUESTIONS));

    expect(MAX_BULK_QUESTIONS).toBe(200);
    expect(result.error).toBeNull();
    expect(result.rows).toHaveLength(200);
    expect(result.validCount).toBe(200);
  });

  it('refuses 201 questions whole, accepting no row at all', () => {
    const result = parseBulkQuestions(manyQuestions(MAX_BULK_QUESTIONS + 1));

    expect(result.error).toBe('too-many');
    expect(result.rows).toEqual([]);
    expect(result.validCount).toBe(0);
    expect(result.seen).toBe(201);
  });
});
