import {cp, mkdir, readdir, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root = fileURLToPath(new URL('../', import.meta.url));
await rm(new URL('../dist/', import.meta.url), {recursive:true, force:true});
await mkdir(new URL('../dist/', import.meta.url), {recursive:true});
await build({
  absWorkingDir:root,
  entryPoints:['src/index.js'],
  outdir:'dist',
  entryNames:'[name]',
  chunkNames:'chunks/[name]-[hash]',
  bundle:true,
  splitting:true,
  format:'esm',
  platform:'neutral',
  external:['node:*'],
  target:'es2022',
  minify:false,
  keepNames:true,
  sourcemap:false,
  legalComments:'none',
  treeShaking:true,
  logLevel:'warning',
});
for (const name of await readdir(new URL('../src/', import.meta.url))) {
  if (name.endsWith('.d.ts')) await cp(new URL('../src/'+name, import.meta.url),new URL('../dist/'+name, import.meta.url));
}
