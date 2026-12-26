'use strict';
/* Visual site editor. Every change goes to a saved draft; visitors only see it after "نشر". */
const ed={open:false,page:'index',view:'visual',data:null,state:null,undo:[],selected:null,timer:0,chain:Promise.resolve(),scroll:{}};
const KINDS={text:'النص',link:'الرابط (وين بياخذ لما ينكبس)',image:'الصورة',meta:'نص جوجل والمشاركة',placeholder:'النص الخفيف داخل الخانة',value:'النص اللي بيوصل برسالة الواتساب'};
const frame=$('#ed-frame'),side=$('#ed-side');
const copy=v=>JSON.parse(JSON.stringify(v));
const doc=()=>frame.contentDocument;
const pages=()=>['index','guide','script'].flatMap(p=>ed.data.entries[p]);
const entry=key=>pages().find(e=>e.key===key);
const original=(key,fallback='')=>(entry(key)||entry(key.slice(0,16)))?.original??fallback;
const current=key=>ed.state.texts[key]??original(key);

function status(message,bad=false){$('#ed-status').textContent=message;$('#ed-status').classList.toggle('bad',bad);}
function showChanged(){
  $('#ed-publish').disabled=!ed.data.changed;$('#ed-undo').disabled=!ed.undo.length;
  status(ed.data.changed?'عندك تعديلات محفوظة كمسودة، ولسا ما ظهرت للزوار. اكبس «نشر» لما تجهز.':'الموقع المنشور مطابق للي شايفه هون.');
}
async function openEditor(){
  if(ed.open)return;
  await loadEditor();ed.open=true;
}
async function loadEditor(){
  ed.data=await api('site');ed.state=ed.data.state;showChanged();reloadFrame();if(ed.view==='list')drawList();idle();
}
function reloadFrame(){
  const old=doc()?.scrollingElement;if(old&&ed.shown)ed.scroll[ed.shown]=old.scrollTop;
  ed.selected=null;ed.shown=ed.page;
  frame.src='about:blank';
  requestAnimationFrame(()=>{frame.src='/site-preview/'+ed.page+'.html?edit';});
  $('#ed-preview').href='/site-preview/'+ed.page+'.html';
}
frame.addEventListener('load',()=>{
  const d=doc();if(!d||!d.querySelector('[data-dc-t]'))return;
  d.scrollingElement.scrollTop=ed.scroll[ed.page]||0;
  d.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();const menu=event.target.closest('#menuToggle');if(menu){const open=menu.getAttribute('aria-expanded')!=='true';menu.setAttribute('aria-expanded',String(open));d.getElementById('nav').classList.toggle('open',open);return;}select(event.target);},true);
  d.addEventListener('submit',event=>event.preventDefault(),true);
  if(ed.reselect){const el=d.querySelector('[data-dc-item*="|'+ed.reselect+'|"]');ed.reselect=null;if(el){el.scrollIntoView({block:'center'});select(el);}}
});

/* Saving: requests run one after another so an older draft never replaces a newer one. */
function save(){
  clearTimeout(ed.timer);ed.timer=0;
  const state=copy(ed.state);
  const work=ed.chain.then(async()=>{const r=await api('site/draft',{state,rev:ed.data.rev});ed.data.rev=r.rev;ed.data.changed=r.changed;ed.failed=false;if(!ed.timer)showChanged();});
  ed.chain=work.catch(()=>{});
  return work.catch(e=>{ed.failed=true;status('ما انحفظ آخر تعديل: '+e.message,true);throw e;});
}
function change(edit,tag=''){
  const now=Date.now();
  if(!tag||tag!==ed.tag||now-ed.at>4000){ed.undo.push(copy(ed.state));if(ed.undo.length>60)ed.undo.shift();}
  ed.tag=tag;ed.at=now;edit();status('جاري الحفظ…');$('#ed-undo').disabled=false;
}
function later(){clearTimeout(ed.timer);ed.timer=setTimeout(()=>save().catch(()=>{}),700);}
async function flush(){if(ed.timer||ed.failed)await save();else await ed.chain;}
async function refreshAfterSave(){await save();ed.data=await api('site');ed.state=ed.data.state;showChanged();reloadFrame();if(ed.view==='list')drawList();}

function setText(key,value){
  change(()=>{if(value===original(key))delete ed.state.texts[key];else ed.state.texts[key]=value;},key);
  paint(key,value);later();
}
function paint(key,value){
  const d=doc();if(!d)return;
  d.querySelectorAll('[data-dc-t]').forEach(el=>{
    const keys=el.dataset.dcT.split(',');if(!keys.includes(key))return;
    const nodes=[...el.childNodes].filter(n=>n.nodeType===3&&n.data.trim());
    keys.forEach((k,i)=>{if(k!==key||!nodes[i])return;const [,left,right]=nodes[i].data.match(/^(\s*)[^]*?(\s*)$/);nodes[i].data=left+(value.trim()||'\u200b')+right;});
  });
}

/* Selection */
function idle(){
  side.className='ed-side idle';ed.selected=null;
  side.innerHTML='<h3>كيف بتعدّل؟</h3><ol><li>اكبس على أي نص أو زر أو كرت أو صورة بالصفحة.</li><li>عدّل من هون، والتغيير بيظهر مباشرة قدامك.</li><li>بتقدر تضيف وتخفي وترتّب الكروت والأقسام والأسئلة.</li><li>النصوص المتحركة (المحاكي والتيرمينال) ونصوص جوجل بتلاقيها بـ«كل النصوص».</li><li>لما تجهز اكبس «نشر».</li></ol>';
}
const itemOf=el=>{const [list,id,context]=el.dataset.dcItem.split('|');return {el,list,id,context};};
function fieldsIn(el){
  const found=[];
  for(const node of [el,...el.querySelectorAll('[data-dc-t],[data-dc-a],[data-dc-img]')]){
    if(node.dataset.dcImg)found.push({key:node.dataset.dcImg,kind:'image',node});
    if(node.dataset.dcT&&!node.closest('[data-dc-img] *')||node.dataset.dcT&&!current(node.closest('[data-dc-img]').dataset.dcImg))node.dataset.dcT.split(',').forEach(key=>found.push({key,kind:'text',node}));
    if(node.dataset.dcA)node.dataset.dcA.split(',').forEach(v=>{const [key,kind]=v.split(':');found.push({key,kind,node});});
  }
  return found.filter((f,i)=>found.findIndex(o=>o.key===f.key)===i);
}
function select(target){
  const d=doc();
  let start=target.closest('[data-dc-t],[data-dc-a],[data-dc-img],[data-dc-item]');
  if(!start)return;
  const items=[];for(let el=start.closest('[data-dc-item]');el;el=el.parentElement?.closest('[data-dc-item]'))items.push(el);
  const card=items.find(el=>!el.hasAttribute('data-dc-section')&&fieldsIn(el).length<=14);
  let scope=card;
  if(!scope){scope=start.closest('h1,h2,h3,p,li,a,button,label,legend,summary,figure')||start;if(fieldsIn(scope).length>14)scope=start;}
  if(scope.hasAttribute('data-dc-section'))scope=null;
  d.querySelectorAll('[data-dc-on]').forEach(el=>el.removeAttribute('data-dc-on'));
  (scope||start).setAttribute('data-dc-on','');
  ed.selected={scope,items};
  const fields=scope?fieldsIn(scope):[];
  const clicked=(start.dataset.dcT||start.dataset.dcImg||'').split(',')[0];
  side.className='ed-side';
  side.innerHTML='<div class="ed-top"><h3>تعديل</h3><button class="ghost" data-ed="close" aria-label="إغلاق">✕</button></div>'+fields.map(f=>fieldHtml(f.key,f.kind)).join('')+items.map(blockHtml).join('');
  side.scrollTop=0;
  if(matchMedia('(max-width:1100px)').matches&&!start.closest('.site-header,.wa-float'))(scope||start).scrollIntoView({block:'start'});
  const input=clicked&&side.querySelector('[data-key="'+clicked+'"]');
  if(input){input.closest('.ed-field').scrollIntoView({block:'nearest'});if(matchMedia('(min-width:1101px)').matches)input.focus({preventScroll:true});}
}
function fieldHtml(key,kind,label=''){
  const value=current(key),changed=key in ed.state.texts;
  const title='<label>'+esc(label||KINDS[kind]||'النص');
  const reset=changed?'<button type="button" class="ghost" data-ed="reset" data-for="'+key+'">رجّع الأصلي</button>':'';
  if(kind==='image')return '<div class="ed-field">'+title+'<input class="ltr" data-key="'+key+'" data-kind="image" placeholder="رابط صورة، أو ارفع صورة" value="'+esc(value)+'"></label>'+(value?'<img alt="" src="'+esc(value)+'">':'')+'<div class="ed-row"><button type="button" data-ed="upload" data-for="'+key+'">رفع صورة</button>'+reset+'</div></div>';
  const control=kind==='link'?'<input class="ltr" data-key="'+key+'" data-kind="link" value="'+esc(value)+'">':'<textarea dir="auto" rows="1" data-key="'+key+'" data-kind="'+kind+'">'+esc(value)+'</textarea>';
  return '<div class="ed-field">'+title+control+'</label>'+(reset?'<div class="ed-row">'+reset+'</div>':'')+'</div>';
}
function blockHtml(el,index){
  const {id}=itemOf(el),section=el.hasAttribute('data-dc-section'),hidden=el.hasAttribute('data-dc-hidden'),fixed=el.hasAttribute('data-dc-fixed');
  const b=(action,text,cls='ghost')=>'<button type="button" class="'+cls+'" data-ed="'+action+'" data-index="'+index+'">'+text+'</button>';
  return '<div class="ed-block"><b>'+(section?'القسم كامل':index&&!fixed?'المجموعة اللي حواليه':fixed?'هذا الجزء':'هذا العنصر')+'</b><div class="ed-row">'+b('up','↑ قدّم')+b('down','↓ أخّر')+(fixed?'':b('copy','+ أضف مثله'))+b('hide',hidden?'أظهره':'اخفيه')+(id.includes('~')?b('remove','حذف','ghost danger'):'')+'</div></div>';
}
const siblings=item=>[...item.el.parentElement.children].filter(el=>el.dataset.dcItem&&itemOf(el).list===item.list);
function storeOrder(item){ed.state.lists[item.list]=siblings(item).map(el=>(el.hasAttribute('data-dc-hidden')?'!':'')+itemOf(el).id);}

async function act(action,index){
  const el=ed.selected.items[index],item=itemOf(el),all=siblings(item),at=all.indexOf(el);
  if(action==='up'||action==='down'){
    const other=all[at+(action==='up'?-1:1)];if(!other)return toast(action==='up'?'هو الأول أصلًا':'هو الأخير أصلًا');
    change(()=>{if(action==='up')other.before(el);else other.after(el);storeOrder(item);});
    el.scrollIntoView({block:'center'});later();return;
  }
  if(action==='hide'){
    change(()=>{el.toggleAttribute('data-dc-hidden');storeOrder(item);});
    const block=side.querySelectorAll('[data-ed=hide]')[index];block.textContent=el.hasAttribute('data-dc-hidden')?'أظهره':'اخفيه';later();return;
  }
  if(action==='remove'){
    const own=item.context+'~'+item.id.split('~')[1];
    change(()=>{const parent=el.parentElement;el.remove();ed.state.lists[item.list]=[...parent.children].filter(o=>o.dataset.dcItem&&itemOf(o).list===item.list).map(o=>(o.hasAttribute('data-dc-hidden')?'!':'')+itemOf(o).id);
      for(const part of ['texts','lists'])for(const key of Object.keys(ed.state[part]))if(key.slice(16).startsWith(own)&&related(el,key))delete ed.state[part][key];});
    idle();later();return;
  }
  if(action==='copy'){
    if(all.length>=80)return toast('وصلت للحد الأقصى من العناصر',true);
    const token='~'+Math.random().toString(36).slice(2,6).padEnd(4,'0'),old=item.id.includes('~')?'~'+item.id.split('~')[1]:'',from=item.context+old,to=item.context+token;
    change(()=>{
      storeOrder(item);
      const order=ed.state.lists[item.list],place=order.findIndex(v=>v.replace('!','')===item.id);
      order.splice(place+1,0,item.id.split('~')[0]+token);
      const rename=key=>key.slice(0,16)+to+key.slice(16+from.length);
      for(const f of fieldsIn(el)){const v=ed.state.texts[f.key];if(v!==undefined)ed.state.texts[rename(f.key)]=v;}
      for(const list of new Set([...el.querySelectorAll('[data-dc-item]')].map(o=>itemOf(o).list)))if(ed.state.lists[list])ed.state.lists[rename(list)]=[...ed.state.lists[list]];
    });
    ed.reselect=item.id.split('~')[0]+token;
    await refreshAfterSave();toast('انضافت نسخة. عدّل نصوصها من هون');
  }
}
const related=(el,key)=>[el,...el.querySelectorAll('*')].some(o=>(o.dataset.dcT||'').includes(key)||(o.dataset.dcA||'').includes(key)||o.dataset.dcImg===key||(o.dataset.dcItem||'').startsWith(key+'|'));

/* Images are resized in the browser so uploads stay small and fast. */
async function shrink(file){
  if(!/^image\/(png|jpeg|webp)$/.test(file.type))throw new Error('اختر صورة PNG أو JPG أو WebP');
  const bitmap=await createImageBitmap(file),scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/webp',.86);
}
function upload(key){
  const input=document.createElement('input');input.type='file';input.accept='image/png,image/jpeg,image/webp';
  input.addEventListener('change',async()=>{
    if(!input.files[0])return;
    try{status('جاري رفع الصورة…');const r=await api('site/image',{image:await shrink(input.files[0])});setText(key,r.url);await refreshAfterSave();idle();toast('انرفعت الصورة');}
    catch(e){showChanged();toast(e.message,true);}
  });
  input.click();
}

/* "كل النصوص" */
function drawList(){
  const groups=new Map();
  for(const e of [...ed.data.entries[ed.page],...(ed.page==='index'?ed.data.entries.script:[])]){if(!groups.has(e.section))groups.set(e.section,[]);groups.get(e.section).push(e);}
  $('#site-fields').innerHTML=[...groups].map(([name,list])=>'<details class="site-group"><summary>'+esc(name)+'<small>'+list.length+'</small></summary><div>'+list.map(e=>fieldHtml(e.key,e.kind)).join('')+'</div></details>').join('');
  search();
}
function search(){
  const q=$('#site-search').value.trim().toLowerCase();
  document.querySelectorAll('.site-group').forEach(group=>{let any=false;group.querySelectorAll('.ed-field').forEach(f=>{const hit=!q||f.querySelector('[data-key]').value.toLowerCase().includes(q);f.hidden=!hit;any=any||hit;});group.hidden=!any;if(q)group.open=any;});
}
$('#site-search').addEventListener('input',search);

document.addEventListener('input',event=>{
  const input=event.target.closest('#site [data-key]');if(!input)return;
  setText(input.dataset.key,input.value);
});
document.addEventListener('change',event=>{if(event.target.matches('#site [data-kind=image]'))refreshAfterSave().catch(()=>{});});

document.addEventListener('click',async event=>{
  const b=event.target.closest('#site button, #ed-modal button');if(!b)return;
  try{
    const press=(name,value)=>document.querySelectorAll('[data-ed-'+name+']').forEach(o=>o.setAttribute('aria-pressed',String(o.getAttribute('data-ed-'+name)===value)));
    if(b.dataset.edPage){await flush();ed.data=await api('site');ed.state=ed.data.state;ed.scroll[ed.shown]=doc()?.scrollingElement?.scrollTop||0;ed.page=b.dataset.edPage;press('page',ed.page);reloadFrame();idle();if(ed.view==='list')drawList();}
    if(b.dataset.edView){await flush();ed.view=b.dataset.edView;press('view',ed.view);$('#ed-visual').hidden=ed.view!=='visual';$('#ed-list').hidden=ed.view!=='list';document.querySelector('.ed-size').hidden=ed.view!=='visual';ed.data=await api('site');ed.state=ed.data.state;if(ed.view==='list')drawList();else{reloadFrame();idle();}}
    if(b.dataset.edSize){press('size',b.dataset.edSize);document.querySelector('.ed-stage').classList.toggle('phone',b.dataset.edSize==='phone');}
    const action=b.dataset.ed;
    if(action==='close'){doc().querySelectorAll('[data-dc-on]').forEach(el=>el.removeAttribute('data-dc-on'));idle();}
    else if(action==='upload')upload(b.dataset.for);
    else if(action==='reset'){const key=b.dataset.for,value=original(key);setText(key,value);const input=b.closest('.ed-field').querySelector('[data-key]');input.value=value;b.remove();if(input.dataset.kind==='image')await refreshAfterSave();}
    else if(action==='restore'){await flush();await api('site/restore',b.dataset.version?{id:Number(b.dataset.version)}:{});$('#modal').close();ed.undo=[];await loadEditor();toast('رجعت النسخة كمسودة. راجعها واكبس «نشر»');}
    else if(action)await act(action,Number(b.dataset.index));
  }catch(e){toast(e.message,true);}
});
$('#ed-undo').addEventListener('click',async()=>{if(!ed.undo.length)return;ed.state=ed.undo.pop();ed.tag='';idle();try{await refreshAfterSave();}catch(e){toast(e.message,true);}});
$('#ed-publish').addEventListener('click',async event=>{
  const b=event.currentTarget;b.disabled=true;
  try{await flush();await api('site/publish',{rev:ed.data.rev});ed.data=await api('site');ed.state=ed.data.state;showChanged();toast('انتشرت التعديلات، وصارت ظاهرة للزوار');}
  catch(e){b.disabled=false;toast(e.message,true);}
});
$('#ed-settings').addEventListener('click',()=>{
  const {phone,color}=ed.data.defaults;
  modal('إعدادات عامة للموقع',form('<div class="wide">'+field('رقم الواتساب والهاتف مع رمز الدولة','phone','tel',ed.state.phone||phone,'inputmode="numeric" dir="ltr" required')+'<p class="hint">بيتغيّر بكل أزرار الواتساب والاتصال بالصفحتين مرة وحدة.</p></div><div class="wide"><label>لون الموقع الأساسي<input id="ed-color" type="color" name="color" value="'+esc(ed.state.color||color)+'"></label><p class="hint">كل درجات الأخضر بتتحول للون اللي بتختاره. الأخضر الأصلي: '+color+'</p></div>','حفظ كمسودة'));
  $('#entry-form').addEventListener('submit',async event=>{
    event.preventDefault();const f=event.currentTarget.elements,old=copy(ed.state);
    try{change(()=>{ed.state.phone=f.phone.value.replace(/\D/g,'');ed.state.color=f.color.value;});await refreshAfterSave();$('#modal').close();idle();}
    catch(e){ed.state=old;ed.undo.pop();ed.failed=false;showChanged();toast(e.message,true);}
  });
});
$('#ed-versions').addEventListener('click',()=>{
  const list=ed.data.versions;
  modal('النسخ السابقة','<div id="ed-modal"><p>الرجوع لنسخة بيفتحها كمسودة، والزوار ما بيشوفوها إلا بعد ما تنشرها.</p>'+(ed.data.changed?'<div class="ed-block"><b>المسودة الحالية</b><div class="ed-row"><button type="button" class="ghost danger" data-ed="restore">إلغاء المسودة والرجوع للمنشور</button></div></div>':'')+(list.length?list.map((v,i)=>'<div class="ed-block"><b>'+esc(v.saved)+(i?'':' · المنشورة حاليًا')+'</b><div class="ed-row"><button type="button" class="ghost" data-ed="restore" data-version="'+v.id+'">افتح هاي النسخة</button></div></div>').join(''):'<p>لسا ما نشرت أي تعديل.</p>')+'</div>');
});
window.addEventListener('beforeunload',event=>{if(ed.timer||ed.failed)event.preventDefault();});
