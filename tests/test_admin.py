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

    def test_monthly_catchup_partial_advance_and_payment_retry(self):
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
        self.assertEqual(len(self.request('/api/state')[1]['invoices']),1)
        self.clock.return_value='2027-04-01'
        data=self.request('/api/state')[1]
        self.assertEqual([i['amount'] for i in data['invoices']],[25125,40000])

    def test_month_end_leap_year_and_expenses(self):
        self.assertEqual(s.due_date('2028-02',31),'2028-02-29')
        self.assertEqual(s.due_date('2027-02',31),'2027-02-28')
        self.login();self.group(start='2026-12-18',day=31)
        self.assertEqual(len(self.request('/api/state')[1]['invoices']),0)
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

    def test_site_editor_escapes_html_and_rejects_script_links(self):
        self.login()
        entries=self.request('/api/site')[1]['entries']
        text=next(e for e in entries if e['kind']=='text')
        link=next(e for e in entries if e['kind']=='link')
        self.assertEqual(self.request('/api/site',{'updates':{link['key']:'javascript:alert(1)'}})[0],400)
        self.assertEqual(self.request('/api/site',{'updates':{text['key']:'<img src=x onerror=alert(1)>'}})[0],200)
        html=self.request('/')[1].decode()
        self.assertIn('&lt;img src=x onerror=alert(1)&gt;',html)
        self.assertNotIn('<img src=x onerror=alert(1)>',html)
        self.assertEqual(self.request('/api/site',{'updates':{text['key']:text['original']}})[0],200)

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
