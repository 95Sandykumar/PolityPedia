'use client';

/**
 * Subject and topic pickers (issue 49-subjects-and-topics).
 *
 *  * `TopicPicker`   one subject dropdown, a search box and one topic dropdown,
 *                    plus "Add my own topic". Used per question (the mock set
 *                    editor and the past paper review share `QuestionForm`).
 *  * `TestTagsForm`  per test: kind (full / subject / topic), the subject or
 *                    topic, and an optional marks override.
 *
 * A teacher's own topic lives in the same list but only they receive it (RLS),
 * so nothing here filters by owner. The database trigger is the real gate: a
 * question cannot point at another teacher's private topic.
 *
 * Every label comes from `src/lib/i18n.ts` in English and Hindi.
 */
import { useMemo, useState } from 'react';
import { BOX, Field, PRIMARY_BUTTON, QUIET_BUTTON } from '@/components/teacher-ui';
import { plain, type LangMode } from '@/lib/i18n';
import { createBrowserTaxonomyClient } from '@/lib/taxonomy/browser-taxonomy-client';
import type { BrowserMockSetsClient, MockTest, MockTestKind, MockTestTags } from '@/lib/mocks/types';
import {
  nameOf,
  topicsFor,
  type BrowserTaxonomyClient,
  type TaxonomyOptions,
  type Topic,
} from '@/lib/taxonomy/types';
import { cn } from '@/lib/utils';

/** What a screen hands down so a picker can offer topics and add one. */
export interface TaxonomyBag {
  options: TaxonomyOptions;
  /** Called with the stored topic so the parent can add it to its list. */
  onTopicAdded: (topic: Topic) => void;
  client: BrowserTaxonomyClient;
}

/**
 * The bag a screen passes to its pickers. `undefined` when the server found no
 * subjects (no keys, or 0068 not applied yet): the pickers then stay hidden
 * and the screen works exactly as before.
 */
export function useTaxonomyBag(
  initial: TaxonomyOptions | undefined,
  client?: BrowserTaxonomyClient,
): TaxonomyBag | undefined {
  const [topics, setTopics] = useState<Topic[]>(initial?.topics ?? []);
  const fallback = useMemo(() => createBrowserTaxonomyClient(), []);

  if (!initial || initial.subjects.length === 0) return undefined;
  return {
    options: { subjects: initial.subjects, topics },
    onTopicAdded: (topic) =>
      setTopics((current) => (current.some((one) => one.id === topic.id) ? current : [...current, topic])),
    client: client ?? fallback,
  };
}

export interface Tag {
  subjectId: string | null;
  topicId: string | null;
}

export function TopicPicker({
  bag,
  value,
  onChange,
  mode,
  withTopic = true,
  idPrefix,
}: {
  bag: TaxonomyBag;
  value: Tag;
  onChange: (next: Tag) => void;
  mode: LangMode;
  /** false = a subject test: pick a subject only. */
  withTopic?: boolean;
  idPrefix: string;
}) {
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState(false);
  const [busy, setBusy] = useState(false);

  const { subjects, topics } = bag.options;
  const shown = topicsFor(topics, value.subjectId, query);

  async function add() {
    if (!value.subjectId || busy || name.trim().length === 0) return;
    setBusy(true);
    setProblem(false);
    try {
      const topic = await bag.client.addTopic({ subjectId: value.subjectId, nameEn: name });
      bag.onTopicAdded(topic);
      onChange({ subjectId: topic.subjectId, topicId: topic.id });
      setName('');
      setAdding(false);
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Field labelKey="tag.subject" mode={mode}>
        <select
          id={`${idPrefix}-subject`}
          value={value.subjectId ?? ''}
          aria-label={plain('tag.subject', mode)}
          onChange={(event) =>
            onChange({ subjectId: event.target.value === '' ? null : event.target.value, topicId: null })
          }
          className={BOX}
        >
          <option value="">{plain('tag.none', mode)}</option>
          {subjects.map((one) => (
            <option key={one.id} value={one.id}>
              {nameOf(one, mode)}
            </option>
          ))}
        </select>
      </Field>

      {withTopic && value.subjectId ? (
        <>
          <input
            type="search"
            value={query}
            placeholder={plain('tag.search', mode)}
            aria-label={plain('tag.search', mode)}
            onChange={(event) => setQuery(event.target.value)}
            className={BOX}
          />
          <Field labelKey="tag.topic" mode={mode}>
            <select
              id={`${idPrefix}-topic`}
              value={value.topicId ?? ''}
              aria-label={plain('tag.topic', mode)}
              onChange={(event) =>
                onChange({
                  subjectId: value.subjectId,
                  topicId: event.target.value === '' ? null : event.target.value,
                })
              }
              className={BOX}
            >
              <option value="">{plain('tag.none', mode)}</option>
              {shown.map((one) => (
                <option key={one.id} value={one.id}>
                  {nameOf(one, mode)}
                </option>
              ))}
            </select>
          </Field>

          {adding ? (
            <div className="flex items-end gap-2">
              <input
                type="text"
                value={name}
                maxLength={120}
                placeholder={plain('tag.addTopicName', mode)}
                aria-label={plain('tag.addTopicName', mode)}
                onChange={(event) => setName(event.target.value)}
                className={BOX}
              />
              <button
                type="button"
                disabled={busy || name.trim().length === 0}
                onClick={add}
                className={cn(PRIMARY_BUTTON, 'w-auto px-4')}
              >
                {plain('tag.addTopicSave', mode)}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setAdding(true)} className={QUIET_BUTTON}>
              {plain('tag.addTopic', mode)}
            </button>
          )}
          {problem ? (
            <p role="alert" className="text-sm font-medium text-wrong">
              {plain('tag.failed', mode)}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function marksText(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

/** The text of a marks box -> a number, null for empty, NaN for junk. */
function readMarksBox(raw: string): number | null {
  const trimmed = raw.trim();
  return trimmed.length === 0 ? null : Number(trimmed);
}

export function TestTagsForm({
  test,
  bag,
  client,
  mode,
  onSaved,
}: {
  test: MockTest;
  bag: TaxonomyBag;
  client: Pick<BrowserMockSetsClient, 'saveTestTags'>;
  mode: LangMode;
  onSaved: (saved: MockTest) => void;
}) {
  const [kind, setKind] = useState<MockTestKind>(test.kind ?? 'full');
  const [tag, setTag] = useState<Tag>({
    subjectId: test.subjectId ?? null,
    topicId: test.topicId ?? null,
  });
  const [right, setRight] = useState(marksText(test.marksCorrect));
  const [wrong, setWrong] = useState(marksText(test.marksWrong));
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'idle' | 'saved' | 'failed'>('idle');

  async function save() {
    if (busy || !client.saveTestTags) return;
    const tags: MockTestTags = {
      kind,
      subjectId: kind === 'full' ? null : tag.subjectId,
      topicId: kind === 'topic' ? tag.topicId : null,
      marksCorrect: readMarksBox(right),
      marksWrong: readMarksBox(wrong),
    };
    // Asked here too, so a typo gets the answer with no request.
    const badRight = tags.marksCorrect !== null && !(tags.marksCorrect > 0);
    const badWrong = tags.marksWrong !== null && !(tags.marksWrong <= 0);
    if (badRight || badWrong) {
      setState('failed');
      return;
    }

    setBusy(true);
    setState('idle');
    try {
      onSaved(await client.saveTestTags(test.id, tags));
      setState('saved');
    } catch {
      setState('failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-border p-3">
      <Field labelKey="tag.kind" mode={mode}>
        <select
          value={kind}
          aria-label={plain('tag.kind', mode)}
          onChange={(event) => setKind(event.target.value as MockTestKind)}
          className={BOX}
        >
          <option value="full">{plain('tag.kindFull', mode)}</option>
          <option value="subject">{plain('tag.kindSubject', mode)}</option>
          <option value="topic">{plain('tag.kindTopic', mode)}</option>
        </select>
      </Field>

      {kind !== 'full' ? (
        <TopicPicker
          bag={bag}
          value={tag}
          onChange={setTag}
          mode={mode}
          withTopic={kind === 'topic'}
          idPrefix={`test-${test.id}`}
        />
      ) : null}

      <div className="flex gap-2">
        <Field labelKey="tag.marksRight" mode={mode}>
          <input
            type="number"
            inputMode="decimal"
            step="0.25"
            min={0}
            value={right}
            aria-label={plain('tag.marksRight', mode)}
            onChange={(event) => setRight(event.target.value)}
            className={`${BOX} tabular-nums`}
          />
        </Field>
        <Field labelKey="tag.marksWrong" mode={mode}>
          <input
            type="number"
            inputMode="decimal"
            step="0.25"
            max={0}
            value={wrong}
            aria-label={plain('tag.marksWrong', mode)}
            onChange={(event) => setWrong(event.target.value)}
            className={`${BOX} tabular-nums`}
          />
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">{plain('tag.marksHint', mode)}</p>

      {state === 'failed' ? (
        <p role="alert" className="text-sm font-medium text-wrong">
          {plain('tag.failed', mode)}
        </p>
      ) : null}
      {state === 'saved' ? (
        <p role="status" className="text-sm font-medium text-primary">
          {plain('tag.saved', mode)}
        </p>
      ) : null}

      <button type="button" disabled={busy} onClick={save} className={PRIMARY_BUTTON}>
        {plain('tag.save', mode)}
      </button>
    </div>
  );
}
