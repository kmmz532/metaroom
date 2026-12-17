import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
// Precache the complete built sample, including the bundled VRM models, audio,
// styles and fonts. The core worker is unchanged for other metaroom consumers.
// The AI companion's inference runtime (about 27 MB) is opt-in and fetched only when used.
const ON_DEMAND=/(^|\/)(ort-wasm|brain-worker)[^/]*$/;
export function samplePwaWorker(source, publicDir) {
  return {
    name: 'metaroom-sample-pwa',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const walk=(dir,prefix='')=>readdirSync(dir).flatMap(name=>statSync(join(dir,name)).isDirectory()?walk(join(dir,name),prefix+name+'/'):[prefix+name]);
      const publicFiles=walk(publicDir);
      const names=[...new Set([...Object.keys(bundle),...publicFiles])].filter(name=>!name.endsWith('.map')&&name!=='sw.js'&&!ON_DEMAND.test(name)).sort();
      // Hash a canonical manifest of individual content hashes. Path/content
      // boundaries cannot merge, and asset order does not affect the revision.
      const entries=names.map(name=>{
        const item=bundle[name];
        const content=item?.type==='chunk'?item.code:item?.source??readFileSync(join(publicDir,name));
        return [name,createHash('sha256').update(content).digest('hex')];
      });
      // Verify the app shell, executable code, styles and small visual assets
      // against the exact build, not merely successful HTTP status codes.
      const integrity=entries.filter(([name])=>/\.(?:html|js|css|png|jpg|jpeg|svg|webp)$/i.test(name));
      const worker=readFileSync(source,'utf8');
      const version=createHash('sha256').update(JSON.stringify([entries,createHash('sha256').update(worker).digest('hex')]));
      this.emitFile({type:'asset',fileName:'sw.js',source:'const BUILD = '+JSON.stringify(version.digest('hex').slice(0,16))+';\nconst PRECACHE = '+JSON.stringify(names)+';\nconst INTEGRITY = '+JSON.stringify(integrity)+';\n'+worker});
    }
  };
}
