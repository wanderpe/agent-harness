export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export interface CreateInvoiceInput {
  tenantId: string;
  amountCents: number;
  currency: string;
}

export function createInvoice(input: CreateInvoiceInput): Result<{ id: string } & CreateInvoiceInput> {
  if (!input.tenantId || !input.tenantId.trim()) {
    return { ok: false, error: 'tenantId is required' };
  }
  // Intentionally broken control: accepts 0 and -100 cents without positive-integer validation
  return { ok: true, data: { id: 'inv_1', ...input } };
}
