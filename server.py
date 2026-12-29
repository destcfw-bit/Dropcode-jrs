"""Drop Code private administration. Python stdlib + SQLite, amounts in fils."""
import base64
import calendar
import csv
import hashlib
import hmac
import io
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import time
from html import escape
from html.parser import HTMLParser
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from functools import partial
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zoneinfo import ZoneInfo
from urllib.parse import unquote
import site_editor

ROOT = Path(__file__).parent
DATA = Path(os.environ.get('DATA_DIR', '/data'))
TZ = ZoneInfo('Asia/Amman')

def today():
    return datetime.now(TZ).date().isoformat()

def connect():
    db = sqlite3.connect(DATA / 'dropcode.sqlite', timeout=30)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    return db

def password_hash(password, salt):
    return hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(), 310000).hex()

def init():
    DATA.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        db.executescript('''
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS site_content(key TEXT PRIMARY KEY,value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,csrf TEXT,expires INTEGER);
        CREATE TABLE IF NOT EXISTS site_versions(id INTEGER PRIMARY KEY,saved TEXT NOT NULL,data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS site_draft(id INTEGER PRIMARY KEY CHECK(id=1),rev INTEGER NOT NULL,data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS site_images(id INTEGER PRIMARY KEY,mime TEXT NOT NULL,body BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS attempts(ip TEXT PRIMARY KEY,count INTEGER,expires INTEGER);
        CREATE TABLE IF NOT EXISTS groups(id INTEGER PRIMARY KEY,name TEXT NOT NULL,owner TEXT,phone TEXT,session TEXT,
          amount INTEGER NOT NULL CHECK(amount>=0),start TEXT NOT NULL,day INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1,notes TEXT);
        CREATE TABLE IF NOT EXISTS invoices(id INTEGER PRIMARY KEY,group_id INTEGER REFERENCES groups(id),period TEXT,
          due TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>=0),label TEXT,UNIQUE(group_id,period));
        CREATE TABLE IF NOT EXISTS receipts(id INTEGER PRIMARY KEY,mime TEXT,body BLOB);
        CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY,group_id INTEGER REFERENCES groups(id),amount INTEGER NOT NULL CHECK(amount>0),
          date TEXT NOT NULL,notes TEXT,receipt_id INTEGER REFERENCES receipts(id),request_key TEXT UNIQUE);
        CREATE TABLE IF NOT EXISTS recurring(id INTEGER PRIMARY KEY,name TEXT NOT NULL,category TEXT,amount INTEGER NOT NULL,
          start TEXT NOT NULL,day INTEGER NOT NULL,active INTEGER DEFAULT 1,notes TEXT);
        CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY,recurring_id INTEGER REFERENCES recurring(id),period TEXT,
          name TEXT NOT NULL,category TEXT,amount INTEGER NOT NULL CHECK(amount>0),due TEXT NOT NULL,paid TEXT,notes TEXT,
          receipt_id INTEGER REFERENCES receipts(id),UNIQUE(recurring_id,period));
        CREATE TABLE IF NOT EXISTS expense_skips(recurring_id INTEGER NOT NULL REFERENCES recurring(id),period TEXT NOT NULL,PRIMARY KEY(recurring_id,period));
        ''')
        if 'billing_anchor' not in {r['name'] for r in db.execute('PRAGMA table_info(groups)')}:
            if db.execute('SELECT COUNT(*) FROM groups').fetchone()[0]:
                backup_dir=DATA/'backups'
                backup_dir.mkdir(exist_ok=True)
                backup_path=backup_dir/'before-30-day-billing.sqlite'
                if not backup_path.exists():
                    temporary=backup_dir/f'before-30-day-billing-{os.getpid()}.tmp'
                    with sqlite3.connect(temporary) as backup_db:
                        db.backup(backup_db)
                    os.replace(temporary,backup_path)
            db.execute('ALTER TABLE groups ADD COLUMN billing_anchor TEXT')
        if 'billing_after' not in {r['name'] for r in db.execute('PRAGMA table_info(groups)')}:
            db.execute('ALTER TABLE groups ADD COLUMN billing_after TEXT')
        # Keep existing invoices intact. Continue legacy groups 30 days after
        # their last billed subscription, without billing old dates again.
        db.execute('''UPDATE groups SET billing_anchor=COALESCE(
            (SELECT MAX(due) FROM invoices WHERE group_id=groups.id AND period!='opening'),start)
            WHERE billing_anchor IS NULL''')
        migrate_site(db)
        if not db.execute("SELECT 1 FROM settings WHERE key='password'").fetchone():
            password = os.environ.get('ADMIN_PASSWORD', '')
            if len(password) >= 6:
                salt = secrets.token_hex(16)
                db.executemany('INSERT INTO settings VALUES(?,?)', [('salt',salt),('password',password_hash(password,salt))])

def months(start, end):
    year, month = map(int, start[:7].split('-'))
    while f'{year:04}-{month:02}' <= end[:7]:
        yield f'{year:04}-{month:02}'
        year, month = (year+1,1) if month==12 else (year,month+1)

def due_date(period, day):
    year, month = map(int, period.split('-'))
    return f'{period}-{min(day,calendar.monthrange(year,month)[1]):02}'

def generate(db):
    # Each group renews every 30 days, including the initial start date.
    now = today()
    for g in db.execute('SELECT * FROM groups WHERE active=1').fetchall():
        generate_group(db,g,now)
    for e in db.execute('SELECT * FROM recurring WHERE active=1').fetchall():
        for period in months(e['start'],now):
            due = due_date(period,e['day'])
            # A month the owner deleted must not come back on the next load.
            if e['start'] <= due <= now and not db.execute('SELECT 1 FROM expense_skips WHERE recurring_id=? AND period=?',(e['id'],period)).fetchone():
                db.execute('INSERT OR IGNORE INTO expenses(recurring_id,period,name,category,amount,due,notes) VALUES(?,?,?,?,?,?,?)',
                           (e['id'],period,e['name'],e['category'],e['amount'],due,e['notes']))

def generate_group(db,g,end):
    for due in billing_dates(g['billing_anchor'] or g['start'],end):
        if g['billing_after'] and due<=g['billing_after']:
            continue
        if not db.execute("SELECT 1 FROM invoices WHERE group_id=? AND due=? AND period!='opening'",(g['id'],due)).fetchone():
            db.execute('INSERT OR IGNORE INTO invoices(group_id,period,due,amount,label) VALUES(?,?,?,?,?)',
                       (g['id'],'30d:'+due,due,g['amount'],'اشتراك 30 يوم'))

def billing_dates(start,end):
    current=date.fromisoformat(start)
    last=date.fromisoformat(end)
    while current<=last:
        yield current.isoformat()
        current+=timedelta(days=30)

def next_due(group):
    if not group['active']:
        return None
    anchor=date.fromisoformat(group['billing_anchor'] or group['start'])
    current=max(date.fromisoformat(today()),date.fromisoformat(group['billing_after'] or today()))
    if anchor>current:
        return anchor.isoformat()
    return (anchor+timedelta(days=30*((current-anchor).days//30+1))).isoformat()

def amount(value, zero=False):
    try:
        d = Decimal(str(value))
        if not d.is_finite() or d < 0 or (not zero and d == 0) or d > 1000000 or d*1000 != (d*1000).to_integral_value():
            raise ValueError()
        return int(d*1000)
    except (InvalidOperation, ValueError):
        raise ValueError('أدخل مبلغًا صحيحًا بالدينار، حتى 3 منازل عشرية')

def valid_date(value):
    try:
        d = date.fromisoformat(str(value))
        if d.year < 2000 or d.year > 2100:
            raise ValueError()
        return d.isoformat()
    except ValueError:
        raise ValueError('التاريخ غير صحيح')

def text(data,key,required=False):
    value=str(data.get(key,'')).strip()
    if len(value)>2000 or (required and not value):
        raise ValueError('يرجى تعبئة البيانات المطلوبة')
    return value

def drop_receipt(db,rid):
    db.execute('DELETE FROM receipts WHERE id=? AND NOT EXISTS(SELECT 1 FROM payments WHERE receipt_id=?) AND NOT EXISTS(SELECT 1 FROM expenses WHERE receipt_id=?)',(rid,rid,rid))

def receipt(db,data,table='receipts'):
    value=data.get('receipt')
    if not value:
        return None
    try:
        prefix, encoded=value.split(',',1)
        mime=prefix.split(':')[1].split(';')[0]
        if mime not in ('image/png','image/jpeg','image/webp'):
            raise ValueError()
        body=base64.b64decode(encoded,validate=True)
        if len(body)>3*1024*1024:
            raise ValueError()
        return db.execute(f'INSERT INTO {table}(mime,body) VALUES(?,?)',(mime,body)).lastrowid
    except (ValueError,IndexError):
        raise ValueError('الصورة يجب أن تكون PNG أو JPG أو WebP وحجمها أقل من 3 ميجابايت')

class SiteParser(HTMLParser):
    """Expose text and public URL attributes while preserving original markup."""
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source=source
        self.lines=source.splitlines(keepends=True)
        self.offsets=[0]
        for line in self.lines:
            self.offsets.append(self.offsets[-1]+len(line))
        self.entries=[]
        self.blocked=[]
        self.tag=''
        self.feed(source)

    def position(self):
        line,col=self.getpos()
        return self.offsets[line-1]+col

    def add(self,start,end,value,kind):
        key=hashlib.sha256((str(start)+':'+value).encode()).hexdigest()[:24]
        self.entries.append(dict(key=key,start=start,end=end,value=value,kind=kind))

    def handle_starttag(self,tag,attrs):
        self.tag=tag
        if tag in ('script','style','svg'):
            self.blocked.append(tag)
        if self.blocked:
            return
        import re
        raw=self.get_starttag_text()
        for m in re.finditer(r'''\b(href|src|content)\s*=\s*(["'])(.*?)\2''',raw,re.S|re.I):
            attr=m.group(1).lower()
            if (tag=='a' and attr=='href') or (tag=='img' and attr=='src') or (tag=='meta' and attr=='content' and dict(attrs).get('name')=='description'):
                self.add(self.position()+m.start(3),self.position()+m.end(3),m.group(3),'image' if attr=='src' else 'link' if attr=='href' else 'description')

    def handle_endtag(self,tag):
        if self.blocked and self.blocked[-1]==tag:
            self.blocked.pop()

    def handle_data(self,data):
        if not self.blocked and data.strip():
            self.add(self.position(),self.position()+len(data),data,'text')

def migrate_site(db):
    """Move edits made in the first version of the editor to the new format, once."""
    if db.execute("SELECT 1 FROM settings WHERE key='site_v2'").fetchone():
        return
    overrides=dict(db.execute('SELECT key,value FROM site_content').fetchall())
    if overrides and not db.execute('SELECT 1 FROM site_versions').fetchone():
        try:
            state=site_editor.migrate(overrides,SiteParser((ROOT/'index.html').read_text(encoding='utf-8')).entries)
            save_version(db,state)
        except ValueError:
            return
    db.execute("INSERT INTO settings VALUES('site_v2','1')")

def save_version(db,state):
    db.execute('INSERT INTO site_versions(saved,data) VALUES(?,?)',(datetime.now(TZ).strftime('%Y-%m-%d %H:%M'),json.dumps(state,ensure_ascii=False)))
    db.execute('DELETE FROM site_versions WHERE id NOT IN (SELECT id FROM site_versions ORDER BY id DESC LIMIT 40)')

def published(db):
    row=db.execute('SELECT data FROM site_versions ORDER BY id DESC LIMIT 1').fetchone()
    return json.loads(row['data']) if row else dict(site_editor.EMPTY)

def draft(db):
    row=db.execute('SELECT rev,data FROM site_draft').fetchone()
    return (row['rev'],json.loads(row['data'])) if row else (0,published(db))

def set_draft(db,state,rev=None):
    current=draft(db)[0]
    if rev is not None and rev!=current:
        raise ValueError('المحتوى مفتوح بصفحة ثانية وتغيّر هناك. حدّث الصفحة وكمّل من آخر نسخة')
    db.execute('INSERT OR REPLACE INTO site_draft VALUES(1,?,?)',(current+1,json.dumps(state,ensure_ascii=False)))
    return current+1

# Public pages: only our own scripts plus the one inline snippet in <head>.
INLINE_SCRIPT="document.documentElement.classList.add('js');"
PUBLIC_CSP=("default-src 'self'; script-src 'self' 'sha256-"+base64.b64encode(hashlib.sha256(INLINE_SCRIPT.encode()).digest()).decode()+"'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; "
            "img-src 'self' data: https: http:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")

EDIT_CSP=PUBLIC_CSP.replace("frame-ancestors 'none'","frame-ancestors 'self'").replace(PUBLIC_CSP.split('; ')[1],"script-src 'none'")
EDIT_STYLE='''<style>*,*::before,*::after{animation:none!important;transition:none!important}
html{scroll-behavior:auto!important}body{cursor:default}.demo-panel[hidden]{display:grid!important}.bg-aurora,.bg-grid,#matrix,.cursor-glow{pointer-events:none!important}
.cz .a,.cz .b{position:static!important;opacity:1!important;transform:none!important}.cz .b{margin-top:6px;color:#BBF7D0}
[data-dc-t],[data-dc-a],[data-dc-img],[data-dc-item]:not([data-dc-section]){cursor:pointer}
[data-dc-t]:hover,[data-dc-img]:hover{outline:2px dashed #facc15!important;outline-offset:3px}
[data-dc-on]{outline:3px solid #facc15!important;outline-offset:4px}
[data-dc-hidden]{opacity:.32!important;filter:grayscale(1)!important}
[data-dc-section][data-dc-hidden]{max-height:150px;overflow:hidden!important;border:2px dashed #f87171}
@media(min-width:900px){.hero-fallback{margin:auto}}</style>'''

class Handler(SimpleHTTPRequestHandler):
    extensions_map={**SimpleHTTPRequestHandler.extensions_map,'.webmanifest':'application/manifest+json'}
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(ROOT),**kwargs)

    def log_message(self, format, *args):
        # Do not log credentials, session cookies or request bodies.
        pass

    def end_headers(self):
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','same-origin')
        editing=self.path.startswith('/site-preview/')
        self.send_header('X-Frame-Options','SAMEORIGIN' if editing else 'DENY')
        self.send_header('Strict-Transport-Security','max-age=31536000')
        if self.path.startswith(('/admin','/api')):
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Robots-Tag','noindex, nofollow')
            self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data: https:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        elif editing:
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Robots-Tag','noindex, nofollow')
            self.send_header('Content-Security-Policy',EDIT_CSP if self.path.endswith('?edit') else PUBLIC_CSP)
        else:
            self.send_header('Content-Security-Policy',PUBLIC_CSP)
        super().end_headers()

    def list_directory(self,path):
        # Never expose folder contents.
        self.send_error(404)
        return None

    def reply(self,status,data,headers=None):
        body=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        for k,v in (headers or {}).items():
            self.send_header(k,v)
        self.end_headers()
        self.wfile.write(body)

    def auth(self,db):
        c=cookies.SimpleCookie()
        try:
            c.load(self.headers.get('Cookie',''))
            token=c['dc_admin'].value
        except (KeyError,cookies.CookieError):
            return None
        return db.execute('SELECT * FROM sessions WHERE token=? AND expires>?',
                          (hashlib.sha256(token.encode()).hexdigest(),int(time.time()))).fetchone()

    def do_GET(self):
        path=unquote(self.path.split('?')[0])
        if '..' in path.split('/') or '\\' in path:
            return self.send_error(404)
        if path=='/health':
            return self.reply(200,{'ok':True})
        if path.startswith('/api/'):
            with connect() as db:
                session=self.auth(db)
                if path=='/api/session':
                    configured=bool(db.execute("SELECT 1 FROM settings WHERE key='password'").fetchone())
                    return self.reply(200,{'authenticated':bool(session),'configured':configured,'csrf':session['csrf'] if session else None,'today':today()})
                if not session:
                    return self.reply(401,{'error':'يرجى تسجيل الدخول'})
                if path=='/api/state':
                    generate(db)
                    db.commit()
                    data={table:[dict(r) for r in db.execute('SELECT * FROM '+table)] for table in ('groups','invoices','payments','expenses','recurring')}
                    for g in data['groups']:
                        g['next_due']=next_due(g)
                    return self.reply(200,dict(data,today=today()))
                if path=='/api/site':
                    rev,state=draft(db)
                    return self.reply(200,{'rev':rev,'state':state,'changed':state!=published(db),
                        'entries':{page:site_editor.entries(page,state) for page in ('index','guide','script')},
                        'versions':[dict(r) for r in db.execute('SELECT id,saved FROM site_versions ORDER BY id DESC')],
                        'defaults':{'phone':site_editor.PHONE,'color':site_editor.COLOR}})
                if path.startswith('/api/receipts/'):
                    r=db.execute('SELECT * FROM receipts WHERE id=?',(path.rsplit('/',1)[-1],)).fetchone()
                    if r:
                        self.send_response(200)
                        self.send_header('Content-Type',r['mime'])
                        self.send_header('Content-Length',str(len(r['body'])))
                        self.end_headers()
                        return self.wfile.write(r['body'])
                return self.reply(404,{'error':'غير موجود'})
        if path.startswith('/site-preview/'):
            return self.preview(path[len('/site-preview/'):])
        if path.startswith('/media/'):
            with connect() as db:
                image=db.execute('SELECT mime,body FROM site_images WHERE id=?',(path[7:],)).fetchone() if path[7:].isdecimal() else None
            if not image:
                return self.send_error(404)
            return self.content(image['body'],image['mime'],'public, max-age=31536000, immutable')
        content=self.site_file({'/':'index.html','/guide':'guide.html'}.get(path,path[1:]),published)
        if content:
            return self.content(*content)
        if path=='/admin':
            self.send_response(308)
            self.send_header('Location','/admin/')
            self.send_header('Content-Length','0')
            self.end_headers()
            return
        if path.rstrip('/')=='/admin':
            self.path='/admin/index.html'
        elif path.startswith('/admin/'):
            if path not in ('/admin/index.html','/admin/app.js','/admin/editor.js','/admin/style.css','/admin/sw.js','/admin/manifest.webmanifest'):
                return self.send_error(404)
        elif path not in ('/','/index.html','/guide','/guide.html','/404.html','/robots.txt','/sitemap.xml','/site.webmanifest') and not path.startswith(('/css/','/js/','/assets/')):
            return self.send_error(404)
        if path=='/guide':
            self.path='/guide.html'
        return super().do_GET()

    def content(self,body,mime,cache='no-cache'):
        tag='"'+hashlib.sha256(body).hexdigest()[:20]+'"'
        fresh=cache!='no-store' and self.headers.get('If-None-Match')==tag
        self.send_response(304 if fresh else 200)
        if cache!='no-store':
            self.send_header('ETag',tag)
            self.send_header('Cache-Control',cache)
        if not fresh:
            self.send_header('Content-Type',mime)
            self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        if not fresh and self.command!='HEAD':
            self.wfile.write(body)

    def site_file(self,name,source,edit=False):
        """A page, script or style with the owner's edits applied."""
        if name not in ('index.html','guide.html','js/main.js','css/style.css'):
            return None
        with connect() as db:
            state=source(db)
        if name=='js/main.js':
            return site_editor.render_script(state).encode(),'text/javascript; charset=utf-8'
        if name=='css/style.css':
            return site_editor.render_style(state).encode(),'text/css; charset=utf-8'
        return site_editor.render_page(name[:-5],state,edit).encode(),'text/html; charset=utf-8'

    def preview(self,name):
        with connect() as db:
            if not self.auth(db):
                return self.send_error(404)
        if name.startswith('assets/'):
            self.path='/'+name
            return super().do_GET()
        edit=self.path.endswith('?edit')
        content=self.site_file(name,lambda db:draft(db)[1],edit)
        if not content:
            return self.send_error(404)
        body,mime=content
        if edit:
            body=body.replace(b'</head>',EDIT_STYLE.encode()+b'</head>',1)
        self.content(body,mime,'no-store')

    def do_HEAD(self):
        path=unquote(self.path.split('?')[0])
        content=self.site_file({'/':'index.html','/guide':'guide.html'}.get(path,path[1:]),published)
        if content:
            return self.content(*content)
        if path.startswith(('/api','/admin','/site-preview','/media')) or not path.startswith('/assets/') and path not in ('/404.html','/robots.txt','/sitemap.xml','/site.webmanifest'):
            return self.send_error(404)
        return super().do_HEAD()

    def do_POST(self):
        try:
            length=int(self.headers.get('Content-Length','0'))
            if length<=0 or length>4500000 or self.headers.get_content_type()!='application/json':
                return self.reply(400,{'error':'الطلب غير صالح'})
            data=json.loads(self.rfile.read(length))
            if not isinstance(data,dict):
                raise ValueError('الطلب غير صالح')
            with connect() as db:
                if self.path=='/api/login':
                    return self.login(db,data)
                session=self.auth(db)
                if not session:
                    return self.reply(401,{'error':'يرجى تسجيل الدخول'})
                if not hmac.compare_digest(self.headers.get('X-CSRF-Token',''),session['csrf']):
                    return self.reply(403,{'error':'حدّث الصفحة وحاول مرة ثانية'})
                generate(db)
                result=self.mutate(db,data)
                db.commit()
                return self.reply(200,{'ok':True,**(result or {})})
        except (ValueError,KeyError,TypeError) as exc:
            return self.reply(400,{'error':str(exc) if isinstance(exc,ValueError) else 'البيانات غير مكتملة'})
        except sqlite3.IntegrityError:
            return self.reply(400,{'error':'البيانات غير صالحة أو الدفعة مسجلة سابقًا'})
        except Exception:
            return self.reply(500,{'error':'تعذّر حفظ العملية. حاول مرة ثانية'})

    def login(self,db,data):
        now=int(time.time())
        # Use the connection peer, not an untrusted forwarding header.
        ip=self.client_address[0]
        attempt=db.execute('SELECT * FROM attempts WHERE ip=?',(ip,)).fetchone()
        if attempt and attempt['expires']>now and attempt['count']>=10:
            return self.reply(429,{'error':'محاولات كثيرة، حاول بعد 15 دقيقة'})
        settings=dict(db.execute('SELECT key,value FROM settings').fetchall())
        if not settings.get('password'):
            return self.reply(503,{'error':'يلزم ضبط ADMIN_PASSWORD من إعدادات الاستضافة أولًا (6 خانات على الأقل)'})
        if not hmac.compare_digest(password_hash(str(data.get('password','')),settings['salt']),settings['password']):
            count=attempt['count']+1 if attempt and attempt['expires']>now else 1
            db.execute('INSERT OR REPLACE INTO attempts VALUES(?,?,?)',(ip,count,now+900))
            db.commit()
            return self.reply(401,{'error':'كلمة المرور غير صحيحة'})
        db.execute('DELETE FROM attempts WHERE ip=?',(ip,))
        db.execute('DELETE FROM sessions WHERE expires<=?',(now,))
        token=secrets.token_urlsafe(32)
        csrf=secrets.token_urlsafe(32)
        db.execute('INSERT INTO sessions VALUES(?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),csrf,now+43200))
        db.commit()
        secure='; Secure' if self.headers.get('X-Forwarded-Proto','https')=='https' else ''
        return self.reply(200,{'csrf':csrf},{'Set-Cookie':f'dc_admin={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200{secure}'})

    def mutate(self,db,d):
        path=self.path
        if path=='/api/logout':
            db.execute('DELETE FROM sessions WHERE token=?',(self.auth(db)['token'],))
        elif path=='/api/password/change':
            settings=dict(db.execute('SELECT key,value FROM settings').fetchall())
            current=str(d.get('current_password',''))
            new=str(d.get('new_password',''))
            if not hmac.compare_digest(password_hash(current,settings['salt']),settings['password']):
                raise ValueError('كلمة المرور الحالية غير صحيحة')
            if len(new)<6 or len(new)>256:
                raise ValueError('كلمة المرور الجديدة يجب أن تكون من 6 إلى 256 خانة')
            if new!=str(d.get('confirm_password','')):
                raise ValueError('تأكيد كلمة المرور غير مطابق')
            salt=secrets.token_hex(16)
            db.executemany('UPDATE settings SET value=? WHERE key=?',[(salt,'salt'),(password_hash(new,salt),'password')])
            db.execute('DELETE FROM sessions')
        elif path=='/api/groups':
            start=valid_date(d['start'])
            gid=db.execute('INSERT INTO groups(name,owner,phone,session,amount,start,day,notes,billing_anchor) VALUES(?,?,?,?,?,?,?,?,?)',
                (text(d,'name',True),text(d,'owner'),text(d,'phone'),text(d,'session'),amount(d['amount'],True),start,int(start[-2:]),text(d,'notes'),start)).lastrowid
            opening=amount(d.get('opening',0),True)
            if opening:
                db.execute('INSERT INTO invoices(group_id,period,due,amount,label) VALUES(?,?,?,?,?)',(gid,'opening',start,opening,'رصيد سابق'))
            generate(db)
        elif path=='/api/groups/update':
            g=db.execute('SELECT * FROM groups WHERE id=?',(int(d['id']),)).fetchone()
            if not g:
                raise ValueError('القروب غير موجود')
            active=1 if d.get('active') else 0
            start=valid_date(d.get('start',g['start']))
            recalculate=d.get('recalculate') in (True,1,'on')
            changed_start=start!=g['start']
            after=g['billing_after']
            anchor=g['billing_anchor'] or g['start']
            if recalculate:
                db.execute("DELETE FROM invoices WHERE group_id=? AND period!='opening'",(g['id'],))
                anchor,after=start,None
            elif changed_start:
                last_due=db.execute("SELECT MAX(due) FROM invoices WHERE group_id=? AND period!='opening'",(g['id'],)).fetchone()[0]
                after=max(today(),last_due or today())
                anchor=start
            elif active and not g['active']:
                anchor,after=today(),None
            owner=text(d,'owner') if 'owner' in d else g['owner']
            phone=text(d,'phone') if 'phone' in d else g['phone']
            db.execute('UPDATE groups SET name=?,owner=?,phone=?,session=?,amount=?,active=?,start=?,billing_anchor=?,billing_after=?,notes=? WHERE id=?',
                (text(d,'name',True),owner,phone,text(d,'session'),amount(d['amount'],True),active,start,anchor,after,text(d,'notes'),g['id']))
            if 'opening' in d:
                opening=amount(d['opening'],True)
                db.execute("DELETE FROM invoices WHERE group_id=? AND period='opening'",(g['id'],))
                if opening:
                    db.execute('INSERT INTO invoices(group_id,period,due,amount,label) VALUES(?,?,?,?,?)',(g['id'],'opening',start,opening,'رصيد سابق'))
            if recalculate:
                generate_group(db,db.execute('SELECT * FROM groups WHERE id=?',(g['id'],)).fetchone(),today())
            generate(db)
        elif path=='/api/groups/delete':
            g=db.execute('SELECT * FROM groups WHERE id=?',(int(d['id']),)).fetchone()
            if not g or text(d,'confirm_name')!=g['name']:
                raise ValueError('اكتب اسم القروب كما هو لتأكيد الحذف')
            receipts=[r[0] for r in db.execute('SELECT receipt_id FROM payments WHERE group_id=? AND receipt_id IS NOT NULL',(g['id'],))]
            db.execute('DELETE FROM payments WHERE group_id=?',(g['id'],))
            db.execute('DELETE FROM invoices WHERE group_id=?',(g['id'],))
            db.execute('DELETE FROM groups WHERE id=?',(g['id'],))
            for rid in receipts:
                drop_receipt(db,rid)
        elif path=='/api/payments':
            paid=valid_date(d['date'])
            if paid>today():
                raise ValueError('تاريخ الدفعة لا يكون في المستقبل')
            key=text(d,'request_key',True)
            if db.execute('SELECT 1 FROM payments WHERE request_key=?',(key,)).fetchone():
                return
            db.execute('INSERT INTO payments(group_id,amount,date,notes,receipt_id,request_key) VALUES(?,?,?,?,?,?)',
                (int(d['group_id']),amount(d['amount']),paid,text(d,'notes'),receipt(db,d),key))
        elif path=='/api/expenses':
            due=valid_date(d['due'])
            paid=valid_date(d['paid']) if d.get('paid') else None
            if paid and paid>today():
                raise ValueError('تاريخ الدفع لا يكون في المستقبل')
            values=(text(d,'name',True),text(d,'category'),amount(d['amount']),due,text(d,'notes'))
            rid=None
            if d.get('recurring'):
                rid=db.execute('INSERT INTO recurring(name,category,amount,start,day,notes) VALUES(?,?,?,?,?,?)',
                    (values[0],values[1],values[2],due,int(due[-2:]),values[4])).lastrowid
            db.execute('INSERT INTO expenses(recurring_id,period,name,category,amount,due,paid,notes,receipt_id) VALUES(?,?,?,?,?,?,?,?,?)',
                (rid,due[:7] if rid else None,values[0],values[1],values[2],due,paid,values[4],receipt(db,d)))
        elif path=='/api/expenses/pay':
            paid=valid_date(d['paid'])
            if paid>today():
                raise ValueError('تاريخ الدفع لا يكون في المستقبل')
            cur=db.execute('UPDATE expenses SET paid=?,receipt_id=COALESCE(?,receipt_id) WHERE id=? AND paid IS NULL',
                (paid,receipt(db,d),int(d['id'])))
            if not cur.rowcount:
                raise ValueError('المصروف مدفوع أو غير موجود')
        elif path=='/api/expenses/update':
            e=db.execute('SELECT * FROM expenses WHERE id=?',(int(d['id']),)).fetchone()
            if not e:
                raise ValueError('المصروف غير موجود')
            due=valid_date(d['due'])
            paid=valid_date(d['paid']) if d.get('paid') else None
            if paid and paid>today():
                raise ValueError('تاريخ الدفع لا يكون في المستقبل')
            rid=receipt(db,d) or (None if d.get('remove_receipt') else e['receipt_id'])
            db.execute('UPDATE expenses SET name=?,category=?,amount=?,due=?,paid=?,notes=?,receipt_id=? WHERE id=?',
                (text(d,'name',True),text(d,'category'),amount(d['amount']),due,paid,text(d,'notes'),rid,e['id']))
            if e['receipt_id'] and e['receipt_id']!=rid:
                drop_receipt(db,e['receipt_id'])
        elif path=='/api/expenses/delete':
            e=db.execute('SELECT * FROM expenses WHERE id=?',(int(d['id']),)).fetchone()
            if not e:
                raise ValueError('المصروف غير موجود')
            if e['recurring_id']:
                db.execute('INSERT OR IGNORE INTO expense_skips VALUES(?,?)',(e['recurring_id'],e['period']))
            db.execute('DELETE FROM expenses WHERE id=?',(e['id'],))
            if e['receipt_id']:
                drop_receipt(db,e['receipt_id'])
        elif path=='/api/recurring/update':
            day=int(d['day'])
            if not 1<=day<=31:
                raise ValueError('يوم الاستحقاق يكون من 1 إلى 31')
            # Only months created from now on use the new values.
            cur=db.execute('UPDATE recurring SET name=?,category=?,amount=?,day=?,notes=? WHERE id=?',
                (text(d,'name',True),text(d,'category'),amount(d['amount']),day,text(d,'notes'),int(d['id'])))
            if not cur.rowcount:
                raise ValueError('المصروف غير موجود')
        elif path=='/api/recurring/delete':
            rid=int(d['id'])
            # Months already recorded stay in the accounts as ordinary expenses.
            db.execute('UPDATE expenses SET recurring_id=NULL,period=NULL WHERE recurring_id=?',(rid,))
            db.execute('DELETE FROM expense_skips WHERE recurring_id=?',(rid,))
            if not db.execute('DELETE FROM recurring WHERE id=?',(rid,)).rowcount:
                raise ValueError('المصروف غير موجود')
        elif path=='/api/recurring/stop':
            db.execute('UPDATE recurring SET active=0 WHERE id=?',(int(d['id']),))
        elif path=='/api/site/draft':
            state=site_editor.validate(d.get('state'))
            return {'rev':set_draft(db,state,d.get('rev')),'changed':state!=published(db)}
        elif path=='/api/site/publish':
            rev,state=draft(db)
            if d.get('rev')!=rev:
                raise ValueError('المحتوى تغيّر بصفحة ثانية. حدّث الصفحة وراجع التعديلات قبل النشر')
            if state!=published(db):
                if not db.execute('SELECT 1 FROM site_versions').fetchone():
                    save_version(db,site_editor.EMPTY)
                save_version(db,site_editor.validate(state))
        elif path=='/api/site/restore':
            if d.get('id') is None:
                state=published(db)
            else:
                row=db.execute('SELECT data FROM site_versions WHERE id=?',(int(d['id']),)).fetchone()
                if not row:
                    raise ValueError('النسخة غير موجودة')
                state=site_editor.validate(json.loads(row['data']))
            set_draft(db,state)
        elif path=='/api/site/image':
            image=receipt(db,{'receipt':d.get('image')},'site_images')
            if not image:
                raise ValueError('اختر صورة')
            return {'url':f'/media/{image}'}
        else:
            raise ValueError('العملية غير موجودة')

def main():
    init()
    server=ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','80'))),Handler)
    server.serve_forever()

if __name__=='__main__':
    main()
