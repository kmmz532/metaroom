const SCOPE=self.registration.scope;
const PREFIX='metaroom-sample:'+SCOPE+':';
const CACHE=PREFIX+BUILD;
const SHELL=new URL('index.html',SCOPE).href;
const CORE=new Set(PRECACHE.map(path=>new URL(path,SCOPE).href));
const CDN=new Set(['cdnjs.cloudflare.com','cdn.jsdelivr.net']);
const wait=ms=>new Promise(resolve=>globalThis.setTimeout?setTimeout(resolve,ms):resolve());
const OLD_ASSET=/\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[^/]+$/;
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 try{
  // デプロイ直後は CDN が世代の混ざったファイルを返すことがあるので、少し待って再試行する
  for(let attempt=0;;attempt++){
   try{await cache.addAll([...CORE].map(url=>new Request(url,{cache:'reload'})));break;}
   catch(error){if(attempt>=2)throw error;await wait(2000);}
  }
  // A CDN may serve an older HTML file or an error page with status 200.
  // Reject a mixed generation before it replaces the last working worker.
  for(const [path,expected] of INTEGRITY){
   const response=await cache.match(new URL(path,SCOPE).href);
   if(!response)throw Error('Missing sample asset: '+path);
   const hash=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
   const actual=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
   if(actual!==expected){
    // 世代が混ざっていたら、そのファイルだけ取り直して確かめる
    let ok=false;
    for(let attempt=0;attempt<3&&!ok;attempt++){
     await wait(2000);
     if(!globalThis.fetch)break;
     const retry=await fetch(new Request(new URL(path,SCOPE).href,{cache:'reload'}));
     if(!retry.ok)continue;
     const body=await retry.clone().arrayBuffer();
     const retryHash=await crypto.subtle.digest('SHA-256',body);
     ok=Array.from(new Uint8Array(retryHash),b=>b.toString(16).padStart(2,'0')).join('')===expected;
     if(ok)await cache.put(new URL(path,SCOPE).href,retry);
    }
    if(!ok)throw Error('Sample asset integrity mismatch: '+path);
   }
  }
 }catch(error){await caches.delete(CACHE);throw error;}
 // Optional core UI font assets; game assets are bundled.
 await Promise.allSettled(['css/all.min.css','webfonts/fa-solid-900.woff2','webfonts/fa-regular-400.woff2','webfonts/fa-brands-400.woff2'].map(path=>
  cache.add(new Request('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/'+path,{mode:'cors',credentials:'omit'}))));
 // Leave an update waiting until the player explicitly accepts it or all old
 // tabs close. Never replace the controller halfway through a run.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 const old=keys.filter(k=>k.startsWith(PREFIX)&&k!==CACHE);
 // Retain one previous generation for lazy imports in another open tab.
 await Promise.all(old.slice(0,-1).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
async function read(request){
 const cache=await caches.open(CACHE);
 const url=new URL(request.url);
 if(request.mode==='navigate')return (await cache.match(SHELL))??fetch(request);
 const saved=await cache.match(request,{ignoreVary:true});
 if(saved)return saved;
 if(OLD_ASSET.test(url.pathname)&&url.href.startsWith(SCOPE)){
  const previous=(await caches.keys()).filter(k=>k.startsWith(PREFIX)&&k!==CACHE).reverse();
  for(const key of previous){const hit=await (await caches.open(key)).match(request);if(hit)return hit;}
 }
 const response=await fetch(request);
 if(response.status===200&&(CORE.has(url.href)||CDN.has(url.hostname)))await cache.put(request,response.clone()).catch(()=>{});
 return response;
}
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.mode==='navigate'&&url.href.startsWith(SCOPE)&&url.searchParams.has('pwa-recovery')){
  event.respondWith(fetch(request,{cache:'reload'}));return;
 }
 if(request.method!=='GET'||request.headers.has('range'))return;
 const navigation=url.origin===new URL(SCOPE).origin&&request.mode==='navigate'&&(url.pathname===new URL(SCOPE).pathname||url.pathname===new URL(SHELL).pathname);
 if(navigation||CORE.has(url.href)||(url.href.startsWith(SCOPE)&&OLD_ASSET.test(url.pathname))||(url.protocol==='https:'&&CDN.has(url.hostname)))event.respondWith(read(request));
});
self.addEventListener('message',event=>{
 if(event.data?.type==='activate-update')event.waitUntil(self.skipWaiting());
 if(event.data?.type==='get-build')event.ports?.[0]?.postMessage({build:BUILD});
});
