import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile, readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root = fileURLToPath(new URL('../', import.meta.url));
assert.ok(process.env.npm_execpath, 'Run packaging checks through npm pack');
const manifest = JSON.parse(execFileSync(process.execPath,[process.env.npm_execpath,'pack','--dry-run','--ignore-scripts','--json','--workspaces=false'], {cwd:root,encoding:'utf8'}));
const pack = Array.isArray(manifest) ? manifest[0] : Object.values(manifest)[0];
assert.ok(Array.isArray(pack?.files), "Invalid npm package manifest");
const files = pack.files.map(file => file.path);
assert.ok(files.includes('dist/index.d.ts'));
assert.ok(files.includes('README.md'), 'The SDK user README must ship');
assert.ok(!files.some(path => /(^|\/)README_INTERNAL\.md$/i.test(path)), 'Internal maintainer documentation must not ship');
assert.ok(!files.some(path => /(^|\/)(src|test|scripts|node_modules)\//.test(path) || path.endsWith('.map') || path.endsWith('.tgz') || path === 'publish.sh'), 'Raw sources, maps and development files must not ship');
const config = JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
assert.equal(Object.keys(config.dependencies || {}).length, 0, 'Build tools must not become runtime dependencies');
for (const path of files.filter(path => path.endsWith('.js'))) {
  assert.ok(path.startsWith('dist/'));
  const text = await readFile(new URL('../'+path,import.meta.url),'utf8');
  assert.ok(!text.includes('sourceMappingURL'));
  assert.ok(text.trim().split('\n').length <= 2, 'JavaScript must be minified: '+path);
}
if (config.exports['./server']) {
  assert.ok(files.includes('dist/server.d.ts'));
  // Fail if bundling introduces a Node-only import into the public browser entry.
  await build({entryPoints:[fileURLToPath(new URL('../dist/index.js',import.meta.url))],bundle:true,platform:'browser',format:'esm',write:false,logLevel:'silent'});
}
let sourceBytes=0, outputBytes=0;
for (const name of await readdir(new URL('../src/',import.meta.url))) if(name.endsWith('.js')) sourceBytes += (await readFile(new URL('../src/'+name,import.meta.url))).length;
for (const path of files.filter(path => path.endsWith('.js'))) outputBytes += (await readFile(new URL('../'+path,import.meta.url))).length;
assert.ok(outputBytes < sourceBytes, 'Minified runtime must be smaller than source');
console.log(`Package verified: ${sourceBytes} → ${outputBytes} JavaScript bytes; no raw source/maps; declarations preserved.`);
