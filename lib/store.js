/**
 * @file store.js
 * Server-side persistence for the Fomi workspace.
 * - Metadata (credits + image nodes) lives in .data/db.json
 * - Generated image files live in .data/images/
 *
 * This module uses Node APIs and must only be imported from server code
 * (route handlers).
 */

import fs from 'fs/promises';
import path from 'path';
import { APP_CONFIG } from './constants';

const DATA_DIR = path.join(process.cwd(), '.data');
const IMAGES_DIR = path.join(DATA_DIR, 'images');
const DB_FILE = path.join(DATA_DIR, 'db.json');

// In-process write lock so parallel requests do not overwrite each other.
let writeQueue = Promise.resolve();

/**
 * Runs a task while holding the write lock. The lock is released when
 * the task resolves or rejects.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export function withLock(task) {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function defaultDb() {
  return { credits: APP_CONFIG.defaultCredits, items: [] };
}

async function ensureDirs() {
  await fs.mkdir(IMAGES_DIR, { recursive: true });
}

/**
 * Reads the database. Creates it on first run.
 * @returns {Promise<{credits: number, items: Array<Object>}>}
 */
export async function readDb() {
  await ensureDirs();
  try {
    const raw = await fs.readFile(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      credits: Number.isFinite(parsed?.credits) ? parsed.credits : APP_CONFIG.defaultCredits,
      items: Array.isArray(parsed?.items) ? parsed.items : [],
    };
  } catch (err) {
    if (err?.code === 'ENOENT') {
      const db = defaultDb();
      await writeDb(db);
      return db;
    }
    throw err;
  }
}

/**
 * Writes the database atomically (temp file + rename).
 * @param {{credits: number, items: Array<Object>}} db
 */
export async function writeDb(db) {
  await ensureDirs();
  const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  await fs.rename(tmpFile, DB_FILE);
}

/**
 * Saves one generated image file into .data/images/.
 * @param {string} fileName
 * @param {Buffer} buffer
 */
export async function saveImageBuffer(fileName, buffer) {
  await ensureDirs();
  await fs.writeFile(path.join(IMAGES_DIR, fileName), buffer);
}

/**
 * Deletes an image file. Missing files are ignored.
 * @param {string} fileName
 */
export async function deleteImageFile(fileName) {
  if (!fileName) return;
  try {
    await fs.unlink(path.join(IMAGES_DIR, fileName));
  } catch {
    // File already gone; nothing to do.
  }
}

/**
 * Absolute path of a stored image file.
 * @param {string} fileName
 * @returns {string}
 */
export function imageFilePath(fileName) {
  return path.join(IMAGES_DIR, fileName);
}

/**
 * Removes server-only fields before sending an item to the client.
 * @param {Object} item
 */
export function publicItem(item) {
  if (!item) return item;
  const { imageFile, ...rest } = item;
  return rest;
}
