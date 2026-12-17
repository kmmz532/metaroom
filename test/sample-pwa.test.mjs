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
