'use client';

/**
 * The teacher setup checklist (issue 46-teacher-setup-checklist).
 *
 * Five steps, each skippable, progress "3 of 5 done":
 *   Photo, About you, Exams + next date, Channels, First batch + share link.
 *
 * It reuses what exists instead of copying it: Exams and Batch are LINKS to the
 * screens that already own them (/teacher/profile, /teacher/batches), and a
 * step counts as done from the teacher's own data (`computeSetupProgress`), so
 * this page can never disagree with those screens. Only what had no screen
 * before is saved here: the photo, the bio and the two channels.
 *
 * The fetch and the photo cropper are props, so the test injects fakes: no real
 * network call, no canvas, no key (web/CLAUDE.md).
 *
 * Opening the page sets the `pp_setup_seen` marker, which is what makes the
 * first-sign-in redirect fire once.
 *
 * An ALIAS teacher has no Photo step at all (87-alias-teacher-photo-privacy):
 * the `avatars` bucket is public, so their real face may not be uploaded. The
 * step list comes from `computeSetupProgress`, which drops it, so "4 of 4 done"
 * stays reachable. If the mode could not be read the step still shows and the
 * route refuses the upload; `code: 'alias'` in that reply is what puts the
 * English AND Hindi reason on the screen.
 */
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { BOX, CARD, Field, Lines, PageHeader, PRIMARY_BUTTON, QUIET_BUTTON } from '@/components/teacher-ui';
import { DEFAULT_MODE, plain, type LangMode, type MessageKey } from '@/lib/i18n';
import { cropToAvatarWebp } from '@/lib/teacher-setup/crop-photo';
import {
  SETUP_SEEN_COOKIE,
  computeSetupProgress,
  type SetupFacts,
  type SetupStepId,
} from '@/lib/teacher-setup/progress';
import { cn } from '@/lib/utils';

const STEP_KEY: Record<SetupStepId, MessageKey> = {
  photo: 'setup.step.photo',
  about: 'setup.step.about',
  exams: 'setup.step.exams',
  channels: 'setup.step.channels',
  batch: 'setup.step.batch',
};

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

type Note = { kind: 'ok' | 'error'; text: string } | null;

export function TeacherSetup({
  facts,
  mode = DEFAULT_MODE,
  fetchImpl,
  cropPhoto = cropToAvatarWebp,
  onDone = () => window.location.assign('/teacher/home'),
}: {
  facts: SetupFacts;
  mode?: LangMode;
  fetchImpl?: typeof fetch;
  cropPhoto?: (file: File) => Promise<Blob>;
  /** Where "Done for now" goes once the dismissal is saved. */
  onDone?: () => void;
}) {
  const call: typeof fetch = (...args) => (fetchImpl ?? fetch)(...args);
  const p = (key: MessageKey) => plain(key, mode);

  const [state, setState] = useState<SetupFacts>(facts);
  const progress = computeSetupProgress(state);
  const [active, setActive] = useState<number>(() => {
    const first = computeSetupProgress(facts).steps.findIndex((s) => !s.done);
    return first === -1 ? 0 : first;
  });
  const [bioEn, setBioEn] = useState(facts.bioEn ?? '');
  const [bioHi, setBioHi] = useState(facts.bioHi ?? '');
  const [youtube, setYoutube] = useState(facts.youtubeChannelUrl ?? '');
  const [instagram, setInstagram] = useState(facts.instagramHandle ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    try {
      document.cookie = `${SETUP_SEEN_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
    } catch {
      // Cookies blocked: the redirect may fire again on the next sign-in. Harmless.
    }
  }, []);

  function go(index: number) {
    setNote(null);
    setActive(Math.max(0, Math.min(index, progress.steps.length - 1)));
  }

  async function postJson(body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
    const res = await call('/api/teacher/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      // A body that is not JSON is a failure with the fixed message below.
    }
    return { ok: res.ok, data };
  }

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch {
      setNote({ kind: 'error', text: p('setup.saveFailed') });
    } finally {
      setBusy(false);
    }
  }

  const failure = (data: Record<string, unknown>): Note => ({
    kind: 'error',
    text: typeof data.error === 'string' ? data.error : p('setup.saveFailed'),
  });

  const saveAbout = () =>
    run(async () => {
      const { ok, data } = await postJson({ action: 'about', bioEn, bioHi });
      if (!ok) return setNote(failure(data));
      setState((s) => ({ ...s, bioEn: bioEn.trim() || null, bioHi: bioHi.trim() || null }));
      setNote({ kind: 'ok', text: p('setup.saved') });
    });

  const saveChannels = () =>
    run(async () => {
      const { ok, data } = await postJson({ action: 'channels', youtube, instagram });
      if (!ok) return setNote(failure(data));
      const yt = typeof data.youtube === 'string' ? data.youtube : null;
      const ig = typeof data.instagram === 'string' ? data.instagram : null;
      setState((s) => ({ ...s, youtubeChannelUrl: yt, instagramHandle: ig }));
      setYoutube(yt ?? '');
      setInstagram(ig ?? '');
      setNote({ kind: 'ok', text: p('setup.saved') });
    });

  const uploadPhoto = (file: File) =>
    run(async () => {
      if (!IMAGE_TYPES.includes(file.type)) {
        return setNote({ kind: 'error', text: p('setup.photo.notImage') });
      }
      const blob = await cropPhoto(file);
      const form = new FormData();
      form.append('photo', new File([blob], 'avatar.webp', { type: 'image/webp' }));
      const res = await call('/api/teacher/photo', { method: 'POST', body: form });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const aliased = data.code === 'alias';
        return setNote({
          kind: 'error',
          text: aliased
            ? p('setup.photo.aliasOnly')
            : res.status === 413
              ? p('setup.photo.tooBig')
              : p('setup.photo.failed'),
        });
      }
      setState((s) => ({ ...s, photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : 'saved' }));
      setNote({ kind: 'ok', text: p('setup.photo.saved') });
    });

  const removePhoto = () =>
    run(async () => {
      const res = await call('/api/teacher/photo', { method: 'DELETE' });
      if (!res.ok) return setNote({ kind: 'error', text: p('setup.photo.failed') });
      setState((s) => ({ ...s, photoUrl: null }));
      setNote({ kind: 'ok', text: p('setup.photo.removed') });
    });

  const doneForNow = () =>
    run(async () => {
      const { ok, data } = await postJson({ action: 'done' });
      if (!ok) return setNote(failure(data));
      onDone();
    });

  // The list can be shorter than SETUP_STEP_IDS (no Photo step in alias mode),
  // so every index here is read off `progress.steps`, never off the constant.
  const current = progress.steps[Math.min(active, progress.steps.length - 1)];
  const id = current.id;
  const next = (
    <div className="flex flex-col gap-2 sm:flex-row">
      {active < progress.steps.length - 1 ? (
        <button type="button" onClick={() => go(active + 1)} className={cn(QUIET_BUTTON, 'sm:w-auto')}>
          {p(current.done ? 'setup.next' : 'setup.skip')}
        </button>
      ) : null}
    </div>
  );

  function panel(): ReactNode {
    switch (id) {
      case 'photo':
        return (
          <>
            <p className="text-sm leading-5 text-muted-foreground">{p('setup.photo.help')}</p>
            {state.photoUrl && state.photoUrl.startsWith('http') ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={state.photoUrl}
                alt=""
                width={96}
                height={96}
                className="size-24 rounded-full border border-border object-cover"
              />
            ) : null}
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className={cn(PRIMARY_BUTTON, 'cursor-pointer sm:w-auto', busy && 'opacity-60')}>
                {p(state.photoUrl ? 'setup.photo.change' : 'setup.photo.choose')}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label={p(state.photoUrl ? 'setup.photo.change' : 'setup.photo.choose')}
                  disabled={busy}
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void uploadPhoto(file);
                  }}
                />
              </label>
              {state.photoUrl ? (
                <button type="button" onClick={removePhoto} disabled={busy} className={cn(QUIET_BUTTON, 'sm:w-auto')}>
                  {p('setup.photo.remove')}
                </button>
              ) : null}
            </div>
          </>
        );
      case 'about':
        return (
          <>
            <p className="text-sm leading-5 text-muted-foreground">{p('setup.about.help')}</p>
            <Field labelKey="setup.about.bioEn" mode={mode}>
              <textarea
                aria-label={p('setup.about.bioEn')}
                value={bioEn}
                maxLength={500}
                rows={3}
                onChange={(event) => setBioEn(event.target.value)}
                className={cn(BOX, 'py-2')}
              />
            </Field>
            <Field labelKey="setup.about.bioHi" mode={mode}>
              <textarea
                aria-label={p('setup.about.bioHi')}
                value={bioHi}
                maxLength={500}
                rows={3}
                onChange={(event) => setBioHi(event.target.value)}
                className={cn(BOX, 'py-2')}
              />
            </Field>
            <button type="button" onClick={saveAbout} disabled={busy} className={cn(PRIMARY_BUTTON, 'sm:w-auto')}>
              {p('setup.save')}
            </button>
          </>
        );
      case 'exams':
        return (
          <>
            <p className="text-sm leading-5 text-muted-foreground">{p('setup.exams.help')}</p>
            <Link href="/teacher/profile" prefetch={false} className={cn(PRIMARY_BUTTON, 'sm:w-auto')}>
              {p('setup.exams.open')}
            </Link>
          </>
        );
      case 'channels':
        return (
          <>
            <p className="text-sm leading-5 text-muted-foreground">{p('setup.channels.help')}</p>
            <Field labelKey="setup.channels.youtube" mode={mode}>
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                aria-label={p('setup.channels.youtube')}
                placeholder={p('setup.channels.youtubeHint')}
                value={youtube}
                onChange={(event) => setYoutube(event.target.value)}
                className={BOX}
              />
            </Field>
            <Field labelKey="setup.channels.instagram" mode={mode}>
              <input
                type="text"
                autoCapitalize="none"
                aria-label={p('setup.channels.instagram')}
                placeholder={p('setup.channels.instagramHint')}
                value={instagram}
                onChange={(event) => setInstagram(event.target.value)}
                className={BOX}
              />
            </Field>
            <button type="button" onClick={saveChannels} disabled={busy} className={cn(PRIMARY_BUTTON, 'sm:w-auto')}>
              {p('setup.save')}
            </button>
          </>
        );
      case 'batch':
        return (
          <>
            <p className="text-sm leading-5 text-muted-foreground">{p('setup.batch.help')}</p>
            <Link href="/teacher/batches" prefetch={false} className={cn(PRIMARY_BUTTON, 'sm:w-auto')}>
              {p('setup.batch.open')}
            </Link>
          </>
        );
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <PageHeader titleKey="setup.title" mode={mode} subtitle={p('setup.subtitle')} />

      <p className="text-base leading-6 font-medium tabular-nums">
        {p('setup.progress')
          .replace('{done}', String(progress.doneCount))
          .replace('{total}', String(progress.total))}
      </p>
      {progress.doneCount === progress.total ? (
        <p role="status" className="text-sm leading-5 text-muted-foreground">
          {p('setup.allDone')}
        </p>
      ) : null}

      <ol className="flex flex-wrap gap-2">
        {progress.steps.map((step, index) => (
          <li key={step.id}>
            <button
              type="button"
              onClick={() => go(index)}
              aria-current={index === active ? 'step' : undefined}
              className={cn(
                'inline-flex min-h-12 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-transform duration-150 hover:scale-[1.02]',
                index === active ? 'border-2 border-primary text-primary' : 'border-border text-foreground',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-6 items-center justify-center rounded-full text-xs font-bold tabular-nums',
                  step.done ? 'bg-primary text-primary-foreground' : 'border border-border',
                )}
              >
                {step.done ? <Check size={14} strokeWidth={3} /> : index + 1}
              </span>
              <span>
                <Lines keyName={STEP_KEY[step.id]} mode={mode} />
              </span>
              {step.done ? <span className="sr-only">{p('setup.stepDone')}</span> : null}
            </button>
          </li>
        ))}
      </ol>

      <div className={cn(CARD, 'flex flex-col gap-3 p-4')}>
        <h2 className="text-lg leading-6 font-bold">
          <Lines keyName={STEP_KEY[id]} mode={mode} />
        </h2>
        {panel()}
        {note ? (
          <p
            role={note.kind === 'error' ? 'alert' : 'status'}
            className={cn('text-sm leading-5', note.kind === 'error' ? 'text-destructive' : 'text-muted-foreground')}
          >
            {note.text}
          </p>
        ) : null}
        {next}
      </div>

      <button type="button" onClick={doneForNow} disabled={busy} className={cn(QUIET_BUTTON, 'sm:w-auto sm:self-start')}>
        {p('setup.doneForNow')}
      </button>
    </section>
  );
}
