# Smartbook developer integration guide

Public integration contracts and SDK usage. The full portal guide requires a developer console session; Basic Docs and pricing are available on the public landing site.

## Quickstart

Register, create an application, and make your first API request.

```mermaid
flowchart LR
  A0["Developer account"]
  A1["Create project/app"]
  A2["Install npm SDKs"]
  A3["Test sandbox integration"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

Use a general Smartbook account. Enter its email on the developer portal, scan the SmartARC in the signed-in Smartbook app, review the registration request and approve it. The portal then requires a current six-digit authenticator code. On your first console login, enroll a separate Smartbook Developer Console entry in Smartbook Authenticator after mobile approval and confirm its code. Use SHA1, 6 digits and a 30-second period. SmartARC scans expire after two minutes; an approved sign-in has a separate fixed ten-minute window to enroll and verify the authenticator. If that window expires, start a new SmartARC sign-in. This enrollment is independent of Smartbook account 2FA, even if that account already has an authenticator.

Create a project/app in sandbox mode for development. Save its one-time app secret on your backend. Sandbox mock wallets are app-isolated and do not move real money. A live app requires the receiving-wallet owner to approve it in Smartbook. The developer and wallet owner may be different people.

The npm SDKs are @smartbook/auth and @smartbook/smarteepay. Install released versions directly from npm. For local source testing, npm pack generates a tarball with the same imports and exports. The browser and mobile app must never receive the app secret.

```sh
npm install @smartbook/auth @smartbook/smarteepay
# Optional local source testing, in each SDK repository:
npm ci
npm pack
# Install the resulting .tgz in your application with npm install /path/to/package.tgz
```

## Environments and app credentials

Portal deployments and developer integration modes are independent.

```mermaid
flowchart LR
  A0["Sandbox credentials → your test app"]
  A1["Live credentials → your live app"]
```

The hosted portal always uses real Smartbook authentication and backend services. There is no portal mock-login server and no mock 2FA code. Deployment environments are dev, stage and prod. Each deployment offers app integration modes sandbox and live. A developer may use a sandbox app through the production portal while developing their own application.

Sandbox IDs begin sb_sandbox_; live IDs begin sb_live_. Each app has an immutable integration mode and independent credentials. The SDK defaults to sandbox and rejects live credentials unless live mode is explicitly selected. Sandbox identifiers cannot be used to read or move live wallet funds.

The server derives mode and the receiving wallet from the authenticated app record. Sending a mode or receiver field in a payment payload cannot redirect money. For local sandbox development only, the SDK accepts HTTP loopback URLs when allowInsecureLocalhost is explicitly true. Live-mode SDK requests always require HTTPS.

Secret rotation immediately invalidates the previous secret and increments the app credential version. Existing OAuth grants and unapproved payment SmartARCs tied to the old credential version are rejected. Obtain fresh grants and create a new logical payment request if a pending checkout was invalidated.

| Access | Production URL |
| --- | --- |
| Public Solutions, Pricing and Basic Docs | https://developers.smartbook.social |
| Developer Console and rich Developer Docs | https://developers-console.smartbook.social |
| Server SDK API base | https://developers.smartbook.social |

## Pricing and transaction fees

Sign-in and payment pricing are documented in the Developer Console. Payment fees are subject to change.

```mermaid
flowchart LR
  A0["Payer pays 100%"]
  A1["Applied SmarteePay fee"]
  A2["Recipient receives net amount"]
  A0 --> A1
  A1 --> A2
```

Sign in with Smartbook is free. Avatar is always shared; the user decides whether to share requested name, email and verified status. A developer account is required to create projects/apps and access the full console documentation and API playground.

SmarteePay fees are subject to change under the applicable commercial terms. The current model deducts the applied fee from the recipient amount. Use each authenticated payment response's amount, fee_bps, fee_minor and recipient_minor to reconcile the gross payer amount, applied fee and net settlement. Do not hardcode a percentage or apply a new advertised rate to historical payments.

Calculate money in integer minor units. The response records the rate in basis points and the rounded applied fee in fee_minor; recipient_minor = amount - fee_minor. Reconcile using these returned values. Sandbox uses mock funds and does not imply a fixed rate for future live transactions.

## SmartARC and mandatory 2FA

Phone approval, browser binding, authenticator enrollment and fresh verification.

```mermaid
flowchart LR
  A0["Open developer console"]
  A1["Approve SmartARC"]
  A2["Verify authenticator"]
  A3["Create a project"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

Create a developer account through the console. A SmartARC challenge binds your Smartbook account, browser, console origin and request purpose, and expires after two minutes. Review it in your signed-in Smartbook app before approval. A scan alone does not sign the console in.

After mobile approval, enroll a Smartbook Developer Console authenticator on your first console login. Later sign-ins require that console-specific code. Smartbook account 2FA is separate and cannot be used in place of console enrollment. Used codes are rejected. Six failed attempts require a new phone-approved login request.

Console sessions expire after one hour and use host-only HttpOnly/Secure cookies on the hosted console. Replacing or disabling your developer-console authenticator invalidates old console sessions. Changes to Smartbook account 2FA do not change console enrollment. Do not copy cookies, codes or SmartARC proofs into logs or support requests.

Secret rotation and receiving-wallet changes require authenticator verification within the last five minutes. If fresh verification is needed, the console opens a six-digit authenticator popup and continues the requested action after verification. Developer-console authenticator recovery is separate from Smartbook account recovery and must not bypass mandatory console verification.

## Login with Smartbook

Authorization code flow with S256 PKCE and server-verified state.

```mermaid
sequenceDiagram
  participant A0 as Your app
  participant A1 as Your backend
  participant A2 as Smartbook
  participant A3 as User
  A0->>A1: Begin sign-in
  A1->>A2: Redirect with state + PKCE
  A2->>A3: Choose optional shared fields
  A3->>A2: Approve in Smartbook
  A2->>A1: Return one-use code
  A1->>A2: Exchange code and read userinfo
  A1->>A0: Create your session
```

Your backend generates a random state and PKCE verifier using @smartbook/auth. Store them in a short-lived server session and redirect to the returned portal URL. The end user enters their Smartbook email and approves an app-specific request in Smartbook. They are signing into your application; this flow does not register them as a developer.

The user reviews the app, mode and return URL in Smartbook. Avatar is always included. Name, email and verified status are optional sharing choices, limited to fields requested by the app. Unselected fields are omitted from userinfo; never assume they are present. The consent is bound to that authorization grant.

Code exchange uses JSON POST /v1/token. It is deliberately not automatically retried after an uncertain network result because the code may already be consumed. Restart sign-in if the exchange result is lost. Access tokens are opaque, expire in one hour, and are bound to app ID, mode and credential version.

GET /v1/userinfo returns sub, avatar, avatar_version and mode. It includes name, email and verified only when the corresponding requested field was selected by the user. The avatar URL can return the normal media-not-found response if the user has no picture; display your fallback avatar. This is an authorization-code API; OIDC discovery, ID tokens, JWKS, refresh tokens and revocation endpoints are not advertised.

```js
import { SmartbookAuth, createAuthorizationRequest } from '@smartbook/auth/server';

const request = await createAuthorizationRequest({
  portalUrl: 'https://developers.smartbook.social',
  appId: process.env.SMARTBOOK_AUTH_APP_ID,
  redirectUri: 'https://your-app.example/callback',
  mode: 'sandbox'
});
// Save request.state and request.verifier in your server session.
// On callback, consume that session entry once:
const auth = new SmartbookAuth({
  baseUrl: 'https://developers.smartbook.social',
  appId: process.env.SMARTBOOK_AUTH_APP_ID,
  secret: process.env.SMARTBOOK_AUTH_APP_SECRET, mode: 'sandbox'
});
const tokens = await auth.exchangeCode({
  code: callback.code, state: callback.state, expectedState: saved.state,
  verifier: saved.verifier, redirectUri: 'https://your-app.example/callback'
});
const user = await auth.userinfo(tokens.access_token);
```

## Receiving wallets and permissions

The developer and wallet owner can be different people.

```mermaid
flowchart LR
  A0["Developer requests wallet access"]
  A1["Owner reviews app and permissions"]
  A2["Owner approves in Smartbook"]
  A3["Developer confirms wallet"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

For a live app, enter the receiving-wallet owner’s Smartbook email in Application settings and request wallet approval. Reverify your authenticator first if required. The selected target user scans the app-specific SmartARC in their signed-in Smartbook app and reviews the app, live mode and requested reporting permissions.

After the target user approves, confirm the wallet in the console. Smartbook verifies that the approving account owns an eligible receiving wallet. A browser-supplied wallet ID cannot redirect funds. Receipt permission does not authorize debits from that wallet.

Creating a newer wallet approval invalidates older pending approvals for that app. Finalizing an approval consumes it atomically and checks the wallet version. Existing payment requests keep their immutable receiving wallet; replacing an app wallet does not redirect previously created payment requests.

Payment receipt authorization does not grant wallet debits. Balance and transaction-history access require explicit read scopes approved by the wallet owner. Full history includes activity outside your app and therefore requires wallet:transactions:all in addition to wallet:transactions. Request the minimum permissions your integration needs.

| Scope | Purpose |
| --- | --- |
| openid | Smartbook identity authorization |
| profile | Read display name through userinfo |
| email | Optional email claim; user selects whether to share |
| verified | Optional verified-status claim; user selects whether to share |
| payments:create | Create payment requests |
| payments:read | Read this app’s payment status |
| wallet:balance | Read approved receiving-wallet balances |
| wallet:transactions | Read SmarteePay-tagged activity for the approved wallet |
| wallet:transactions:all | Read all activity for the approved wallet; requires wallet:transactions |

## Pay with SmarteePay

Integer money, explicit customer approval and retry-safe settlement.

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

Create payments only on your backend, after authenticating the customer and loading an order the customer is allowed to pay. Derive amount and currency from your order database. The API accepts integer minor units: LKR 1000 is LKR 10.00; sandbox JPY 1000 is JPY 1000. Live wallets currently settle LKR only. No currency conversion is performed.

Persist one idempotency key for each logical order before calling createPayment. A retry with the same key and same amount, currency and receiving wallet returns the same payment. Reusing the key with a different payment returns 409. The key is scoped to the app and integration mode.

Payment fees are subject to change. The API returns the applied fee_bps, fee_minor and recipient_minor for each payment. Under the current recipient-deduction model, fees are rounded half up to a currency minor unit and recipient_minor = amount - fee_minor. Store these authenticated values with the order instead of assuming a fixed rate. Sandbox results use mock funds.

A live request returns a SmartARC and expires after five minutes. The customer scans it in Smartbook, reviews the app, live mode, receiving account and amount, then approves. The payment is bound to that payer before settlement. App credentials alone cannot debit a customer wallet.

SmarteePay provides retry-safe settlement. If a result is uncertain, query the original payment ID and retain the original order key. Treat pending and processing as unresolved. Fulfill only after your backend obtains succeeded and records fulfillment once in your own order system.

Live refunds, checkout webhooks and automatic merchant fulfillment callbacks are not implemented by these new developer endpoints. Poll authenticated status until terminal or your own bounded deadline. A user closing a browser or returning through a deep link is not evidence of payment.

```js
import { SmarteePay } from '@smartbook/smarteepay';
const pay = new SmarteePay({
  baseUrl: 'https://developers.smartbook.social',
  appId: process.env.SMARTEEPAY_APP_ID,
  secret: process.env.SMARTEEPAY_APP_SECRET,
  mode: 'sandbox'
});
const payment = await pay.createPayment(
  { amount: order.amountMinor, currency: order.currency },
  { idempotencyKey: order.smarteePayIdempotencyKey }
);
const status = await pay.getPayment(payment.payment_id);
// Fulfill only when status.status === 'succeeded'.
```

## Developer sandbox testing

Real developer identity; mock wallets and mock payment settlement.

```mermaid
flowchart LR
  A0["Create sandbox payment"]
  A1["Simulate outcome"]
  A2["Read status and mock reports"]
  A3["Validate your application behavior"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

Sandbox is a capability of the developer’s registered application. It is available independently of whether the hosted portal deployment is dev, stage or production. Real Smartbook registration and real portal 2FA are always required.

Each sandbox app has an isolated mock receiving wallet and test payer funds. Sandbox payment outcomes and reports cannot affect or reveal live wallet data. Sandbox tokens remain separate from live tokens, even when both are managed through the production console.

Create a sandbox payment from your integration or the playground, then simulate succeeded, failed or cancelled in Transactions or the playground. Success moves integer test funds between the app’s mock wallets; failure and cancellation do not. A terminal payment cannot be changed to another result. Mock wallets start with test payer funding and do not represent redeemable value.

Test successful checkout, failed/cancelled outcomes, timeouts, duplicate requests, conflicting idempotency keys, expired payment requests, insufficient permissions, incorrect credentials, wallet-report pagination and attempts to use sandbox IDs with a live client. Keep test and live application configurations in separate secret-manager entries.

## Wallet balances and transactions

Permissioned reporting with stable cursor pagination.

```mermaid
flowchart LR
  A0["Owner approves read scopes"]
  A1["Your backend requests report"]
  A2["Choose SmarteePay or all history"]
  A3["Follow next_cursor"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

GET /v1/wallet/balance returns the approved receiving wallet’s currency, status, freeze state and available, pending and pending-withdrawal balances in integer minor units. It does not expose Smartcoin or Supercoin balances. The wallet owner must have granted wallet:balance.

GET /v1/wallet/transactions defaults to source=smarteepay and requires wallet:transactions. This filter includes SmarteePay-tagged activity for that approved wallet, including other apps using that wallet. source=all returns all wallet activity and additionally requires wallet:transactions:all. The owner sees these permissions before approving. Untagged historical wallet transfers are included only in all history; they are not guessed to be SmarteePay transactions.

History is sorted by descending transaction ID and uses exclusive cursor pagination. Request limit 1–100, default 25. Pass next_cursor as cursor on the next call; null means the end. IDs are opaque ordering cursors, not page numbers. Store the filter alongside your cursor and deduplicate by transaction_id when persisting records.

Sandbox reporting is always limited to the app’s isolated mock receiving wallet. Its all filter cannot reveal another app or any live wallet. Mock history represents sandbox payment outcomes; failed or pending entries do not imply a balance movement. Reading balances/history does not authorize a transfer.

```js
const balance = await pay.getBalance({ currency: 'LKR' });
let cursor;
do {
  const page = await pay.getTransactions({ source: 'smarteepay', limit: 50, cursor });
  for (const transaction of page.transactions) await saveById(transaction);
  cursor = page.next_cursor || undefined;
} while (cursor);
// Full history requires a separate owner-approved permission:
const all = await pay.getTransactions({ source: 'all', limit: 25 });
```

## API playground

Check real responses without exposing a secret to the browser.

```mermaid
flowchart LR
  A0["Select app and mode"]
  A1["Choose API operation"]
  A2["Inspect request/response"]
  A3["Validate permissions and outcomes"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

Select a registered app in the API playground. Its mode is visible beside the app name. The playground uses your authenticated, origin-bound developer session and verifies ownership and scopes on the server. It never fetches or reveals the stored app secret.

Available operations are create payment, read payment status, read wallet balance, read filtered wallet history and simulate a sandbox payment. The view shows a request preview, JSON response, HTTP result and elapsed time. Keep an idempotency key when testing retries; choose New logical payment key only for a new order.

Live payment creation is disabled until you explicitly confirm the live request and have a fresh MFA check. Creating the request does not move money. Only the customer’s approval in Smartbook can trigger live settlement. Simulation is offered only for sandbox apps and is also rejected server-side for live apps.

Use wallet:balance, wallet:transactions and wallet:transactions:all scopes to test reporting. A 403 can mean either that the app lacks a scope or the wallet owner has not approved it. A 409 often means the idempotency key conflicts with a changed order or the wallet registration changed.

## Errors, retries and SDK guarantees

Bounded requests and explicit recovery decisions.

```mermaid
flowchart LR
  A0["Keep order key"]
  A1["Read structured error"]
  A2["Retry only when safe"]
  A3["Reconcile original payment"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

The SDK sends credentials only to the configured HTTPS origin, rejects redirects, bounds responses to 256 KiB, validates response mode and fields, and uses a ten-second per-attempt timeout by default. It retries safe reads and idempotent payment creation at most twice for network failures, timeouts and HTTP 408, 429, 500, 502, 503 and 504. Delay is bounded to two seconds per retry. A caller AbortSignal cancels the operation.

Authorization-code exchange is never automatically retried. Validation, authentication, permission and conflict errors are not retried automatically. The SDK exposes SmartbookError.code, status, retryable and requestId without retaining raw request bodies, credentials or underlying network error details. Do not log access tokens, authorization codes, PKCE verifiers, session cookies or full QR proofs yourself.

Handle authentication and session failures by signing in again; permission failures by reviewing scopes and wallet consent; conflicts by retrieving the original payment and comparing your stored order; uncertain payment results by querying the same payment ID. Do not turn every failure into a new idempotency key.

| HTTP | Meaning / response |
| --- | --- |
| 400 | Invalid amount, currency, redirect, PKCE or filter |
| 401 | Missing/invalid app credentials, expired grants or portal session |
| 402 | Insufficient payer funds or unavailable payer wallet |
| 403 | Missing permission, wrong account, origin, MFA freshness or simulation mode |
| 404 | App, wallet or payment is unavailable in this credential scope |
| 409 | Replayed grant, conflicting key, changed wallet or finalized payment |
| 410 | Expired verification or payment authorization |
| 429 | Rate or authenticator attempt limit reached |
| 503 | Backend unavailable or settlement outcome uncertain; reconcile status |

## Mobile integration and session handoff

System browser authentication and platform secure storage.

```mermaid
flowchart LR
  A0["Device creates verifier"]
  A1["System-browser Smartbook login"]
  A2["One-use handoff returns"]
  A3["Device redeems with verifier"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

The React Native, Flutter, iOS and Android examples use a backend that installs both npm SDKs. Native applications contain only the public backend URL. They do not bundle the Smartbook app secret and do not exchange Smartbook authorization codes directly.

The device creates a random PKCE verifier and sends its S256 challenge to the sample backend. A one-use HTTPS login bootstrap opens the system browser; the backend handles Smartbook state, PKCE and code exchange. The custom-scheme return carries only a short-lived handoff ID. The device must present its original verifier to obtain a one-hour backend session.

The examples protect session and pending-flow data with Expo SecureStore, Flutter Secure Storage, iOS Keychain or Android Keystore-backed encryption. They verify the callback scheme, host, path and handoff ID. Session tokens are sent in Authorization headers, never query strings. Use your owned Universal Links/App Links and corresponding association files when preparing a production app.

Test device cancellation, wrong callback/handoff, expired handoff, duplicate callbacks, app restart during login, expired backend session and payment status reconciliation. The device’s return from Smartbook is a navigation event; your backend’s authenticated succeeded status is the fulfillment authority.

## Deploying your integration

Secure your own backend, validate the integration and release deliberately.

```mermaid
flowchart LR
  A0["Configure your backend"]
  A1["Register exact callback"]
  A2["Run sandbox and security checks"]
  A3["Validate live and release"]
  A0 --> A1
  A1 --> A2
  A2 --> A3
```

Deploy your application backend with a supported Node.js runtime and both installed npm packages. Set the exact hosted Smartbook API/portal URLs, app ID, server-only app secret and explicit integration mode. Use HTTPS and keep production secrets out of client bundles, mobile builds, container layers and logs.

Register your exact callback URL and verify that state and PKCE survive the browser round trip. Use one-use flow records and rotate the application session after login. Configure HttpOnly/Secure cookies and CSRF protections for web mutations. For native apps, use the system browser and device-bound handoff, then platform secure storage.

The standalone samples have a separate SDK-backed application backend. Their production mode requires a stable session secret and Redis for shared state; use unique namespaces and appropriate authentication/TLS/retention. Replace the fixed-price, one-order-per-session demo with your own authorized durable order model before commerce release.

Run the package and sample tests, build the target platform, complete real-device sign-in, test expired/replayed callbacks, verify sandbox outcomes and permission denial, and reconcile a controlled live checkout before release. Monitor structured SDK codes and request IDs, and record fulfillment uniquely by order/payment.

Do not depend on undocumented Smartbook behavior. The public contract describes authentication, consent, payment requests/status, fees and permissioned wallet reports. It does not expose Smartbook’s internal topology or deployment design. SDK preparation and automated tests do not imply an independent security certification.

## Separate app products

Choose a fixed app product: Sign in with Smartbook (app_type: auth) or SmarteePay (app_type: smarteepay). Create separate apps and credentials if your product uses both. Auth apps request only openid/profile/email/verified and require exact redirect URLs; no wallet or payment permission is needed. SmarteePay apps request payment and optional wallet-reporting scopes, need no sign-in callback, and require owner approval for a live receiving wallet. App product cannot be changed. Existing combined apps retain their credentials; create separate apps to replace their combined configuration.

## Customer payment scan

For live payments, display the qr_data_url returned by createPayment. The payer opens Smartbook → left drawer → SmarteePay → Scan SmartARC code, scans the checkout, reviews the merchant and amount, and explicitly approves. The app backend must confirm succeeded status before fulfillment. Sandbox simulations never debit a real wallet.
