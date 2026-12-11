import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,copyFile,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
const source=fileURLToPath(new URL('../publish.sh',import.meta.url));
const packageName=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).name;
async function fixture(run) {
  const temp=await mkdtemp(join(tmpdir(),'smartbook-publish-test-'));
  const root=join(temp,'sdk with spaces'),bin=join(temp,'bin'),calls=join(temp,'calls.jsonl');
  await mkdir(root);await mkdir(bin);
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  try {
    await copyFile(source,join(root,'publish.sh'));
    await writeFile(join(root,'package.json'),JSON.stringify({name:packageName,version:'0.1.1'}));
    await writeFile(join(root,'package-lock.json'),JSON.stringify({name:packageName,version:'0.1.1',packages:{'':{version:'0.1.1'}}}));
    await writeFile(join(root,'README.md'),'Fixture\n');
    const mock=`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');
const args=process.argv.slice(2),pkg=JSON.parse(fs.readFileSync('package.json','utf8'));
fs.appendFileSync(process.env.MOCK_CALLS,JSON.stringify({args,version:pkg.version})+'\\n');
if(args[0]==='whoami'){if(process.env.MOCK_AUTH_FAIL)process.exit(3);console.log('maintainer');}
else if(args[0]==='ci'){}
else if(args[0]==='version'){
 const parts=pkg.version.split('.').map(Number),bump=args[1];
 pkg.version=bump==='patch'?[parts[0],parts[1],parts[2]+1].join('.'):bump==='minor'?[parts[0],parts[1]+1,0].join('.'):bump==='major'?[parts[0]+1,0,0].join('.'):bump;
 fs.writeFileSync('package.json',JSON.stringify(pkg));
 const lock=JSON.parse(fs.readFileSync('package-lock.json','utf8'));lock.version=pkg.version;lock.packages[''].version=pkg.version;fs.writeFileSync('package-lock.json',JSON.stringify(lock));
}
else if(args[0]==='view'){
 if(process.env.MOCK_REGISTRY_ERROR){console.log(JSON.stringify({error:{code:process.env.MOCK_REGISTRY_ERROR}}));process.exit(1);}
 const metadata={version:process.env.MOCK_LATEST||'0.1.1',versions:['0.1.0','0.1.1',...(process.env.MOCK_LATEST?[process.env.MOCK_LATEST]:[])]};
 const count=process.env.MOCK_REGISTRY_ARRAY;
 console.log(JSON.stringify(count===undefined?metadata:Array.from({length:Number(count)},()=>metadata)));
}
else if(args[0]==='pack'){
 if(process.env.MOCK_PACK_FAIL)process.exit(7);
 const dir=args[args.indexOf('--pack-destination')+1];
 fs.writeFileSync(path.join(dir,pkg.name.slice(1).replace('/','-')+'-'+pkg.version+'.tgz'),'verified fixture');
}
else if(args[0]==='publish'){
 if(!fs.existsSync(args[1]))process.exit(11);
 if(process.env.MOCK_PUBLISH_FAIL&&!args.includes('--dry-run'))process.exit(13);
}else process.exit(20);
`;
    await writeFile(join(bin,'npm'),mock);await chmod(join(bin,'npm'),0o755);
    git('init','-b','develop');git('config','user.name','Release test');git('config','user.email','release@example.test');git('config','commit.gpgsign','false');git('config','tag.gpgsign','false');git('config','core.hooksPath',join(temp,'no-hooks'));
    git('add','.');git('commit','-m','Fixture');
    const exec=(args=[],extra={})=>spawnSync('bash',[join(root,'publish.sh'),...args],{cwd:temp,encoding:'utf8',env:{...process.env,PATH:bin+':'+process.env.PATH,MOCK_CALLS:calls,...extra}});
    const history=async()=>{try{return (await readFile(calls,'utf8')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));}catch{return [];}};
    const version=async()=>JSON.parse(await readFile(join(root,'package.json'),'utf8')).version;
    await run({root,exec,git,history,version});
  } finally {await rm(temp,{recursive:true,force:true});}
}
test('dry run permits edits, validates packaging and never bumps or publishes',async()=>fixture(async f=>{
  await writeFile(join(f.root,'README.md'),'Local draft\n');const before=f.git('status','--porcelain');
  const result=f.exec(['--dry-run']);assert.equal(result.status,0,result.stderr);
  assert.equal(await f.version(),'0.1.1');assert.equal(f.git('status','--porcelain'),before);assert.equal(f.git('tag','--list'),'');
  const calls=await f.history();assert.ok(calls.some(c=>c.args[0]==='pack'&&c.args.includes('--ignore-scripts=false')));
  assert.ok(!calls.some(c=>c.args[0]==='publish'));
  assert.ok(!calls.some(c=>c.args[0]==='version'||c.args[0]==='whoami'));
}));
test('default release verifies the new patch then commits/tags and publishes its archive',async()=>fixture(async f=>{
  const result=f.exec();assert.equal(result.status,0,result.stderr);
  assert.equal(await f.version(),'0.1.2');assert.equal(f.git('tag','--list'),'v0.1.2');assert.equal(f.git('status','--porcelain'),'');
  assert.equal(f.git('rev-list','--count','HEAD'),'2');
  const calls=await f.history(),publish=calls.find(c=>c.args[0]==='publish');
  assert.ok(publish.args[1].endsWith('-0.1.2.tgz'));assert.ok(!publish.args.includes('--dry-run'));
  assert.ok(calls.findIndex(c=>c.args[0]==='pack')<calls.findIndex(c=>c.args[0]==='publish'));
}));
test('failed package validation restores both version files and never publishes',async()=>fixture(async f=>{
  const result=f.exec([],{MOCK_PACK_FAIL:'1'});assert.notEqual(result.status,0);
  assert.equal(await f.version(),'0.1.1');assert.equal(f.git('status','--porcelain'),'');assert.equal(f.git('tag','--list'),'');
  assert.ok(!(await f.history()).some(c=>c.args[0]==='publish'));
}));
test('registry version collision and downgrade are rejected before packaging',async()=>fixture(async f=>{
  const result=f.exec([],{MOCK_LATEST:'0.1.2'});assert.notEqual(result.status,0);
  assert.equal(await f.version(),'0.1.1');assert.equal(f.git('status','--porcelain'),'');
  assert.ok(!(await f.history()).some(c=>c.args[0]==='pack'||c.args[0]==='publish'));
}));
test('publish failure preserves prepared release and --current retries without another bump',async()=>fixture(async f=>{
  const first=f.exec([],{MOCK_PUBLISH_FAIL:'1'});assert.notEqual(first.status,0);assert.match(first.stderr,/--current/);
  assert.equal(await f.version(),'0.1.2');assert.equal(f.git('tag','--list'),'v0.1.2');
  const second=f.exec(['--current']);assert.equal(second.status,0,second.stderr);
  assert.equal(await f.version(),'0.1.2');assert.equal(f.git('rev-list','--count','HEAD'),'2');
  assert.equal((await f.history()).filter(c=>c.args[0]==='version').length,1);
}));
test('dirty release checkout and invalid arguments stop before npm access',async()=>fixture(async f=>{
  await writeFile(join(f.root,'README.md'),'Uncommitted change\n');
  assert.notEqual(f.exec().status,0);assert.equal((await f.history()).length,0);
  assert.notEqual(f.exec(['--dry-run','minor']).status,0);assert.equal((await f.history()).length,0);
}));

test('unauthenticated release stops before dependency installation or version changes',async()=>fixture(async f=>{
  const result=f.exec([],{MOCK_AUTH_FAIL:'1'});assert.notEqual(result.status,0);
  assert.equal(await f.version(),'0.1.1');assert.equal(f.git('status','--porcelain'),'');
  assert.ok(!(await f.history()).some(c=>c.args[0]==='ci'||c.args[0]==='version'||c.args[0]==='publish'));
}));


test('single-result npm registry arrays preserve successful releases and collision checks',async()=>{
  await fixture(async f=>{
    const result=f.exec([],{MOCK_REGISTRY_ARRAY:'1'});assert.equal(result.status,0,result.stderr);
    assert.equal(await f.version(),'0.1.2');
    assert.ok((await f.history()).some(c=>c.args[0]==='publish'));
  });
  await fixture(async f=>{
    const result=f.exec([],{MOCK_REGISTRY_ARRAY:'1',MOCK_LATEST:'0.1.2'});assert.notEqual(result.status,0);
    assert.equal(await f.version(),'0.1.1');
    assert.ok(!(await f.history()).some(c=>c.args[0]==='pack'||c.args[0]==='publish'));
  });
});
test('empty or ambiguous npm registry arrays stop before packaging and restore versions',async()=>{
  for(const count of ['0','2'])await fixture(async f=>{
    const result=f.exec([],{MOCK_REGISTRY_ARRAY:count});assert.notEqual(result.status,0);
    assert.equal(await f.version(),'0.1.1');assert.equal(f.git('status','--porcelain'),'');
    assert.ok(!(await f.history()).some(c=>c.args[0]==='pack'||c.args[0]==='publish'));
  });
});


test('initial release publishes the configured version without an increment',async()=>fixture(async f=>{
  const result=f.exec(['--initial'],{MOCK_REGISTRY_ERROR:'E404'});assert.equal(result.status,0,result.stderr);
  assert.equal(await f.version(),'0.1.1');assert.equal(f.git('tag','--list'),'v0.1.1');
  assert.ok(!(await f.history()).some(c=>c.args[0]==='version'));
  assert.ok((await f.history()).some(c=>c.args[0]==='publish'));
}));
test('initial mode rejects existing packages; missing packages require explicit initial mode',async()=>{
  await fixture(async f=>{
    const result=f.exec(['--initial']);assert.notEqual(result.status,0);
    assert.equal(f.git('status','--porcelain'),'');
    assert.ok(!(await f.history()).some(c=>c.args[0]==='publish'||c.args[0]==='pack'));
  });
  await fixture(async f=>{
    const result=f.exec([],{MOCK_REGISTRY_ERROR:'E404'});assert.notEqual(result.status,0);
    assert.equal(await f.version(),'0.1.1');assert.equal(f.git('status','--porcelain'),'');
    assert.ok(!(await f.history()).some(c=>c.args[0]==='publish'));
  });
});
test('registry authentication and server failures never permit an initial publication',async()=>{
  for(const code of ['E401','E403','E500'])await fixture(async f=>{
    const result=f.exec(['--initial'],{MOCK_REGISTRY_ERROR:code});assert.notEqual(result.status,0);
    assert.equal(f.git('status','--porcelain'),'');assert.equal(f.git('tag','--list'),'');
    assert.ok(!(await f.history()).some(c=>c.args[0]==='pack'||c.args[0]==='publish'));
  });
});
test('failed initial publication can retry the prepared release without a bump',async()=>fixture(async f=>{
  const first=f.exec(['--initial'],{MOCK_REGISTRY_ERROR:'E404',MOCK_PUBLISH_FAIL:'1'});assert.notEqual(first.status,0);
  assert.equal(f.git('tag','--list'),'v0.1.1');
  const second=f.exec(['--current'],{MOCK_REGISTRY_ERROR:'E404'});assert.equal(second.status,0,second.stderr);
  assert.equal(await f.version(),'0.1.1');assert.equal(f.git('rev-list','--count','HEAD'),'2');
}));
