import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The AI companion inference runtime remains opt-in.
const ON_DEMAND=/(^|\/)(ort-wasm|brain-worker)[^/]*$/;
const walk=(dir,prefix='')=>readdirSync(dir).flatMap(name=>statSync(join(dir,name)).isDirectory()?walk(join(dir,name),prefix+name+'/'):[prefix+name]);
const precache=names=>[...new Set(names)].filter(name=>!name.endsWith('.map')&&name!=='sw.js'&&!ON_DEMAND.test(name)).sort();
const sha=content=>createHash('sha256').update(content).digest('hex');

function workerSource(source,names,read){
 const entries=names.map(name=>[name,sha(read(name))]);
 const integrity=entries.filter(([name])=>/\.(?:html|js|css|png|jpg|jpeg|svg|webp)$/i.test(name));
 const worker=readFileSync(source,'utf8');
 const version=sha(JSON.stringify([entries,sha(worker)])).slice(0,16);
 return 'const BUILD = '+JSON.stringify(version)+';\nconst PRECACHE = '+JSON.stringify(names)+';\nconst INTEGRITY = '+JSON.stringify(integrity)+';\n'+worker;
}

export function samplePwaWorker(source, publicDir) {
 return {
  name:'metaroom-sample-pwa',
  apply:'build',
  enforce:'post',
  generateBundle(_options,bundle){
   const names=precache([...Object.keys(bundle),...walk(publicDir)]);
   const read=name=>{
    const item=bundle[name];
    return item?.type==='chunk'?item.code:item?.source??readFileSync(join(publicDir,name));
   };
   this.emitFile({type:'asset',fileName:'sw.js',source:workerSource(source,names,read)});
  },
  // Rollup/Vite may append newlines or otherwise finalize chunks after
  // generateBundle. The manifest must describe the bytes actually deployed.
  writeBundle:{
   order:'post',sequential:true,
   handler({dir}){
    if(!dir)throw Error('Sample PWA requires an output directory');
    const names=precache(walk(dir));
    writeFileSync(join(dir,'sw.js'),workerSource(source,names,name=>readFileSync(join(dir,name))));
   }
  }
 };
}
