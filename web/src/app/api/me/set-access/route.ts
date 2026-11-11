/**
 * GET /api/me/set-access?set_id=<uuid> -> `{ open: boolean }`
 * (issue 60-after-pay-screen)
 *
 * The one read behind the "Checking your payment..." banner. The mock list
 * polls it after the Razorpay window closes, until `set_access` carries a live
 * row for this student and this set.
 *
 * THERE IS NO POST HERE, ON PURPOSE. This route is what the Check again button
 * calls, and a button shown next to a payment that may already have gone
 * through must not be able to start another one (design constraint A).
 *
 * ONE BOOLEAN, AND NOTHING ELSE. Not the source, not the expiry, not the other
 * sets this student owns. The banner needs "open or not", so that is all that
 * crosses the wire.
 *
 * No session is `{ open: false }` with a 200, the same shape as a set that is
 * not paid for. A 401 would only tell a student probing ids which state they
 * are in, and the poll would then have to explain a difference it cannot act
 * on: either way, nothing is open.
 *
 * A READ THAT FAILED IS A 502, never `{ open: false }`. The browser reader
 * throws on it and the poll counts it as a read that found nothing, which is
 * the honest reading: we do not know yet.
 *
 * `no-store`, because the answer is expected to change while the student
 * watches it.
 *
 * Security: nothing here is logged, the cookie holds tokens, and the reply
 * carries no Postgres text.
 */
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, decodeSession } from '@/lib/auth/session';
import { createSupabaseSetAccessClient } from '@/lib/set-access/supabase-set-access-client';
import { isSetUnlocked, isUuid } from '@/lib/set-access/types';

const NO_STORE = { 'cache-control': 'no-store' } as const;

export async function GET(request: Request) {
  const setId = new URL(request.url).searchParams.get('set_id');
  if (!isUuid(setId)) {
    return NextResponse.json({ error: 'bad request' }, { status: 400, headers: NO_STORE });
  }

  const session = decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ open: false }, { headers: NO_STORE });
  }

  const client = createSupabaseSetAccessClient({
    accessToken: session.accessToken,
    userId: session.userId,
  });
  if (!client.isConfigured()) {
    return NextResponse.json({ open: false }, { headers: NO_STORE });
  }

  try {
    // The student's OWN rows, under the student's own token. The liveness rule
    // (`infinity`, an expiry, an unreadable date) is `isSetUnlocked`, the same
    // function that drew the locks on the page in the first place.
    const access = await client.listMine();
    return NextResponse.json({ open: isSetUnlocked(access, setId) }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: 'read failed' }, { status: 502, headers: NO_STORE });
  }
}
