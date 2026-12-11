# @smartbook/smarteepay — SDK developer guide

This document is for developers maintaining the SDK itself. Application developers should use [README.md](README.md). This file stays in the source repository and is excluded from the npm package. The repository is public: do not add credentials, private operational details, or customer information here.

## Development prerequisites

Use Node.js 22+ and npm. Work on the `develop` branch and install dependencies with `npm ci` so the pinned build toolchain and lockfile are respected. Never commit `.env`, npm tokens, app secrets, private keys, generated archives, or `node_modules`.

The SDK uses ESM, has no runtime dependencies, and uses esbuild only during development and packaging. Keep public behavior and TypeScript declarations synchronized.

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/` | Runtime source and public TypeScript declarations. |
| `test/` | Behavioral tests, also exercised against the built package. |
| `scripts/build.mjs` | Bundle and minify JavaScript, preserve declarations, omit source maps. |
| `scripts/test-dist.mjs` | Run behavioral tests against the generated distribution. |
| `scripts/check-package.mjs` | Enforce the npm file boundary and minified artifact checks. |
| `scripts/publish.test.mjs` | Test the release workflow with mocked npm writes. |
| `publish.sh` | Validate, version, package, and publish a release. |
| `docs/` | Public integration guide and API contract included in npm. |
| `README.md` | SDK user documentation displayed on npm. |
| `README_INTERNAL.md` | Repository-only SDK maintenance instructions. |
| `dist/` | Generated package output; excluded from Git. |

## Documentation and change policy

Keep installation, configuration, examples, API behavior, errors, and application security guidance in `README.md`. Keep build, release, and maintainer workflows here. Public documentation must describe implemented behavior and must not promise a fixed commercial fee rate. Use payment-response fields when documenting fees and settlement.

Update `docs/PRODUCTION.md` and `docs/openapi.json` when the public contract changes. Record user-visible behavior changes in `CHANGELOG.md`; update tests and declarations alongside runtime changes. Do not treat generated `dist/` files as the source of truth.

## Git identity

Use repository-local identity settings for SDK commits; do not overwrite global Git settings:

```sh
git config user.name smartbook-lab
git config user.email 109608464+smartbook-lab@users.noreply.github.com
git branch --show-current
git var GIT_AUTHOR_IDENT
```

Use `develop` for the current development workflow. Review and commit only intended files. Git identity identifies the author; GitHub authentication separately determines who may push.

## Build and verify from source

```sh
git clone --branch develop https://github.com/smartbook-lab/sdk-smarteepay.git
cd sdk-smarteepay
npm ci
npm test
npm run build
npm run test:dist
npm run test:publish
npm pack --dry-run
```

Use `npm pack` to create a local installable archive. Published JavaScript is bundled and minified; declarations are preserved and raw sources/maps are excluded. Minification reduces size and does not encrypt credentials. Source and package are licensed under [MIT](LICENSE).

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
