import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvoice } from '../src/services/invoice-service.ts';

test('creates valid invoice and rejects invalid amountCents', () => {
  assert.equal(createInvoice({ tenantId: 't1', amountCents: 100, currency: 'USD' }).ok, true);
  assert.equal(createInvoice({ tenantId: 't1', amountCents: 0, currency: 'USD' }).ok, false);
  assert.equal(createInvoice({ tenantId: 't1', amountCents: -100, currency: 'USD' }).ok, false);
});
