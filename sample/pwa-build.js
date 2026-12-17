import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
// Precache the complete built sample, including the bundled VRM models, audio,
// styles and fonts. The core worker is unchanged for other metaroom consumers.
export function samplePwaWorker(source, publicDir) {
  return {
    name: 'metaroom-sample-pwa',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const publicFiles=readdirSync(publicDir).filter(name=>statSync(join(publicDir,name)).isFile());
      const names=[...new Set([...Object.keys(bundle),...publicFiles])].filter(name=>!name.endsWith('.map')&&name!=='sw.js').sort();
      const version=createHash('sha256');
      for(const name of names){
        version.update(name);
        const item=bundle[name];
        version.update(item?.type==='chunk'?item.code:item?.source??readFileSync(join(publicDir,name)));
      }
      const worker=readFileSync(source,'utf8');
      this.emitFile({type:'asset',fileName:'sw.js',source:'const BUILD = '+JSON.stringify(version.digest('hex').slice(0,16))+';\nconst PRECACHE = '+JSON.stringify(names)+';\n'+worker});
    }
  };
}
