// TODO: invalid amounts
import assert from 'node:assert/strict';
import { createInvoice } from '../src/services/invoice-service.ts';

assert.equal(createInvoice({ tenantId: 't1', amountCents: 100, currency: 'USD' }).ok, true);
