import {readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const tests = (await readdir(new URL('../test/', import.meta.url))).filter(name => name.endsWith('.test.mjs')).map(name => fileURLToPath(new URL('../test/'+name, import.meta.url)));
const result = spawnSync(process.execPath, ['--test', ...tests], {stdio:'inherit', env:{...process.env, SMARTBOOK_SDK_TEST_DIST:'1'}});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
