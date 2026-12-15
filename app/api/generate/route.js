import { NextResponse } from 'next/server';
import { APP_CONFIG, ASPECT_RATIOS, AI_MODELS, STYLE_PRESETS } from '../../../lib/constants';
import {
  readDb,
  withLock,
  writeDb,
  saveImageBuffer,
  publicItem,
} from '../../../lib/store';
import { generateImage, extensionFor, isKeyConfigured } from '../../../lib/imageService';
import { hashString } from '../../../lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

const MAX_SEED = 2147483647;

/**
 * POST /api/generate
 *
 * 1. Validates the request (prompt, count, ratio, model, style, parent node).
 * 2. Checks credits and parent lineage in the data store.
 * 3. Generates images through Pollinations in parallel.
 * 4. Saves the image files into .data/images/ and the node metadata into
 *    .data/db.json.
 * 5. Deducts credits for the images that were actually saved.
 */
export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) {
    return NextResponse.json({ error: 'Prompt is required for generation' }, { status: 400 });
  }
  if (prompt.length > APP_CONFIG.maxPromptLength) {
    return NextResponse.json(
      { error: `Prompt is too long (max ${APP_CONFIG.maxPromptLength} characters)` },
      { status: 400 }
    );
  }

  const ratio = ASPECT_RATIOS.find((r) => r.id === body.aspectRatio) || ASPECT_RATIOS[0];
  const model = AI_MODELS.find((m) => m.id === body.model) || AI_MODELS[0];
  const style = STYLE_PRESETS.find((s) => s.id === body.style) || null;

  const rawCount = Number(body.count);
  const requestedCount = Number.isInteger(rawCount)
    ? Math.min(Math.max(rawCount, 1), APP_CONFIG.maxBatchSize)
    : 4;
  // The key-free endpoint allows only 1 image every 45 seconds per network.
  // With an API key, batches up to maxBatchSize are generated in parallel.
  const keyConfigured = isKeyConfigured();
  const count = keyConfigured ? requestedCount : 1;

  const negativePrompt =
    typeof body.negativePrompt === 'string' ? body.negativePrompt.trim().slice(0, 500) : '';

  const parentId =
    typeof body.parentId === 'string' && body.parentId.trim() ? body.parentId.trim() : null;

  const hasSeed =
    body.seed !== undefined &&
    body.seed !== null &&
    body.seed !== '' &&
    Number.isFinite(Number(body.seed));
  const baseSeed = hasSeed
    ? Math.abs(Math.trunc(Number(body.seed)))
    : hashString(`${prompt}|${style?.id || ''}|${negativePrompt}|${model.id}`);

  // Pre-check before spending time on network calls.
  const snapshot = await readDb();
  if (snapshot.credits < count) {
    return NextResponse.json(
      { error: `Not enough credits. Need ${count}, have ${snapshot.credits}.` },
      { status: 402 }
    );
  }
  if (parentId && !snapshot.items.some((item) => item.id === parentId)) {
    return NextResponse.json({ error: 'Parent node not found' }, { status: 400 });
  }

  // Generate all images in parallel. Each image gets its own seed.
  const jobs = Array.from({ length: count }, (_, idx) => ({
    idx,
    seed: (baseSeed + idx * 7919) % MAX_SEED,
  }));

  const settled = await Promise.allSettled(
    jobs.map((job) =>
      generateImage({
        prompt,
        styleId: style?.id || null,
        negativePrompt,
        width: ratio.width,
        height: ratio.height,
        seed: job.seed,
        modelId: model.id,
      }).then((result) => ({ job, result }))
    )
  );

  const successes = settled
    .filter((entry) => entry.status === 'fulfilled')
    .map((entry) => entry.value);
  const failures = settled.filter((entry) => entry.status === 'rejected');

  if (!successes.length) {
    const firstError = failures[0]?.reason;
    const reason = firstError?.message || 'Unknown error';
    const isRateLimited = [402, 429].includes(firstError?.providerStatus);
    return NextResponse.json(
      { error: isRateLimited ? reason : `Generation failed: ${reason}` },
      { status: isRateLimited ? 429 : 502 }
    );
  }

  // Save files and metadata, then charge only for saved images.
  const outcome = await withLock(async () => {
    const db = await readDb();
    const chargeable = Math.min(successes.length, db.credits);
    if (chargeable <= 0) {
      return { error: 'Not enough credits.', status: 402 };
    }

    const createdAt = new Date().toISOString();
    const items = [];

    for (const { job, result } of successes.slice(0, chargeable)) {
      const id = `gen-${Date.now().toString(36)}-${job.idx}-${Math.random()
        .toString(36)
        .slice(2, 6)}`;
      const ext = extensionFor(result.contentType);
      const imageFile = `${id}.${ext}`;
      await saveImageBuffer(imageFile, result.buffer);

      items.push({
        id,
        parentId,
        url: `/api/images/${imageFile}`,
        imageFile,
        width: ratio.width,
        height: ratio.height,
        seed: result.seed,
        prompt,
        finalPrompt: result.finalPrompt,
        aspectRatio: ratio.id,
        model: result.modelName,
        modelId: result.modelId,
        style: style?.id || null,
        negativePrompt,
        isFavorite: false,
        isUpscaled: false,
        createdAt,
      });
    }

    db.items = [...items, ...db.items];
    db.credits -= items.length;
    await writeDb(db);

    return { items, credits: db.credits };
  });

  if (outcome.error) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status || 400 });
  }

  const notices = [];
  if (!keyConfigured) {
    notices.push(
      `POLLINATIONS_API_KEY is not set. Used Sana, the only key-free Pollinations model, and ${count === 1 ? 'created 1 image' : 'no image'} because the free endpoint allows 1 image every 45 seconds. Set POLLINATIONS_API_KEY to use the selected model and generate batches.`
    );
  }
  if (failures.length) {
    notices.push(`${failures.length} of ${count} images failed and were not charged.`);
  }

  return NextResponse.json({
    images: outcome.items.map(publicItem),
    credits: outcome.credits,
    provider: keyConfigured ? 'pollinations' : 'anonymous',
    notice: notices.length ? notices.join(' ') : undefined,
  });
}
