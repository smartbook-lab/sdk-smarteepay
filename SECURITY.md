# Security

Keep app secrets, authorization codes, PKCE verifiers, bearer tokens and session cookies out of public issues and logs. Never include them in client bundles or mobile applications. Rotate exposed credentials immediately and invalidate affected application sessions.

Until a private disclosure channel is configured by the repository owner, use GitHub private vulnerability reporting when enabled. Do not open a public issue containing an exploit or credentials. The owner must enable private vulnerability reporting and document a monitored contact before public release.

This SDK has automated tests; it has not undergone an independent security audit. Framework examples are integration references, not a substitute for your application's authentication, order authorization or operational controls.

## Minified distribution

Published JavaScript is bundled and minified. Source maps and raw `src/` files are excluded from the npm package; TypeScript declarations and public API names are preserved. Source remains readable in this repository for review. Minification reduces package size and casual readability; it does not encrypt the SDK or protect app secrets. Keep secrets on your backend.
