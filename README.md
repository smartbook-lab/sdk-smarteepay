# @smartbook/smarteepay

Integrate **Pay with SmarteePay** through server-side payment requests, SmartARC checkout, authenticated status reconciliation, and permissioned receiving-wallet reports.

[Developer Console](https://developers-console.smartbook.social) · [Integration guide](https://github.com/smartbook-lab/sdk-smarteepay/blob/develop/docs/PRODUCTION.md) · [API contract](https://github.com/smartbook-lab/sdk-smarteepay/blob/develop/docs/openapi.json) · [Security](https://github.com/smartbook-lab/sdk-smarteepay/blob/develop/SECURITY.md) · [Source](https://github.com/smartbook-lab/sdk-smarteepay/tree/develop)

## Requirements and installation

- Node.js **22 or later**, with Fetch available.
- A **SmarteePay application** created in the Developer Console, its app ID, and server app secret.
- For live payments, an eligible receiving wallet approved by its owner through Smartbook.
- Your own authenticated backend, durable order storage, and reconciliation process.

```sh
npm install @smartbook/smarteepay
```

The package uses ESM, includes TypeScript declarations, and has no runtime dependencies. All operations are server-only. Browser, React Native, Flutter, iOS, and Android clients call your backend; they never receive the SmarteePay app secret. Next.js route handlers and other backend runtimes must support Node.js 22+ and Node built-ins. CommonJS consumers must use dynamic `import()`.

## Payment lifecycle

```mermaid
sequenceDiagram
  participant Customer
  participant App as Your application
  participant Backend as Your backend
  participant Pay as SmarteePay
  App->>Backend: Check out an authenticated order
  Backend->>Backend: Load price and persist logical payment key
  Backend->>Pay: Create payment with idempotency key
  Pay-->>Backend: Payment ID, SmartARC, fee and net amounts
  Backend-->>App: Display SmartARC checkout
  Customer->>Pay: Scan and approve in Smartbook
  Backend->>Pay: Read authenticated payment status
  Pay-->>Backend: Current status and payment details
  Backend->>Backend: Match the order and fulfill once on success
  Backend-->>App: Return your order status
```

Creating a payment request does not debit the payer. Live payment approval happens in Smartbook. A browser return, successful QR scan, or displayed confirmation is not proof of settlement; your backend must obtain authenticated `succeeded` status.

## Configure your backend

Use a secret manager or server environment variables. Replace every placeholder in this `.env` template with the corresponding SmarteePay application value.

```dotenv
SMARTBOOK_MODE=sandbox
SMARTBOOK_API_BASE_URL=https://developers.smartbook.social
SMARTEEPAY_APP_ID=replace_with_sandbox_smarteepay_app_id
SMARTEEPAY_APP_SECRET=replace_with_sandbox_smarteepay_app_secret
```

The SDK does not load `.env` files. Keep real `.env` files out of Git, client bundles, container layers, and logs. Do not use client-exposed variable prefixes such as `NEXT_PUBLIC_`, `VITE_`, or `EXPO_PUBLIC_` for credentials.

```js
import { SmarteePay, SmartbookError } from '@smartbook/smarteepay';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server configuration: ${name}`);
  return value;
}

const mode = required('SMARTBOOK_MODE');
if (!['sandbox', 'live'].includes(mode)) throw new Error('Invalid SMARTBOOK_MODE');

const pay = new SmarteePay({
  baseUrl: required('SMARTBOOK_API_BASE_URL'),
  appId: required('SMARTEEPAY_APP_ID'),
  secret: required('SMARTEEPAY_APP_SECRET'),
  mode,
  timeoutMs: 10000,
  maxRetries: 2,
});
```

Use trusted server configuration for the API origin because it receives your app credentials. `baseUrl` accepts an origin without `/v1`, another path, query, credentials, or fragment. Do not accept it from request parameters or headers.

## Create a checkout

The following example continues the configuration above. `orders` is your application-owned durable storage adapter, not an SDK export. Authorize access to the order and persist an idempotency key for each logical payment attempt before contacting SmarteePay. Use an atomic get-or-create operation so concurrent requests select the same key.

```js
async function createCheckout(userId, orderId) {
  const order = await orders.getAuthorized(userId, orderId);
  const attempt = await orders.getOrCreatePaymentAttempt(order.id);

  const payment = await pay.createPayment(
    { amount: order.amountMinor, currency: order.currency },
    { idempotencyKey: attempt.idempotencyKey },
  );
  await orders.attachPayment(attempt.id, {
    paymentId: payment.payment_id,
    appId: payment.app_id,
    mode: payment.mode,
    amountMinor: payment.amount,
    currency: payment.currency,
    feeBps: payment.fee_bps,
    feeMinor: payment.fee_minor,
    recipientMinor: payment.recipient_minor,
    expiresAt: payment.expires_at,
  });
  return {
    paymentId: payment.payment_id,
    smartArcImage: payment.qr_data_url,
    status: payment.status,
    expiresAt: payment.expires_at,
  };
}
```

Resolve price, currency, app credentials, and the logical order on your backend. Do not accept client-supplied amounts or receiving-wallet IDs as authoritative. The receiving wallet is resolved from the approved application configuration. Protect checkout routes with authentication, authorization, CSRF controls where cookies are used, rate limits, and appropriate request-size limits.

Display the returned `qr_data_url` as an image and show expiry and status. Do not reinterpret SmartARC contents or treat the image as an authorization credential for your own API. For live checkout, the payer opens **Smartbook → left drawer → SmarteePay**, scans the SmartARC, reviews the payment, and approves.

## Reconcile and fulfill once

```js
async function reconcileOrder(orderId) {
  const attempt = await orders.getPaymentAttempt(orderId);
  const payment = await pay.getPayment(attempt.paymentId);

  if (payment.payment_id !== attempt.paymentId ||
      payment.app_id !== attempt.appId ||
      payment.mode !== attempt.mode ||
      payment.amount !== attempt.amountMinor ||
      payment.currency !== attempt.currency) {
    throw new Error('Payment does not match the stored order');
  }
  if (payment.status === 'succeeded') {
    // Atomically record success and enqueue fulfillment with a unique order/payment key.
    await orders.recordPaidAndEnqueueFulfillmentOnce(orderId, payment);
  }
  return payment.status;
}
```

`recordPaidAndEnqueueFulfillmentOnce` represents a database transaction with uniqueness constraints and a durable outbox or equivalent. It must be safe when multiple workers observe the same success. Make fulfillment retries idempotent in your own system.

| Status | Meaning for your application |
| --- | --- |
| `pending` | Awaiting approval; do not fulfill. |
| `processing` | Settlement unresolved; keep reconciling the same payment. |
| `succeeded` | Match the stored order, then record and fulfill once. |
| `failed`, `cancelled`, `expired` | Do not fulfill. Reconcile the stored attempt before allowing a new logical attempt. |

Persist the payment ID and retry the same logical request after an uncertain create response. Never generate a new key merely because a request timed out. Poll with backoff, jitter, and an application deadline; avoid tight loops. A backend reconciliation worker should continue resolving outstanding orders after a user closes checkout. Live refunds and developer checkout webhooks are not exposed by this SDK; do not invent an unsigned webhook-based fulfillment path.

## Fees and amounts

**Fees are subject to change. Do not hardcode a percentage or net settlement amount.** Consult the current commercial terms in the Developer Console and use the authenticated payment response for transaction reconciliation.

| Field | Meaning |
| --- | --- |
| `amount` | Gross payer amount in integer currency minor units. |
| `fee_bps` | Fee rate applied to this payment, in basis points. |
| `fee_minor` | Applied fee in integer currency minor units. |
| `recipient_minor` | Net recipient amount after the applied fee. |

Under the current recipient-deduction model, `recipient_minor = amount - fee_minor`. The SDK checks fee consistency using the response's `fee_bps`, including half-up rounding to the currency minor unit. A payment's returned values describe that payment; do not recalculate historical transactions using a newly advertised rate or assume future requests use the same rate. Save all returned amounts with your order. Your application must not send a fee rate to override service pricing.

Amounts are integers from 1 to 100000000 minor units. Live payments currently support LKR; sandbox supports LKR, USD, and JPY. LKR and USD have two decimal minor units; JPY has zero. For example, LKR 1000 minor units represents LKR 10.00. No currency conversion is performed. Never compute financial amounts using binary floating-point inputs from a browser.

## Wallet approval and reporting permissions

The developer account and receiving-wallet owner may be different people. The wallet owner reviews the target app and requested permissions through SmartARC in Smartbook. The backend resolves the approved wallet; entering another user's wallet ID does not grant access.

| Scope | Capability |
| --- | --- |
| `payments:create` | Create payment requests for the app. |
| `payments:read` | Read the app's payment status. |
| `wallet:balance` | Read approved receiving-wallet balances. |
| `wallet:transactions` | Read SmarteePay-tagged activity for that wallet. |
| `wallet:transactions:all` | Together with `wallet:transactions`, read all wallet activity, including activity outside your app. |

Request the minimum scopes required. Reporting requires both application permissions and the matching wallet-owner grant. Payment receipt and reporting permissions do not authorize debiting the receiving wallet. Sign in with Smartbook uses a separate auth application and credentials.

```js
const balance = await pay.getBalance({ currency: 'LKR' });
// balance.balances_minor: available, pending, pending_withdrawal

let cursor;
do {
  const page = await pay.getTransactions({
    source: 'smarteepay', limit: 50, cursor,
  });
  await reports.upsertByTransactionId(page.transactions);
  cursor = page.next_cursor ?? undefined;
} while (cursor);
```

`reports` is your storage adapter. Deduplicate by `transaction_id`, persist the selected filter with any resume cursor, and apply an application deadline/cancellation policy to long exports. A `next_cursor` of `null` means the end of pagination.

`source: 'smarteepay'` includes SmarteePay-tagged activity across the approved receiving wallet, potentially including other apps. It is not an app-only order ledger. `source: 'all'` also includes unrelated or untagged wallet activity and requires explicit broader consent. Store financial reports securely and enforce authorization in your own report UI.

## Sandbox and live isolation

```mermaid
flowchart LR
  Test["Your development application"] --> Sandbox["Sandbox app credentials"]
  Sandbox --> Mock["App-isolated mock wallets"]
  Production["Your production application"] --> Live["Live app credentials"]
  Live --> Wallet["Owner-approved live receiving wallet"]
```

Sandbox is your development integration mode, independent of the Smartbook platform's deployment environment. Mock funds are not redeemable and cannot affect live balances. Sandbox credentials, payment IDs, wallet reports, and simulations are isolated from live payments.

For sandbox checkout, a project developer uses **Smartbook → Settings → Developer → Sandbox Pay** to scan and approve the sandbox SmartARC, or uses the console's available simulation tools. Those development actions cannot approve live payments.

Use separate sandbox/live applications and secret-manager entries. Live mode must be explicitly selected. Local sandbox HTTP is allowed only for loopback hosts when `allowInsecureLocalhost: true`; live requests always require HTTPS. Before launch, verify successful, declined, cancelled, expired, duplicate, and uncertain outcomes, insufficient wallet consent, credential rotation, and concurrent fulfillment.

## API reference

### `new SmarteePay(options)`

| Option | Requirement / default |
| --- | --- |
| `baseUrl` | Required trusted HTTPS API origin. |
| `appId`, `secret` | Required server credentials matching `mode`. |
| `mode` | `sandbox` by default; select `live` explicitly. |
| `allowInsecureLocalhost` | `false`; HTTP loopback is available only in sandbox. |
| `timeoutMs` | `10000` per attempt; integer from 1 to 120000. |
| `maxRetries` | `2`; integer from 0 to 5. |
| `retryDelayMs` | `200`; integer from 0 to 2000, with bounded backoff and jitter. |
| `fetch` | Optional trusted Fetch-compatible implementation. |

### `createPayment({ amount, currency }, { idempotencyKey, signal })`

Calls `POST /v1/payments`. Both arguments are required. `amount` must be a positive integer within the supported range. `idempotencyKey` is mandatory: 8–128 ASCII letters, digits, underscores, or hyphens. Persist a stable key per logical attempt; retries preserve the exact key and payload. Reusing a key with conflicting parameters requires reconciliation, not automatic key replacement.

Returns a `Payment`: identifiers, `mode`, `mock`, amount/currency, fee and recipient fields, status, and expiry. Checkout responses can include `qr_data_url`, `app_url`, and `display_code`. Use only the documented fields needed by your UI.

### `getPayment(paymentId, { signal }?)`

Calls `GET /v1/payments/:id`. The ID must match the client's mode. Returns authenticated payment state. Check the stored order's payment ID, app ID, mode, amount, and currency before fulfillment.

### `getBalance({ currency, signal }?)`

Calls `GET /v1/wallet/balance`. Currency defaults to LKR and must be supported by the integration mode. Requires `wallet:balance` and wallet-owner approval. Returns wallet ID, currency, status, freeze flag, `mode`, `mock`, and `balances_minor: { available, pending, pending_withdrawal }`. It does not return Smartcoin balances.

### `getTransactions({ source, limit, cursor, signal }?)`

Calls `GET /v1/wallet/transactions`. `source` is `smarteepay` by default or `all`; `limit` defaults to 25 and accepts integers from 1 to 100. Supply the previous page's `next_cursor` as `cursor`; omit it on the first call. Returns `{ mode, mock, source, wallet_id, transactions, next_cursor }`. Transactions include identifiers, integer minor-unit amounts, currency, status/type, reference, source, app ID, description, and creation time.

## Errors and safe recovery

```js
try {
  const payment = await pay.getPayment(savedPaymentId);
  // Match and reconcile using your stored order.
} catch (error) {
  if (!(error instanceof SmartbookError)) throw error;
  logger.warn('SmarteePay request failed', {
    code: error.code, status: error.status, requestId: error.requestId,
  });
  // Keep the existing attempt and schedule reconciliation according to policy.
}
```

`savedPaymentId` and `logger` belong to your application. Never log app secrets, authorization headers, full SmartARC payloads, or unnecessary wallet/customer data.

| Outcome | Recovery |
| --- | --- |
| `INVALID_CONFIGURATION`, `INVALID_ARGUMENT`, `SERVER_ONLY` | Fix configuration, runtime, amount, currency, or key. |
| `MODE_MISMATCH`, `INVALID_RESPONSE` | Stop processing the response and investigate; do not fulfill. |
| HTTP 401 / 403 | Check credentials, scope, and owner consent. |
| HTTP 404 | Verify the stored ID and application/mode scope. |
| HTTP 409 | Resolve the original key/parameters or wallet configuration conflict. |
| `NETWORK_ERROR`, `TIMEOUT`, transient 5xx | Preserve the original attempt; retry safely or reconcile its payment ID. |
| HTTP 429 | Respect retry guidance and apply backoff. |
| `ABORTED` | Stop waiting; cancellation does not prove the payment failed. |

`SmartbookError` exposes `code`, `status`, `retryable`, optional `requestId`, and optional `retryAfterMs`. The transport retries network failures and 408, 429, 500, 502, 503, and 504 responses up to the configured limit. Reads are safe to retry; payment creation relies on its persisted idempotency key. Validation and ordinary permission/conflict failures are not automatically retried.

Timeouts apply per attempt, not to the entire order lifecycle. Retry waits are capped at two seconds; a longer server `Retry-After` is surfaced as `retryAfterMs`. Use a caller `AbortSignal` and an application-level deadline to bound total work. Disabling retries does not make uncertain settlement safe to abandon.

## Security and operational readiness

The transport enforces HTTPS, rejects redirects, omits browser credentials, and bounds API responses to 256 KiB. It validates mode, payment fields, amounts, and fee arithmetic. Server secrets are held in private fields, and SDK errors omit raw request bodies and underlying network details. Browser detection is a guardrail; keep credentials out of every client bundle regardless of runtime detection.

Before production, use trusted API origins, rotate exposed credentials, restrict access to reports, test backup/reconciliation procedures, monitor sanitized request IDs, and configure durable exactly-once order recording with retry-safe fulfillment. Read [SECURITY.md](https://github.com/smartbook-lab/sdk-smarteepay/blob/develop/SECURITY.md) for disclosure and release boundaries. These controls and automated tests do not constitute an independent security audit.

## Samples and further documentation

Each repository includes a clone-to-run `docs/SETUP.md` and a `.env` configuration reference. Native apps use a separate SDK-backed server.

| Platform | Sample repository |
| --- | --- |
| HTML / JavaScript | [html-javascript-sample](https://github.com/smartbook-lab/html-javascript-sample/tree/develop) |
| React | [react-sample](https://github.com/smartbook-lab/react-sample/tree/develop) |
| Next.js | [next-sample](https://github.com/smartbook-lab/next-sample/tree/develop) |
| React Native | [react-native-sample](https://github.com/smartbook-lab/react-native-sample/tree/develop) |
| Flutter | [flutter-sample](https://github.com/smartbook-lab/flutter-sample/tree/develop) |
| Nuxt | [nuxt-sample](https://github.com/smartbook-lab/nuxt-sample/tree/develop) |
| iOS native | [ios-native-sample](https://github.com/smartbook-lab/ios-native-sample/tree/develop) |
| Android native | [android-native-sample](https://github.com/smartbook-lab/android-native-sample/tree/develop) |

See the [production integration guide](https://github.com/smartbook-lab/sdk-smarteepay/blob/develop/docs/PRODUCTION.md), [API contract](https://github.com/smartbook-lab/sdk-smarteepay/blob/develop/docs/openapi.json), and separate [`@smartbook/auth`](https://github.com/smartbook-lab/sdk-auth/tree/develop) package.

## Distribution and license

The npm package contains readable, non-minified JavaScript, TypeScript declarations, this README, and the complete `docs/PRODUCTION.md` integration guide. After installation, the guide is available at `node_modules/@smartbook/smarteepay/docs/PRODUCTION.md`, including when working offline. The implementation is open source under the MIT license. Credentials must remain on your backend. Source and package are licensed under [MIT](LICENSE).
