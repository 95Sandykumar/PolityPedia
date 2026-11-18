/**
 * The safe link-preview fetcher (issue 48a-news-schema-and-link-preview).
 *
 * design.md section 7, row "C public endpoints": a teacher pastes a link and
 * OUR SERVER fetches it once, at save time. That makes the server an open
 * fetcher, which is the classic SSRF hole: a crafted link would make it read
 * `http://169.254.169.254/latest/meta-data/` (the cloud metadata service, i.e.
 * our own keys) or a service on `127.0.0.1` and hand the answer back as a
 * "preview".
 *
 * So every one of these is proved here, with a FAKE fetch and a FAKE DNS
 * resolver, so the suite makes no real network call (web/CLAUDE.md):
 *
 *  1. `http://` is refused, before any request leaves.
 *  2. a name that RESOLVES to a private, loopback, link-local or metadata
 *     address is refused, before any request leaves.
 *  3. the SAME check runs again after every redirect, so a public first hop
 *     cannot bounce us onto 169.254.169.254.
 *  4. more than 3 redirects is refused.
 *  5. an oversize body is read up to 512 KB and no further (proved by
 *     counting the bytes actually pulled from the stream).
 *  6. a hung server ends at the 3 s deadline with no preview.
 *  7. no og tags falls back to `<title>`; nothing at all returns null.
 *  8. an `og:image` on http is DROPPED while the rest of the preview is kept,
 *     because that URL would become an `<img src>` on a student's page.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createLinkPreview,
  isBlockedAddress,
  LINK_PREVIEW_MAX_BYTES,
  LINK_PREVIEW_MAX_REDIRECTS,
  LINK_PREVIEW_TIMEOUT_MS,
  type DnsResolver,
} from '../link-preview';
import { MAX_LINK_SITE_LENGTH, MAX_LINK_TITLE_LENGTH } from '../types';

/** A normal public address. Nothing in the guard list. */
const PUBLIC_IP = '93.184.216.34';

const PAGE = 'https://nta.ac.in/notice';

function html(body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  });
}

function redirectTo(location: string, status = 302): Response {
  return new Response(null, { status, headers: { location } });
}

/** DNS that answers `ip` for every name. */
function dnsAlways(ip: string): DnsResolver {
  return async () => [ip];
}

/** DNS that answers per name, and fails for a name it does not know. */
function dnsMap(map: Record<string, string[]>): DnsResolver {
  return async (hostname) => {
    const found = map[hostname];
    if (found === undefined) throw new Error(`ENOTFOUND ${hostname}`);
    return found;
  };
}

/** Fake fetch that answers each call from the list, in order. */
function fetchQueue(responses: Response[]): {
  fetchImpl: typeof fetch;
  calls: string[];
  signals: (AbortSignal | undefined)[];
} {
  const calls: string[] = [];
  const signals: (AbortSignal | undefined)[] = [];
  const queue = [...responses];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input));
    signals.push(init?.signal ?? undefined);
    const next = queue.shift();
    if (next === undefined) throw new Error(`fake fetch ran out of answers for ${String(input)}`);
    return next;
  }) as unknown as typeof fetch;
  return { fetchImpl, calls, signals };
}

describe('isBlockedAddress', () => {
  it('refuses private, loopback, link-local, CGNAT and metadata addresses', () => {
    for (const ip of [
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '127.0.0.1',
      '127.9.9.9',
      '0.0.0.0',
      '169.254.169.254', // AWS / Azure / GCP metadata
      '169.254.0.1',
      '100.100.100.200', // Alibaba metadata, inside CGNAT 100.64/10
      '100.64.0.1',
      '192.0.0.1',
      '198.18.0.1',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fe80::1',
      'fd00::1',
      'fc00::1',
      'ff02::1',
      '::ffff:127.0.0.1', // IPv4 mapped into IPv6: same address, new clothes
      '::ffff:169.254.169.254',
      'not-an-ip',
      '',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it('allows ordinary public addresses', () => {
    for (const ip of [PUBLIC_IP, '8.8.8.8', '1.1.1.1', '2606:4700::1111']) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });
});

describe('createLinkPreview: what never leaves the server', () => {
  it('refuses http:// without making a request', async () => {
    const { fetchImpl, calls } = fetchQueue([]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) });

    expect(await reader.read('http://nta.ac.in/notice')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('refuses any other scheme, and junk, without making a request', async () => {
    const { fetchImpl, calls } = fetchQueue([]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) });

    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,<h1>hi</h1>',
      'file:///etc/passwd',
      'ftp://nta.ac.in/x',
      'nta.ac.in/notice',
      '',
      '   ',
    ]) {
      expect(await reader.read(bad), bad).toBeNull();
    }
    expect(calls).toEqual([]);
  });

  it('refuses a name that resolves to a private address, without making a request', async () => {
    const { fetchImpl, calls } = fetchQueue([html('<title>Secret</title>')]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways('10.1.2.3') });

    expect(await reader.read('https://inside.example.com/')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('refuses when ANY resolved address is private, even if one is public', async () => {
    const { fetchImpl, calls } = fetchQueue([html('<title>Secret</title>')]);
    const reader = createLinkPreview({
      fetchImpl,
      resolveDns: dnsMap({ 'mixed.example.com': [PUBLIC_IP, '127.0.0.1'] }),
    });

    expect(await reader.read('https://mixed.example.com/')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('refuses a literal private IP host with no DNS lookup at all', async () => {
    const { fetchImpl, calls } = fetchQueue([html('<title>Metadata</title>')]);
    const resolveDns = vi.fn<DnsResolver>(async () => [PUBLIC_IP]);
    const reader = createLinkPreview({ fetchImpl, resolveDns });

    expect(await reader.read('https://169.254.169.254/latest/meta-data/')).toBeNull();
    expect(await reader.read('https://127.0.0.1:8080/admin')).toBeNull();
    expect(await reader.read('https://[::1]/admin')).toBeNull();
    expect(resolveDns).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('refuses localhost and .internal names without a lookup', async () => {
    const { fetchImpl, calls } = fetchQueue([]);
    const resolveDns = vi.fn<DnsResolver>(async () => [PUBLIC_IP]);
    const reader = createLinkPreview({ fetchImpl, resolveDns });

    for (const bad of [
      'https://localhost/x',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://box.local/x',
    ]) {
      expect(await reader.read(bad), bad).toBeNull();
    }
    expect(resolveDns).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('refuses a name DNS cannot resolve', async () => {
    const { fetchImpl, calls } = fetchQueue([]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsMap({}) });

    expect(await reader.read('https://nope.example.com/')).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('createLinkPreview: redirects', () => {
  it('re-checks DNS after a redirect and refuses a bounce to the metadata address', async () => {
    const { fetchImpl, calls } = fetchQueue([
      redirectTo('https://metadata.example.com/latest/meta-data/'),
      html('<meta property="og:title" content="your keys">'),
    ]);
    const reader = createLinkPreview({
      fetchImpl,
      resolveDns: dnsMap({
        'nta.ac.in': [PUBLIC_IP],
        'metadata.example.com': ['169.254.169.254'],
      }),
    });

    expect(await reader.read(PAGE)).toBeNull();
    // The first hop happened (it looked public). The second never did.
    expect(calls).toEqual([PAGE]);
  });

  it('refuses a redirect to http://', async () => {
    const { fetchImpl, calls } = fetchQueue([redirectTo('http://nta.ac.in/notice')]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) });

    expect(await reader.read(PAGE)).toBeNull();
    expect(calls).toEqual([PAGE]);
  });

  it('follows up to 3 redirects and reads the page at the end', async () => {
    const { fetchImpl, calls } = fetchQueue([
      redirectTo('/two'),
      redirectTo('/three', 301),
      redirectTo('https://nta.ac.in/four', 308),
      html('<meta property="og:title" content="Notice 2026">'),
    ]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) });

    expect(await reader.read(PAGE)).toMatchObject({ title: 'Notice 2026' });
    expect(calls).toHaveLength(LINK_PREVIEW_MAX_REDIRECTS + 1);
    // A relative Location is resolved against the hop it came from.
    expect(calls[1]).toBe('https://nta.ac.in/two');
  });

  it('refuses a 4th redirect', async () => {
    const { fetchImpl, calls } = fetchQueue([
      redirectTo('/two'),
      redirectTo('/three'),
      redirectTo('/four'),
      redirectTo('/five'),
      html('<meta property="og:title" content="too far">'),
    ]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) });

    expect(await reader.read(PAGE)).toBeNull();
    expect(calls).toHaveLength(LINK_PREVIEW_MAX_REDIRECTS + 1);
  });

  it('refuses a redirect with no Location header', async () => {
    const { fetchImpl } = fetchQueue([new Response(null, { status: 302 })]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) });

    expect(await reader.read(PAGE)).toBeNull();
  });
});

describe('createLinkPreview: the body', () => {
  it('stops reading at 512 KB and keeps what it already parsed', async () => {
    const CHUNK = 64 * 1024;
    const chunks = [
      '<html><head><meta property="og:title" content="Early title">',
      ...Array.from({ length: 10 }, () => 'x'.repeat(CHUNK)),
      '<meta property="og:site_name" content="Too late to be read">',
    ];
    const whole = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    expect(whole).toBeGreaterThan(LINK_PREVIEW_MAX_BYTES);

    let pulled = 0;
    const encoder = new TextEncoder();
    let index = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index >= chunks.length) {
          controller.close();
          return;
        }
        const bytes = encoder.encode(chunks[index++]);
        pulled += bytes.byteLength;
        controller.enqueue(bytes);
      },
    });

    const { fetchImpl } = fetchQueue([
      new Response(stream, { status: 200, headers: { 'content-type': 'text/html' } }),
    ]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) });

    const preview = await reader.read(PAGE);

    expect(preview).toMatchObject({ title: 'Early title', site: null });
    // We never buffered the whole page, and we never saw the tag past the cap.
    // The bound is the cap plus two chunks, not the cap exactly: a
    // ReadableStream hands over one chunk and pulls the next one ready, so the
    // last `read()` before we cancel has already cost one chunk of read-ahead.
    // What this file BUFFERS is capped at 512 KB; what the stream pre-fetched
    // is the stream's business.
    expect(pulled).toBeLessThan(whole);
    expect(pulled).toBeLessThanOrEqual(LINK_PREVIEW_MAX_BYTES + 2 * CHUNK);
  });

  it('gives up at the deadline when the server never answers', async () => {
    const seen: AbortSignal[] = [];
    const hung = ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) return;
        seen.push(signal);
        signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      })) as unknown as typeof fetch;

    const reader = createLinkPreview({
      fetchImpl: hung,
      resolveDns: dnsAlways(PUBLIC_IP),
      timeoutMs: 25,
    });

    expect(await reader.read(PAGE)).toBeNull();
    expect(seen).toHaveLength(1);
    expect(seen[0].aborted).toBe(true);
  });

  it('has a 3 s deadline, a 512 KB cap and a 3 redirect cap by default', () => {
    expect(LINK_PREVIEW_TIMEOUT_MS).toBe(3_000);
    expect(LINK_PREVIEW_MAX_BYTES).toBe(512 * 1024);
    expect(LINK_PREVIEW_MAX_REDIRECTS).toBe(3);
  });

  it('returns null on a non-2xx answer and on a body that is not HTML', async () => {
    const { fetchImpl: notFound } = fetchQueue([new Response('gone', { status: 404 })]);
    const { fetchImpl: pdf } = fetchQueue([
      html('<meta property="og:title" content="x">', { 'content-type': 'application/pdf' }),
    ]);
    const resolveDns = dnsAlways(PUBLIC_IP);

    expect(await createLinkPreview({ fetchImpl: notFound, resolveDns }).read(PAGE)).toBeNull();
    expect(await createLinkPreview({ fetchImpl: pdf, resolveDns }).read(PAGE)).toBeNull();
  });

  it('survives a fetch that throws', async () => {
    const boom = (() => Promise.reject(new Error('ECONNRESET'))) as unknown as typeof fetch;
    const reader = createLinkPreview({ fetchImpl: boom, resolveDns: dnsAlways(PUBLIC_IP) });

    expect(await reader.read(PAGE)).toBeNull();
  });
});

describe('createLinkPreview: what it parses', () => {
  async function readHtml(body: string) {
    const { fetchImpl } = fetchQueue([html(body)]);
    return createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) }).read(PAGE);
  }

  it('reads og:title, og:image and og:site_name', async () => {
    expect(
      await readHtml(`
        <html><head>
          <meta property="og:title" content="UGC NET December 2026 notice">
          <meta property="og:image" content="https://nta.ac.in/banner.jpg">
          <meta property="og:site_name" content="NTA">
          <title>ignored, og wins</title>
        </head></html>`),
    ).toEqual({
      url: PAGE,
      title: 'UGC NET December 2026 notice',
      image: 'https://nta.ac.in/banner.jpg',
      site: 'NTA',
    });
  });

  it('accepts name= as well as property=, either attribute order, single quotes', async () => {
    expect(
      await readHtml(
        `<meta content='Single quoted' name='og:title'>` +
          `<meta content="https://nta.ac.in/a.png" property="og:image">`,
      ),
    ).toMatchObject({ title: 'Single quoted', image: 'https://nta.ac.in/a.png' });
  });

  it('falls back to <title> when og:title is missing', async () => {
    expect(
      await readHtml('<html><head><title>  Plain old title  </title></head></html>'),
    ).toMatchObject({ title: 'Plain old title', image: null, site: null });
  });

  it('decodes the entities a title really carries', async () => {
    expect(
      await readHtml('<title>Paper 1 &amp; 2 &ndash; &quot;Polity&quot; &#39;26</title>'),
    ).toMatchObject({ title: `Paper 1 & 2 – "Polity" '26` });
  });

  it('returns null when the page says nothing about itself', async () => {
    expect(await readHtml('<html><body><p>hello</p></body></html>')).toBeNull();
    expect(await readHtml('<title>   </title>')).toBeNull();
  });

  it('DROPS an og:image that is not https', async () => {
    expect(
      await readHtml(
        '<meta property="og:title" content="Notice">' +
          '<meta property="og:image" content="http://nta.ac.in/banner.jpg">',
      ),
    ).toEqual({ url: PAGE, title: 'Notice', image: null, site: null });
  });

  it('DROPS an og:image with a dangerous or relative value', async () => {
    for (const image of [
      'javascript:alert(1)',
      'data:image/svg+xml,<svg onload=alert(1)>',
      '/banner.jpg',
      'banner.jpg',
      '//nta.ac.in/banner.jpg',
    ]) {
      const preview = await readHtml(
        `<meta property="og:title" content="Notice">` +
          `<meta property="og:image" content="${image}">`,
      );
      expect(preview?.image, image).toBeNull();
    }
  });

  it('cuts a very long title and site name to the stored length', async () => {
    const preview = await readHtml(
      `<meta property="og:title" content="${'t'.repeat(400)}">` +
        `<meta property="og:site_name" content="${'s'.repeat(400)}">`,
    );

    expect(preview?.title).toHaveLength(MAX_LINK_TITLE_LENGTH);
    expect(preview?.site).toHaveLength(MAX_LINK_SITE_LENGTH);
  });

  it('reports the FINAL url after the redirects it followed', async () => {
    const { fetchImpl } = fetchQueue([
      redirectTo('https://www.nta.ac.in/notice-2026'),
      html('<meta property="og:title" content="Notice">'),
    ]);
    const reader = createLinkPreview({ fetchImpl, resolveDns: dnsAlways(PUBLIC_IP) });

    expect(await reader.read(PAGE)).toMatchObject({ url: 'https://www.nta.ac.in/notice-2026' });
  });
});
