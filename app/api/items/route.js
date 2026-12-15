import { NextResponse } from 'next/server';
import {
  readDb,
  withLock,
  writeDb,
  saveImageBuffer,
  deleteImageFile,
  publicItem,
} from '../../../lib/store';
import { generateImage, extensionFor, isKeyConfigured } from '../../../lib/imageService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

// Pollinations free models accept at most about 2.36 megapixels per image.
const MAX_UPSCALE_PIXELS = 2300000;
const MAX_UPSCALE_DIMENSION = 4096;

function upscaleDims(width, height) {
  const pixels = Math.max(width * height, 1);
  const scale = Math.min(2, Math.sqrt(MAX_UPSCALE_PIXELS / pixels));
  const round16 = (value) => Math.max(16, Math.round(value / 16) * 16);
  const newWidth = Math.min(round16(width * scale), MAX_UPSCALE_DIMENSION);
  const newHeight = Math.min(round16(height * scale), MAX_UPSCALE_DIMENSION);
  return { width: newWidth, height: newHeight };
}

/**
 * PATCH /api/items
 * Body: { id, action: 'favorite' | 'upscale' }
 *
 * favorite: toggles the favorite flag on a node.
 * upscale: re-renders the same prompt/seed at a larger size, saves the new
 *          image file, and replaces the node's image.
 */
export async function PATCH(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const id = typeof body.id === 'string' ? body.id : '';
  const action = body.action;

  if (!id || !['favorite', 'upscale'].includes(action)) {
    return NextResponse.json(
      { error: 'Provide an item id and an action: "favorite" or "upscale"' },
      { status: 400 }
    );
  }

  if (action === 'favorite') {
    return withLock(async () => {
      const db = await readDb();
      const item = db.items.find((entry) => entry.id === id);
      if (!item) {
        return NextResponse.json({ error: 'Item not found' }, { status: 404 });
      }
      item.isFavorite = !item.isFavorite;
      await writeDb(db);
      return NextResponse.json({ item: publicItem(item), credits: db.credits });
    });
  }

  // Upscale
  const snapshot = await readDb();
  const target = snapshot.items.find((entry) => entry.id === id);
  if (!target) {
    return NextResponse.json({ error: 'Item not found' }, { status: 404 });
  }
  if (target.isUpscaled) {
    return NextResponse.json({
      item: publicItem(target),
      credits: snapshot.credits,
      notice: 'This image is already upscaled.',
    });
  }

  const dims = upscaleDims(target.width, target.height);
  if (dims.width <= target.width && dims.height <= target.height) {
    return NextResponse.json({
      item: publicItem(target),
      credits: snapshot.credits,
      notice: 'This image is already at the maximum size for the model.',
    });
  }

  let result;
  try {
    result = await generateImage({
      prompt: target.prompt,
      styleId: target.style || null,
      negativePrompt: target.negativePrompt || '',
      width: dims.width,
      height: dims.height,
      seed: target.seed,
      modelId: target.modelId,
    });
  } catch (err) {
    console.error('Upscale error:', err);
    const isRateLimited = [402, 429].includes(err.providerStatus);
    return NextResponse.json(
      {
        error: isRateLimited
          ? err.message
          : `Upscale failed: ${err.message || 'image service error'}`,
      },
      { status: isRateLimited ? 429 : 502 }
    );
  }

  const outcome = await withLock(async () => {
    const db = await readDb();
    const item = db.items.find((entry) => entry.id === id);
    if (!item) {
      return { error: 'Item not found', status: 404 };
    }

    const ext = extensionFor(result.contentType);
    const imageFile = `${item.id}-up-${Date.now().toString(36)}.${ext}`;
    await saveImageBuffer(imageFile, result.buffer);

    const previousFile = item.imageFile;
    item.imageFile = imageFile;
    item.url = `/api/images/${imageFile}`;
    item.width = dims.width;
    item.height = dims.height;
    item.isUpscaled = true;
    item.upscaledAt = new Date().toISOString();
    await writeDb(db);

    if (previousFile && previousFile !== imageFile) {
      await deleteImageFile(previousFile);
    }

    return { item: publicItem(item), credits: db.credits };
  });

  if (outcome.error) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status || 400 });
  }

  const notice = !isKeyConfigured()
    ? 'Upscaled with Sana (no-key fallback model).'
    : undefined;

  return NextResponse.json({
    item: outcome.item,
    credits: outcome.credits,
    notice,
  });
}

/**
 * DELETE /api/items
 * Clears the canvas: removes every node and every stored image file.
 * Credits are not refunded.
 */
export async function DELETE() {
  return withLock(async () => {
    const db = await readDb();
    const files = db.items.map((item) => item.imageFile).filter(Boolean);
    db.items = [];
    await writeDb(db);
    await Promise.all(files.map((file) => deleteImageFile(file)));
    return NextResponse.json({ items: [], credits: db.credits });
  });
}
