#!/usr/bin/env bash
set -euo pipefail
umask 077
sdk_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
cd "$sdk_root"
registry='https://registry.npmjs.org/'
release='patch'
release_selected=0
current=0
initial=0
dry_run=0
usage() {
  cat <<'HELP'
Usage: ./publish.sh [patch|minor|major|X.Y.Z]
       ./publish.sh --initial
       ./publish.sh --current
       ./publish.sh --dry-run

Build, test, and publish readable, non-minified JavaScript with declarations.
Default: prepare and publish the next patch release from a clean checkout.
--initial publishes package.json's current version when no package is published.
--current retries an unpublished prepared version/tag without incrementing it.
--dry-run validates the current package without authentication or registry writes.
Authenticate with npm login --auth-type=web; npm's normal 2FA is required.
After an entire package is unpublished, npm requires a 24-hour cooldown.
GitHub commits and tags are not pushed by this script.
HELP
}
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }
for arg in "$@"; do
  case "$arg" in
    --help|-h) usage; exit 0 ;;
    --dry-run) dry_run=1 ;;
    --initial) initial=1 ;;
    --current) current=1 ;;
    patch|minor|major) [[ "$release_selected" == 0 ]] || fail 'Choose one version increment.'; release="$arg"; release_selected=1 ;;
    *)
      [[ "$arg" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || fail "Unsupported argument: $arg"
      [[ "$release_selected" == 0 ]] || fail 'Choose one version increment.'
      release="$arg"; release_selected=1 ;;
  esac
done
[[ "$((current + initial + dry_run))" -le 1 ]] || fail 'Choose only one of --current, --initial or --dry-run.'
[[ "$((current + initial + dry_run))" == 0 || "$release_selected" == 0 ]] || fail 'Do not combine release modes with a version increment.'
for executable in node npm git; do command -v "$executable" >/dev/null || fail "$executable is required."; done
node -e 'if (Number(process.versions.node.split(".")[0]) < 22) process.exit(1)' || fail 'Node.js 22+ is required.'
package_name="$(node -p 'JSON.parse(require("fs").readFileSync("package.json", "utf8")).name')"
case "$package_name" in @smartbook/auth|@smartbook/smarteepay) ;; *) fail 'Run this script from a Smartbook SDK checkout.' ;; esac
[[ -f package-lock.json ]] || fail 'A committed package-lock.json is required.'
if [[ "$dry_run" == 0 ]]; then
  git_root="$(git rev-parse --show-toplevel)"
  [[ "$(cd "$git_root" && pwd -P)" == "$sdk_root" ]] || fail 'The SDK must be its own Git checkout.'
  [[ -z "$(git status --porcelain)" ]] || fail 'Commit or remove working-tree changes before publishing. --dry-run allows local edits.'
  git var GIT_AUTHOR_IDENT >/dev/null || fail 'Configure your Git author name and email.'
  npm whoami --registry="$registry" >/dev/null || fail 'Sign in first: npm login --auth-type=web --registry=https://registry.npmjs.org/'
fi
release_tmp="$(mktemp -d "${TMPDIR:-/tmp}/smartbook-sdk-publish.XXXXXX")"
version_changed=0
release_committed=0
release_staged=0
publish_started=0
cleanup() {
  status=$?
  trap - EXIT
  if [[ "$version_changed" == 1 && "$release_committed" == 0 ]]; then
    cp "$release_tmp/package.json" package.json
    cp "$release_tmp/package-lock.json" package-lock.json
    if [[ "$release_staged" == 1 ]]; then git restore --staged -- package.json package-lock.json; fi
  fi
  if [[ "$status" != 0 && "$publish_started" == 1 ]]; then
    printf '\nPublish was not confirmed. Check npm before retrying. If the version is absent, use ./publish.sh --current. Do not retry an accepted, processing version. After unpublishing all versions, wait for npm\x27s 24-hour cooldown.\n' >&2
  fi
  rm -rf -- "$release_tmp"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cp package.json "$release_tmp/package.json"
cp package-lock.json "$release_tmp/package-lock.json"
previous_version="$(node -p 'JSON.parse(require("fs").readFileSync("package.json", "utf8")).version')"
npm ci --include=dev --include=optional --ignore-scripts --workspaces=false --registry="$registry"
if [[ "$dry_run" == 0 && "$current" == 0 && "$initial" == 0 ]]; then
  version_changed=1
  npm version "$release" --no-git-tag-version --ignore-scripts --workspaces=false
fi
version="$(node -p 'JSON.parse(require("fs").readFileSync("package.json", "utf8")).version')"
if [[ "$dry_run" == 0 ]]; then
  registry_status=0
  npm view "$package_name" version versions --json --registry="$registry" > "$release_tmp/registry.json" || registry_status=$?
  node --input-type=commonjs - "$version" "$previous_version" "$current" "$initial" "$registry_status" "$release_tmp/registry.json" <<'NODE'
const fs = require('node:fs');
const [version, previous, retry, initial, status, file] = process.argv.slice(2);
const response = JSON.parse(fs.readFileSync(file, 'utf8'));
const metadata = Array.isArray(response) && response.length === 1 ? response[0] : response;
const stable = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
function compare(a,b) {
  if (!stable.test(a) || !stable.test(b)) throw Error('Only stable X.Y.Z releases are supported.');
  const left=a.split('.').map(Number), right=b.split('.').map(Number);
  if (![...left,...right].every(Number.isSafeInteger)) throw Error('Invalid version number.');
  for(let i=0;i<3;i++) if(left[i]!==right[i]) return left[i]>right[i]?1:-1;
  return 0;
}
compare(version, previous);
if (status !== '0') {
  if (metadata?.error?.code !== 'E404') throw Error('Unable to verify npm registry state; publication stopped.');
  if (initial !== '1' && retry !== '1') throw Error('No published package found. Use --initial for the first release.');
} else {
  if (!metadata || typeof metadata.version!=='string' || !Array.isArray(metadata.versions)) throw Error('Unable to verify npm registry versions.');
  if (initial === '1') throw Error('Initial publication requires no existing published package.');
  if (metadata.versions.includes(version)) throw Error(`${version} is already published; choose a new version.`);
  if (compare(version,metadata.version)<=0) throw Error('The release must be newer than npm latest.');
}
if (initial!=='1' && retry!=='1' && compare(version,previous)<=0) throw Error('The release must be newer than the current checkout version.');
NODE
  if [[ "$current" == 0 ]]; then
    [[ -z "$(git tag --list "v$version")" ]] || fail "Git tag v$version already exists."
  else
    git rev-parse -q --verify "refs/tags/v$version" >/dev/null || fail "Prepared release tag v$version is missing."
    [[ "$(git rev-parse "v$version^{commit}")" == "$(git rev-parse HEAD)" ]] || fail 'Prepared release tag does not match HEAD.'
  fi
fi
# prepack builds readable JS, runs source/dist tests, and checks package contents.
npm pack --ignore-scripts=false --workspaces=false --pack-destination "$release_tmp"
archive="$release_tmp/$(printf '%s' "${package_name#@}" | tr '/' '-')-$version.tgz"
[[ -f "$archive" ]] || fail 'The verified npm tarball was not produced.'
if [[ "$dry_run" == 1 ]]; then
  printf '\nDry run passed for %s@%s. No version, Git or registry changes were made.\n' "$package_name" "$version"
  exit 0
fi
if [[ "$current" == 0 ]]; then
  git add -- package.json package-lock.json
  release_staged=1
  git commit --allow-empty -m "Release $package_name $version"
  release_committed=1
  git tag -a "v$version" -m "$package_name $version"
fi
publish_started=1
npm publish "$archive" --ignore-scripts --access=public --tag=latest --registry="$registry"
printf '\nnpm accepted %s@%s. Registry processing may take several minutes.\n' "$package_name" "$version"
printf 'Verify: npm view %s@%s version\n' "$package_name" "$version"
printf 'Push the reviewed release commit and tag: git push origin HEAD && git push origin v%s\n' "$version"
