'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => (n / 1000).toLocaleString('en-US', {minimumFractionDigits:3,maximumFractionDigits:3});
const sum = (rows,key='amount') => rows.reduce((n,r)=>n+r[key],0);
let state,csrf,now,toastTimer;
function toast(message,error=false){$('#toast').textContent=message;$('#toast').className=error?'error':'';$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,7000);}
async function api(path,data){
  let r;
  try{r=await fetch('/api/'+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json','X-CSRF-Token':csrf||''}:{},body:data?JSON.stringify(data):undefined});}
  catch(error){throw new Error('تعذّر الاتصال بالخادم. تأكد من الإنترنت؛ لم يتم تأكيد حفظ العملية.');}
  if(!(r.headers.get('Content-Type')||'').includes('application/json'))throw new Error('واجهة الإدارة موجودة، لكن خدمة الحسابات تحتاج تفعيلًا من إعدادات الاستضافة.');
  const result=await r.json();
  if(!r.ok){if(r.status===401&&path!=='login'){showLogin();}throw new Error(result.error||'تعذّر إكمال العملية');}
  return result;
}
function showLogin(){ $('#app').hidden=true;$('#login').hidden=false; }
async function refresh(){state=await api('state');now=state.today;render();}
function cutoff(){const m=$('#month').value;return m===now.slice(0,7)?now:m+'-31';}
function balance(id,end=cutoff()){return sum(state.invoices.filter(r=>r.group_id===id&&r.due<=end))-sum(state.payments.filter(r=>r.group_id===id&&r.date<=end));}
function table(headers,rows){return rows.length?'<table><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((c,i)=>'<td data-label="'+esc(headers[i])+'">'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'<div class="empty">لا يوجد سجلات لعرضها بعد.</div>';}
function name(id){return state.groups.find(g=>g.id===id)?.name||'—';}
function receiptLink(id){return id?'<a class="receipt" target="_blank" rel="noopener" href="/api/receipts/'+id+'">صورة التحويل ↗</a>':'—';}
function groupActions(g){return '<div class="actions"><button data-pay="'+g.id+'">دفعة جديدة</button><button class="ghost" data-statement="'+g.id+'">كشف</button><button class="ghost" data-edit="'+g.id+'">تعديل</button><button class="ghost" data-delete="'+g.id+'">إلغاء الاشتراك</button></div>';}
function days(n){return n===1?'يوم واحد':n===2?'يومين':n<=10?n+' أيام':n+' يوم';}
function groupPeriod(g){
  if(!g.next_due)return '<div class="period">متوقف</div>';
  const left=Math.round((Date.parse(g.next_due)-Date.parse(now))/864e5);
  if(g.start>now&&!state.invoices.some(i=>i.group_id===g.id&&i.period!=='opening'))return '<div class="period"><b>يبدأ بعد '+days(left)+'</b></div>';
  const used=Math.max(0,30-left);
  return '<div class="period'+(left<=3?' soon':'')+'"><b>باقي '+days(left)+'</b><progress max="30" value="'+used+'" aria-label="أيام الاشتراك المنقضية"></progress><span>'+(used?'مرّ '+days(used)+' من 30':'بدأ اليوم')+'</span></div>';
}
// Splits the running balance into the current subscription, what was paid and what is left.
// previous + subscription - paid always equals balance(g.id).
function groupAccount(g){
  const end=cutoff(),bills=state.invoices.filter(i=>i.group_id===g.id&&i.due<=end),pays=state.payments.filter(p=>p.group_id===g.id&&p.date<=end);
  const since=bills.filter(i=>i.period!=='opening').reduce((m,i)=>i.due>m?i.due:m,'');
  const current=bills.filter(i=>i.period!=='opening'&&i.due===since),older=sum(bills)-sum(current);
  const before=older?sum(pays.filter(p=>p.date<since)):0,previous=older-before,paid=sum(pays)-before,left=balance(g.id,end);
  const line=(label,n,tone='')=>'<div class="'+tone+'"><span>'+label+'</span><b>'+money(n)+'</b></div>';
  return '<div class="account">'+(previous?line(previous>0?'باقي من قبل':'رصيد مقدم سابق',Math.abs(previous)):'')+(current.length?line('الاشتراك',sum(current)):'')+line('دفع',paid,'paid')+(left<0?line('إله رصيد',-left,'left clear'):line('باقي',left,left?'left':'left clear'))+'</div>';
}
function expenseActions(e){return '<div class="actions">'+(e.paid?'':'<button data-expense-pay="'+e.id+'">تم الدفع</button>')+'<button class="ghost" data-expense-edit="'+e.id+'">تعديل</button><button class="ghost danger" data-expense-delete="'+e.id+'">حذف</button></div>';}
function recurringActions(e){return '<div class="actions">'+(e.active?'<button class="ghost" data-stop="'+e.id+'">إيقاف التكرار</button>':'')+'<button class="ghost" data-recurring-edit="'+e.id+'">تعديل</button><button class="ghost danger" data-recurring-delete="'+e.id+'">حذف</button></div>';}
function render(){
  const month=$('#month').value,end=cutoff();
  const invoices=state.invoices.filter(r=>r.due.startsWith(month));
  const payments=state.payments.filter(r=>r.date.startsWith(month));
  const expenses=state.expenses.filter(r=>r.due.startsWith(month));
  const cashExpenses=state.expenses.filter(r=>r.paid?.startsWith(month));
  const debtors=state.groups.filter(g=>balance(g.id)>0).sort((a,b)=>balance(b.id)-balance(a.id));
  const signed=n=>n<0?'bad':'good';
  const cards=[['اشتراكات مستحقة خلال الشهر',sum(invoices),'الفواتير الصادرة، يشمل الرصيد السابق بتاريخ إدخاله','neutral'],['المقبوض فعليًا',sum(payments),'جميع الدفعات التي قبضتها خلال الشهر','good'],['المتبقي عند القروبات',sum(debtors.map(g=>({amount:balance(g.id)}))),'تراكمي حتى تاريخ نهاية الفترة','due'],['المصاريف المدفوعة',sum(cashExpenses),'المصاريف حسب تاريخ الدفع','neutral'],['صافي الربح المحاسبي',sum(invoices)-sum(expenses),'اشتراكات الشهر − مصاريف الشهر المستحقة',signed(sum(invoices)-sum(expenses))],['صافي النقد',sum(payments)-sum(cashExpenses),'المقبوض خلال الشهر − المدفوع خلال الشهر',signed(sum(payments)-sum(cashExpenses))]];
  $('#stats').innerHTML=cards.map(([title,n,description,tone])=>'<article class="stat '+tone+'"><span>'+title+'</span><strong>'+money(n)+' <small>د.أ</small></strong><em>'+description+'</em></article>').join('');
  $('#debtors').innerHTML=table(['القروب','الجلسة','المتبقي','الإجراءات'],debtors.map(g=>[esc(g.name),esc(g.session),'<b class="number">'+money(balance(g.id))+'</b>','<div class="actions"><button data-pay="'+g.id+'">دفعة جديدة</button><button class="ghost" data-statement="'+g.id+'">كشف حساب</button>'+whatsapp(g)+'</div>']));
  const query=$('#search').value.trim().toLowerCase();
  $('#group-list').innerHTML=table(['القروب / الجلسة','الاشتراك الشهري','مدة الاشتراك','الحساب','الحالة','الإجراءات'],state.groups.filter(g=>[g.name,g.owner,g.session,g.phone].join(' ').toLowerCase().includes(query)).map(g=>[esc(g.name)+'<small>'+esc(g.session)+'</small>',money(g.amount),groupPeriod(g),groupAccount(g),g.active?'<span class="badge">نشط</span>':'<span class="badge off">متوقف</span>',groupActions(g)]));
  $('#payment-list').innerHTML=table(['التاريخ','القروب','المبلغ','ملاحظات','الإيصال'],payments.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id).map(p=>[esc(p.date),esc(name(p.group_id)),money(p.amount),esc(p.notes),receiptLink(p.receipt_id)]));
  $('#expense-list').innerHTML=table(['المصروف','الفئة','المبلغ','الاستحقاق','الدفع','الإيصال','الإجراء'],state.expenses.filter(e=>e.due.startsWith(month)||e.paid?.startsWith(month)).sort((a,b)=>b.due.localeCompare(a.due)).map(e=>[esc(e.name),esc(e.category),money(e.amount),esc(e.due),e.paid?esc(e.paid):'<span class="badge late">غير مدفوع</span>',receiptLink(e.receipt_id),expenseActions(e)]));
  $('#recurring-list').innerHTML=table(['المصروف','الشهري','يوم الاستحقاق','الحالة','الإجراء'],state.recurring.map(e=>[esc(e.name),money(e.amount),e.day,e.active?'نشط':'متوقف',recurringActions(e)]));
}
function whatsapp(g){const phone=(g.phone||'').replace(/\D/g,'');if(!phone)return '';const message='مرحبًا '+(g.owner||'')+'، تذكير بمستحقات اشتراك قروب '+g.name+' لدى DROP CODE. المبلغ المتبقي '+money(balance(g.id))+' دينار حتى '+cutoff()+'. شكرًا إلك.';return '<a href="https://wa.me/'+phone+'?text='+encodeURIComponent(message)+'" target="_blank" rel="noopener">مطالبة واتساب ↗</a>';}
$('#modal').addEventListener('click',event=>{if(event.target===event.currentTarget){const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)event.currentTarget.close();}});
function modal(title,body){$('#modal-title').textContent=title;$('#modal-body').innerHTML=body;$('#modal').showModal();}
function field(label,name,type='text',value='',extra=''){return '<label>'+label+'<input type="'+type+'" name="'+name+'" value="'+esc(value)+'" '+extra+'></label>';}
function fileField(){return '<label class="wide">صورة التحويل (اختياري، حتى 3 ميجابايت)<input name="receipt" type="file" accept="image/png,image/jpeg,image/webp"></label>';}
function notesField(value=''){return '<label class="wide">ملاحظات<textarea name="notes" maxlength="2000">'+esc(value)+'</textarea></label>';}
function form(body,label='حفظ'){return '<form id="entry-form"><div class="form-grid">'+body+'</div><div class="form-footer"><button type="button" class="ghost" data-close>إلغاء</button><button type="submit">'+label+'</button></div></form>';}
async function formData(form){const d=Object.fromEntries(new FormData(form));const f=form.elements.receipt?.files[0];delete d.receipt;if(f){if(f.size>3*1024*1024)throw Error('الصورة أكبر من 3 ميجابايت');d.receipt=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('تعذّرت قراءة الصورة'));reader.readAsDataURL(f);});}return d;}
function onSubmit(endpoint,extra={}){$('#entry-form').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type=submit]');button.disabled=true;try{const data=await formData(form);await api(endpoint,{...data,...extra});$('#modal').close();await refresh();toast('تم حفظ العملية بنجاح');}catch(e){toast(e.message,true);}finally{button.disabled=false;}});}
function addDays(value,days){const date=new Date(value+'T00:00:00Z');if(Number.isNaN(date.getTime()))return '';date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);}
function groupForm(id){
  const g=id?state.groups.find(g=>g.id===id):{name:'',session:'',amount:0,start:now,notes:'',active:1};
  const opening=id?sum(state.invoices.filter(i=>i.group_id===id&&i.period==='opening'))/1000:0;
  const advanced=id?'<label class="checkbox wide"><input type="checkbox" name="active" '+(g.active?'checked':'')+'> الاشتراك نشط</label><label class="checkbox wide"><input type="checkbox" name="recalculate"> إعادة احتساب الاشتراكات السابقة حسب التاريخ والمبلغ الجديدين</label><p class="hint wide">بدون إعادة الاحتساب تبقى الفواتير القديمة كما هي، والتعديل يطبّق على التجديدات القادمة. عند اختيار إعادة الاحتساب تُعاد فواتير الاشتراك من تاريخ البداية وتبقى الدفعات محفوظة.</p><details class="wide"><summary>بيانات إضافية محفوظة</summary><div class="form-grid">'+field('اسم المسؤول (اختياري)','owner','text',g.owner)+field('واتساب مع رمز الدولة (اختياري)','phone','tel',g.phone)+field('رصيد سابق إضافي (د.أ)','opening','number',opening,'min="0" step="0.001"')+'</div></details>':'';
  modal(id?'تعديل القروب':'إضافة قروب جديد',form(field('اسم القروب *','name','text',g.name,'required maxlength="200"')+field('اسم الجلسة في DropConnect','session','text',g.session)+field('الاشتراك الشهري (د.أ) *','amount','number',g.amount/1000,'min="0" max="1000000" step="0.001" required')+field('تاريخ بداية الاشتراك *','start','date',g.start,'required min="2000-01-01" max="2100-12-31"')+'<p id="renewal-preview" class="hint wide"></p>'+notesField(g.notes)+advanced));
  const preview=()=>{$('#renewal-preview').textContent='يُحتسب الاشتراك الأول بتاريخ البداية، ثم اشتراك جديد كل 30 يوم. أول تجديد بعد البداية: '+addDays($('#entry-form').elements.start.value,30);};
  $('#entry-form').elements.start.addEventListener('change',preview);preview();
  onSubmit(id?'groups/update':'groups',id?{id}:{});
}
function deleteGroup(id){const g=state.groups.find(g=>g.id===id);modal('إلغاء الاشتراك وحذف القروب',form('<p class="wide">سيُحذف القروب «'+esc(g.name)+'» نهائيًا مع جميع فواتيره ودفعاته وصور تحويلاته. ستتغيّر الإجماليات بعد الحذف، ولا يمكن التراجع عنه.</p>'+field('اكتب اسم القروب لتأكيد الحذف','confirm_name','text','','required autocomplete="off"'),'حذف القروب نهائيًا'));onSubmit('groups/delete',{id});}
function paymentForm(id){
  if(!state.groups.length){toast('أضف قروبًا أولًا',true);return;}
  const options=state.groups.map(g=>'<option value="'+g.id+'" '+(g.id===id?'selected':'')+'>'+esc(g.name)+'</option>').join('');
  modal('دفعة جديدة',form('<label>القروب *<select name="group_id">'+options+'</select></label>'+field('المبلغ المقبوض (د.أ) *','amount','number',id?Math.max(0,balance(id,now))/1000:'','min="0.001" step="0.001" required')+field('تاريخ القبض *','date','date',now,'required max="'+now+'"')+fileField()+notesField()+'<p class="hint wide">الدفعة تخصم من إجمالي مستحقات القروب. الزيادة تُحفظ رصيدًا مقدمًا للاشتراكات القادمة.</p>'));
  onSubmit('payments',{request_key:crypto.randomUUID()});
}
function categoryField(value=''){const list=['سيرفر واستضافة','جلسات واتساب','دومينات','خدمات وبرمجة','تسويق','أخرى'];if(value&&!list.includes(value))list.unshift(value);return '<label>الفئة<select name="category">'+list.map(c=>'<option'+(c===value?' selected':'')+'>'+esc(c)+'</option>').join('')+'</select></label>';}
function expenseEditForm(id){const e=state.expenses.find(e=>e.id===id);modal('تعديل المصروف',form(field('اسم المصروف *','name','text',e.name,'required')+categoryField(e.category)+field('المبلغ (د.أ) *','amount','number',e.amount/1000,'min="0.001" step="0.001" required')+field('تاريخ الاستحقاق *','due','date',e.due,'required')+field('تاريخ الدفع (اتركه فارغًا لغير المدفوع)','paid','date',e.paid||'','max="'+now+'"')+fileField()+(e.receipt_id?'<label class="checkbox wide"><input type="checkbox" name="remove_receipt"> حذف صورة التحويل الحالية</label>':'')+notesField(e.notes)+(e.recurring_id?'<p class="hint wide">التعديل على هذا الشهر فقط. لتغيير الأشهر القادمة عدّل المصروف من جدول المصاريف المتكررة.</p>':''),'حفظ التعديل'));onSubmit('expenses/update',{id});}
function expenseDeleteForm(id){const e=state.expenses.find(e=>e.id===id);modal('حذف المصروف',form('<p class="wide">سيُحذف «'+esc(e.name)+'» بقيمة '+money(e.amount)+' د.أ المستحق بتاريخ '+esc(e.due)+' نهائيًا'+(e.receipt_id?' مع صورة التحويل':'')+'، وتتغيّر الإجماليات.'+(state.recurring.some(r=>r.id===e.recurring_id&&r.active)?' يُحذف هذا الشهر فقط، والتكرار يستمر بالأشهر القادمة.':'')+'</p>','حذف نهائيًا'));onSubmit('expenses/delete',{id});}
function recurringEditForm(id){const e=state.recurring.find(e=>e.id===id);modal('تعديل المصروف المتكرر',form(field('اسم المصروف *','name','text',e.name,'required')+categoryField(e.category)+field('المبلغ الشهري (د.أ) *','amount','number',e.amount/1000,'min="0.001" step="0.001" required')+field('يوم الاستحقاق *','day','number',e.day,'min="1" max="31" step="1" required')+notesField(e.notes)+'<p class="hint wide">التعديل يطبّق على الأشهر القادمة، والمصاريف المسجلة سابقًا تبقى كما هي.</p>','حفظ التعديل'));onSubmit('recurring/update',{id});}
function recurringDeleteForm(id){const e=state.recurring.find(e=>e.id===id);modal('حذف المصروف المتكرر',form('<p class="wide">سيُحذف تكرار «'+esc(e.name)+'» نهائيًا ولن يُسجّل بالأشهر القادمة. المصاريف المسجلة سابقًا تبقى محفوظة.</p>','حذف نهائيًا'));onSubmit('recurring/delete',{id});}
function expenseForm(){modal('إضافة مصروف',form(field('اسم المصروف *','name','text','','required')+categoryField()+field('المبلغ (د.أ) *','amount','number','','min="0.001" step="0.001" required')+field('تاريخ الاستحقاق *','due','date',now,'required')+field('تاريخ الدفع (اتركه فارغًا لغير المدفوع)','paid','date','','max="'+now+'"')+'<label class="checkbox"><input type="checkbox" name="recurring"> يتكرر شهريًا بنفس المبلغ</label>'+fileField()+notesField()));onSubmit('expenses');}
function expensePayForm(id){const e=state.expenses.find(e=>e.id===id);modal('دفع المصروف: '+e.name,form(field('تاريخ الدفع *','paid','date',now,'required max="'+now+'"')+fileField(),'تأكيد تسجيل الدفع'));onSubmit('expenses/pay',{id});}
function statement(id){const g=state.groups.find(g=>g.id===id);const rows=[...state.invoices.filter(r=>r.group_id===id).map(r=>({date:r.due,type:r.label,debit:r.amount,credit:0,id:r.id})),...state.payments.filter(r=>r.group_id===id).map(r=>({date:r.date,type:'دفعة '+r.notes,debit:0,credit:r.amount,id:r.id,receipt:r.receipt_id}))].sort((a,b)=>a.date.localeCompare(b.date)||b.debit-a.debit||a.id-b.id);let running=0;modal('كشف حساب — '+g.name,'<div class="statement-total">الرصيد الحالي: '+money(balance(id,now))+' د.أ</div><p class="hint">الموجب: مستحق للقروب أن يدفعه. السالب: رصيد مقدم. الكشف يشمل جميع الحركات.</p><div class="table-wrap">'+table(['التاريخ','البيان','مستحق','مدفوع','الرصيد','إيصال'],rows.map(r=>{running+=r.debit-r.credit;return [esc(r.date),esc(r.type),money(r.debit),money(r.credit),money(running),receiptLink(r.receipt)];}))+'</div>'+whatsapp(g));}
document.addEventListener('click',async event=>{
  const b=event.target.closest('button');if(!b)return;
  try{
    if(b.dataset.tab){document.querySelectorAll('.panel').forEach(p=>p.hidden=p.id!==b.dataset.tab);document.querySelectorAll('nav button').forEach(n=>n.classList.toggle('selected',n===b));$('#page-title').textContent=b.dataset.title||b.textContent.trim();window.scrollTo({top:0});b.scrollIntoView({block:'nearest',inline:'nearest'});document.body.classList.toggle('editing',b.dataset.tab==='site');if(b.dataset.tab==='site')await openEditor();}
    if(b.dataset.action==='group')groupForm();if(b.dataset.action==='payment')paymentForm();if(b.dataset.action==='expense')expenseForm();
    if(b.dataset.delete)deleteGroup(Number(b.dataset.delete));if(b.dataset.edit)groupForm(Number(b.dataset.edit));if(b.dataset.pay)paymentForm(Number(b.dataset.pay));if(b.dataset.statement)statement(Number(b.dataset.statement));if(b.dataset.expensePay)expensePayForm(Number(b.dataset.expensePay));
    if(b.dataset.expenseEdit)expenseEditForm(Number(b.dataset.expenseEdit));if(b.dataset.expenseDelete)expenseDeleteForm(Number(b.dataset.expenseDelete));if(b.dataset.recurringEdit)recurringEditForm(Number(b.dataset.recurringEdit));if(b.dataset.recurringDelete)recurringDeleteForm(Number(b.dataset.recurringDelete));
    if(b.dataset.stop){if(confirm('إيقاف تكرار هذا المصروف؟ المصاريف السابقة تبقى محفوظة.')){await api('recurring/stop',{id:Number(b.dataset.stop)});await refresh();toast('تم إيقاف التكرار');}}
    if(b.hasAttribute('data-close')||b.id==='close')$('#modal').close();
  }catch(e){toast(e.message,true);}
});
$('#month').addEventListener('change',()=>{if($('#month').value)render();});$('#search').addEventListener('input',()=>render());
$('#logout').addEventListener('click',async()=>{try{await api('logout',{});showLogin();}catch(e){toast(e.message,true);}});
$('#change-password').addEventListener('click',()=>{
  modal('تغيير كلمة المرور',form(field('كلمة المرور الحالية','current_password','password','','required autocomplete="current-password"')+field('كلمة المرور الجديدة (6 خانات على الأقل)','new_password','password','','required minlength="6" maxlength="256" autocomplete="new-password"')+field('تأكيد كلمة المرور الجديدة','confirm_password','password','','required minlength="6" maxlength="256" autocomplete="new-password"'),'تغيير كلمة المرور'));
  $('#entry-form').addEventListener('submit',async event=>{event.preventDefault();const passwordForm=event.currentTarget,button=passwordForm.querySelector('[type=submit]');button.disabled=true;try{await api('password/change',await formData(passwordForm));$('#modal').close();csrf=null;showLogin();toast('تم تغيير كلمة المرور. سجّل الدخول بالكلمة الجديدة.');}catch(e){toast(e.message,true);}finally{button.disabled=false;}});
});
$('#login-form').addEventListener('submit',async event=>{event.preventDefault();const loginForm=event.currentTarget,b=loginForm.querySelector('button');b.disabled=true;try{const r=await api('login',{password:loginForm.elements.password.value});csrf=r.csrf;loginForm.reset();await refresh();$('#login').hidden=true;$('#app').hidden=false;}catch(e){toast(e.message,true);}finally{b.disabled=false;}});
$('#export').addEventListener('click',()=>{const rows=[['القروب','المسؤول','الجلسة','اشتراك كل 30 يوم','الرصيد المتبقي حتى '+cutoff(),'الحالة'],...state.groups.map(g=>[g.name,g.owner,g.session,money(g.amount),money(balance(g.id)),g.active?'نشط':'متوقف'])];const cell=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replace(/"/g,'""')+'"';const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='DropCode-Accounts-'+$('#month').value+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);});
async function boot(){try{const s=await api('session');now=s.today;$('#month').value=now.slice(0,7);$('#month').max=now.slice(0,7);$('#setup').hidden=s.configured;csrf=s.csrf;if(s.authenticated){await refresh();$('#app').hidden=false;}else showLogin();}catch(e){showLogin();toast(e.message,true);}}
boot();
let installPrompt=null;
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;
const installButton=$('#install-app');
installButton.hidden=standalone();
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;installButton.hidden=standalone();});
window.addEventListener('appinstalled',()=>{installPrompt=null;installButton.hidden=true;toast('تم تثبيت DROP CODE');});
window.matchMedia('(display-mode: standalone)').addEventListener('change',()=>installButton.hidden=standalone());
installButton.addEventListener('click',async()=>{
  if(installPrompt){const prompt=installPrompt;installPrompt=null;await prompt.prompt();const choice=await prompt.userChoice;if(choice.outcome==='accepted')installButton.hidden=true;return;}
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  modal('تثبيت DROP CODE على الهاتف',ios?'<p>افتح الإدارة في <b>Safari</b>، ثم اضغط زر <b>المشاركة</b> واختر <b>إضافة إلى الشاشة الرئيسية</b>، وبعدها <b>إضافة</b>.</p><p class="hint">بتظهر أيقونة DROP CODE على تلفونك وبتفتح الإدارة كالتطبيق.</p>':'<p>من قائمة المتصفح اختر <b>تثبيت التطبيق</b> أو <b>إضافة إلى الشاشة الرئيسية</b>. على أندرويد استخدم Chrome إذا لم يظهر خيار التثبيت.</p>');
});
if('serviceWorker' in navigator&&window.isSecureContext){window.addEventListener('load',()=>navigator.serviceWorker.register('/admin/sw.js',{scope:'/admin/',updateViaCache:'none'}).catch(()=>{}));}
