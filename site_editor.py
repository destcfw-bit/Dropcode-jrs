"""Visual site editor: turns the shipped HTML/JS/CSS into editable content.

The files in the repository stay the source of truth. Edits are one JSON state:
  texts  {key: value}      text, links, images and form values
  lists  {key: [item ids]} order; "!" = hidden, "~abcd" = a copy of an original
  phone, color             site-wide settings
"""
import colorsys
import hashlib
import json
import re
from functools import lru_cache
from html import escape, unescape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).parent
PAGES = {'index': 'index.html', 'guide': 'guide.html'}
PHONE = '962794444120'
PHONE_TEXT = '+962 7 9444 4120'
COLOR = '#22C55E'
ORIGIN = 'https://info.dropcodejo.com'
VOID = {'area','base','br','col','embed','hr','img','input','link','meta','source','track','wbr'}
OPAQUE = {'script','style','svg','canvas'}
# Filled in by js/main.js while the page runs, so editing the markup has no effect.
RUNTIME = {'gsim-gname','gsim-rkick','k-count','k-units','k-total'}
# Structure that scripts rely on: texts stay editable, items cannot be moved.
FIXED = {'gsim','demo-tabs','cube-stage','mini-site','terminal-bar','shell-in','menu-toggle','wordmark','mock-browser','mock-bars','cta-rain','footer-giant','mq-track','bg-aurora','chaos-toggle','gal-nav','cz','brand'}
IMAGE_BOXES = {'proj-art','g-shot'}
ITEM_TAGS = {'li','article','a','div','label','option','tr','details','button','fieldset','section'}
EMPTY = {'texts': {}, 'lists': {}, 'phone': '', 'color': ''}
KEY = re.compile(r'^([0-9a-f]{16})((?:~[0-9a-z]{4}){0,4})$')
ITEM = re.compile(r'^(!?)(\d{1,3})(~[0-9a-z]{4})?$')
LEGACY_ATTR = {('a','href'): 'link', ('img','src'): 'image'}


class Node:
    def __init__(self, tag, attrs, start, open_end, parent):
        self.tag, self.attrs, self.start, self.open_end, self.parent = tag, attrs, start, open_end, parent
        self.close_start = self.end = open_end
        self.children = []
        self.classes = (attrs.get('class') or '').split()
        self.key = self.list_key = None
        self.values = []      # (start, end, key, kind, default)
        self.items = {}       # id(child) -> original index

class Text:
    def __init__(self, start, end):
        self.start, self.end, self.key, self.default = start, end, None, ''


class Tree(HTMLParser):
    def __init__(self, source, page):
        super().__init__(convert_charrefs=False)
        self.source, self.page = source, page
        self.offsets = [0]
        for line in source.split('\n'):
            self.offsets.append(self.offsets[-1] + len(line) + 1)
        self.root = self.current = Node('#root', {}, 0, 0, None)
        self.feed(source)
        self.close()
        self.root.close_start = self.root.end = len(source)
        self.seen = {}
        self.known = {}       # key -> kind
        self.sizes = {}       # list key -> (item count, may be copied)
        self.index(self.root, False, False)

    def pos(self):
        line, col = self.getpos()
        return self.offsets[line-1] + col

    def handle_starttag(self, tag, attrs):
        start = self.pos()
        node = Node(tag, dict(attrs), start, start + len(self.get_starttag_text()), self.current)
        self.current.children.append(node)
        if tag not in VOID:
            self.current = node

    def handle_startendtag(self, tag, attrs):
        start = self.pos()
        self.current.children.append(Node(tag, dict(attrs), start, start + len(self.get_starttag_text()), self.current))

    def handle_endtag(self, tag):
        node = self.current
        while node.parent and node.tag != tag:
            node = node.parent
        if not node.parent:
            return
        node.close_start = self.pos()
        node.end = self.source.index('>', node.close_start) + 1
        self.current = node.parent

    def text(self, length):
        start, siblings = self.pos(), self.current.children
        if siblings and isinstance(siblings[-1], Text) and siblings[-1].end == start:
            siblings[-1].end = start + length
        else:
            siblings.append(Text(start, start + length))

    def handle_data(self, data):
        self.text(len(data))

    def handle_entityref(self, name):
        end = self.pos() + len(name) + 1
        self.text(len(name) + 1 + (self.source[end:end+1] == ';'))

    def handle_charref(self, name):
        end = self.pos() + len(name) + 2
        self.text(len(name) + 2 + (self.source[end:end+1] == ';'))

    def make_key(self, kind, value, shared=False):
        base = f'{self.page}|{kind}|{value}'
        count = 0 if shared else self.seen.get(base, 0)
        self.seen[base] = count + 1
        return hashlib.sha256(f'{base}|{count}'.encode()).hexdigest()[:16]

    def attribute(self, node, name, kind, shared=False):
        raw = self.source[node.start:node.open_end]
        m = re.search(r'\s' + name + r'\s*=\s*"([^"]*)"', raw, re.I)
        if m:
            value = unescape(m.group(1))
            key = self.make_key(kind, value, shared)
            self.known[key] = kind
            node.values.append((node.start + m.start(1), node.start + m.end(1), key, kind, value))

    def index(self, node, fixed, marquee):
        fixed = fixed or bool(FIXED & set(node.classes))
        marquee = marquee or 'mq-track' in node.classes
        if node.tag == 'meta':
            name = node.attrs.get('name') or node.attrs.get('property') or ''
            if name in ('description','og:title','og:description','twitter:title','twitter:description'):
                self.attribute(node, 'content', 'meta', True)
            elif name in ('og:image','twitter:image'):
                self.attribute(node, 'content', 'image', True)
        elif node.tag == 'a':
            self.attribute(node, 'href', 'link')
        elif node.tag == 'img':
            self.attribute(node, 'src', 'image')
        elif node.tag in ('input','textarea'):
            self.attribute(node, 'placeholder', 'placeholder')
            if node.attrs.get('type') in ('radio','checkbox'):
                self.attribute(node, 'value', 'value')
        if IMAGE_BOXES & set(node.classes):
            node.key = self.make_key('box', node.classes[0])
            self.known[node.key] = 'image'
        if node.tag in OPAQUE or RUNTIME & set(node.classes) or node.attrs.get('id') == 'year':
            return
        elements = [c for c in node.children if isinstance(c, Node)]
        items = []
        if node.tag == 'main':
            items = elements
        elif not fixed and len(elements) > 1:
            runs, signature = [], None
            for child in elements:
                current = (child.tag, re.sub(r'-[a-z]$', '', child.classes[0]) if child.classes else '')
                if current == signature:
                    runs[-1].append(child)
                else:
                    runs.append([child])
                signature = current
            items = max(runs, key=len)
            if len(items) < 2 or items[0].tag not in ITEM_TAGS or 'demo-panel' in items[0].classes:
                items = []
        if items and any(isinstance(c, Text) and items[0].end <= c.start < items[-1].start and self.source[c.start:c.end].strip() for c in node.children):
            items = []
        if items:
            path = '/'.join(c.tag + '.' + '.'.join(c.classes[:1]) + '#' + (c.attrs.get('id') or '') for c in self.ancestry(node))
            node.list_key = self.make_key('list', path)
            node.items = {id(c): i for i, c in enumerate(items)}
            self.sizes[node.list_key] = (len(items), node.tag != 'main')
        for child in node.children:
            if isinstance(child, Text):
                raw = self.source[child.start:child.end]
                if raw.strip() and node.tag != '#root':
                    child.default = unescape(raw.strip())
                    child.key = self.make_key('text', child.default, marquee)
                    self.known[child.key] = 'text'
            else:
                self.index(child, fixed, marquee)

    @staticmethod
    def ancestry(node):
        chain = []
        while node and node.parent:
            chain.append(node)
            node = node.parent
        return chain[::-1]


@lru_cache(maxsize=4)
def tree(page):
    return Tree((ROOT / PAGES[page]).read_text(encoding='utf-8'), page)


def has_id(node):
    return bool(node.attrs.get('id')) or any(has_id(c) for c in node.children if isinstance(c, Node))

def plain(node):
    if isinstance(node, Text):
        return node.default + ' ' if node.key else ''
    return ''.join(plain(c) for c in node.children)

def first(node, tags):
    for child in node.children:
        if isinstance(child, Node):
            if child.tag in tags:
                return child
            found = first(child, tags)
            if found:
                return found
    return None

def section_name(node):
    if node.tag == 'head':
        return 'جوجل والمشاركة'
    if node.tag == 'header':
        return 'القائمة العلوية'
    if node.tag == 'footer':
        return 'أسفل الصفحة'
    if 'marquee' in node.classes:
        return 'الشريط المتحرك'
    if node.tag in ('section','aside'):
        heading = first(node, ('h1','h2'))
        return re.sub(r'^\d+\s+|\s*_$', '', ' '.join(plain(heading).split())) if heading else 'محتويات الدليل'
    return None


def safe_url(value, kind):
    if any(c in value for c in '\n\r\t\\') or value.startswith('//'):
        return False
    allowed = ('','http','https') if kind == 'image' else ('','http','https','mailto','tel')
    try:
        return urlsplit(value.strip()).scheme.lower() in allowed
    except ValueError:
        return False

def phone_text(phone):
    return f'+962 {phone[3]} {phone[4:8]} {phone[8:]}' if len(phone) == 12 and phone.startswith('962') else '+' + phone

def with_phone(value, state):
    if not state['phone']:
        return value
    return value.replace(PHONE_TEXT, phone_text(state['phone'])).replace(PHONE, state['phone'])

def recolor(value, state):
    """Move the site's green family to the chosen colour, keeping light and depth."""
    if not state['color'] or state['color'].upper() == COLOR:
        return value
    def hls(text):
        return colorsys.rgb_to_hls(*(int(text[i:i+2], 16)/255 for i in (1,3,5)))
    base, target = hls(COLOR), hls(state['color'])
    def shift(rgb):
        h, l, s = colorsys.rgb_to_hls(*(c/255 for c in rgb))
        if s < .05 or not .25 <= h <= .49:
            return rgb
        s = min(1, s * target[2] / base[2])
        return [round(c*255) for c in colorsys.hls_to_rgb((h + target[0] - base[0]) % 1, l, s)]
    value = re.sub(r'(style="--h:)(\d+)"', lambda m: f'{m[1]}{round(int(m[2]) + (target[0] - base[0]) * 360) % 360}"', value)
    value = re.sub(r'#([0-9a-fA-F]{6})\b', lambda m: '#%02X%02X%02X' % tuple(shift([int(m[1][i:i+2], 16) for i in (0,2,4)])), value)
    return re.sub(r'(rgba?\(\s*)(\d+)(\s*,\s*)(\d+)(\s*,\s*)(\d+)', lambda m: '{0}{2}{1}{3}{1}{4}'.format(m[1], ', ', *shift([int(m[2]), int(m[4]), int(m[6])])), value)


class Render:
    def __init__(self, page, state, edit=False):
        self.tree, self.state, self.edit = tree(page), state, edit
        self.source = self.tree.source
        self.entries = []
        self.section = 'عام'
        self.hidden_ids = {c.attrs['id'] for n in [first(self.tree.root, ('main',))] if n
                           for c, item in self.arranged(n, '') if item.startswith('!') and c.attrs.get('id')}

    def value(self, key, default):
        return self.state['texts'].get(key, with_phone(default, self.state))

    def note(self, key, kind, default, value):
        self.entries.append(dict(key=key, kind=kind, value=value, original=with_phone(default, self.state), section=self.section))

    def arranged(self, node, suffix):
        originals = [c for c in node.children if id(c) in node.items]
        order = self.state['lists'].get(node.list_key + suffix, [])
        result, used = [], set()
        for item in order:
            m = ITEM.match(item)
            if m and int(m[2]) < len(originals):
                result.append((originals[int(m[2])], item))
                if not m[3]:
                    used.add(int(m[2]))
        return result + [(c, str(i)) for i, c in enumerate(originals) if i not in used]

    def dead_link(self, node):
        """A menu entry that points to a hidden section."""
        return node.tag == 'li' and any(isinstance(c, Node) and c.tag == 'a' and (c.attrs.get('href') or '')[1:] in self.hidden_ids
                                        and c.attrs['href'].startswith('#') for c in node.children)

    def html(self, node, suffix='', extra='', nav=False):
        previous, name = self.section, section_name(node)
        if name and (node.tag != 'header' or 'site-header' in node.classes) and (node.tag != 'aside' or 'guide-toc' in node.classes):
            self.section = name
        nav = nav or node.tag == 'nav'
        out, cursor, attributes = [], node.start, []
        for start, end, key, kind, default in node.values:
            key += suffix
            value = self.value(key, default)
            if kind == 'image' and node.tag == 'meta' and value.startswith('/'):
                shown = ORIGIN + value
            else:
                shown = value
            self.note(key, kind, default, value)
            attributes.append(key + ':' + kind)
            out += [self.source[cursor:start], self.source[start:end] if shown == default else escape(shown, quote=True)]
            cursor = end
        body = [c for c in node.children]
        texts = [c for c in body if isinstance(c, Text) and c.key]
        if self.edit and node.tag != '#root':
            if attributes:
                extra += f' data-dc-a="{",".join(attributes)}"'
            if texts:
                extra += f' data-dc-t="{",".join(t.key + suffix for t in texts)}"'
            if node.key:
                extra += f' data-dc-img="{node.key + suffix}"'
        close = node.open_end - (2 if self.source[node.start:node.open_end].endswith('/>') else 1)
        if node.tag == '#root':
            out.append(self.source[cursor:node.open_end])
        else:
            out += [self.source[cursor:close], extra, self.source[close:node.open_end]]
        cursor = node.open_end
        image = ''
        if node.key:
            image = self.state['texts'].get(node.key + suffix, '')
            self.note(node.key + suffix, 'image', '', image)
        if image:
            src, alt = escape(image, quote=True), escape(' '.join(plain(node.parent).split())[:80], quote=True)
            if 'proj-art' in node.classes:
                # Logos are shown whole; a blurred copy fills any space around them.
                out.append(f'<img src="{src}" alt="{alt}" loading="lazy" class="proj-logo"><img src="{src}" alt="" aria-hidden="true" loading="lazy" class="proj-fill">')
            else:
                out.append(f'<img src="{src}" alt="{alt}" loading="lazy" style="width:100%;height:100%;object-fit:cover">')
            cursor = node.close_start
            body = []
        placed, inner = False, [c for c in body if id(c) in node.items]
        inside = (inner[0].end, inner[-1].start) if inner else (0, 0)
        for child in body:
            if isinstance(child, Text) and inside[0] <= child.start and child.end <= inside[1]:
                continue      # spacing between items is written with the items
            if id(child) in node.items:
                gap = self.source[cursor:child.start]
                cursor = child.end
                if placed:
                    continue
                placed = True
                originals = [c for c in node.children if id(c) in node.items]
                gaps = [self.source[a.end:b.start] for a, b in zip(originals, originals[1:])] or ['\n']
                rendered = []
                for item_node, item in self.arranged(node, suffix):
                    m = ITEM.match(item)
                    if not self.edit and (m[1] or nav and self.dead_link(item_node)):
                        continue
                    mark = ''
                    if self.edit:
                        mark = f' data-dc-item="{node.list_key + suffix}|{m[2] + (m[3] or "")}|{suffix}"'
                        if m[1]:
                            mark += ' data-dc-hidden'
                        if node.tag == 'main':
                            mark += ' data-dc-section'
                        if node.tag == 'main' or has_id(item_node):
                            mark += ' data-dc-fixed'
                    rendered.append(self.html(item_node, suffix + (m[3] or ''), mark, nav))
                out.append(gap)
                for i, item_html in enumerate(rendered):
                    out += [gaps[min(i, len(gaps)) - 1] if i else '', item_html]
                continue
            out.append(self.source[cursor:child.start])
            cursor = child.end
            if isinstance(child, Text):
                raw = self.source[child.start:child.end]
                if not child.key:
                    out.append(raw)
                    continue
                key = child.key + suffix
                value = self.value(key, child.default)
                self.note(key, 'text', child.default, value)
                if key not in self.state['texts'] and value == child.default:
                    out.append(raw)
                    continue
                left, right = raw[:len(raw)-len(raw.lstrip())], raw[len(raw.rstrip()):]
                out.append(left + (escape(value, quote=False) or ('\u200b' if self.edit else '')) + right)
            else:
                out.append(self.html(child, suffix, '', nav))
        out.append(self.source[cursor:node.end])
        self.section = previous
        return ''.join(out)


def render_page(page, state, edit=False):
    return recolor(with_phone(Render(page, state, edit).html(tree(page).root), state), state)


# --- Texts that live inside js/main.js -------------------------------------
JS_TOKEN = re.compile(r"//[^\n]*|/\*.*?\*/|'((?:[^'\\\n]|\\.)*)'|\"(?:[^\"\\\n]|\\.)*\"", re.S)
ARABIC = re.compile('[\u0600-\u06ff]')

@lru_cache(maxsize=1)
def script_parts():
    source, parts, seen = (ROOT / 'js/main.js').read_text(encoding='utf-8'), [], {}
    for token in JS_TOKEN.finditer(source):
        if token.group(1) is None or not ARABIC.search(token.group(1)):
            continue
        for part in re.finditer(r'[^<>]+(?=<|$)', token.group(1)):
            raw = part.group()
            if not ARABIC.search(raw) or '\\' in raw:
                continue
            value = unescape(raw.strip())
            count = seen[value] = seen.get(value, 0) + 1
            start = token.start(1) + part.start() + len(raw) - len(raw.lstrip())
            parts.append((start, start + len(raw.strip()), hashlib.sha256(f'js|{value}|{count}'.encode()).hexdigest()[:16], value))
    return source, parts

def render_script(state):
    source, parts = script_parts()
    for start, end, key, _ in reversed(parts):
        if key in state['texts']:
            value = re.sub(r'\s+', ' ', re.sub('[<>\u2028\u2029]', ' ', state['texts'][key])).strip()
            source = source[:start] + value.replace('\\', '\\\\').replace("'", "\\'") + source[end:]
    return recolor(with_phone(source, state), state)

def render_style(state):
    return recolor((ROOT / 'css/style.css').read_text(encoding='utf-8'), state)


def entries(page, state):
    if page == 'script':
        return [dict(key=k, kind='text', original=with_phone(v, state), value=state['texts'].get(k, with_phone(v, state)),
                     section='نصوص متحركة: المحاكي والتيرمينال ورسالة الطلب') for _, _, k, v in script_parts()[1]]
    view, result, seen = Render(page, state), [], set()
    view.edit = True          # include hidden items so they can be edited too
    view.html(tree(page).root)
    for e in view.entries:
        if e['key'] not in seen:
            seen.add(e['key'])
            result.append(e)
    return result

def known():
    kinds, sizes = {}, {}
    for page in PAGES:
        kinds.update(tree(page).known)
        sizes.update(tree(page).sizes)
    kinds.update({k: 'text' for _, _, k, _ in script_parts()[1]})
    return kinds, sizes

def validate(data):
    """Return a clean state or raise ValueError. Nothing here can inject markup."""
    if not isinstance(data, dict) or not isinstance(data.get('texts'), dict) or not isinstance(data.get('lists'), dict):
        raise ValueError('بيانات المحتوى غير صحيحة')
    if len(data['texts']) > 5000 or len(data['lists']) > 500:
        raise ValueError('عدد التعديلات أكبر من المسموح')
    kinds, sizes = known()
    clean = json.loads(json.dumps(EMPTY))
    for key, value in data['texts'].items():
        m = KEY.match(key)
        if not m or not isinstance(value, str) or len(value) > 5000:
            raise ValueError('محتوى غير صالح أو أطول من المسموح')
        kind = kinds.get(m[1])
        if not kind:
            continue          # the original was removed from the site files
        if kind in ('image','link') and not safe_url(value, kind):
            raise ValueError('استخدم رابطًا آمنًا للصورة أو الوجهة')
        clean['texts'][key] = value
    for key, items in data['lists'].items():
        m = KEY.match(key)
        if not m or not isinstance(items, list) or len(items) > 80:
            raise ValueError('ترتيب غير صالح أو عدد العناصر أكبر من المسموح')
        if m[1] not in sizes:
            continue
        count, copies = sizes[m[1]]
        seen, kept = set(), []
        for item in items:
            part = ITEM.match(item) if isinstance(item, str) else None
            if not part or (part[3] and not copies) or part[2] + (part[3] or '') in seen:
                raise ValueError('ترتيب غير صالح')
            seen.add(part[2] + (part[3] or ''))
            if int(part[2]) < count:
                kept.append(item)
        clean['lists'][key] = kept
    phone = re.sub(r'\D', '', str(data.get('phone') or ''))
    if phone and not 8 <= len(phone) <= 15:
        raise ValueError('رقم الواتساب غير صحيح. اكتبه مع رمز الدولة، مثل 962791234567')
    color = str(data.get('color') or '')
    if color and not re.match(r'^#[0-9a-fA-F]{6}$', color):
        raise ValueError('اللون غير صحيح')
    clean['phone'] = '' if phone == PHONE else phone
    clean['color'] = '' if color.upper() == COLOR else color
    return clean


def migrate(overrides, legacy_entries):
    """Carry edits saved by the old positional editor over to stable keys."""
    page, texts = tree('index'), {}
    changed = [dict(e, new=overrides[e['key']]) for e in legacy_entries if e['key'] in overrides]
    boxes = []
    def walk(node):
        if node.key:
            boxes.append(node.key)
        for start, end, key, kind, _ in node.values:
            for e in changed:
                if start == e['start']:
                    texts[key] = e['new']
        for child in node.children:
            if isinstance(child, Text):
                inside = [e for e in changed if child.key and child.start <= e['start'] and e['end'] <= child.end]
                if inside:
                    raw = page.source[child.start:child.end]
                    for e in sorted(inside, key=lambda e: -e['start']):
                        raw = raw[:e['start']-child.start] + escape(e['new']) + raw[e['end']-child.start:]
                    texts[child.key] = unescape(raw).strip()
            else:
                walk(child)
    walk(page.root)
    for i, key in enumerate(boxes, 1):
        if overrides.get(f'project-image-{i}'):
            texts[key] = overrides[f'project-image-{i}']
    return validate(dict(EMPTY, texts=texts))
