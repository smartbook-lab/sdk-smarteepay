# Security

Keep app secrets, authorization codes, PKCE verifiers, bearer tokens and session cookies out of public issues and logs. Never include them in client bundles or mobile applications. Rotate exposed credentials immediately and invalidate affected application sessions.

Until a private disclosure channel is configured by the repository owner, use GitHub private vulnerability reporting when enabled. Do not open a public issue containing an exploit or credentials. The owner must enable private vulnerability reporting and document a monitored contact before public release.

This SDK has automated tests; it has not undergone an independent security audit. Framework examples are integration references, not a substitute for your application's authentication, order authorization or operational controls.

## Readable open-source distribution

The npm package ships readable, non-minified JavaScript, declarations, README.md and the MIT license. Internal maintainer files, public guide copies, source maps, tests, release scripts and credentials are excluded. Source visibility does not authorize wallet actions or bypass backend authentication, consent, sandbox/live isolation or payment approval. Keep every app secret on a trusted backend.
