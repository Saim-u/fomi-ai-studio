import { readFile } from 'fs/promises';
import { imageFilePath } from '../../../../lib/store';

export const runtime = 'nodejs';

const MIME_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

/**
 * GET /api/images/[name]
 * Serves a generated image file from .data/images/.
 */
export async function GET(_request, { params }) {
  const name = String(params?.name || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(name) || name.includes('..')) {
    return new Response('Not found', { status: 404 });
  }

  try {
    const buffer = await readFile(imageFilePath(name));
    const ext = name.split('.').pop().toLowerCase();
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': String(buffer.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
