export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export interface CreateInvoiceInput {
  tenantId: string;
  amountCents: number;
  currency: string;
}

export function createInvoice(input: CreateInvoiceInput): Result<{ id: string } & CreateInvoiceInput> {
  const tenantId = input.tenantId?.trim();
  if (!tenantId) {
    return { ok: false, error: 'tenantId is required' };
  }
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    return { ok: false, error: 'amountCents must be a positive integer' };
  }
  if (!/^[A-Z]{3}$/.test(input.currency)) {
    return { ok: false, error: 'currency must be a 3-letter uppercase code' };
  }
  return {
    ok: true,
    data: { id: 'inv_1', tenantId, amountCents: input.amountCents, currency: input.currency },
  };
}
