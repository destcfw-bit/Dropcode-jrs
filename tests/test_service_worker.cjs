'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

(async()=>{
  const handlers={},stored=new Map(),deleted=[],precache=[];
  let failNetwork=false;
  const cache={addAll:async urls=>precache.push(...urls),put:async(key,value)=>stored.set(key,value),match:async key=>stored.get(key)?.clone()};
  const self={location:{origin:'https://example.test'},clients:{claim:async()=>{}},addEventListener:(name,callback)=>handlers[name]=callback};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../admin/sw.js'),'utf8'),{
    self,URL,Response,caches:{open:async()=>cache,match:cache.match,keys:async()=>['dropcode-admin-shell-old','unrelated-cache'],delete:async key=>deleted.push(key)},
    fetch:async()=>{if(failNetwork)throw Error('offline');return new Response('<h1>Private admin shell</h1>',{status:200});}
  });
  let work;handlers.install({waitUntil:promise=>work=promise});await work;
  assert.deepEqual(precache,['/admin/','/admin/app.js','/admin/editor.js','/admin/style.css']);
  handlers.activate({waitUntil:promise=>work=promise});await work;
  assert.deepEqual(deleted,['dropcode-admin-shell-old']);
  const request=(url,method='GET',mode='cors')=>{
    let result;handlers.fetch({request:{url:'https://example.test'+url,method,mode},respondWith:promise=>result=promise});return result;
  };
  for(const url of ['/api/state','/api/session','/api/receipts/1'])assert.equal(request(url),undefined);
  assert.equal(request('/api/payments','POST'),undefined);
  assert.equal(request('/admin/','POST'),undefined);
  let result=await request('/admin/','GET','navigate');assert.equal(result.status,200);
  assert.ok(stored.has('/admin/'));assert.equal(stored.size,1);
  failNetwork=true;
  result=await request('/admin/','GET','navigate');assert.equal(result.status,200);
  assert.equal(await result.text(),'<h1>Private admin shell</h1>');
  stored.clear();result=await request('/admin/','GET','navigate');assert.equal(result.status,503);
  assert.match(await result.text(),/الاتصال بالإنترنت غير متوفر/);
  console.log('PASS: installation shell, updates, offline fallback, and exclusion of APIs, receipts and writes.');
})().catch(error=>{console.error(error);process.exitCode=1;});
