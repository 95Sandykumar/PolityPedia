/**
 * The YouTube and Instagram buttons on the student's teacher page
 * (issue 46-teacher-setup-checklist).
 *
 * Plain `<a rel="noopener">`: an outside link, no script. The values come from
 * `teachers_public`, and are re-checked HERE as well as in the database
 * (https only, a handle shape) because a stored value ends up in an `href`.
 * Renders nothing when the teacher set neither, so the page does not gain an
 * empty row. The button names are brand names, so they are not translated.
 */
import { ExternalLink } from 'lucide-react';
import { INSTAGRAM_DB_PATTERN } from '@/lib/teacher-setup/channels';
import { DEFAULT_MODE, plain, type LangMode } from '@/lib/i18n';

export interface PublicChannelsView {
  youtubeChannelUrl: string | null;
  instagramHandle: string | null;
}

const LINK =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] border border-border bg-card px-4 text-base font-medium text-foreground transition-transform duration-150 hover:scale-[1.02]';

function Chip({ href, name }: { href: string; name: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
      {name}
      <ExternalLink size={16} aria-hidden="true" />
    </a>
  );
}

export function TeacherChannels({
  channels,
  mode = DEFAULT_MODE,
}: {
  channels: PublicChannelsView;
  mode?: LangMode;
}) {
  const youtube =
    channels.youtubeChannelUrl && /^https:\/\//.test(channels.youtubeChannelUrl)
      ? channels.youtubeChannelUrl
      : null;
  const instagram =
    channels.instagramHandle && INSTAGRAM_DB_PATTERN.test(channels.instagramHandle)
      ? `https://www.instagram.com/${channels.instagramHandle}/`
      : null;
  if (!youtube && !instagram) return null;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm leading-5 font-medium text-muted-foreground">
        {plain('setup.public.follow', mode)}
      </p>
      <div className="flex flex-wrap gap-2">
        {youtube ? <Chip href={youtube} name="YouTube" /> : null}
        {instagram ? <Chip href={instagram} name="Instagram" /> : null}
      </div>
    </div>
  );
}
