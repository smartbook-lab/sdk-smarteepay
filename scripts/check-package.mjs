import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root = fileURLToPath(new URL('../', import.meta.url));
assert.ok(process.env.npm_execpath, 'Run packaging checks through npm pack');
const manifest = JSON.parse(execFileSync(process.execPath,[process.env.npm_execpath,'pack','--dry-run','--ignore-scripts','--json','--workspaces=false'], {cwd:root,encoding:'utf8'}));
const pack = Array.isArray(manifest) ? manifest[0] : Object.values(manifest)[0];
assert.ok(Array.isArray(pack?.files), 'Invalid npm package manifest');
const files = pack.files.map(file => file.path);
for (const required of ['README.md','LICENSE','package.json','docs/PRODUCTION.md','dist/index.js','dist/index.d.ts']) {
  assert.ok(files.includes(required), 'Missing package file: '+required);
}
assert.ok(!files.some(path => /README_INTERNAL\.md$/i.test(path)), 'Internal maintainer documentation must not ship');
for (const path of files) {
  assert.ok(['README.md','LICENSE','package.json','docs/PRODUCTION.md'].includes(path) || /^dist\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:js|d\.ts)$/.test(path), 'Unexpected package file: '+path);
  const text = await readFile(new URL('../'+path,import.meta.url),'utf8');
  assert.ok(!/(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,}|npm_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/.test(text), 'Possible credential in package file: '+path);
  assert.ok(!/\/Users\/|sbnet\.link/.test(text), 'Private path or internal host in package file: '+path);
  if (path.endsWith('.js')) {
    assert.ok(!text.includes('sourceMappingURL'), 'Source maps must not ship');
    assert.ok(text.trim().split('\n').length > 2, 'JavaScript must be readable and non-minified: '+path);
  }
}
const config = JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
assert.deepEqual(config.files, ['dist','README.md','LICENSE','docs/PRODUCTION.md'], 'Keep the publication allowlist explicit');
assert.equal(Object.keys(config.dependencies || {}).length, 0, 'Build tools must not become runtime dependencies');
for (const hook of ['preinstall','install','postinstall']) assert.ok(!config.scripts?.[hook], 'Consumer install hooks must not ship');
assert.equal(config.publishConfig.registry, 'https://registry.npmjs.org/');
assert.equal(config.publishConfig.access, 'public');
if (config.exports['./server']) {
  assert.ok(files.includes('dist/server.d.ts') && files.includes('dist/server.js'));
  await build({entryPoints:[fileURLToPath(new URL('../dist/index.js',import.meta.url))],bundle:true,platform:'browser',format:'esm',write:false,logLevel:'silent'});
}
console.log('Package verified: readable JavaScript and declarations; README.md and production integration guide; no internal docs, maps, build tools, detected credentials or private hosts.');
