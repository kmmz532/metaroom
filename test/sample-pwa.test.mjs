import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {samplePwaWorker} from '../sample/pwa-build.js';
test('sample manifest uses relative scope and real install icons',()=>{
 const manifest=JSON.parse(readFileSync('sample/public/manifest.webmanifest','utf8'));
 assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./');assert.equal(manifest.display,'standalone');
 for(const size of [192,512]){
  const data=readFileSync('sample/public/icon-'+size+'.png');
  assert.equal(data.readUInt32BE(16),size);assert.equal(data.readUInt32BE(20),size);
 }
});
test('production worker includes versioned app shell and built assets',()=>{
 const plugin=samplePwaWorker('sample/sw.js','sample/public');
 const bundle={'index.html':{type:'asset',source:'<html>'},'assets/app.js':{type:'chunk',code:'hello'},'assets/model.vrm':{type:'asset',source:new Uint8Array([1,2,3])}};
 const emit=()=>{let result;plugin.generateBundle.call({emitFile:v=>result=v},{},bundle);return result.source;};
 const a=emit();assert.match(a,/const BUILD = "[0-9a-f]{16}"/);assert.match(a,/assets\/model.vrm/);assert.match(a,/manifest.webmanifest/);
 bundle['assets/app.js'].code='changed';assert.notEqual(a,emit());
});

import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('worker-only changes and nested public files change the precache version',()=>{
 const dir=mkdtempSync(join(tmpdir(),'metaroom-pwa-'));
 try{
  mkdirSync(join(dir,'public'));mkdirSync(join(dir,'public','nested'));
  writeFileSync(join(dir,'public','nested','asset.txt'),'hello');
  const worker=join(dir,'worker.js');writeFileSync(worker,'// original');
  const plugin=samplePwaWorker(worker,join(dir,'public'));
  const emit=()=>{let result;plugin.generateBundle.call({emitFile:v=>result=v},{},{'index.html':{type:'asset',source:'hello'}});return result.source;};
  const a=emit();assert.ok(a.includes('nested/asset.txt'));writeFileSync(worker,'// changed');assert.notEqual(a.match(/BUILD = "[^"]+"/)[0],emit().match(/BUILD = "[^"]+"/)[0]);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('precache revision is deterministic and includes asset names and public content',()=>{
 const dir=mkdtempSync(join(tmpdir(),'metaroom-pwa-'));
 try{
  const publicDir=join(dir,'public');mkdirSync(publicDir);
  const worker=join(dir,'worker.js');writeFileSync(worker,'// worker');
  const file=join(publicDir,'asset.txt');writeFileSync(file,'original');
  const plugin=samplePwaWorker(worker,publicDir);
  const emit=bundle=>{let result;plugin.generateBundle.call({emitFile:v=>result=v},{},bundle);return result.source;};
  const html={type:'asset',source:'<html>'},app={type:'chunk',code:'app'};
  const original=emit({'index.html':html,'assets/app.js':app});
  assert.equal(original,emit({'assets/app.js':app,'index.html':html}));
  const revision=source=>source.match(/BUILD = "([^"]+)"/)[1];
  assert.notEqual(revision(original),revision(emit({'index.html':html,'assets/renamed.js':app})));
  writeFileSync(file,'changed');
  assert.notEqual(revision(original),revision(emit({'index.html':html,'assets/app.js':app})));
  const a=emit({'index.html':html,'assets/abc':{type:'asset',source:'d'}});
  const c=emit({'index.html':html,'assets/ab':{type:'asset',source:'cd'}});
  assert.notEqual(revision(a),revision(c));
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('opt-in AI files are not precached for everyone',()=>{
 const plugin=samplePwaWorker('sample/sw.js','sample/public');let result;
 const item={type:'asset',source:'x'};
 plugin.generateBundle.call({emitFile:v=>result=v},{},{'index.html':item,'assets/ort-wasm-simd-threaded.asyncify-abc.wasm':item,'assets/brain-worker-abc.js':item});
 assert.ok(result.source.includes('index.html'));assert.doesNotMatch(result.source,/ort-wasm|brain-worker-/);
});

import vm from 'node:vm';
import {createHash,webcrypto} from 'node:crypto';
test('sample worker rejects a successful HTTP response from the wrong build',async()=>{
 const scope='https://example.com/metaroom/';
 const entries=[['index.html','expected html'],['assets/door-12345678.png','expected image']];
 const integrity=entries.map(([name,body])=>[name,createHash('sha256').update(body).digest('hex')]);
 const listeners={},stores=new Map([['metaroom-sample:'+scope+':previous',new Map()]]);
 let corrupt=true;
 const caches={
  async open(name){
   if(!stores.has(name))stores.set(name,new Map());
   const store=stores.get(name);
   return {
    async addAll(requests){for(const request of requests){const name=new URL(request.url).pathname.slice('/metaroom/'.length);const body=entries.find(e=>e[0]===name)?.[1];store.set(request.url,new Response(corrupt&&name.endsWith('.png')?'wrong image':body));}},
    async match(url){return store.get(url)?.clone();},
    async add(){}
   };
  },
  async delete(name){return stores.delete(name);}
 };
 const self={registration:{scope},addEventListener:(name,fn)=>{listeners[name]=fn;}};
 const worker=readFileSync('sample/sw.js','utf8');
 vm.runInNewContext('const BUILD="next";const PRECACHE='+JSON.stringify(entries.map(e=>e[0]))+';const INTEGRITY='+JSON.stringify(integrity)+';'+worker,{self,caches,crypto:webcrypto,URL,Request,Response,Uint8Array});
 const install=()=>{let pending;listeners.install({waitUntil:p=>{pending=p;}});return pending;};
 await assert.rejects(install(),/integrity mismatch: assets\/door/);
 assert.equal(stores.has('metaroom-sample:'+scope+':previous'),true);
 assert.equal(stores.has('metaroom-sample:'+scope+':next'),false);
 corrupt=false;await install();
 assert.equal(stores.has('metaroom-sample:'+scope+':next'),true);
});

test('final worker manifest hashes exact written bytes rather than in-memory chunks',()=>{
 const dir=mkdtempSync(join(tmpdir(),'metaroom-pwa-final-'));
 try{
  const publicDir=join(dir,'public'),out=join(dir,'out');
  mkdirSync(publicDir);mkdirSync(join(out,'assets'),{recursive:true});
  const worker=join(dir,'worker.js');writeFileSync(worker,'// worker');
  const plugin=samplePwaWorker(worker,publicDir);
  let provisional;
  plugin.generateBundle.call({emitFile:v=>{provisional=v.source;}},{},{'index.html':{type:'asset',source:'<html>'},'assets/app.js':{type:'chunk',code:'app'}});
  writeFileSync(join(out,'index.html'),'<html>');
  writeFileSync(join(out,'assets/app.js'),'app\n');
  writeFileSync(join(out,'sw.js'),provisional);
  plugin.writeBundle.handler({dir:out});
  const actual=readFileSync(join(out,'sw.js'),'utf8');
  const manifest=JSON.parse(actual.match(/^const INTEGRITY = (.+);$/m)[1]);
  assert.notEqual(provisional,actual);
  assert.deepEqual(manifest,[['assets/app.js',createHash('sha256').update('app\n').digest('hex')],['index.html',createHash('sha256').update('<html>').digest('hex')]]);
  assert.ok(!actual.match(/^const PRECACHE = (.+);$/m)[1].includes('sw.js'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
