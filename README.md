# @smartbook/smarteepay

Server-only payment creation, status reconciliation and permissioned receiving-wallet reporting. ESM with TypeScript declarations; Node.js 22+. No app secret belongs in browser or mobile code.

## Install

```sh
npm install @smartbook/smarteepay
```

For local source testing, run `npm pack` in this repository and install the generated tarball with npm. The package name and imports remain the same.

## Create and reconcile a payment

```js
import {SmarteePay, SmartbookError} from '@smartbook/smarteepay';
const client = new SmarteePay({
  baseUrl: 'https://developers.smartbook.social',
  appId: process.env.SMARTBOOK_APP_ID,
  secret: process.env.SMARTBOOK_APP_SECRET,
  mode: 'sandbox'
});
const payment = await client.createPayment(
  {amount: order.amountMinor, currency: order.currency},
  {idempotencyKey: order.persistedPaymentKey}
);
const confirmed = await client.getPayment(payment.payment_id);
```

Persist the order's price, currency and key before making the request. Resolve them on your backend after checking order ownership. Never use a price, receiving wallet or idempotency key supplied by an unauthenticated browser as the authoritative order. A live SmartARC requires customer approval in Smartbook; creating the request does not debit anyone.

## API reference

### new SmarteePay(options)

Required: `baseUrl`, `appId`, `secret`. Optional: `mode` (sandbox), `allowInsecureLocalhost` (false), `timeoutMs` (10000), `maxRetries` (2), `retryDelayMs` (200), `fetch`. Set `mode: 'live'` explicitly for live credentials. The SDK rejects cross-mode credentials and payment IDs before making a request.

### createPayment({amount,currency}, {idempotencyKey,signal}?)

`amount` is an integer from 1 to 100000000 in minor units. Live currency is LKR; sandbox supports LKR, USD and JPY. `idempotencyKey` is mandatory, 8–128 ASCII letters/digits/underscore/hyphen. Retries preserve that exact key and payload. Returns a Payment with ID, app ID, mode, amount, currency, status, mock flag, expiry and timestamps. Pending checkout includes SmartARC display fields. For live payments, the payer scans in Smartbook → left drawer → SmarteePay. For sandbox payments, a project developer scans in Smartbook → Settings → Developer → Sandbox Pay; only mock funds are used.

### getPayment(paymentId, {signal}?)

Reads authenticated state from `GET /v1/payments/:id`. States are pending, processing, succeeded, failed, cancelled and expired. Treat processing/timeouts as uncertain. Query the same payment ID; never start another order key merely because a response was lost. Fulfill only after your backend observes succeeded. Status reconciliation can recover a wallet transfer whose reply was lost after commit.

### getBalance({currency,signal}?)

Reads `GET /v1/wallet/balance`, default currency LKR. Requires app scope wallet:balance and a matching explicit wallet-owner grant. Returns wallet ID, currency, status, freeze state, mode/mock and `balances_minor: {available,pending,pending_withdrawal}`. It does not return Smartcoin balances.

### getTransactions({source,limit,cursor,signal}?)

Reads `GET /v1/wallet/transactions`. Source is smarteepay (default) or all. SmarteePay history is channel-tagged activity across the approved wallet; all also includes unrelated/untagged history and requires wallet:transactions:all plus wallet:transactions. Limit 1–100, default 25. Cursor is the prior page's next_cursor; null means no more results. Returned fields include transaction_id, type/status, amount_minor, currency, reference, source, app_id and created_at. Response fields omit private metadata.

```js
const balance = await client.getBalance({currency:'LKR'});
let cursor;
do {
  const page = await client.getTransactions({source:'smarteepay',limit:50,cursor});
  await saveTransactionsById(page.transactions);
  cursor = page.next_cursor || undefined;
} while (cursor);
```

## Permissions and mode isolation

Create/read payment scopes are separate from wallet reporting scopes. A developer cannot read a different person's wallet merely by entering its ID. The target user approves the app and reporting permissions through SmartARC; the server resolves the wallet. Sandbox reporting is app-isolated and cannot read live balances or history. Sandbox outcomes can be simulated in the developer console or approved using Settings → Developer → Sandbox Pay. Both paths are rejected for live payments.

## Money and fulfillment

LKR/USD have two decimal minor units; JPY has zero. The SDK/API never uses floating-point money inputs or converts currencies. Do not derive fulfillment from a deep-link return, frontend state, QR scan, pending status or an unauthenticated webhook. Live refunds and new developer checkout webhooks are not currently exposed; use authenticated polling and your own bounded reconciliation worker.

## Security model

`mode` defaults to `sandbox`; live IDs/secrets require explicit `mode: 'live'`. Credentials and returned mode must match. HTTPS is mandatory. Only sandbox localhost HTTP can be enabled explicitly with `allowInsecureLocalhost: true`. URL credentials, fragments and API base-path ambiguity are rejected. Redirect following is disabled for credential-bearing API calls.

Server secrets are stored in private class fields. SDK errors do not retain raw request bodies or lower-level transport errors. Responses are bounded to 256 KiB and parsed/validated before use. Do not log your own options, authorization headers, tokens, PKCE verifiers, authorization codes or SmartARC proofs. Keep credentials in a server secret manager and rotate them after exposure.

The transport defaults to a 10-second timeout per attempt and two retries for safe reads/idempotent requests. `maxRetries` is bounded 0–5; `timeoutMs` is bounded 1–120000. Retry delays are bounded to two seconds. A longer server Retry-After is returned as retryAfterMs without an early automatic retry. A caller AbortSignal cancels both requests and retry waits. These are request bounds, not a promise about settlement timing.

## Errors

`SmartbookError` exposes `code`, `status`, `retryable` and optional `requestId`. Configuration/argument errors occur before any network request. `STATE_MISMATCH`, `MODE_MISMATCH`, `INVALID_RESPONSE`, `NETWORK_ERROR`, `TIMEOUT` and `ABORTED` are SDK codes. API failures retain the backend's code and HTTP status. Do not retry 400/401/403/409 by changing the idempotency key.

## Local verification and packaging

```sh
npm ci
npm test
npm run build
npm pack --dry-run
npm pack
```

The package allowlists `dist`, README, LICENSE, SECURITY, CHANGELOG and docs. It has no runtime dependencies. Version 0.1.1 adds a minified distribution to the initial SDK release. There has been no independent security audit. See SECURITY.md and docs/PRODUCTION.md for the release boundary.

## Pricing

SmarteePay charges 3% of each transaction, deducted from the recipient. Payment fields include `fee_bps:300`, `fee_minor` and `recipient_minor`. Fee rounding is half up to a currency minor unit. The customer pays the original amount. Sandbox uses the same calculation. Received wallet-history credits reflect the net recipient amount.

```mermaid
sequenceDiagram
  participant A0 as Your app
  participant A1 as Your backend
  participant A2 as SmarteePay
  participant A3 as Customer
  A0->>A1: Checkout authorized order
  A1->>A2: Create with stable order key
  A2->>A0: Display checkout SmartARC
  A3->>A2: Review and approve in Smartbook
  A1->>A2: Read authenticated status
  A2->>A1: Succeeded with fee and net amounts
  A1->>A0: Fulfill the order once
```

## Minified distribution

Published JavaScript is bundled and minified. Source maps and raw `src/` files are excluded from the npm package; TypeScript declarations and public API names are preserved. Source remains readable in this repository for review. Minification reduces package size and casual readability; it does not encrypt the SDK or protect app secrets. Keep secrets on your backend.

## Publish a new minified version

Maintainers can publish from a clean Git checkout with Node.js 22+, npm, a configured Git author and npm publish permission for `@smartbook`. Commit SDK source and documentation changes first. Sign in interactively so npm can require a passkey/security key:

```sh
npm login --auth-type=web --registry=https://registry.npmjs.org/
./publish.sh --dry-run  # build/test/package current version; no version/Git/registry writes
./publish.sh            # publish the next patch version
# Or select one increment or an explicit stable version:
./publish.sh minor
./publish.sh major
./publish.sh 1.0.0
```

Each real invocation publishes one version; the commands above are alternatives. The script installs locked build dependencies, increments package.json and package-lock.json, checks the version against npm, then builds/minifies and runs the source/dist tests and package-content checks. It publishes only the verified tarball. Source maps, raw source and the publisher script are excluded from the package. Build tooling is not a runtime dependency.

After validation it creates a local release commit and annotated `vX.Y.Z` tag, then calls npm publish with public access and the latest tag. npm may open a browser or request security-key approval. The script does not disable 2FA, embed tokens, change repository visibility, or push GitHub commits/tags. After reviewing a successful release, push its commit and tag yourself using the commands printed by the script.

Validation failures before the release commit restore both version files. If npm publish fails after the commit, the prepared version and tag are kept. Check the npm package/version first; if the request was accepted and is processing, wait instead of publishing again. If the version was not accepted, correct authentication and retry that same prepared version:

```sh
./publish.sh --current
```

Do not run the default patch command to retry an interrupted publish: it intentionally creates the next version. A published version cannot be overwritten. `--dry-run` allows local edits and always checks the current version; real publication requires a clean checkout. Run `npm run test:publish` to verify the workflow with mocked npm writes; it never publishes real packages.
