import base64
import http.cookiejar
import importlib.util
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('server',Path(__file__).parents[1]/'server.py')
s=importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)

class AdminTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.data_patch=patch.object(s,'DATA',Path(self.temp.name));self.data_patch.start()
        self.date_patch=patch.object(s,'today',return_value='2026-12-18');self.clock=self.date_patch.start()
        self.env_patch=patch.dict(s.os.environ,{'ADMIN_PASSWORD':'test-password-123456'});self.env_patch.start()
        s.init()
        self.http=s.ThreadingHTTPServer(('127.0.0.1',0),s.Handler)
        self.thread=threading.Thread(target=self.http.serve_forever,daemon=True);self.thread.start()
        self.base='http://127.0.0.1:'+str(self.http.server_port)
        self.client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.csrf=''

    def tearDown(self):
        self.http.shutdown();self.http.server_close();self.thread.join()
        self.data_patch.stop();self.date_patch.stop();self.env_patch.stop();self.temp.cleanup()

    def request(self,path,data=None,csrf=True,client=None):
        headers={'Content-Type':'application/json','X-Forwarded-Proto':'http'}
        if csrf:headers['X-CSRF-Token']=self.csrf
        req=urllib.request.Request(self.base+path,data=json.dumps(data).encode() if data is not None else None,headers=headers)
        try:r=(client or self.client).open(req)
        except urllib.error.HTTPError as e:r=e
        body=r.read()
        try:body=json.loads(body)
        except ValueError:pass
        return r.code,body

    def login(self):
        status,r=self.request('/api/login',{'password':'test-password-123456'})
        self.assertEqual(status,200);self.csrf=r['csrf']

    def group(self,**kwargs):
        body=dict(name='ولف',owner='مسؤول',phone='962790000000',session='wolf',amount='25.125',start='2026-10-01',day=1,notes='')
        body.update(kwargs)
        self.assertEqual(self.request('/api/groups',body)[0],200)
        return self.request('/api/state')[1]['groups'][-1]

    def test_authentication_csrf_private_files_and_logout(self):
        self.assertEqual(self.request('/api/state')[0],401)
        self.assertEqual(self.request('/api/login',{'password':'wrong'})[0],401)
        self.login()
        self.assertEqual(self.request('/api/groups',{},csrf=False)[0],403)
        for path in ['/server.py','/ADMIN_SETUP.md','/assets/../server.py','/data/dropcode.sqlite']:
            self.assertEqual(self.request(path)[0],404)
        self.assertEqual(self.request('/admin')[0],200)
        for path in ['/admin/index.html','/admin/app.js','/admin/style.css']:
            self.assertEqual(self.request(path)[0],200,path)
        self.assertEqual(self.request('/admin/server.py')[0],404)
        self.assertEqual(self.request('/api/logout',{})[0],200)
        self.assertEqual(self.request('/api/state')[0],401)

    def test_install_manifest_service_worker_and_mobile_icon(self):
        with self.client.open(self.base+'/admin') as response:
            self.assertTrue(response.url.endswith('/admin/'))
            html=response.read().decode()
        self.assertIn('rel="manifest"',html)
        self.assertIn('apple-mobile-web-app-capable',html)
        self.assertIn('viewport-fit=cover',html)
        with self.client.open(self.base+'/admin/manifest.webmanifest') as response:
            self.assertEqual(response.headers.get_content_type(),'application/manifest+json')
            manifest=json.loads(response.read())
        self.assertEqual(manifest['start_url'],'/admin/')
        self.assertEqual(manifest['scope'],'/admin/')
        self.assertEqual(manifest['display'],'standalone')
        self.assertEqual({i['sizes'] for i in manifest['icons']},{'192x192','512x512'})
        self.assertEqual(self.request('/assets/admin-icon-192.png')[1][:8],b'\x89PNG\r\n\x1a\n')
        self.assertEqual(self.request('/admin/sw.js')[0],200)
        self.assertEqual(self.request('/api/state')[0],401)

    def test_thirty_day_catchup_partial_advance_and_payment_retry(self):
        self.login();g=self.group()
        for _ in range(3):data=self.request('/api/state')[1]
        self.assertEqual(len(data['invoices']),3)
        self.assertEqual(sum(r['amount'] for r in data['invoices']),75375)
        payment=dict(group_id=g['id'],amount='30',date='2026-12-18',request_key='unique-retry',notes='')
        self.assertEqual(self.request('/api/payments',payment)[0],200)
        self.assertEqual(self.request('/api/payments',payment)[0],200)
        data=self.request('/api/state')[1]
        self.assertEqual(len(data['payments']),1)
        self.assertEqual(sum(r['amount'] for r in data['invoices'])-sum(r['amount'] for r in data['payments']),45375)
        payment.update(amount='50',request_key='advance')
        self.assertEqual(self.request('/api/payments',payment)[0],200)
        data=self.request('/api/state')[1]
        self.assertEqual(sum(r['amount'] for r in data['invoices'])-sum(r['amount'] for r in data['payments']),-4625)
        self.clock.return_value='2027-01-01'
        self.assertEqual(len(self.request('/api/state')[1]['invoices']),4)

    def test_pause_resume_and_locked_prices(self):
        self.login();g=self.group(start='2026-12-01')
        g.update(amount='40',active=False)
        self.assertEqual(self.request('/api/groups/update',g)[0],200)
        self.clock.return_value='2027-03-18'
        self.assertEqual(len(self.request('/api/state')[1]['invoices']),1)
        g.update(active=True)
        self.assertEqual(self.request('/api/groups/update',g)[0],200)
        self.assertEqual(len(self.request('/api/state')[1]['invoices']),2)
        self.clock.return_value='2027-04-17'
        data=self.request('/api/state')[1]
        self.assertEqual([i['amount'] for i in data['invoices']],[25125,40000,40000])
        self.assertEqual([i['due'] for i in data['invoices']],['2026-12-01','2027-03-18','2027-04-17'])
        self.assertEqual(data['groups'][0]['start'],'2026-12-01')

    def test_month_end_leap_year_and_expenses(self):
        self.assertEqual(s.due_date('2028-02',31),'2028-02-29')
        self.assertEqual(s.due_date('2027-02',31),'2027-02-28')
        self.login();self.group(start='2026-12-18',day=31)
        self.assertEqual(len(self.request('/api/state')[1]['invoices']),1)
        self.assertEqual(self.request('/api/expenses',dict(name='OVH',category='سيرفر',amount='6.500',due='2026-12-18',paid='2026-12-18',recurring=True))[0],200)
        self.clock.return_value='2027-02-28'
        data=self.request('/api/state')[1]
        self.assertEqual(len(data['invoices']),3)
        self.assertEqual(len(data['expenses']),3)
        self.assertEqual([e['paid'] for e in data['expenses']],['2026-12-18',None,None])
        self.assertEqual(self.request('/api/expenses/pay',{'id':2,'paid':'2027-02-28'})[0],200)
        self.assertEqual(self.request('/api/recurring/stop',{'id':1})[0],200)
        self.clock.return_value='2027-04-28'
        self.assertEqual(len(self.request('/api/state')[1]['expenses']),3)

    def test_expense_edit_and_delete(self):
        self.login()
        image='data:image/png;base64,'+base64.b64encode(b'x').decode()
        body=dict(name='OVH',category='سيرفر',amount='6.500',due='2026-12-18',paid='2026-12-18',recurring=True,receipt=image)
        self.assertEqual(self.request('/api/expenses',body)[0],200)
        self.assertEqual(self.request('/api/recurring/update',dict(id=1,name='OVH 2',category='سيرفر',amount='7',day=20))[0],200)
        self.assertEqual(self.request('/api/recurring/update',dict(id=1,name='OVH 2',amount='7',day=32))[0],400)
        self.clock.return_value='2027-02-28'
        rows=self.request('/api/state')[1]['expenses']
        self.assertEqual([(e['name'],e['amount'],e['due']) for e in rows],[('OVH',6500,'2026-12-18'),('OVH 2',7000,'2027-01-20'),('OVH 2',7000,'2027-02-20')])
        edit=dict(id=1,name='جديد',category='أخرى',amount='8',due='2026-12-19',paid='',notes='م')
        self.assertEqual(self.request('/api/expenses/update',edit)[0],200)
        e=self.request('/api/state')[1]['expenses'][0]
        self.assertEqual((e['name'],e['amount'],e['due'],e['paid'],e['receipt_id']),('جديد',8000,'2026-12-19',None,1))
        self.assertEqual(self.request('/api/expenses/update',dict(edit,paid='2027-03-01'))[0],400)
        self.assertEqual(self.request('/api/expenses/update',dict(edit,remove_receipt='on'))[0],200)
        self.assertEqual(self.request('/api/receipts/1')[0],404)
        # A deleted month stays deleted; later months still arrive.
        self.assertEqual(self.request('/api/expenses/delete',{'id':2})[0],200)
        self.assertEqual(self.request('/api/expenses/delete',{'id':2})[0],400)
        self.clock.return_value='2027-03-28'
        self.assertEqual([e['due'] for e in self.request('/api/state')[1]['expenses']],['2026-12-19','2027-02-20','2027-03-20'])
        # Removing the repeat keeps recorded months and stops new ones.
        self.assertEqual(self.request('/api/recurring/delete',{'id':1})[0],200)
        self.clock.return_value='2027-05-28'
        data=self.request('/api/state')[1]
        self.assertEqual((len(data['expenses']),data['recurring']),(3,[]))
        self.assertEqual(self.request('/api/expenses/delete',{'id':1},csrf=False)[0],403)

    def test_security_headers_and_no_directory_listing(self):
        for path in ('/','/guide','/admin/'):
            with self.client.open(self.base+path) as r:
                self.assertIn('max-age=31536000',r.headers['Strict-Transport-Security'])
                self.assertEqual(len(r.headers.get_all('Content-Security-Policy')),1)
        for path in ('/assets/','/css/','/js/','/assets/fonts/'):
            self.assertEqual(self.request(path)[0],404)
        self.assertEqual(self.request('/css/style.css')[0],200)

    def test_renewal_is_exactly_thirty_days_and_initial_invoice_is_immediate(self):
        self.login()
        body=dict(name='العزوة',session='azweh',amount='70',start='2026-12-18',notes='اختبار')
        self.assertEqual(self.request('/api/groups',body)[0],200)  # No day/owner/phone required.
        data=self.request('/api/state')[1]
        self.assertEqual([i['due'] for i in data['invoices']],['2026-12-18'])
        self.assertEqual(data['groups'][0]['next_due'],'2027-01-17')
        self.clock.return_value='2027-01-16'
        self.assertEqual(len(self.request('/api/state')[1]['invoices']),1)
        self.clock.return_value='2027-01-17'
        for _ in range(3):data=self.request('/api/state')[1]
        self.assertEqual([i['due'] for i in data['invoices']],['2026-12-18','2027-01-17'])
        self.clock.return_value='2027-03-18'
        self.assertEqual([i['due'] for i in self.request('/api/state')[1]['invoices']],['2026-12-18','2027-01-17','2027-02-16','2027-03-18'])
        self.assertEqual(list(s.billing_dates('2027-01-31','2027-04-01')),['2027-01-31','2027-03-02','2027-04-01'])
        self.assertEqual(list(s.billing_dates('2028-01-31','2028-03-01')),['2028-01-31','2028-03-01'])

    def test_migration_preserves_legacy_invoices_and_payments(self):
        self.login()
        with s.connect() as db:
            gid=db.execute("INSERT INTO groups(name,amount,start,day) VALUES('قديم',70000,'2026-10-01',1)").lastrowid
            for period in ['2026-11','2026-12']:
                db.execute('INSERT INTO invoices(group_id,period,due,amount,label) VALUES(?,?,?,?,?)',(gid,period,period+'-01',70000,'اشتراك شهري'))
            db.execute("INSERT INTO payments(group_id,amount,date,request_key) VALUES(?,25000,'2026-12-01','legacy')",(gid,))
            db.execute('ALTER TABLE groups DROP COLUMN billing_anchor')
            db.execute('ALTER TABLE groups DROP COLUMN billing_after')
        s.init();s.init()
        self.assertTrue((s.DATA/'backups'/'before-30-day-billing.sqlite').exists())
        data=self.request('/api/state')[1]
        self.assertEqual(len(data['invoices']),2)
        self.assertEqual(sum(i['amount'] for i in data['payments']),25000)
        self.assertEqual(data['groups'][0]['next_due'],'2026-12-31')
        self.clock.return_value='2026-12-31'
        self.assertEqual([i['due'] for i in self.request('/api/state')[1]['invoices']],['2026-11-01','2026-12-01','2026-12-31'])

    def test_edit_all_fields_and_optional_recalculation_preserve_payments(self):
        self.login();g=self.group(amount='70')
        self.assertEqual(self.request('/api/payments',dict(group_id=g['id'],amount='20',date='2026-12-18',request_key='edit-test'))[0],200)
        update=dict(id=g['id'],name='العزوة جديد',session='new-session',amount='50',start='2026-12-18',notes='معدّل',active=True)
        self.assertEqual(self.request('/api/groups/update',update)[0],200)
        data=self.request('/api/state')[1]
        self.assertEqual(sum(i['amount'] for i in data['invoices']),210000)
        self.assertEqual(data['groups'][0]['next_due'],'2027-01-17')
        self.assertEqual(data['groups'][0]['owner'],'مسؤول')
        self.assertEqual(data['groups'][0]['session'],'new-session')
        update.update(recalculate=True,owner='مسؤول جديد',phone='962790000001')
        self.assertEqual(self.request('/api/groups/update',update)[0],200)
        data=self.request('/api/state')[1]
        self.assertEqual([(i['due'],i['amount']) for i in data['invoices']],[('2026-12-18',50000)])
        self.assertEqual(sum(p['amount'] for p in data['payments']),20000)
        self.assertEqual(data['groups'][0]['owner'],'مسؤول جديد')
        s.init()
        self.assertEqual(len(self.request('/api/state')[1]['invoices']),1)

    def test_delete_requires_confirmation_and_removes_only_selected_group(self):
        self.login();g=self.group();other=self.group(name='يبقى')
        self.assertEqual(self.request('/api/payments',dict(group_id=g['id'],amount='1',date='2026-12-18',request_key='delete-test',receipt='data:image/png;base64,aGVsbG8='))[0],200)
        self.assertEqual(self.request('/api/groups/delete',dict(id=g['id'],confirm_name='خطأ'))[0],400)
        self.assertEqual(self.request('/api/groups/delete',dict(id=g['id'],confirm_name=g['name']),csrf=False)[0],403)
        self.assertEqual(self.request('/api/groups/delete',dict(id=g['id'],confirm_name=g['name']))[0],200)
        data=self.request('/api/state')[1]
        self.assertEqual([r['id'] for r in data['groups']],[other['id']])
        self.assertTrue(all(i['group_id']==other['id'] for i in data['invoices']))
        self.assertEqual(data['payments'],[])
        self.assertEqual(self.request('/api/receipts/1')[0],404)

    def test_validation_receipt_privacy_and_persistence(self):
        self.login();g=self.group(start='2026-12-01')
        for v in ['-1','NaN','1.0001','Infinity']:
            self.assertEqual(self.request('/api/payments',dict(group_id=g['id'],amount=v,date='2026-12-18',request_key=v))[0],400)
        self.assertEqual(self.request('/api/payments',dict(group_id=g['id'],amount=1,date='2026-12-19',request_key='future'))[0],400)
        self.assertEqual(self.request('/api/payments',dict(group_id=g['id'],amount=1,date='2026-12-18',request_key='receipt',receipt='data:image/png;base64,aGVsbG8='))[0],200)
        anonymous=urllib.request.build_opener()
        self.assertEqual(self.request('/api/receipts/1',client=anonymous)[0],401)
        self.assertEqual(self.request('/api/receipts/1')[1],b'hello')
        s.init()  # Restart initialization preserves all records and password.
        self.assertEqual(len(self.request('/api/state')[1]['payments']),1)

    def site(self):
        return self.request('/api/site')[1]

    def draft(self,state,rev=None):
        return self.request('/api/site/draft',{'state':state,'rev':self.site()['rev'] if rev is None else rev})

    def publish(self):
        return self.request('/api/site/publish',{'rev':self.site()['rev']})[0]

    def test_untouched_site_is_served_exactly_as_shipped(self):
        for path,file in (('/','index.html'),('/guide','guide.html'),('/js/main.js','js/main.js'),('/css/style.css','css/style.css')):
            self.assertEqual(self.request(path)[1],(s.ROOT/file).read_bytes())

    def test_site_draft_publish_restore_and_escaping(self):
        self.login()
        data=self.site();state=data['state'];entries=data['entries']['index']
        text=next(e for e in entries if e['kind']=='text');link=next(e for e in entries if e['kind']=='link')
        script=next(e for e in data['entries']['script'] if e['value']=='كابتن سامر')
        for bad in ('javascript:alert(1)','JaVaScRiPt:alert(1)','//evil.test','data:text/html,x'):
            self.assertEqual(self.draft({**state,'texts':{link['key']:bad}})[0],400)
        state['texts']={text['key']:'<img src=x onerror=alert(1)>',script['key']:"x';alert(1);//<b>\\"}
        self.assertEqual(self.draft(state)[0],200)
        self.assertNotIn(b'onerror',self.request('/')[1])          # drafts are private
        self.assertIn(b'onerror',self.request('/site-preview/index.html')[1])
        self.assertEqual(self.request('/site-preview/index.html',client=urllib.request.build_opener())[0],404)
        self.assertEqual(self.draft(state,rev=0)[0],400)           # stale tab
        self.assertEqual(self.publish(),200)
        html=self.request('/')[1].decode()
        self.assertIn('&lt;img src=x onerror=alert(1)&gt;',html);self.assertNotIn('<img src=x',html)
        self.assertIn("x\\';alert(1);// b \\\\'",self.request('/js/main.js')[1].decode())
        first=self.site()['versions'][-1]['id']
        self.assertEqual(self.request('/api/site/restore',{'id':first})[0],200)
        self.assertEqual(self.publish(),200)
        self.assertEqual(self.request('/')[1],(s.ROOT/'index.html').read_bytes())

    def test_site_lists_copy_hide_reorder_phone_colour_and_images(self):
        self.login()
        state=self.site()['state']
        gallery=next(n for n in self.nodes(s.site_editor.tree('index').root) if n.classes==['gallery'])
        title=next(e for e in self.site()['entries']['index'] if e['value']=='Click Plus')
        state['lists']={gallery.list_key:['1','0','1~ab12','!2']}
        state['texts']={title['key']+'~ab12':'مشروع جديد'}
        state['phone']='962791234567';state['color']='#3B82F6'
        self.assertEqual(self.draft(state)[0],200);self.assertEqual(self.publish(),200)
        html=self.request('/')[1].decode()
        self.assertEqual(html.count('class="proj reveal"'),8)
        self.assertLess(html.index('>Click Plus<'),html.index('>TiGER X25<'));self.assertIn('>مشروع جديد<',html)
        self.assertNotIn('962794444120',html);self.assertIn('+962 7 9123 4567',html)
        self.assertNotIn('962794444120',self.request('/js/main.js')[1].decode())
        self.assertNotIn('--green: #22C55E',self.request('/css/style.css')[1].decode())
        for lists in ({gallery.list_key:['0','0']},{gallery.list_key:['0"onclick']},{gallery.list_key:'0'}):
            self.assertEqual(self.draft({**state,'lists':lists})[0],400)
        self.assertEqual(self.draft({**state,'color':'red;}'})[0],400)
        main=next(n for n in self.nodes(s.site_editor.tree('index').root) if n.tag=='main')
        build=[c.attrs.get('id') for c in main.children if id(c) in main.items].index('build')
        self.assertEqual(self.draft({**state,'lists':{main.list_key:['!%d'%build]}})[0],200);self.publish()
        html=self.request('/')[1].decode()
        self.assertNotIn('id="build"',html);self.assertNotIn('<li><a href="#build">',html)
        url=self.request('/api/site/image',{'image':'data:image/png;base64,'+base64.b64encode(b'png').decode()})[1]['url']
        self.assertEqual(self.request(url)[1],b'png')
        self.assertEqual(self.request('/api/site/image',{'image':'data:image/svg+xml;base64,AAAA'})[0],400)

    def nodes(self,node):
        for child in node.children:
            if isinstance(child,s.site_editor.Node):
                yield child
                yield from self.nodes(child)

    def test_edits_from_the_first_editor_are_kept(self):
        old=s.SiteParser((s.ROOT/'index.html').read_text()).entries
        title=next(e for e in old if e['value']=='TiGER X25');link=next(e for e in old if e['value']=='#groups')
        with s.connect() as db:
            db.execute("DELETE FROM settings WHERE key='site_v2'")
            db.executemany('INSERT INTO site_content VALUES(?,?)',[(title['key'],'TiGER & Co'),(link['key'],'#work'),('project-image-2','/assets/icon-512.png')])
        s.init();s.init()
        html=self.request('/')[1].decode()
        self.assertIn('>TiGER &amp; Co<',html);self.assertIn('<li><a href="#work">شرح القروبات',html)
        self.assertEqual(html.count('<div class="proj-art"><img src="/assets/icon-512.png"'),1)

    def test_six_character_password_setup_and_rotation(self):
        with s.connect() as db:
            db.execute('DELETE FROM settings')
        with patch.dict(s.os.environ,{'ADMIN_PASSWORD':'54321'}):
            s.init()
        self.assertFalse(self.request('/api/session')[1]['configured'])
        with patch.dict(s.os.environ,{'ADMIN_PASSWORD':'654321'}):
            s.init()
        status,login=self.request('/api/login',{'password':'654321'})
        self.assertEqual(status,200)
        self.csrf=login['csrf']
        fields=dict(current_password='654321',new_password='abcdef',confirm_password='abcdef')
        self.assertEqual(self.request('/api/password/change',fields,csrf=False)[0],403)
        self.assertEqual(self.request('/api/password/change',dict(fields,current_password='wrong!'))[0],400)
        self.assertEqual(self.request('/api/password/change',dict(fields,new_password='short',confirm_password='short'))[0],400)
        self.assertEqual(self.request('/api/password/change',dict(fields,confirm_password='wrong!'))[0],400)
        self.assertEqual(self.request('/api/password/change',fields)[0],200)
        self.assertEqual(self.request('/api/state')[0],401)
        self.assertEqual(self.request('/api/login',{'password':'654321'})[0],401)
        self.assertEqual(self.request('/api/login',{'password':'abcdef'})[0],200)
        s.init()
        self.assertEqual(self.request('/api/login',{'password':'abcdef'})[0],200)

if __name__=='__main__':unittest.main()
