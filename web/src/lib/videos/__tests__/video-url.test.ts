/**
 * The multi-platform video link parser (issue 47a-videos-schema-and-url-parser).
 *
 * design.md section 4, row 0043_videos_multi_platform: a teacher pastes a
 * YouTube video, a YouTube Shorts, a YouTube live link, or an Instagram reel
 * or post link. Everything else is refused with a message the teacher can act
 * on.
 *
 * Pure string work: no network, no key, no YouTube Data API, no Instagram
 * Graph API. These cases are the whole contract, so the route handler (47b)
 * and the teacher page can never disagree about what a valid link is.
 *
 * The canonical URL this parser returns is what lands in
 * `teacher_videos.url`, so the last two tests assert it against the same
 * patterns the CHECK constraints in 0070_videos_multi_platform.sql use.
 */
import { describe, expect, it } from 'vitest';
import {
  INSTAGRAM_NOT_A_REEL_ERROR,
  INSTAGRAM_URL_DB_PATTERN,
  VIDEO_URL_ERROR,
  YOUTUBE_NO_ID_ERROR,
  parseVideoUrl,
} from '../video-url';
import { YOUTUBE_ID_RE } from '../youtube-url';

const ID = 'dQw4w9WgXcQ';
const CODE = 'Cx1_ab-23';

/** The parsed value, or a failure that names the case that went wrong. */
function parsed(input: string) {
  const result = parseVideoUrl(input);
  if (!result.ok) throw new Error(`${input} was refused: ${result.error}`);
  return result.value;
}

function refusal(input: unknown): string {
  const result = parseVideoUrl(input as string);
  if (result.ok) throw new Error(`${String(input)} was accepted: ${JSON.stringify(result.value)}`);
  return result.error;
}

describe('YouTube links a teacher really pastes', () => {
  it('takes a watch link', () => {
    expect(parsed(`https://www.youtube.com/watch?v=${ID}`)).toEqual({
      platform: 'youtube',
      kind: 'video',
      url: `https://www.youtube.com/watch?v=${ID}`,
      youtubeId: ID,
    });
  });

  it('strips the tracking tail off a watch link', () => {
    expect(
      parsed(`https://youtube.com/watch?v=${ID}&list=PLabc123&index=2&t=42&utm_source=x`).url,
    ).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it('canonicalises the mobile host', () => {
    expect(parsed(`https://m.youtube.com/watch?v=${ID}`).url).toBe(
      `https://www.youtube.com/watch?v=${ID}`,
    );
  });

  it('takes a youtu.be link', () => {
    expect(parsed(`https://youtu.be/${ID}`)).toEqual({
      platform: 'youtube',
      kind: 'video',
      url: `https://www.youtube.com/watch?v=${ID}`,
      youtubeId: ID,
    });
  });

  it('strips the ?si= share tag off a youtu.be link', () => {
    expect(parsed(`https://youtu.be/${ID}?si=AbCdEfGhIjK`).url).toBe(
      `https://www.youtube.com/watch?v=${ID}`,
    );
  });

  it('upgrades a http link to https', () => {
    expect(parsed(`http://youtu.be/${ID}`).url).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it('reads a Shorts link as kind short', () => {
    expect(parsed(`https://www.youtube.com/shorts/${ID}`)).toEqual({
      platform: 'youtube',
      kind: 'short',
      url: `https://www.youtube.com/shorts/${ID}`,
      youtubeId: ID,
    });
  });

  it('strips the tracking tail off a Shorts link', () => {
    expect(parsed(`https://www.youtube.com/shorts/${ID}?feature=share`).url).toBe(
      `https://www.youtube.com/shorts/${ID}`,
    );
  });

  it('reads a live link as kind video', () => {
    expect(parsed(`https://www.youtube.com/live/${ID}`)).toEqual({
      platform: 'youtube',
      kind: 'video',
      url: `https://www.youtube.com/watch?v=${ID}`,
      youtubeId: ID,
    });
  });

  it('still takes the embed form the old parser took', () => {
    expect(parsed(`https://www.youtube.com/embed/${ID}`).kind).toBe('video');
  });

  it('ignores the spaces around a pasted link', () => {
    expect(parsed(`  https://youtu.be/${ID}  `).youtubeId).toBe(ID);
  });
});

describe('Instagram links', () => {
  it('takes a reel link', () => {
    expect(parsed(`https://www.instagram.com/reel/${CODE}/`)).toEqual({
      platform: 'instagram',
      kind: 'reel',
      url: `https://www.instagram.com/reel/${CODE}/`,
      youtubeId: null,
    });
  });

  it('strips the ?igsh= tag and adds the trailing slash', () => {
    expect(parsed(`https://instagram.com/reel/${CODE}?igsh=abc123`).url).toBe(
      `https://www.instagram.com/reel/${CODE}/`,
    );
  });

  it('takes a post link as kind reel, keeping the /p/ path', () => {
    expect(parsed(`https://www.instagram.com/p/${CODE}/`)).toEqual({
      platform: 'instagram',
      kind: 'reel',
      url: `https://www.instagram.com/p/${CODE}/`,
      youtubeId: null,
    });
  });

  it('canonicalises the plural /reels/ path', () => {
    expect(parsed(`https://www.instagram.com/reels/${CODE}/`).url).toBe(
      `https://www.instagram.com/reel/${CODE}/`,
    );
  });
});

describe('everything else is refused with a message', () => {
  it('refuses an empty box', () => {
    expect(refusal('')).toBe(VIDEO_URL_ERROR);
    expect(refusal('   ')).toBe(VIDEO_URL_ERROR);
  });

  it('refuses a bare video id, because the form asks for a link', () => {
    expect(refusal(ID)).toBe(VIDEO_URL_ERROR);
  });

  it('refuses a look-alike host', () => {
    expect(refusal(`https://youtube.com.evil.test/watch?v=${ID}`)).toBe(VIDEO_URL_ERROR);
    expect(refusal(`https://notinstagram.com/reel/${CODE}/`)).toBe(VIDEO_URL_ERROR);
  });

  it('refuses a javascript: link', () => {
    expect(refusal(`javascript:alert(1)//youtube.com/watch?v=${ID}`)).toBe(VIDEO_URL_ERROR);
  });

  it('refuses another video site', () => {
    expect(refusal('https://vimeo.com/123456')).toBe(VIDEO_URL_ERROR);
    expect(refusal('https://www.facebook.com/watch/?v=123456')).toBe(VIDEO_URL_ERROR);
  });

  it('refuses a YouTube channel link, and says what is missing', () => {
    expect(refusal('https://www.youtube.com/@politypedia')).toBe(YOUTUBE_NO_ID_ERROR);
  });

  it('refuses a YouTube playlist link', () => {
    expect(refusal('https://www.youtube.com/playlist?list=PLabc123')).toBe(YOUTUBE_NO_ID_ERROR);
  });

  it('refuses a watch link whose id is the wrong shape', () => {
    expect(refusal('https://www.youtube.com/watch?v=tooshort')).toBe(YOUTUBE_NO_ID_ERROR);
    expect(refusal(`https://www.youtube.com/shorts/${ID}extra`)).toBe(YOUTUBE_NO_ID_ERROR);
  });

  it('refuses an Instagram profile or story link', () => {
    expect(refusal('https://www.instagram.com/politypedia/')).toBe(INSTAGRAM_NOT_A_REEL_ERROR);
    expect(refusal('https://www.instagram.com/stories/politypedia/123/')).toBe(
      INSTAGRAM_NOT_A_REEL_ERROR,
    );
  });

  it('refuses a reel link with no shortcode, and one with junk after it', () => {
    expect(refusal('https://www.instagram.com/reel/')).toBe(INSTAGRAM_NOT_A_REEL_ERROR);
    expect(refusal(`https://www.instagram.com/reel/${CODE}/edit/extra`)).toBe(
      INSTAGRAM_NOT_A_REEL_ERROR,
    );
  });

  it('refuses a very long paste instead of parsing it', () => {
    expect(refusal(`https://www.youtube.com/watch?v=${ID}&x=${'a'.repeat(600)}`)).toBe(
      VIDEO_URL_ERROR,
    );
  });

  it('never throws on rubbish input', () => {
    expect(parseVideoUrl(null as unknown as string).ok).toBe(false);
    expect(parseVideoUrl(undefined as unknown as string).ok).toBe(false);
    expect(parseVideoUrl(42 as unknown as string).ok).toBe(false);
    expect(parseVideoUrl('://///').ok).toBe(false);
  });
});

describe('what it returns fits the 0070 CHECK constraints', () => {
  it('every YouTube id it returns is the 11-character shape the column checks', () => {
    for (const input of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/live/${ID}`,
    ]) {
      expect(YOUTUBE_ID_RE.test(parsed(input).youtubeId as string)).toBe(true);
    }
  });

  it('every Instagram URL it returns matches the url CHECK, and has no id', () => {
    for (const input of [
      `https://www.instagram.com/reel/${CODE}/`,
      `https://instagram.com/reel/${CODE}?igsh=abc123`,
      `https://www.instagram.com/p/${CODE}/`,
      `https://www.instagram.com/reels/${CODE}/`,
    ]) {
      const value = parsed(input);
      expect(INSTAGRAM_URL_DB_PATTERN.test(value.url)).toBe(true);
      expect(value.youtubeId).toBeNull();
    }
  });
});
