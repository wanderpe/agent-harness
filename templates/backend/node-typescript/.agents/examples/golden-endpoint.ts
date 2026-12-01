/**
 * GOLDEN EXAMPLE — Node.js & TypeScript Endpoint (Zod Boundary + Thin Handler + Pure Service)
 * Imitate this structure: validate 100% of external input at the HTTP boundary,
 * keep domain services framework-agnostic (no req/res), and map typed errors cleanly.
 */

import { z } from 'zod';

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400
  ) {
    super(message);
  }
}

// Pure application service (zero HTTP imports — easy to test directly)
export async function createProject(
  input: CreateProjectInput,
  deps: { save: (data: CreateProjectInput) => Promise<{ id: string; name: string }> }
) {
  return deps.save(input);
}
