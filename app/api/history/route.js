import { NextResponse } from 'next/server';
import { readDb, publicItem } from '../../../lib/store';
import { isKeyConfigured } from '../../../lib/imageService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/history
 * Returns the saved canvas nodes (newest first) and the credit balance.
 */
export async function GET() {
  try {
    const db = await readDb();
    const items = [...db.items].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    return NextResponse.json({
      items: items.map(publicItem),
      credits: db.credits,
      keyConfigured: isKeyConfigured(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('API /api/history error:', err);
    return NextResponse.json(
      { error: 'Failed to retrieve generation history' },
      { status: 500 }
    );
  }
}
