/**
 * @file imageService.js
 * Server-side image generation through Pollinations.
 *
 * Two modes:
 * 1. POLLINATIONS_API_KEY is set -> gen.pollinations.ai with the real model
 *    selected in the UI, seed, dimensions, style and negative prompt.
 * 2. No key -> image.pollinations.ai (key-free legacy endpoint). That endpoint
 *    serves only one anonymous model internally ("sana"). The real model name
 *    is still recorded on the item, so the UI never shows a fake name.
 */

import { AI_MODELS, STYLE_PRESETS, ANONYMOUS_MODEL } from './constants';

const GEN_API_BASE = 'https://gen.pollinations.ai/image';
const ANONYMOUS_API_BASE = 'https://image.pollinations.ai/prompt';
const MAX_SEED = 2147483647;
const REQUEST_TIMEOUT_MS = 180000;

/**
 * @returns {boolean} true when an API key is configured.
 */
export function isKeyConfigured() {
  return Boolean((process.env.POLLINATIONS_API_KEY || '').trim());
}

function findStyle(styleId) {
  return STYLE_PRESETS.find((s) => s.id === styleId) || null;
}

/**
 * Builds the prompt text that is actually sent to the model.
 * Style presets add their prompt modifier. A negative prompt is passed as a
 * separate API parameter when the model supports it; otherwise it is added
 * to the prompt as an "Avoid:" instruction.
 */
function buildFinalPrompt(prompt, style, negativePrompt, negativeAsParam) {
  const parts = [prompt.trim()];
  if (style?.promptModifier) parts.push(style.promptModifier);
  if (negativePrompt && !negativeAsParam) parts.push(`Avoid: ${negativePrompt}`);
  return parts.join(', ');
}

function parseErrorDetail(text) {
  if (!text) return '';
  try {
    const data = JSON.parse(text);
    return data?.error?.message || data?.error || data?.message || text.slice(0, 200);
  } catch {
    return text.slice(0, 200);
  }
}

async function handleResponse(res, meta) {
  if (!res.ok) {
    let detail = '';
    try {
      detail = parseErrorDetail(await res.text());
    } catch {
      // Ignore body read errors; status is enough.
    }
    const error = new Error(
      `Image service error (${res.status})${detail ? `: ${detail}` : ''}`
    );
    error.providerStatus = res.status;
    throw error;
  }

  const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!contentType.startsWith('image/')) {
    throw new Error(`Image service returned unexpected content (${contentType || 'unknown type'})`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) {
    throw new Error('Image service returned an empty image');
  }

  return { buffer, contentType, ...meta };
}

/**
 * Generates one image.
 *
 * @param {Object} params
 * @param {string} params.prompt - User prompt (no style modifier).
 * @param {string|null} params.styleId - Style preset id or null.
 * @param {string} params.negativePrompt - Terms to avoid (may be empty).
 * @param {number} params.width
 * @param {number} params.height
 * @param {number} params.seed - Non-negative integer.
 * @param {string} params.modelId - Model id from AI_MODELS.
 * @returns {Promise<{buffer: Buffer, contentType: string, modelName: string, modelId: string, seed: number, finalPrompt: string, provider: string}>}
 */
export async function generateImage({
  prompt,
  styleId = null,
  negativePrompt = '',
  width,
  height,
  seed,
  modelId,
}) {
  const style = findStyle(styleId);
  const key = (process.env.POLLINATIONS_API_KEY || '').trim();
  const safeSeed = ((Math.trunc(Number(seed) || 0) % MAX_SEED) + MAX_SEED) % MAX_SEED;

  if (key) {
    const model = AI_MODELS.find((m) => m.id === modelId) || AI_MODELS[0];
    const negativeAsParam = Boolean(negativePrompt && model.supportsNegativePrompt);
    const finalPrompt = buildFinalPrompt(prompt, style, negativePrompt, negativeAsParam);

    const params = new URLSearchParams({
      model: model.id,
      width: String(width),
      height: String(height),
      seed: String(safeSeed),
    });
    if (negativeAsParam) {
      params.set('negative_prompt', negativePrompt);
    }

    const url = `${GEN_API_BASE}/${encodeURIComponent(finalPrompt)}?${params.toString()}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });

    return handleResponse(res, {
      modelName: model.name,
      modelId: model.id,
      seed: safeSeed,
      finalPrompt,
      provider: 'pollinations',
    });
  }

  // Key-free fallback: the legacy endpoint only runs the anonymous "sana" model.
  const finalPrompt = buildFinalPrompt(prompt, style, negativePrompt, false);
  const params = new URLSearchParams({
    model: ANONYMOUS_MODEL.id,
    width: String(width),
    height: String(height),
    seed: String(safeSeed),
    nologo: 'true',
  });

  const url = `${ANONYMOUS_API_BASE}/${encodeURIComponent(finalPrompt)}?${params.toString()}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });

  return handleResponse(res, {
    modelName: ANONYMOUS_MODEL.name,
    modelId: ANONYMOUS_MODEL.id,
    seed: safeSeed,
    finalPrompt,
    provider: 'anonymous',
  });
}

/**
 * File extension for an image content type.
 * @param {string} contentType
 * @returns {string}
 */
export function extensionFor(contentType) {
  switch (contentType) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'image/svg+xml':
      return 'svg';
    case 'image/jpeg':
    case 'image/jpg':
    default:
      return 'jpg';
  }
}
