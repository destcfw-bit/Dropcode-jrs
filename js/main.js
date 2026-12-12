/* Drop Code — lightweight interactions (no dependencies) */
(function () {
  'use strict';

  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = reduceMQ.matches;

  /* ---------- Year ---------- */
  var y = document.getElementById('year');
  if (y) y.textContent = new Date().getFullYear();

  /* ---------- Mobile menu ---------- */
  var toggle = document.getElementById('menuToggle');
  var nav = document.getElementById('nav');
  function setMenu(open) {
    nav.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'إغلاق القائمة' : 'فتح القائمة');
  }
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      setMenu(!nav.classList.contains('open'));
    });
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) setMenu(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setMenu(false);
    });
  }

  /* ---------- Scroll reveal ---------- */
  var reveals = document.querySelectorAll('.reveal');
  if (reduced || !('IntersectionObserver' in window)) {
    reveals.forEach(function (el) { el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var el = entry.target;
        // small stagger for siblings in the same grid
        var parent = el.parentElement;
        var idx = parent ? Array.prototype.indexOf.call(parent.children, el) : 0;
        el.style.setProperty('--d', Math.min(idx, 4) * 90 + 'ms');
        el.classList.add('in');
        io.unobserve(el);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    reveals.forEach(function (el) { io.observe(el); });
  }

  /* ---------- Hero terminal line ---------- */
  var typed = document.getElementById('termTyped');
  var caret = document.getElementById('termCaret');
  var out = document.getElementById('termOut');
  var bar = document.getElementById('termBar');
  var pct = document.getElementById('termPct');
  var ok = document.getElementById('termOk');
  var BLOCKS = 10;

  function renderBar(n) {
    bar.textContent = '■'.repeat(n) + '·'.repeat(BLOCKS - n);
    pct.textContent = (n * 10) + '%';
  }

  function runTerminal() {
    var text = typed.getAttribute('data-text');
    if (reduced) {
      typed.textContent = text;
      caret.style.display = 'none';
      renderBar(BLOCKS);
      out.classList.add('show');
      ok.classList.add('show');
      return;
    }
    var i = 0;
    renderBar(0);
    (function type() {
      typed.textContent = text.slice(0, i);
      if (i < text.length) {
        i++;
        setTimeout(type, 70 + Math.random() * 60);
      } else {
        setTimeout(function () {
          caret.style.display = 'none';
          out.classList.add('show');
          var n = 0;
          var t = setInterval(function () {
            n++;
            renderBar(n);
            if (n >= BLOCKS) {
              clearInterval(t);
              ok.classList.add('show');
            }
          }, 140);
        }, 350);
      }
    })();
  }
  if (typed) setTimeout(runTerminal, 600);

  /* ---------- Bot chat playback (demo tab) ---------- */
  var botChat = document.getElementById('chat');
  var chatTimers = [];
  function playChat() {
    if (!botChat) return;
    var msgs = Array.prototype.slice.call(botChat.querySelectorAll('.msg:not(.typing)'));
    chatTimers.forEach(clearTimeout);
    chatTimers = [];
    var oldTyping = botChat.querySelector('.typing');
    if (oldTyping) oldTyping.remove();
    if (reduced) {
      botChat.classList.remove('playing');
      msgs.forEach(function (m) { m.classList.add('shown'); });
      return;
    }
    botChat.classList.add('playing');
    msgs.forEach(function (m) { m.classList.remove('shown'); });
    var t = 300;
    msgs.forEach(function (m) {
      if (m.classList.contains('in')) {
        chatTimers.push(setTimeout(function () {
          var ty = document.createElement('li');
          ty.className = 'msg typing';
          ty.textContent = '•••';
          botChat.insertBefore(ty, m);
          botChat.scrollTop = botChat.scrollHeight;
        }, t));
        t += 750;
        chatTimers.push(setTimeout(function () {
          var ty = botChat.querySelector('.typing');
          if (ty) ty.remove();
        }, t));
      }
      chatTimers.push(setTimeout(function () {
        m.classList.add('shown');
        botChat.scrollTop = botChat.scrollHeight;
      }, t));
      t += 650;
    });
  }
  var replayBtn = document.getElementById('chatReplay');
  if (replayBtn) replayBtn.addEventListener('click', playChat);

  /* ---------- Demo tabs ---------- */
  document.querySelectorAll('[role="tablist"]').forEach(function (list) {
    var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
    function selectTab(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
      });
      if (focus) tab.focus();
      if (tab.id === 'tab-bot') playChat();
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { selectTab(t); });
      t.addEventListener('keydown', function (e) {
        // RTL: ArrowLeft moves to the next tab visually
        var d = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        selectTab(tabs[(i + d + tabs.length) % tabs.length], true);
      });
    });
  });

  /* ---------- Live WhatsApp group simulator (gsim) ---------- */
  var NUM_E = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
  var NORTH_UNITS = { 15: 3, 20: 4, 25: 4.75, 30: 5.5, 35: 6.25 };
  var GSIM_GROUPS = {
    amman: {
      name: 'مجموعة التوصيل · عمّان',
      kick: 'AMMAN GROUPS — rules',
      rules: [
        { k: '👍', v: '0.25', t: 'دينار لكل راكب' },
        { k: '1️⃣–🔟', v: '× 0.25', t: 'الرقم × ربع دينار' },
        { k: '↶', v: '= 0', t: 'شيل التفاعل = ينلغى' }
      ],
      orders: [
        { cap: 'كابتن أحمد', html: 'طبربور ← الصويفية<br>توصيل · 3 د.أ' },
        { cap: 'كابتن سامر', html: 'خلدا ← الجبيهة<br>توصيل · 2.5 د.أ' },
        { cap: 'كابتن محمود', html: 'ماركا ← الدوار السابع<br>2 ركاب · 4 د.أ' },
        { cap: 'كابتن يزن', html: 'شفا بدران ← العبدلي<br>توصيل · 3.5 د.أ' },
        { cap: 'كابتن أحمد', html: 'تلاع العلي ← مرج الحمام<br>3 ركاب · 5 د.أ' }
      ],
      auto: ['👍', '2️⃣', '👍', '3️⃣'],
      picker: ['👍'].concat(NUM_E),
      calc: function (o, e) {
        var n = e === '👍' ? 1 : NUM_E.indexOf(e) + 1;
        return { amount: n * 0.25, units: 0, pending: false };
      }
    },
    north: {
      name: 'مجموعة العزوة · الشمال',
      kick: 'NORTH GROUPS — rules',
      rules: [
        { k: '💰', v: '15→3 · 20→4 · 25→4.75 · 30→5.5 · 35→6.25', t: 'السعر ← وحدات', wide: true },
        { k: 'u', v: '0.75 | 1', t: 'للوحدة: راكب | أوردر' },
        { k: '👍', v: '✓', t: 'بس 👍 بينعتمد، الأرقام معلّقة' }
      ],
      orders: [
        { cap: 'كابتن محمد', price: 20, kind: 'rider', html: 'السعر 20<br>طلب من إربد إلى عمّان · راكب' },
        { cap: 'كابتن علي', price: 25, kind: 'order', html: 'السعر 25<br>جرش ← إربد · أوردر' },
        { cap: 'كابتن حمزة', price: 15, kind: 'rider', html: 'السعر 15<br>عجلون ← إربد · راكب' },
        { cap: 'كابتن عمر', price: 35, kind: 'order', html: 'السعر 35<br>المفرق ← عمّان · أوردر' },
        { cap: 'كابتن محمد', price: 30, kind: 'rider', html: 'السعر 30<br>الرمثا ← عمّان · راكب' }
      ],
      auto: ['👍', '👍', '3️⃣', '👍'],
      picker: ['👍'].concat(NUM_E),
      calc: function (o, e) {
        if (e !== '👍') return { amount: 0, units: 0, pending: true };
        var units = NORTH_UNITS[o.price];
        var rate = o.kind === 'order' ? 1 : 0.75;
        return { amount: units * rate, units: units, pending: false, rate: rate };
      }
    }
  };

  document.querySelectorAll('[data-gsim]').forEach(function (root) {
    var $ = function (s) { return root.querySelector(s); };
    var chat = $('.gsim-chat'), rows = $('.gsim-rows'), caps = $('.gsim-caps');
    var kCount = $('.k-count'), kTotal = $('.k-total'), kUnits = $('.k-units'), kUnitsBox = $('.k-units-box');
    var postBtn = $('.gsim-post'), flowItems = root.querySelectorAll('.gsim-flow li');
    var group = 'amman', mode = reduced ? 'manual' : 'auto';
    var timers = [], orders = [], clock = 0, nextIdx = 0, visible = false, running = false;
    var SPEED = reduced ? 0 : 1;

    /* wrap the phone in a 3D body: thickness layers, back plate, buttons, glare */
    var phone = $('.gsim-phone');
    if (phone && !phone.parentNode.classList.contains('p3-body')) {
      var stage3 = document.createElement('div');
      stage3.className = 'p3-stage';
      var body3 = document.createElement('div');
      body3.className = 'p3-body';
      phone.parentNode.insertBefore(stage3, phone);
      stage3.appendChild(body3);
      var bits = '';
      for (var L = 1; L <= 12; L++) bits += '<i class="p3-layer" style="--z:' + L + '"></i>';
      bits += '<i class="p3-btn b1"></i><i class="p3-btn b2"></i><i class="p3-btn b3"></i>';
      bits += '<div class="p3-back"><span class="p3-cam"><i></i><i></i><i></i></span><svg viewBox="-2 -4 121 153"><use href="#dc-mark"/></svg><b dir="ltr">DROP CODE</b></div>';
      body3.innerHTML = bits;
      body3.appendChild(phone);
      var glare = document.createElement('div');
      glare.className = 'p3-glare';
      glare.setAttribute('aria-hidden', 'true');
      phone.appendChild(glare);
      var shadow3 = document.createElement('div');
      shadow3.className = 'p3-shadow';
      stage3.appendChild(shadow3);
    }

    /* a reaction flies from the chat into the ledger */
    function flyTo(from, emoji, r) {
      if (reduced || !visible || !from.animate) return;
      var target = r.pending ? rows : kTotal.closest('.kpi');
      var a = from.getBoundingClientRect(), t = target.getBoundingClientRect();
      if (!a.width || t.top > window.innerHeight || t.bottom < 0) return;
      var ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      var dx = t.left + t.width / 2 - ax, dy = t.top + t.height / 2 - ay;
      var f = document.createElement('span');
      f.className = 'gsim-fly';
      f.textContent = emoji;
      f.style.left = ax + 'px';
      f.style.top = ay + 'px';
      document.body.appendChild(f);
      var tr = function (x, y, s, rot) { return 'translate(-50%,-50%) translate(' + x + 'px,' + y + 'px) scale(' + s + ') rotate(' + rot + 'deg)'; };
      f.animate([
        { transform: tr(0, 0, .4, 0), opacity: 0 },
        { transform: tr(dx * .45, dy * .45 - 140, 2, -25), opacity: 1, offset: .45 },
        { transform: tr(dx, dy, .7, 15), opacity: .95 }
      ], { duration: 820, easing: 'cubic-bezier(.45,0,.25,1)' }).onfinish = function () {
        f.remove();
        var p = document.createElement('span');
        p.className = 'gsim-plus' + (r.pending ? ' pend' : '');
        p.setAttribute('dir', 'ltr');
        p.textContent = r.pending ? '⏳ pending' : '+' + fmt(r.amount) + ' JD';
        p.style.left = (t.left + t.width / 2) + 'px';
        p.style.top = (t.top + 8) + 'px';
        document.body.appendChild(p);
        p.animate([
          { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
          { transform: 'translate(-50%,-22px) scale(1.15)', opacity: 1, offset: .25 },
          { transform: 'translate(-50%,-60px) scale(1)', opacity: 0 }
        ], { duration: 1300, easing: 'ease-out' }).onfinish = function () { p.remove(); };
      };
    }

    function later(fn, ms) { var t = setTimeout(fn, ms * SPEED); timers.push(t); return t; }
    function stopTimers() { timers.forEach(clearTimeout); timers = []; running = false; }
    function cfg() { return GSIM_GROUPS[group]; }
    function fmt(n) { return n.toFixed(3); }
    function hhmm() { var m = 42 + clock++; return (10 + Math.floor(m / 60)) + ':' + ('0' + (m % 60)).slice(-2); }
    function scrollChat() { chat.scrollTop = chat.scrollHeight; }
    function flow(n) {
      flowItems.forEach(function (li, i) { li.classList.toggle('on', i < n); });
    }
    function capClass(name) {
      var list = [];
      cfg().orders.forEach(function (o) { if (list.indexOf(o.cap) < 0) list.push(o.cap); });
      var i = list.indexOf(name) % 4;
      return i > 0 ? ' c' + (i + 1) : '';
    }

    function li(cls, html) {
      var el = document.createElement('li');
      el.className = cls;
      el.innerHTML = html; // static, trusted strings only
      chat.appendChild(el);
      scrollChat();
      return el;
    }

    /* ledger */
    function bump(el) {
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
      setTimeout(function () { el.classList.remove('bump'); }, 600);
    }
    function recompute() {
      var count = 0, total = 0, units = 0, per = {};
      orders.forEach(function (o) {
        if (!o.r || o.r.pending) return;
        count++; total += o.r.amount; units += o.r.units;
        per[o.data.cap] = (per[o.data.cap] || 0) + o.r.amount;
      });
      var changed = kTotal.textContent !== fmt(total);
      kCount.textContent = count;
      kTotal.textContent = fmt(total);
      kUnits.textContent = String(+units.toFixed(2));
      if (changed) { bump(kTotal.parentNode); bump(kCount); if (group === 'north') bump(kUnits); }
      caps.innerHTML = '';
      Object.keys(per).forEach(function (c) {
        var s = document.createElement('span');
        s.textContent = c;
        var b = document.createElement('b');
        b.setAttribute('dir', 'ltr');
        b.textContent = fmt(per[c]);
        s.appendChild(b);
        caps.appendChild(s);
      });
    }
    function addRow(o, emoji) {
      var empty = rows.querySelector('.empty');
      if (empty) empty.remove();
      var tr = document.createElement('tr');
      tr.className = 'new' + (o.r.pending ? ' pend' : '');
      var val = o.r.pending ? 'معلّق' :
        (group === 'north' ? o.r.units + 'u × ' + o.r.rate + ' = ' + fmt(o.r.amount) : fmt(o.r.amount));
      tr.innerHTML = '<td class="t" dir="ltr"></td><td></td><td></td><td class="v" dir="ltr"></td>';
      tr.children[0].textContent = o.time;
      tr.children[1].textContent = o.data.cap;
      tr.children[2].textContent = emoji;
      tr.children[3].textContent = val;
      rows.insertBefore(tr, rows.firstChild);
      o.row = tr;
    }

    /* chat steps */
    function postOrder(cb) {
      var data = cfg().orders[nextIdx % cfg().orders.length];
      nextIdx++;
      flow(1);
      var typing = li('msg typing', '•••');
      later(function () {
        typing.remove();
        var o = { data: data, time: hhmm(), r: null, row: null, emoji: null };
        o.el = li('msg out', '<span class="who' + capClass(data.cap) + '">' + data.cap + '</span>' + data.html + '<span class="meta" dir="ltr">' + o.time + '</span>');
        orders.push(o);
        cb && cb(o);
      }, 800);
    }
    function replyDone(o, cb) {
      later(function () {
        flow(2);
        li('msg in', '<span class="q">' + o.data.cap + ' · ' + o.data.html.split('<br>')[0] + '</span>تم<span class="meta" dir="ltr">' + hhmm() + '</span>');
        cb && cb();
      }, 900);
    }
    function react(o, emoji) {
      if (o.r) unreact(o, true);
      flow(3);
      o.emoji = emoji;
      o.r = cfg().calc(o.data, emoji);
      o.el.classList.add('has-r');
      var b = document.createElement('span');
      b.className = 'gsim-badge';
      b.textContent = emoji + ' ';
      var s = document.createElement('small'); s.textContent = '1'; b.appendChild(s);
      if (mode === 'manual') {
        b.title = 'اكبس لإزالة التفاعل';
        b.setAttribute('role', 'button');
        b.tabIndex = 0;
        var undo = function () { unreact(o); showPicker(o); };
        b.addEventListener('click', undo);
        b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); undo(); } });
      }
      o.el.appendChild(b);
      o.badge = b;
      var r = o.r;
      flyTo(b, emoji, r);
      later(function () {
        if (o.r !== r) return; // reaction was removed/changed in the meantime
        flow(4);
        addRow(o, emoji);
        recompute();
        if (o.r.pending) li('gsim-sys', '⏳ ' + emoji + ' مش مسجّل بقروبات الشمال، الحركة معلّقة لحد التسجيل');
      }, 820);
    }
    function unreact(o, silent) {
      if (!o.r) return;
      if (o.badge) o.badge.remove();
      o.el.classList.remove('has-r');
      if (o.row) {
        o.row.classList.add('off');
        o.row.classList.remove('pend');
        o.row.children[3].textContent = 'أُلغي';
      }
      o.r = null; o.row = null;
      recompute();
      if (!silent) li('gsim-sys', '↶ انشال التفاعل عن طلب ' + o.data.cap + ' وانلغى احتسابه');
    }
    function showPicker(o) {
      var old = chat.querySelector('.gsim-picker');
      if (old) old.remove();
      var p = document.createElement('li');
      p.className = 'gsim-picker';
      var hint = document.createElement('p');
      hint.textContent = 'تفاعل على طلب ' + o.data.cap + ':';
      p.appendChild(hint);
      cfg().picker.forEach(function (e) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = e;
        btn.setAttribute('aria-label', 'تفاعل ' + e);
        if (group === 'north' && e !== '👍') btn.className = 'pending-e';
        btn.addEventListener('click', function () { p.remove(); react(o, e); });
        p.appendChild(btn);
      });
      chat.appendChild(p);
      scrollChat();
    }

    /* scenes */
    function resetScene() {
      stopTimers();
      chat.innerHTML = '';
      rows.innerHTML = '<tr class="empty"><td colspan="4">بانتظار أول حركة…</td></tr>';
      orders = []; clock = 0; nextIdx = 0;
      flow(0);
      recompute();
      li('gsim-sys', 'اليوم · مثال توضيحي');
    }
    function runAuto() {
      resetScene();
      running = true;
      var script = cfg().auto, i = 0;
      (function step() {
        if (i >= script.length) {
          if (!reduced) later(runAuto, 4200);
          return;
        }
        postOrder(function (o) {
          replyDone(o, function () {
            later(function () {
              react(o, script[i]);
              i++;
              later(step, 1500);
            }, 800);
          });
        });
      })();
    }
    function startManual() {
      resetScene();
      li('gsim-sys', 'اكبس «＋ نزّل طلب»، وبعد «تم» اختار التفاعل. واكبس على التفاعل عشان تشيله.');
      postBtn.disabled = false;
    }
    function render() {
      root.classList.toggle('is-manual', mode === 'manual');
      $('.gsim-gname').textContent = cfg().name;
      $('.gsim-rkick').textContent = cfg().kick;
      $('.gsim-rlist').innerHTML = cfg().rules.map(function (r) {
        return '<li' + (r.wide ? ' class="wide"' : '') + '><i dir="ltr">' + r.k + '</i><b dir="ltr">' + r.v + '</b><span>' + r.t + '</span></li>';
      }).join('');
      kUnitsBox.hidden = group !== 'north';
      root.querySelectorAll('.gsim-g').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.group === group)); });
      root.querySelectorAll('.gsim-m').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); });
      postBtn.disabled = mode !== 'manual';
      if (mode === 'manual') startManual();
      else if (visible || reduced) runAuto();
      else resetScene();
    }

    postBtn.addEventListener('click', function () {
      if (mode !== 'manual') { mode = 'manual'; render(); }
      postBtn.disabled = true;
      var old = chat.querySelector('.gsim-picker');
      if (old) old.remove();
      postOrder(function (o) {
        replyDone(o, function () { showPicker(o); postBtn.disabled = false; });
      });
    });
    root.querySelectorAll('.gsim-g').forEach(function (b) {
      b.addEventListener('click', function () { if (group !== b.dataset.group) { group = b.dataset.group; render(); } });
    });
    root.querySelectorAll('.gsim-m').forEach(function (b) {
      b.addEventListener('click', function () { if (mode !== b.dataset.mode) { mode = b.dataset.mode; render(); } });
    });

    // play the auto scene only while it's on screen
    if ('IntersectionObserver' in window && !reduced) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        if (mode !== 'auto') return;
        if (visible && !running) runAuto();
        else if (!visible && running) stopTimers();
      }, { threshold: 0, rootMargin: '-15% 0px -15% 0px' }).observe(root);
    } else {
      visible = true;
    }
    render();
  });

  /* ---------- 3D phone motion: flip in on scroll, tilt with pointer, float ---------- */
  document.querySelectorAll('.p3-stage').forEach(function (stage) {
    if (reduced) return;
    var body = stage.querySelector('.p3-body');
    var glareEl = stage.querySelector('.p3-glare');
    var shadowEl = stage.querySelector('.p3-shadow');
    var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    var host = stage.closest('[data-gsim]') || stage;
    var px = 0, py = 0;           // pointer target (-1..1)
    var cur = { ry: -180, rx: 18, z: -120 };
    var on = false, raf = 0;
    var ease = function (t) { return 1 - Math.pow(1 - t, 3); };

    if (fine) {
      host.addEventListener('pointermove', function (e) {
        var r = stage.getBoundingClientRect();
        px = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 0.9)));
        py = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height * 0.7)));
      });
      host.addEventListener('pointerleave', function () { px = 0; py = 0; });
    }

    function frame(now) {
      raf = 0;
      if (!on) return;
      var vh = window.innerHeight;
      var r = stage.getBoundingClientRect();
      var sp = clamp01((vh - r.top) / (vh * 0.8));         // 0 = entering, 1 = settled
      var center = (r.top + r.height / 2) / vh - 0.5;        // -0.5..0.5 around viewport middle
      var flip = 1 - ease(sp);
      var t = now / 1000;
      var ty = -180 * flip + px * 16 + (fine ? Math.sin(t * 0.7) * 4 : -center * 22 + Math.sin(t * 0.8) * 5);
      var tx = 14 * flip - py * 12 + center * 10 + Math.cos(t * 0.6) * 2;
      var tz = -160 * flip;
      cur.ry += (ty - cur.ry) * 0.09;
      cur.rx += (tx - cur.rx) * 0.09;
      cur.z += (tz - cur.z) * 0.09;
      var lift = Math.sin(t * 1.3) * 7;
      body.style.transform = 'translate3d(0,' + lift.toFixed(2) + 'px,' + cur.z.toFixed(1) + 'px) rotateX(' + cur.rx.toFixed(2) + 'deg) rotateY(' + cur.ry.toFixed(2) + 'deg)';
      if (glareEl) glareEl.style.backgroundPosition = (50 - cur.ry * 2.2).toFixed(1) + '% 0';
      if (shadowEl) {
        shadowEl.style.transform = 'translateX(' + (cur.ry * 1.4).toFixed(1) + 'px) scale(' + (1 - lift / 60).toFixed(3) + ')';
        shadowEl.style.opacity = (0.55 + (1 - flip) * 0.45 - lift / 40).toFixed(2);
      }
      raf = requestAnimationFrame(frame);
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) {
        on = en[0].isIntersecting;
        if (on && !raf) raf = requestAnimationFrame(frame);
      }, { rootMargin: '10% 0px' }).observe(stage);
    }
  });

  /* ---------- Header: scroll progress + shadow ---------- */
  var header = document.querySelector('.site-header');
  var scrollBar = document.getElementById('scrollBar');
  var ticking = false;
  function onScroll() {
    ticking = false;
    var max = document.documentElement.scrollHeight - window.innerHeight;
    var p = max > 0 ? Math.min(1, window.scrollY / max) : 0;
    if (scrollBar) scrollBar.style.setProperty('--p', p.toFixed(4));
    if (header) header.classList.toggle('scrolled', window.scrollY > 12);
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });
  onScroll();

  /* ---------- Active nav link ---------- */
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav a[href^="#"]'));
  if ('IntersectionObserver' in window && navLinks.length) {
    var byId = {};
    navLinks.forEach(function (a) {
      var id = a.getAttribute('href').slice(1);
      var sec = id && id !== 'top' ? document.getElementById(id) : null;
      if (sec) byId[id] = a;
    });
    var navIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        navLinks.forEach(function (a) { a.classList.remove('active'); });
        var a = byId[en.target.id];
        if (a) a.classList.add('active');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    Object.keys(byId).forEach(function (id) { navIO.observe(document.getElementById(id)); });
  }

  /* ---------- Pointer effects (desktop only) ---------- */
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (finePointer && !reduced) {
    document.addEventListener('pointermove', function (e) {
      var el = e.target.closest && e.target.closest('.card, .ba-col');
      if (!el) return;
      var r = el.getBoundingClientRect();
      el.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      el.style.setProperty('--my', (e.clientY - r.top) + 'px');
    }, { passive: true });

    /* cursor glow */
    var glow = document.getElementById('cursorGlow');
    if (glow) {
      var gq = false, gx = 0, gy = 0;
      document.addEventListener('pointermove', function (e) {
        gx = e.clientX; gy = e.clientY;
        if (gq) return;
        gq = true;
        requestAnimationFrame(function () {
          gq = false;
          glow.style.setProperty('--cx', gx + 'px');
          glow.style.setProperty('--cy', gy + 'px');
          glow.classList.add('on');
        });
      }, { passive: true });
      document.documentElement.addEventListener('pointerleave', function () { glow.classList.remove('on'); });
    }

    /* magnetic buttons */
    document.querySelectorAll('.magnetic').forEach(function (b) {
      b.addEventListener('pointermove', function (e) {
        var r = b.getBoundingClientRect();
        var dx = e.clientX - (r.left + r.width / 2);
        var dy = e.clientY - (r.top + r.height / 2);
        b.style.transform = 'translate(' + (dx * 0.22).toFixed(1) + 'px,' + (dy * 0.32).toFixed(1) + 'px)';
      });
      b.addEventListener('pointerleave', function () { b.style.transform = ''; });
    });
  }

  /* ---------- Split headings into words ---------- */
  var splits = document.querySelectorAll('[data-split]');
  if (!reduced) {
    splits.forEach(function (root) {
      var n = 0;
      (function walk(el, grad) {
        Array.prototype.slice.call(el.childNodes).forEach(function (node) {
          if (node.nodeType === 3) {
            var frag = document.createDocumentFragment();
            node.textContent.split(/(\s+)/).forEach(function (p) {
              if (!p) return;
              if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(' ')); return; }
              var w = document.createElement('span');
              w.className = 'w';
              var wi = document.createElement('span');
              wi.className = 'wi' + (grad ? ' grad' : '');
              wi.style.setProperty('--wi', n++);
              wi.textContent = p;
              w.appendChild(wi);
              frag.appendChild(w);
            });
            el.replaceChild(frag, node);
          } else if (node.nodeType === 1 && !node.classList.contains('cursor')) {
            var g = grad || node.classList.contains('grad');
            node.classList.remove('grad');
            walk(node, g);
          }
        });
      })(root, false);
    });
  }
  if (reduced || !('IntersectionObserver' in window)) {
    splits.forEach(function (el) { el.classList.add('in'); });
  } else {
    var splitIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add('in');
        splitIO.unobserve(en.target);
      });
    }, { threshold: 0.2 });
    splits.forEach(function (el) { splitIO.observe(el); });
  }

  /* ---------- 3D block-built logo ---------- */
  var cubeStage = document.getElementById('cubeStage');
  var cubeScene = document.getElementById('cubeScene');
  if (cubeScene) {
    // [col, row, color] in build order: base, curve, spine, top
    var BLOCKS = [
      [0, 5, '#68CD8D'], [1, 5, '#58C47F'], [2, 5, '#47BC72'], [3, 5, '#37B364'],
      [4, 4, '#37B364'], [5, 3, '#37B364'], [5, 2, '#47BC72'],
      [0, 4, '#79D59A'], [0, 3, '#89DDA7'], [0, 2, '#9AE6B5'], [0, 1, '#AAEEC2'],
      [0, 0, '#BBF7D0'], [1, 0, '#AAEEC2'], [2, 0, '#9AE6B5'], [3, 0, '#89DDA7']
    ];
    var faces = '<i class="f ft"></i><i class="f bk"></i><i class="f tp"></i><i class="f bt"></i><i class="f lf"></i><i class="f rt"></i>';
    var html = BLOCKS.map(function (b, i) {
      return '<div class="cube" style="--x:' + b[0] + ';--y:' + b[1] + ';--i:' + i + ';--c:' + b[2] + '">' + faces + '</div>';
    }).join('');
    html += '<div class="cube-slot"></div>';
    html += '<div class="cube drop" style="--x:4;--y:1;--i:0">' + faces + '</div>';
    cubeScene.innerHTML = html;

    if (cubeStage && !reduced) {
      if (finePointer) {
        var cq = false, cmx = 0, cmy = 0;
        window.addEventListener('pointermove', function (e) {
          cmx = e.clientX / window.innerWidth - 0.5;
          cmy = e.clientY / window.innerHeight - 0.5;
          if (cq) return;
          cq = true;
          requestAnimationFrame(function () {
            cq = false;
            cubeStage.style.setProperty('--mx', (cmx * 2).toFixed(3));
            cubeStage.style.setProperty('--my', (cmy * 2).toFixed(3));
          });
        }, { passive: true });
      } else {
        // touch: slow idle sway while the hero is visible
        var swayOn = true;
        if ('IntersectionObserver' in window) {
          new IntersectionObserver(function (en) { swayOn = en[0].isIntersecting; }).observe(cubeStage);
        }
        setInterval(function () {
          if (!swayOn || document.hidden) return;
          var t = Date.now() / 1000;
          cubeStage.style.setProperty('--mx', (Math.sin(t * 0.6) * 0.8).toFixed(3));
          cubeStage.style.setProperty('--my', (Math.cos(t * 0.45) * 0.4).toFixed(3));
        }, 500);
      }
    }
  }

  /* ---------- Scroll choreography ---------- */
  var heroEl = document.getElementById('hero');
  var procEl = document.getElementById('proc');
  var procSteps = procEl ? Array.prototype.slice.call(procEl.querySelectorAll('.proc-step')) : [];
  var giant = document.querySelector('.footer-giant');
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function choreo() {
    var vh = window.innerHeight;
    if (cubeStage && heroEl && !reduced) {
      var hp = clamp01(window.scrollY / (heroEl.offsetHeight * 0.9));
      cubeStage.style.setProperty('--hp', hp.toFixed(3));
    }
    if (procEl) {
      var r = procEl.getBoundingClientRect();
      if (r.top < vh && r.bottom > 0) {
        var pp = reduced ? 1 : clamp01((vh * 0.6 - r.top) / r.height);
        procEl.style.setProperty('--pp', pp.toFixed(3));
        procSteps.forEach(function (s) {
          s.classList.toggle('on', reduced || s.getBoundingClientRect().top < vh * 0.68);
        });
      }
    }
    if (giant) {
      var gr = giant.getBoundingClientRect();
      if (gr.top < vh) {
        var fp = clamp01((vh - gr.top) / (gr.height + vh * 0.35));
        giant.style.setProperty('--fp', (fp * 100).toFixed(1) + '%');
      }
    }
  }
  var cq2 = false;
  window.addEventListener('scroll', function () {
    if (!cq2) { cq2 = true; requestAnimationFrame(function () { cq2 = false; choreo(); }); }
  }, { passive: true });
  window.addEventListener('resize', choreo);
  choreo();

  /* ---------- Chaos -> order ---------- */
  var chaos = document.getElementById('chaos');
  var chaosBtn = document.getElementById('chaosToggle');
  if (chaos && chaosBtn) {
    var touched = false;
    var setOrder = function (on) {
      chaos.classList.toggle('ordered', on);
      chaosBtn.setAttribute('aria-pressed', String(on));
    };
    chaosBtn.addEventListener('click', function () {
      touched = true;
      setOrder(!chaos.classList.contains('ordered'));
    });
    if (reduced || !('IntersectionObserver' in window)) {
      setOrder(true);
    } else {
      var chaosIO = new IntersectionObserver(function (en) {
        if (en[0].isIntersecting && !touched) {
          setTimeout(function () { if (!touched) setOrder(true); }, 700);
          chaosIO.disconnect();
        }
      }, { threshold: 0.5 });
      chaosIO.observe(chaos.querySelector('.chaos-board'));
    }
  }

  /* ---------- Gallery arrows ---------- */
  var gallery = document.getElementById('gallery');
  if (gallery) {
    document.querySelectorAll('.gal-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        var card = gallery.querySelector('.proj');
        var step = card ? card.getBoundingClientRect().width + 20 : 320;
        // RTL: "next" items sit to the left
        gallery.scrollBy({ left: b.getAttribute('data-dir') === 'next' ? -step : step, behavior: reduced ? 'auto' : 'smooth' });
      });
    });
  }

  /* ---------- Interactive shell ---------- */
  var shellOut = document.getElementById('shellOut');
  var shellForm = document.getElementById('shellForm');
  var shellInput = document.getElementById('shellInput');
  if (shellOut && shellForm && shellInput) {
    var WA = 'https://wa.me/962794444120';
    var history = [], hIdx = -1, busy = false;

    function line(html, cls) {
      var d = document.createElement('div');
      d.className = 'l' + (cls ? ' ' + cls : '');
      d.innerHTML = html; // trusted, static strings only
      shellOut.appendChild(d);
      shellOut.scrollTop = shellOut.scrollHeight;
      return d;
    }
    function echo(cmd) {
      var d = document.createElement('div');
      d.className = 'l cmd';
      d.textContent = cmd; // user input: never as HTML
      shellOut.appendChild(d);
    }
    function ar(text) { return line(text, 'ar'); }

    var COMMANDS = {
      help: function () {
        line('available commands:', 'dim');
        line('  <span class="ok">about</span>      who we are\n  <span class="ok">services</span>   what we build\n  <span class="ok">projects</span>   things we shipped\n  <span class="ok">process</span>    how we work\n  <span class="ok">groups</span>     amman / north groups rules\n  <span class="ok">contact</span>    talk to us\n  <span class="ok">hire dropcode</span>  start a project\n  <span class="ok">clear</span>      clear the screen');
      },
      about: function () {
        ar('Drop Code (دروب كود): شركة برمجة أردنية بتشتغل أونلاين بالكامل.');
        ar('منبني السوفتوير قطعة قطعة، زي البلوك الأخير اللي بينزل لمكانه وبيكمّل الشكل.');
      },
      whoami: function () { line('guest — but you could be our next client ;)', 'ok'); },
      services: function () {
        line('[1] &lt;/&gt;  websites      ', 'ok'); ar('مواقع تعريفية، صفحات هبوط، ومتاجر إلكترونية');
        line('[2] [ ]  mobile-apps   ', 'ok'); ar('تطبيقات iOS وAndroid');
        line('[3] { }  systems       ', 'ok'); ar('أنظمة طلبات ومخزون ومحاسبة ولوحات تحكم');
        line('[4] @~   whatsapp-bots ', 'ok'); ar('بوتات بترد وبتستقبل الطلبات وبتأتمت الشغل');
      },
      projects: function () {
        line('$ ls ~/projects', 'dim');
        line('TiGER-X25/  Click-Plus/  Absher/  Al-Azwa/\nDrop-Off/   Al-Fahd/     Super-Gold/  Dreamex/', 'ok');
        line('→ <a href="#work">see them</a>', 'dim');
      },
      process: function () {
        line('01 $ drop talk    ', 'ok'); ar('منسمع فكرتك');
        line('02 $ drop plan    ', 'ok'); ar('منخطط ومنصمم');
        line('03 $ drop build   ', 'ok'); ar('منبرمج قطعة قطعة');
        line('04 $ drop launch  ', 'ok'); ar('منطلق ومنضل معك بالدعم');
      },
      groups: function () {
        line('amman:', 'ok'); ar('👍 = 0.25 دينار، والأرقام 1️⃣–🔟 = الرقم × 0.25');
        line('north:', 'ok'); ar('سعر الطلب بيتحول لوحدات؛ الوحدة 0.75 للراكب أو 1 دينار للأوردر');
        line('→ <a href="#groups">try the live simulator</a>', 'dim');
      },
      contact: function () {
        line('whatsapp: <a href="' + WA + '" target="_blank" rel="noopener">+962 7 9444 4120</a>', 'ok');
        line('web:      info.dropcodejo.com', 'ok');
        line('// online — we code from anywhere', 'dim');
      },
      clear: function () { shellOut.innerHTML = ''; },
      date: function () { line(new Date().toString(), 'ok'); },
      ls: function () { line('services/  projects/  process.md  groups.md  contact.txt', 'ok'); },
      sudo: function () { line('nice try 😄  — no root here, only good code.', 'err'); },
      hire: function (args) {
        if (args !== 'dropcode') { line('usage: hire dropcode', 'dim'); return; }
        busy = true;
        var l = line('building your project  [··········] 0%', 'ok');
        var n = 0;
        var t = setInterval(function () {
          n++;
          l.textContent = 'building your project  [' + '■'.repeat(n) + '·'.repeat(10 - n) + '] ' + (n * 10) + '%';
          if (n >= 10) {
            clearInterval(t);
            busy = false;
            line('✓ ready.', 'ok');
            ar('<a href="#build">صمّم مشروعك</a> أو <a href="' + WA + '" target="_blank" rel="noopener">احكي معنا على واتساب</a>');
          }
        }, reduced ? 0 : 120);
      }
    };
    COMMANDS.whatsapp = COMMANDS.contact;
    COMMANDS['?'] = COMMANDS.help;

    function run(raw) {
      var cmd = raw.trim();
      if (!cmd) return;
      echo(cmd);
      history.unshift(cmd); hIdx = -1;
      var parts = cmd.toLowerCase().split(/\s+/);
      var fn = COMMANDS[parts[0]] || (parts[0] === 'drop' && parts[1] === 'build' ? function () { COMMANDS.hire('dropcode'); } : null);
      if (fn) fn(parts.slice(1).join(' '));
      else {
        var d = line('', 'err');
        d.textContent = 'command not found: ' + parts[0] + ' — type "help"';
      }
      shellOut.scrollTop = shellOut.scrollHeight;
    }

    shellForm.addEventListener('submit', function (e) {
      e.preventDefault();
      run(shellInput.value);
      shellInput.value = '';
    });
    shellInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp' && history.length) {
        e.preventDefault();
        hIdx = Math.min(hIdx + 1, history.length - 1);
        shellInput.value = history[hIdx];
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        hIdx = Math.max(hIdx - 1, -1);
        shellInput.value = hIdx >= 0 ? history[hIdx] : '';
      } else if (e.key === 'Tab' && shellInput.value) {
        var v = shellInput.value.toLowerCase();
        var hit = Object.keys(COMMANDS).filter(function (k) { return k.indexOf(v) === 0; });
        if (hit.length === 1) { e.preventDefault(); shellInput.value = hit[0] === 'hire' ? 'hire dropcode' : hit[0]; }
      }
    });
    document.querySelectorAll('.shell-chips button').forEach(function (b) {
      b.addEventListener('click', function () { run(b.getAttribute('data-cmd')); });
    });
    shellOut.addEventListener('click', function (e) {
      if (!e.target.closest('a') && !window.getSelection().toString()) shellInput.focus({ preventScroll: true });
    });

    line('Drop Code shell v1.0 — منبني السوفتوير قطعة قطعة_', 'ok');
    line('type <span class="ok">help</span> to see what I can do.', 'dim');
  }

  /* ---------- Project builder -> WhatsApp ---------- */
  var bForm = document.getElementById('builderForm');
  var briefText = document.getElementById('briefText');
  var briefSend = document.getElementById('briefSend');
  if (bForm && briefText && briefSend) {
    function buildBrief() {
      var fd = new FormData(bForm);
      var feats = fd.getAll('feat');
      var name = (fd.get('name') || '').toString().trim();
      var when = (fd.get('when') || '').toString();
      var notes = (fd.get('notes') || '').toString().trim();
      var lines = [
        'مرحبا Drop Code 👋',
        'بدي أبلّش مشروع جديد:',
        '',
        '• النوع: ' + fd.get('type'),
        '• الميزات: ' + (feats.length ? feats.join('، ') : 'لسا مش محددة')
      ];
      if (name) lines.push('• اسم المشروع: ' + name);
      if (when) lines.push('• البداية: ' + when);
      if (notes) lines.push('', 'تفاصيل:', notes);
      var text = lines.join('\n');
      briefText.textContent = text;
      briefSend.href = 'https://wa.me/962794444120?text=' + encodeURIComponent(text);
    }
    bForm.addEventListener('input', buildBrief);
    bForm.addEventListener('change', function () {
      buildBrief();
      briefText.classList.remove('flash');
      void briefText.offsetWidth;
      briefText.classList.add('flash');
    });
    bForm.addEventListener('submit', function (e) { e.preventDefault(); });
    buildBrief();
  }

  /* ---------- Matrix rain (canvas) ---------- */
  var canvas = document.getElementById('matrix');
  if (!canvas || reduced) return;
  var ctx = canvas.getContext('2d');
  var CHARS = '01{}<>/;=01()[]'.split('');
  var FONT = 16;
  var cols, drops, speeds, w, h, dpr;
  var running = true;
  var last = 0;
  var FRAME = 1000 / 18; // slow, cheap

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(w / (FONT * 1.5));
    drops = [];
    speeds = [];
    for (var c = 0; c < cols; c++) {
      drops[c] = Math.random() * -h / FONT;
      speeds[c] = 0.35 + Math.random() * 0.45;
    }
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
  }

  function draw(ts) {
    if (!running) return;
    requestAnimationFrame(draw);
    if (ts - last < FRAME) return;
    last = ts;

    ctx.fillStyle = 'rgba(0,0,0,0.09)';
    ctx.fillRect(0, 0, w, h);
    ctx.font = '700 ' + FONT + 'px "JetBrains Mono", monospace';

    for (var c = 0; c < cols; c++) {
      var yPos = drops[c] * FONT;
      if (yPos > 0) {
        var ch = CHARS[(Math.random() * CHARS.length) | 0];
        ctx.fillStyle = Math.random() < 0.06 ? '#BBF7D0' : '#22C55E';
        ctx.fillText(ch, c * FONT * 1.5, yPos);
      }
      drops[c] += speeds[c];
      if (yPos > h && Math.random() > 0.975) {
        drops[c] = Math.random() * -20;
      }
    }
  }

  var rt;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(resize, 150);
  });
  document.addEventListener('visibilitychange', function () {
    running = !document.hidden;
    if (running) requestAnimationFrame(draw);
  });
  var onChange = function (e) {
    if (e.matches) { running = false; canvas.style.display = 'none'; }
  };
  if (reduceMQ.addEventListener) reduceMQ.addEventListener('change', onChange);

  resize();
  requestAnimationFrame(draw);
})();
