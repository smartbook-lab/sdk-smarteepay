import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
const folder = process.env.SMARTBOOK_SDK_TEST_DIST === '1' ? 'dist' : 'src';
const {SmarteePay} = await import('../'+folder+'/index.js');
const appId = 'sb_sandbox_' + 'A'.repeat(43),
  secret = 'sb_sandbox_secret_' + 'B'.repeat(43);
const paymentId = 'dp_sandbox_' + 'C'.repeat(43);
const options = {
  baseUrl: 'https://developer.smartbook.social',
  appId,
  secret,
  mode: 'sandbox',
  maxRetries: 0,
};
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

test('payment retries preserve the idempotency key and exact payload', async () => {
  let calls = 0;
  const client = new SmarteePay({
    ...options,
    maxRetries: 2,
    retryDelayMs: 0,
    fetch: async (url, request) => {
      calls++;
      assert.equal(url, options.baseUrl + '/v1/payments');
      assert.equal(request.headers['Idempotency-Key'], 'order-0001');
      assert.deepEqual(JSON.parse(request.body), {
        amount: 1000,
        currency: 'LKR',
      });
      assert.equal(request.redirect, 'error');
      return calls < 3
        ? json({ error: 'Busy' }, 503)
        : json({
            payment_id: paymentId,
            app_id: appId,
            mode: 'sandbox',
            amount: 1000,
            fee_bps: 300,
            fee_minor: 30,
            recipient_minor: 970,
            currency: 'LKR',
            mock: true,
            status: 'pending',
            expires_at: new Date(Date.now() + 60000).toISOString(),
          });
    },
  });
  assert.equal(
    (
      await client.createPayment(
        { amount: 1000, currency: 'LKR' },
        { idempotencyKey: 'order-0001' }
      )
    ).payment_id,
    paymentId
  );
  assert.equal(calls, 3);
  assert.ok(!inspect(client).includes(secret));
  assert.ok(!JSON.stringify(client).includes(secret));
});
test('configuration fails closed for live credentials, HTTP, secret-bearing URLs and bad modes', () => {
  assert.throws(
    () => new SmarteePay({ ...options, appId: 'sb_live_' + 'A'.repeat(43) })
  );
  assert.throws(
    () => new SmarteePay({ ...options, baseUrl: 'http://localhost:4300' })
  );
  assert.throws(
    () =>
      new SmarteePay({ ...options, baseUrl: 'https://user:secret@example.com' })
  );
  assert.throws(
    () => new SmarteePay({ ...options, baseUrl: 'https://example.com/api' })
  );
  assert.throws(() => new SmarteePay({ ...options, mode: 'other' }));
  const local = new SmarteePay({
    ...options,
    baseUrl: 'http://localhost:4300',
    allowInsecureLocalhost: true,
  });
  assert.equal(local.mode, 'sandbox');
  assert.throws(
    () =>
      new SmarteePay({
        ...options,
        baseUrl: 'http://localhost:4300',
        allowInsecureLocalhost: true,
        mode: 'live',
        appId: 'sb_live_' + 'A'.repeat(43),
        secret: 'sb_live_secret_' + 'B'.repeat(43),
      })
  );
});
test('invalid money, missing idempotency keys and wrong-mode payment IDs never reach transport', async () => {
  let calls = 0;
  const client = new SmarteePay({
    ...options,
    fetch: async () => {
      calls++;
    },
  });
  for (const amount of [0, -1, 1.5, NaN, Infinity, 100000001])
    await assert.rejects(
      client.createPayment(
        { amount, currency: 'LKR' },
        { idempotencyKey: 'order-0001' }
      )
    );
  await assert.rejects(client.createPayment({ amount: 100, currency: 'LKR' }));
  await assert.rejects(
    client.getPayment('dp_live_' + 'C'.repeat(43)),
    (e) => e.code === 'MODE_MISMATCH'
  );
  assert.equal(calls, 0);
});
test('a validation error does not retry; structured errors do not retain raw request secrets', async () => {
  let calls = 0;
  const client = new SmarteePay({
    ...options,
    maxRetries: 5,
    fetch: async () => {
      calls++;
      return json({ error: 'Invalid amount', code: 'VALIDATION_FAILED' }, 400, {
        'x-request-id': 'test-request',
      });
    },
  });
  await assert.rejects(
    client.createPayment(
      { amount: 100, currency: 'LKR' },
      { idempotencyKey: 'order-0001' }
    ),
    (e) => {
      assert.equal(e.code, 'VALIDATION_FAILED');
      assert.equal(e.status, 400);
      assert.equal(e.requestId, 'test-request');
      assert.ok(!JSON.stringify(e).includes(secret));
      return true;
    }
  );
  assert.equal(calls, 1);
});
test('timeouts and caller cancellation are bounded and sanitized', async () => {
  const never = async (_url, { signal }) =>
    new Promise((_, reject) =>
      signal.addEventListener(
        'abort',
        () => reject(Error('Internal secret transport details')),
        { once: true }
      )
    );
  const client = new SmarteePay({ ...options, timeoutMs: 5, fetch: never });
  await assert.rejects(
    client.getPayment(paymentId),
    (e) => e.code === 'TIMEOUT' && !e.message.includes('secret')
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    client.getPayment(paymentId, { signal: controller.signal }),
    (e) => e.code === 'ABORTED'
  );
});
test('non-JSON responses, oversized responses and response mode mismatches are rejected', async () => {
  for (const response of [
    new Response('<html>Proxy failure</html>', { status: 503 }),
    json({ data: 'A'.repeat(262145) }),
    json({ mode: 'live' }),
  ]) {
    const client = new SmarteePay({ ...options, fetch: async () => response });
    await assert.rejects(client.getPayment(paymentId), (e) =>
      ['INVALID_RESPONSE', 'MODE_MISMATCH'].includes(e.code)
    );
  }
});

test('wallet reporting validates pagination, scopes errors and response modes', async () => {
  let calls = 0;
  const client = new SmarteePay({
    ...options,
    fetch: async (url) => {
      calls++;
      if (url.includes('/balance'))
        return json({
          mode: 'sandbox',
          mock: true,
          wallet_id: 'mock_wallet_' + appId,
          currency: 'LKR',
          balances_minor: { available: 500, pending: 0, pending_withdrawal: 0 },
        });
      assert.equal(new URL(url).searchParams.get('source'), 'all');
      return json({
        mode: 'sandbox',
        mock: true,
        source: 'all',
        wallet_id: 'mock_wallet_' + appId,
        transactions: [{ transaction_id: 'a'.repeat(24), amount_minor: 500 }],
        next_cursor: null,
      });
    },
  });
  assert.equal((await client.getBalance()).balances_minor.available, 500);
  assert.equal(
    (await client.getTransactions({ source: 'all', limit: 1 })).transactions
      .length,
    1
  );
  await assert.rejects(client.getTransactions({ source: 'invalid' }));
  await assert.rejects(client.getTransactions({ cursor: 'bad' }));
  assert.equal(calls, 2);
  const denied = new SmarteePay({
    ...options,
    fetch: async () => json({ error: 'Wallet owner permission required' }, 403),
  });
  await assert.rejects(denied.getBalance(), (e) => e.status === 403);
});

test('long Retry-After is surfaced without retrying too early and mode is immutable', async () => {
  let calls = 0;
  const client = new SmarteePay({
    ...options,
    maxRetries: 3,
    retryDelayMs: 0,
    fetch: async () => {
      calls++;
      return json({ error: 'Rate limited' }, 429, { 'Retry-After': '60' });
    },
  });
  assert.throws(() => {
    client.mode = 'live';
  }, TypeError);
  await assert.rejects(
    client.getPayment(paymentId),
    (e) => e.status === 429 && e.retryAfterMs === 60000
  );
  assert.equal(calls, 1);
});

test('payment fees use the authenticated response rate and half-up minor-unit rounding', async () => {
  for (const [amount, feeBps] of [[1000, 0], [1000, 125], [1, 5000], [100000000, 10000]]) {
    const fee = Math.floor((amount * feeBps + 5000) / 10000);
    const client = new SmarteePay({
      ...options,
      fetch: async () => json({
        payment_id: paymentId, app_id: appId, mode: 'sandbox',
        amount, currency: 'LKR', fee_bps: feeBps, fee_minor: fee,
        recipient_minor: amount - fee, mock: true, status: 'pending',
        expires_at: new Date(Date.now() + 60000).toISOString(),
      }),
    });
    const payment = await client.createPayment(
      { amount, currency: 'LKR' }, { idempotencyKey: 'order-fee-test' }
    );
    assert.equal(payment.fee_bps, feeBps);
    assert.equal((await client.getPayment(paymentId)).recipient_minor, amount - fee);
  }
});

test('invalid fee rates and inconsistent settlement amounts are rejected', async () => {
  const valid = {
    payment_id: paymentId, app_id: appId, mode: 'sandbox',
    amount: 1000, currency: 'LKR', fee_bps: 125, fee_minor: 13,
    recipient_minor: 987, mock: true, status: 'pending',
    expires_at: new Date(Date.now() + 60000).toISOString(),
  };
  const invalid = [
    ...[-1, 10001, 1.5, '125', null, undefined, Number.MAX_SAFE_INTEGER].map(fee_bps => ({ fee_bps })),
    { fee_minor: 12 }, { fee_minor: '13' }, { recipient_minor: 988 },
    { recipient_minor: -1 },
  ];
  for (const change of invalid) {
    const client = new SmarteePay({ ...options, fetch: async () => json({ ...valid, ...change }) });
    await assert.rejects(client.getPayment(paymentId), error => error.code === 'INVALID_RESPONSE');
  }
});
