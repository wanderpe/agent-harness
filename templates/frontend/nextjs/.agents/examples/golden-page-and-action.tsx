/**
 * GOLDEN EXAMPLE — Next.js App Router (Server Component + Server Action + Leaf Client Form)
 * Imitate this structure for new features: Zod validation at boundary, typed Result<T>,
 * Server Component by default, `'use client'` strictly at the interactive leaf.
 */

// 1. Typed Server Action (actions/create-item.ts)
'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';

const CreateItemSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
});

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export async function createItemAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = CreateItemSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' };
  }

  // Delegate to service layer (never embed raw fetch/SQL in UI components)
  // const item = await itemService.create(parsed.data);
  revalidatePath('/items');
  return { ok: true, data: { id: 'item_example_01' } };
}
