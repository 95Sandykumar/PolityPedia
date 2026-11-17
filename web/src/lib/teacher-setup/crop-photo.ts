/**
 * Browser-side avatar crop (issue 46-teacher-setup-checklist).
 *
 * `sharp` is not a dependency, so the 256x256 webp is made here with a canvas:
 * centre square crop, scaled to 256, encoded as webp. The server does not trust
 * the result (it re-checks type, size and the pixel size in the header).
 *
 * Browser only (canvas, createImageBitmap). Throws when the browser cannot
 * encode webp (an old Safari hands back a PNG): the caller shows the fixed
 * "could not save the photo" message.
 */
import { PHOTO_SIZE_PX } from './photo-route';

export async function cropToAvatarWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = Math.floor((bitmap.width - side) / 2);
    const sy = Math.floor((bitmap.height - side) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = PHOTO_SIZE_PX;
    canvas.height = PHOTO_SIZE_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas');
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, PHOTO_SIZE_PX, PHOTO_SIZE_PX);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob && blob.type === 'image/webp' ? resolve(blob) : reject(new Error('No webp'))),
        'image/webp',
        0.85,
      );
    });
  } finally {
    bitmap.close();
  }
}
