/**
 * POST /api/teacher/photo  -> upload a 256x256 webp avatar.
 * DELETE /api/teacher/photo -> clear it.
 * (issue 46-teacher-setup-checklist)
 *
 * Thin adapter. Every rule lives in `@/lib/teacher-setup/photo-route`, which the
 * tests drive directly. The storage and row writes carry the TEACHER'S OWN
 * access token out of the httpOnly session cookie, so the `avatars_*_own_folder`
 * policies and `teachers_update_own` inside Postgres are the real gate. There
 * is no service-role key here and the owner never comes from the body.
 *
 * Security: nothing here is logged. The cookie holds tokens.
 */
import { NextResponse } from 'next/server';
import { readSessionCookie } from '@/lib/teachers/read-session';
import { handlePhotoDelete, handlePhotoUpload, type PhotoFile } from '@/lib/teacher-setup/photo-route';
import { createSupabasePhotoStore } from '@/lib/teacher-setup/supabase-photo-store';

function storeFor(session: ReturnType<typeof readSessionCookie>) {
  return createSupabasePhotoStore({
    accessToken: session?.accessToken ?? '',
    userId: session?.userId ?? '',
  });
}

export async function POST(request: Request) {
  const session = readSessionCookie(request);

  let file: PhotoFile | null = null;
  try {
    const form = await request.formData();
    const part = form.get('photo');
    if (part instanceof File) {
      file = { type: part.type, size: part.size, bytes: new Uint8Array(await part.arrayBuffer()) };
    }
  } catch {
    // Left as null: the handler answers 400 for it.
  }

  const reply = await handlePhotoUpload({ session, file, store: storeFor(session) });
  return NextResponse.json(reply.body, { status: reply.status });
}

export async function DELETE(request: Request) {
  const session = readSessionCookie(request);
  const reply = await handlePhotoDelete({ session, store: storeFor(session) });
  return NextResponse.json(reply.body, { status: reply.status });
}
