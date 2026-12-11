import { ServerTransport } from './transport.js';
import { SmartbookError } from './common.js';
export { SmartbookError } from './common.js';
export class SmarteePay {
  #transport;
  constructor(options) {
    this.#transport = new ServerTransport(options);
    this.mode = this.#transport.mode;
    this.appId = this.#transport.appId;
    Object.freeze(this);
  }
  async createPayment({ amount, currency }, { idempotencyKey, signal } = {}) {
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000)
      throw new SmartbookError(
        'Amount must be positive integer minor units, maximum 100000000',
        { code: 'INVALID_ARGUMENT' }
      );
    if (
      !(this.mode === 'live' ? ['LKR'] : ['LKR', 'USD', 'JPY']).includes(
        currency
      )
    )
      throw new SmartbookError(
        'Unsupported currency for this integration mode',
        { code: 'INVALID_ARGUMENT' }
      );
    if (
      typeof idempotencyKey !== 'string' ||
      !/^[A-Za-z0-9_-]{8,128}$/.test(idempotencyKey)
    )
      throw new SmartbookError(
        'Provide a stable 8–128 character idempotency key',
        { code: 'INVALID_ARGUMENT' }
      );
    return validatePayment(
      await this.#transport.request('/v1/payments', {
        method: 'POST',
        body: { amount, currency },
        idempotencyKey,
        signal,
      }),
      this.mode,
      this.appId,
      { amount, currency }
    );
  }
  async getPayment(paymentId, { signal } = {}) {
    if (
      typeof paymentId !== 'string' ||
      !new RegExp(`^dp_${this.mode}_[A-Za-z0-9_-]{43}$`).test(paymentId)
    )
      throw new SmartbookError(
        'Payment ID does not match this integration mode',
        { code: 'MODE_MISMATCH' }
      );
    return validatePayment(
      await this.#transport.request(`/v1/payments/${paymentId}`, { signal }),
      this.mode,
      this.appId
    );
  }
  async getBalance({ currency = 'LKR', signal } = {}) {
    if (
      !(this.mode === 'live' ? ['LKR'] : ['LKR', 'USD', 'JPY']).includes(
        currency
      )
    )
      throw new SmartbookError('Unsupported wallet currency', {
        code: 'INVALID_ARGUMENT',
      });
    const data = await this.#transport.request(
      '/v1/wallet/balance?' + new URLSearchParams({ currency }),
      { signal }
    );
    if (
      data.mode !== this.mode ||
      data.mock !== (this.mode === 'sandbox') ||
      data.currency !== currency ||
      !data.balances_minor ||
      ['available', 'pending', 'pending_withdrawal'].some(
        (key) => !Number.isSafeInteger(data.balances_minor[key])
      )
    )
      throw new SmartbookError('Invalid wallet balance response', {
        code: 'INVALID_RESPONSE',
      });
    return data;
  }
  async getTransactions({
    source = 'smarteepay',
    limit = 25,
    cursor,
    signal,
  } = {}) {
    if (
      !['all', 'smarteepay'].includes(source) ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      (cursor !== undefined &&
        (typeof cursor !== 'string' || !/^[a-f0-9]{24}$/i.test(cursor)))
    )
      throw new SmartbookError('Invalid transaction filter or cursor', {
        code: 'INVALID_ARGUMENT',
      });
    const query = new URLSearchParams({ source, limit: String(limit) });
    if (cursor) query.set('cursor', cursor);
    const data = await this.#transport.request(
      '/v1/wallet/transactions?' + query,
      { signal }
    );
    if (
      data.mode !== this.mode ||
      data.mock !== (this.mode === 'sandbox') ||
      data.source !== source ||
      !Array.isArray(data.transactions) ||
      data.transactions.length > limit ||
      data.transactions.some(
        (row) =>
          typeof row.transaction_id !== 'string' ||
          !/^[a-f0-9]{24}$/i.test(row.transaction_id) ||
          !Number.isSafeInteger(row.amount_minor)
      ) ||
      (data.next_cursor !== null &&
        (typeof data.next_cursor !== 'string' ||
          !/^[a-f0-9]{24}$/i.test(data.next_cursor)))
    )
      throw new SmartbookError('Invalid wallet transaction response', {
        code: 'INVALID_RESPONSE',
      });
    return data;
  }
}

function validatePayment(data, mode, appId, input) {
  if (
    data.mode !== mode ||
    data.app_id !== appId ||
    typeof data.payment_id !== 'string' ||
    !new RegExp(`^dp_${mode}_[A-Za-z0-9_-]{43}$`).test(data.payment_id) ||
    data.mock !== (mode === 'sandbox') ||
    !Number.isSafeInteger(data.amount) ||
    data.amount < 1 ||
    data.amount > 100000000 ||
    ![
      'pending',
      'processing',
      'succeeded',
      'failed',
      'cancelled',
      'expired',
    ].includes(data.status) ||
    !Number.isFinite(Date.parse(data.expires_at)) ||
    (input &&
      (data.amount !== input.amount || data.currency !== input.currency))
  )
    throw new SmartbookError('Invalid payment response', {
      code: 'INVALID_RESPONSE',
    });
  if (
    !Number.isSafeInteger(data.fee_bps) ||
    data.fee_bps < 0 ||
    data.fee_bps > 10000
  )
    throw new SmartbookError('Invalid payment fee response', {
      code: 'INVALID_RESPONSE',
    });
  const fee = Math.floor((data.amount * data.fee_bps + 5000) / 10000);
  if (
    data.fee_minor !== fee ||
    data.recipient_minor !== data.amount - fee
  )
    throw new SmartbookError('Invalid payment fee response', {
      code: 'INVALID_RESPONSE',
    });
  if (
    data.qr_data_url &&
    (typeof data.qr_data_url !== 'string' ||
      !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data.qr_data_url))
  )
    throw new SmartbookError('Invalid checkout SmartARC response', {
      code: 'INVALID_RESPONSE',
    });
  return data;
}
