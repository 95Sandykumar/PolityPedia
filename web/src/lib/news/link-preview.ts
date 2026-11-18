/**
 * The link-preview fetcher (issue 48a-news-schema-and-link-preview).
 *
 * SERVER ONLY. A teacher pastes a link, our server reads that page ONCE at
 * save time, and the three fields it finds are stored on the row
 * (`link_title`, `link_image`, `link_site`, migration 0072). A student's page
 * then paints from the stored copy and fetches nothing: design.md section 7
 * row B1, "1 server call per post save, not per view".
 *
 * WHY THIS FILE IS CAREFUL (design.md section 7 row C, "link preview fetch =
 * SSRF risk"). The URL comes from a user, so this function is an open fetcher
 * sitting inside our network. Without the guards below, a crafted link makes
 * our own server read:
 *
 *   https://169.254.169.254/latest/meta-data/iam/security-credentials/
 *
 * which is the cloud metadata service, i.e. our keys, and hand the answer back
 * as a friendly "preview". The same trick reaches anything on 127.0.0.1 or in
 * a private range. So:
 *
 *   * https only. http is refused, and so is every other scheme.
 *   * the host is resolved, and EVERY address it answers with must be public.
 *     Private, loopback, link-local (which is where the metadata address
 *     lives), CGNAT, multicast and IPv6 non-global addresses are all refused.
 *   * the check runs AGAIN after every redirect, because a public first hop
 *     can answer `302 Location: https://metadata.internal/`. At most 3 hops.
 *   * 3 second deadline for the whole thing, redirects included.
 *   * at most 512 KB is read, and the stream is cancelled at the cap, so a
 *     page that streams for ever cannot fill our memory.
 *   * the answer must look like HTML, and nothing is ever logged.
 *
 * HONEST LIMIT. The guard resolves the name and then `fetch` resolves it
 * again, so a DNS answer that changes between the two calls (DNS rebinding)
 * is not closed here; closing it needs connect-time pinning, which `fetch`
 * does not offer. Every address in the answer is checked, not just the first,
 * so a mixed public/private answer is refused outright, and the short TTL of
 * a rebinding record is what this costs an attacker. Written down here so the
 * next slice does not assume more than this file gives.
 *
 * PURE AND INJECTABLE. `fetch` and the DNS resolver are parameters, so every
 * test fakes them and the suite makes no real network call (web/CLAUDE.md).
 *
 * FAILS SOFT, always. Every refusal and every error returns null, and the
 * caller stores the post with no preview. Posting a notice must never depend
 * on somebody else's web server being up or well behaved.
 */
import {
  MAX_LINK_IMAGE_LENGTH,
  MAX_LINK_SITE_LENGTH,
  MAX_LINK_TITLE_LENGTH,
  type LinkPreview,
} from './types';

/** design.md section 7 row C. The whole read, redirects included. */
export const LINK_PREVIEW_TIMEOUT_MS = 3_000;

/** design.md section 7 row C. og tags live in `<head>`, so this is generous. */
export const LINK_PREVIEW_MAX_BYTES = 512 * 1024;

/** design.md section 7 row C. Enough for www -> apex and http -> https. */
export const LINK_PREVIEW_MAX_REDIRECTS = 3;

/** A pasted link longer than this is not a link, it is an attack surface. */
export const MAX_SOURCE_URL_LENGTH = 2_000;

/**
 * Resolve a host name to every address it answers with.
 *
 * Injected, so tests decide what DNS says. The real one is
 * `dns.lookup(hostname, { all: true })`, which is the same call `fetch` makes,
 * so the guard and the connection agree about what the name means.
 */
export type DnsResolver = (hostname: string) => Promise<readonly string[]>;

export interface LinkPreviewOptions {
  fetchImpl?: typeof fetch;
  resolveDns?: DnsResolver;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface LinkPreviewReader {
  /** The preview, or null for every refusal and every failure. Never throws. */
  read(url: string): Promise<LinkPreview | null>;
}

/** Names that never belong to a page on the public internet. */
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.internal', '.local', '.home.arpa'] as const;
const BLOCKED_HOSTS = ['localhost', 'metadata', 'metadata.google.internal'] as const;

/**
 * A normal DNS name: dotted labels, and a last label that is not all digits.
 *
 * This is a guard, not tidiness. `https://2130706433/` is a legal URL whose
 * host is 127.0.0.1 written as one decimal number, and `getaddrinfo` resolves
 * it happily, so a shape check is what stops the odd numeric forms
 * (`0x7f.1`, `127.1`, `2130706433`) before they reach the resolver.
 */
const DNS_NAME_RE = /^[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?)+$/;

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const HTML_CONTENT_TYPES = ['text/html', 'application/xhtml+xml'] as const;

export function createLinkPreview(options: LinkPreviewOptions = {}): LinkPreviewReader {
  const doFetch: typeof fetch = (...args) => (options.fetchImpl ?? fetch)(...args);
  const resolveDns = options.resolveDns ?? systemDnsResolver;
  const timeoutMs = options.timeoutMs ?? LINK_PREVIEW_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? LINK_PREVIEW_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? LINK_PREVIEW_MAX_REDIRECTS;

  return {
    async read(url: string): Promise<LinkPreview | null> {
      const controller = new AbortController();
      // ONE deadline for the whole walk, so three slow hops cannot add up to
      // nine seconds of a teacher waiting for a Save button.
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await walk({
          url,
          doFetch,
          resolveDns,
          maxBytes,
          maxRedirects,
          signal: controller.signal,
        });
      } catch {
        // A timeout, a dead host, a malformed answer. One answer for all of
        // them: no preview. Nothing is logged, because the URL and the error
        // text are both attacker-controlled.
        return null;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

interface WalkInput {
  url: string;
  doFetch: typeof fetch;
  resolveDns: DnsResolver;
  maxBytes: number;
  maxRedirects: number;
  signal: AbortSignal;
}

/** Follow the redirects we allow, checking the target before every hop. */
async function walk(input: WalkInput): Promise<LinkPreview | null> {
  let target = input.url;

  for (let hop = 0; hop <= input.maxRedirects; hop += 1) {
    const safe = await safeUrl(target, input.resolveDns);
    if (safe === null) return null;

    const res = await input.doFetch(safe, {
      method: 'GET',
      // MANUAL, so every Location comes back here and through the guard again.
      // `fetch`'s own redirect following would skip the check.
      redirect: 'manual',
      headers: { accept: 'text/html,application/xhtml+xml' },
      cache: 'no-store',
      signal: input.signal,
    });

    if (REDIRECT_STATUSES.has(res.status)) {
      const location = res.headers.get('location');
      if (location === null || location.trim().length === 0) return null;
      let next: string;
      try {
        next = new URL(location, safe).toString();
      } catch {
        return null;
      }
      target = next;
      continue;
    }

    if (!res.ok) return null;
    if (!looksLikeHtml(res.headers.get('content-type'))) return null;

    const html = await readCapped(res, input.maxBytes);
    if (html === null) return null;
    return parsePreview(html, safe);
  }

  // One hop past the cap: a redirect chain this long is either broken or a
  // loop, and either way we stop walking it.
  return null;
}

/**
 * The URL, normalised, if it is safe to fetch. Null for every refusal.
 *
 * No request is made from here, so a refusal costs the attacker a DNS lookup
 * at most, and our server never speaks to the address.
 */
async function safeUrl(raw: string, resolveDns: DnsResolver): Promise<string | null> {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SOURCE_URL_LENGTH) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    // Includes `nta.ac.in/notice` with no scheme: the browser would read that
    // as a path on OUR site, so it is not a link to somebody else's page.
    return null;
  }

  // https only. http is a cleartext fetch from our server, and every other
  // scheme (`file:`, `data:`, `javascript:`, `ftp:`) is a different kind of
  // hole entirely.
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;

  // `new URL` keeps the brackets on an IPv6 host and lowercases the rest.
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (host.length === 0) return null;

  if ((BLOCKED_HOSTS as readonly string[]).includes(host)) return null;
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null;

  // A literal address needs no lookup: it is already the answer.
  if (host.includes(':') || IPV4_RE.test(host)) {
    return isBlockedAddress(host) ? null : parsed.toString();
  }

  if (!DNS_NAME_RE.test(host)) return null;
  const tld = host.slice(host.lastIndexOf('.') + 1);
  if (/^\d+$/.test(tld)) return null;

  let addresses: readonly string[];
  try {
    addresses = await resolveDns(host);
  } catch {
    return null;
  }
  if (addresses.length === 0) return null;
  // EVERY address, not just the first: a mixed answer is a rebinding attempt,
  // and `fetch` may pick any of them.
  if (addresses.some((address) => isBlockedAddress(address))) return null;

  return parsed.toString();
}

/**
 * True when this address is one our server must never be pointed at.
 *
 * Exported because it is the security claim of this file, and
 * `__tests__/link-preview.test.ts` lists every range it has to refuse.
 * Anything it cannot parse is refused: unknown means dangerous.
 */
export function isBlockedAddress(address: string): boolean {
  if (typeof address !== 'string') return true;
  // `fe80::1%eth0`: the zone id is not part of the address.
  const ip = address.trim().toLowerCase().split('%')[0];
  if (ip.length === 0) return true;

  if (ip.includes(':')) return isBlockedIpv6(ip);

  const parts = IPV4_RE.exec(ip);
  if (parts === null) return true;
  const octets = parts.slice(1, 5).map((part) => Number(part));
  if (octets.some((octet) => Number.isNaN(octet) || octet > 255)) return true;
  const [a, b] = octets;

  return (
    a === 0 || //                      0.0.0.0/8      "this network"
    a === 10 || //                     10.0.0.0/8     private
    a === 127 || //                    127.0.0.0/8    loopback
    (a === 100 && b >= 64 && b <= 127) || // 100.64/10 CGNAT (Alibaba metadata)
    (a === 169 && b === 254) || //      169.254.0.0/16 link-local: the METADATA address
    (a === 172 && b >= 16 && b <= 31) || // 172.16/12  private
    (a === 192 && b === 0) || //        192.0.0.0/24 + 192.0.2.0/24 special use
    (a === 192 && b === 88) || //       192.88.99.0/24 6to4 relay
    (a === 192 && b === 168) || //      192.168.0.0/16 private
    (a === 198 && (b === 18 || b === 19)) || // 198.18/15 benchmarking
    (a === 198 && b === 51) || //       198.51.100.0/24 documentation
    (a === 203 && b === 0) || //        203.0.113.0/24  documentation
    a >= 224 //                        multicast, reserved, broadcast
  );
}

/**
 * IPv6: allow ONLY global unicast (2000::/3).
 *
 * An allow-list is the safe way round here. Loopback `::1`, link-local
 * `fe80::/10`, unique-local `fc00::/7`, multicast `ff00::/8` and the
 * unspecified `::` are all outside 2000::/3, so one rule refuses the lot, and
 * a range nobody has thought of yet is refused too.
 */
function isBlockedIpv6(ip: string): boolean {
  // An IPv4 address wearing an IPv6 coat is still that IPv4 address.
  const mappedDotted = /^(?:::ffff:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(ip);
  if (mappedDotted !== null) return isBlockedAddress(mappedDotted[1]);

  const mappedHex = /^(?:::ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
  if (mappedHex !== null) {
    const high = parseInt(mappedHex[1], 16);
    const low = parseInt(mappedHex[2], 16);
    return isBlockedAddress(
      [high >> 8, high & 0xff, low >> 8, low & 0xff].map((octet) => String(octet)).join('.'),
    );
  }

  const first = ip.split(':')[0];
  if (!/^[0-9a-f]{1,4}$/.test(first)) return true; // includes `::1` and `::`
  const hextet = parseInt(first, 16);
  return hextet < 0x2000 || hextet > 0x3fff;
}

function looksLikeHtml(contentType: string | null): boolean {
  if (contentType === null || contentType.trim().length === 0) return true; // no claim, try it
  const type = contentType.toLowerCase();
  return HTML_CONTENT_TYPES.some((allowed) => type.includes(allowed));
}

/**
 * Read the body, and STOP at the cap.
 *
 * The stream is cancelled the moment the cap is reached, so a server that
 * streams for ever (or lies in `content-length`) costs us 512 KB and no more.
 * What arrived is still parsed: og tags live at the top of `<head>`, so a cut
 * page usually answers anyway.
 */
async function readCapped(res: Response, maxBytes: number): Promise<string | null> {
  const body = res.body;
  if (body === null) {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }

  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let html = '';
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;

      const room = maxBytes - total;
      if (value.byteLength >= room) {
        html += decoder.decode(value.subarray(0, room), { stream: true });
        total = maxBytes;
        break;
      }
      html += decoder.decode(value, { stream: true });
      total += value.byteLength;
    }
    html += decoder.decode();
  } finally {
    // Tells the other end we are done. Without this a hung stream keeps the
    // socket open until the deadline.
    await reader.cancel().catch(() => undefined);
  }

  return html;
}

/** og:title, og:image, og:site_name, with `<title>` as the fallback. */
function parsePreview(html: string, url: string): LinkPreview | null {
  const meta = readMetaTags(html);

  const title =
    cleanText(meta.get('og:title'), MAX_LINK_TITLE_LENGTH) ??
    cleanText(meta.get('twitter:title'), MAX_LINK_TITLE_LENGTH) ??
    cleanText(documentTitle(html), MAX_LINK_TITLE_LENGTH);

  const site = cleanText(meta.get('og:site_name'), MAX_LINK_SITE_LENGTH);
  const image = httpsImage(meta.get('og:image') ?? meta.get('og:image:url'));

  // Nothing worth storing: the caller keeps the post and shows no card.
  if (title === null && image === null && site === null) return null;

  return { url, title, image, site };
}

const META_TAG_RE = /<meta\b[^>]*>/gi;
const ATTRIBUTE_RE = /([a-z_:][-a-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

/**
 * Every `<meta>` tag's key and content, first one wins.
 *
 * A regex, not a DOM parser, on purpose: this file must not grow a dependency
 * (and must not execute a line of the foreign page). `property=` and `name=`
 * are both read, in either attribute order, with single, double or no quotes,
 * which is what real pages in the wild actually ship.
 */
function readMetaTags(html: string): Map<string, string> {
  const found = new Map<string, string>();

  for (const tag of html.match(META_TAG_RE) ?? []) {
    let key: string | undefined;
    let content: string | undefined;

    ATTRIBUTE_RE.lastIndex = 0;
    let attribute: RegExpExecArray | null;
    while ((attribute = ATTRIBUTE_RE.exec(tag)) !== null) {
      const name = attribute[1].toLowerCase();
      const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? '';
      if (name === 'property' || name === 'name') key = value.trim().toLowerCase();
      else if (name === 'content') content = value;
    }

    if (key !== undefined && content !== undefined && !found.has(key)) found.set(key, content);
  }

  return found;
}

function documentTitle(html: string): string | undefined {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match === null ? undefined : match[1];
}

/** Decode, collapse the whitespace, cut to the stored length. Null if empty. */
function cleanText(value: string | undefined, maxLength: number): string | null {
  if (value === undefined) return null;
  const clean = decodeEntities(value).replace(/\s+/g, ' ').trim().slice(0, maxLength).trim();
  return clean.length > 0 ? clean : null;
}

/**
 * An absolute https image URL, or null.
 *
 * https only, because this value becomes an `<img src>` on a student's page,
 * where `javascript:` or `data:` would be a script waiting for a tap and an
 * `http://` image would break the padlock. A relative value is dropped rather
 * than resolved: a preview is a nicety, and guessing is how a wrong image ends
 * up on somebody's notice.
 */
function httpsImage(value: string | undefined): string | null {
  if (value === undefined) return null;
  const raw = decodeEntities(value).trim();
  if (raw.length === 0 || raw.length > MAX_LINK_IMAGE_LENGTH) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw); // no base: a relative value throws, and is dropped
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;

  const absolute = parsed.toString();
  return absolute.length <= MAX_LINK_IMAGE_LENGTH ? absolute : null;
}

/** The entities a real page title carries. One pass, so `&amp;lt;` stays `&lt;`. */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  times: '×',
  deg: '°',
  eacute: 'é',
};

function decodeEntities(value: string): string {
  return value.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, (whole, code: string) => {
    const lower = code.toLowerCase();
    if (lower.startsWith('#x')) return fromCodePoint(parseInt(lower.slice(2), 16)) ?? whole;
    if (lower.startsWith('#')) return fromCodePoint(parseInt(lower.slice(1), 10)) ?? whole;
    return NAMED_ENTITIES[lower] ?? whole;
  });
}

function fromCodePoint(code: number): string | null {
  if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return null;
  try {
    return String.fromCodePoint(code);
  } catch {
    return null;
  }
}

/**
 * The real resolver: the same `dns.lookup` call `fetch` makes, so the guard
 * and the connection cannot disagree about what a name means.
 *
 * Imported lazily, so this module stays importable where `node:dns` is not
 * (a test environment, or a bundle that only wants the types).
 */
const systemDnsResolver: DnsResolver = async (hostname) => {
  const { lookup } = await import('node:dns/promises');
  const answers = await lookup(hostname, { all: true, verbatim: true });
  return answers.map((answer) => answer.address);
};
