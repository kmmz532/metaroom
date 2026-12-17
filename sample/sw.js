const SCOPE=self.registration.scope;
const PREFIX='metaroom-sample:'+SCOPE+':';
const CACHE=PREFIX+BUILD;
const SHELL=new URL('index.html',SCOPE).href;
const CORE=new Set(PRECACHE.map(path=>new URL(path,SCOPE).href));
const CDN=new Set(['cdnjs.cloudflare.com','cdn.jsdelivr.net']);
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 await cache.addAll([...CORE].map(url=>new Request(url,{cache:'reload'})));
 // A failed optional external stylesheet must not prevent offline startup.
 await cache.add(new Request('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css',{mode:'cors',credentials:'omit'})).catch(()=>{});
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>(k.startsWith(PREFIX)&&k!==CACHE)||k==='metaroom-sample-v2').map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
async function read(request){
 const cache=await caches.open(CACHE);
 const url=new URL(request.url);
 if(request.mode==='navigate')return (await cache.match(SHELL))??fetch(request);
 if(CORE.has(url.href)){
  const saved=await cache.match(url.href);
  if(saved)return saved;
 }
 const saved=await cache.match(request,{ignoreVary:true});
 if(saved)return saved;
 const response=await fetch(request);
 if(response.ok&&response.status===200&&!request.headers.has('range'))await cache.put(request,response.clone()).catch(()=>{});
 return response;
}
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||request.headers.has('range'))return;
 if(url.href.startsWith(SCOPE)||(url.protocol==='https:'&&CDN.has(url.hostname)))event.respondWith(read(request));
});
self.addEventListener('message',event=>{
 if(event.data?.type!=='cache-urls'||!Array.isArray(event.data.urls))return;
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await Promise.allSettled(event.data.urls.slice(0,256).map(async href=>{
   const url=new URL(href);
   if(!url.href.startsWith(SCOPE)&&!(url.protocol==='https:'&&CDN.has(url.hostname)))return;
   if(await cache.match(url.href))return;
   const response=await fetch(url.href,{mode:'cors',credentials:'omit'});
   if(response.status===200)await cache.put(url.href,response);
  }));
 })());
});
