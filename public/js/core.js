/* Core: API client, auth flow, app shell, router, shared UI components and charts. */
(() => {
  'use strict';
  const HM = (window.HM = {});
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = window.icon;
  const money = (n, short) => {
    const v = Number(n || 0);
    if (short && Math.abs(v) >= 1e6) return 'Rs ' + (v / 1e6).toFixed(2) + 'M';
    if (short && Math.abs(v) >= 1e3) return 'Rs ' + (v / 1e3).toFixed(1) + 'k';
    return 'Rs ' + v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  };
  const fmtNum = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = (s) => { if (!s) return '—'; const [y, m, d] = s.slice(0, 10).split('-'); return `${d} ${MONTHS[+m - 1]} ${y}`; };
  const fmtDT = (s) => (s ? `${fmtDate(s)} · ${s.slice(11, 16)}` : '—');
  const isoDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDate(d); };
  const STATUS_LABEL = { reserved: 'Reserved', checked_in: 'In-house', checked_out: 'Checked out', cancelled: 'Cancelled' };
  const storage = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };

  const S = { user: null, hotel: 'Hotel', route: null, lastPing: Date.now(), lastActivity: Date.now() };
  HM.S = S;
  const can = (p) => !!S.user && S.user.permissions.includes(p);

  // ---------------- API ----------------
  class ApiError extends Error { constructor(m, status) { super(m); this.status = status; } }
  async function api(path, { method = 'GET', body } = {}) {
    const headers = { 'x-requested-with': 'fetch' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res;
    try { res = await fetch('/api' + path, { method, headers, credentials: 'same-origin', body: body !== undefined ? JSON.stringify(body) : undefined }); }
    catch { throw new ApiError('Cannot reach the server. Check your connection.', 0); }
    let data = null; try { data = await res.json(); } catch { /* not json */ }
    if (res.ok) { S.lastPing = Date.now(); return data; }
    const msg = (data && data.error) || `Request failed (${res.status})`;
    if (res.status === 401 && path !== '/auth/login') {
      if (S.user) { S.user = null; closeAllOverlays(); toast(msg, 'info'); showLogin(); }
      throw new ApiError(msg, 401);
    }
    if (res.status === 403 && data && data.code === 'MUST_CHANGE_PASSWORD') { changePasswordModal(true); throw new ApiError(msg, 403); }
    throw new ApiError(msg, res.status);
  }

  // ---------------- Toasts ----------------
  function toast(msg, type = 'ok') {
    const ic = type === 'ok' ? 'check' : type === 'err' ? 'alert' : 'info';
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${icon(ic)}<div>${esc(msg)}</div>`;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, 4000);
  }

  // ---------------- Overlays ----------------
  function overlay(html, { drawer = false, width, locked = false, onClose } = {}) {
    const ov = document.createElement('div');
    ov.className = 'overlay' + (drawer ? ' drawer-ov' : '');
    ov.innerHTML = html;
    if (width) ov.firstElementChild.style.setProperty('--w', width + 'px');
    document.body.appendChild(ov);
    const prevFocus = document.activeElement;
    let closed = false;
    const close = () => {
      if (closed) return; closed = true;
      ov.classList.add('closing');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => { ov.remove(); if (prevFocus && prevFocus.focus) prevFocus.focus(); }, 280);
      onClose && onClose();
    };
    const onKey = (e) => { if (e.key === 'Escape' && !locked && ov === $$('.overlay').pop()) close(); };
    document.addEventListener('keydown', onKey);
    if (!locked) ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    $$('[data-close]', ov).forEach((b) => b.addEventListener('click', close));
    ov._close = close;
    setTimeout(() => { const f = $('input:not([type=hidden]):not([readonly]), select, textarea', ov); if (f && !drawer) f.focus(); }, 60);
    return { el: ov, close };
  }
  function closeAllOverlays() { $$('.overlay').forEach((o) => o._close && o._close()); }
  function modal({ title, ic = 'sparkles', body = '', foot = '', width, locked }) {
    return overlay(`<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><div class="m-ic">${icon(ic)}</div><div><h3>${esc(title)}</h3></div>
      ${locked ? '' : `<button class="icon-btn x" data-close aria-label="Close">${icon('x')}</button>`}</div>
      <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`, { width, locked });
  }
  function confirmDialog({ title, message, confirm = 'Confirm', danger = false, ic = 'alert' }) {
    return new Promise((resolve) => {
      let answered = false;
      const m = modal({ title, ic, width: 440, body: `<p style="margin:0;color:var(--text-2)">${message}</p>`,
        foot: `<button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(confirm)}</button>` });
      $('[data-ok]', m.el).addEventListener('click', () => { answered = true; resolve(true); m.close(); });
      m.el.addEventListener('transitionend', () => {});
      const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!answered) resolve(false); } });
      obs.observe(document.body, { childList: true });
    });
  }
  function formData(form) {
    const o = {};
    new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; });
    $$('input[type=checkbox]', form).forEach((c) => { if (c.name) o[c.name] = c.checked; });
    return o;
  }
  function showFormError(form, msg) {
    let e = $('.form-err', form);
    if (!e) { e = document.createElement('div'); e.className = 'form-err'; form.prepend(e); }
    e.textContent = msg; e.classList.remove('shake'); void e.offsetWidth; e.classList.add('shake');
  }
  async function withBusy(btn, fn) {
    const html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
    try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = html; }
  }

  // ---------------- Animated numbers ----------------
  function countUp(el, to, { prefix = '', duration = 1200, decimals = 0 } = {}) {
    const start = performance.now();
    const fmt = (v) => prefix + v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(to); return; }
    const step = (t) => {
      const p = Math.min(1, (t - start) / duration);
      const e = 1 - Math.pow(1 - p, 4);
      el.textContent = fmt(to * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------------- Charts (SVG, no dependencies) ----------------
  const tipEl = () => $('#tip');
  function showTip(e, html) { const t = tipEl(); t.innerHTML = html; t.classList.remove('hidden'); t.style.left = e.clientX + 'px'; t.style.top = e.clientY + 'px'; }
  function hideTip() { tipEl().classList.add('hidden'); }
  function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
  let gradId = 0;

  function areaChart(el, { labels, series, height = 260, fmt = fmtNum }) {
    const W = Math.max(el.clientWidth, 300), H = height, pl = 54, pr = 12, pt = 14, pb = 28;
    const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
    const x = (i) => pl + (labels.length < 2 ? 0 : (i * (W - pl - pr)) / (labels.length - 1));
    const y = (v) => pt + (H - pt - pb) * (1 - v / max);
    let svg = `<svg class="chart chart-hover" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:${H}px">`;
    for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; svg += `<line class="gridline" x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${pl - 10}" y="${y(v) + 4}" text-anchor="end">${esc(fmt(v, true))}</text>`; }
    const every = Math.ceil(labels.length / Math.max(2, Math.floor(W / 80)));
    labels.forEach((l, i) => { if (i % every === 0 || i === labels.length - 1) svg += `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`; });
    series.forEach((s) => {
      const id = 'g' + ++gradId;
      const pts = s.values.map((v, i) => [x(i), y(v)]);
      const d = pts.map((p, i) => {
        if (!i) return `M${p[0]},${p[1]}`;
        const p0 = pts[i - 1]; const cx = (p0[0] + p[0]) / 2;
        return `C${cx},${p0[1]} ${cx},${p[1]} ${p[0]},${p[1]}`;
      }).join(' ');
      let len = 0; pts.forEach((p, i) => { if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]); });
      svg += `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".35"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs>`;
      svg += `<path class="area" d="${d} L${x(pts.length - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="url(#${id})"/>`;
      svg += `<path class="line draw" d="${d}" stroke="${s.color}" style="--len:${Math.ceil(len * 1.3)}"/>`;
      pts.forEach((p, i) => { svg += `<circle class="pt" data-i="${i}" cx="${p[0]}" cy="${p[1]}" r="4" fill="${s.color}" stroke="var(--surface-solid)" stroke-width="2"/>`; });
    });
    const bw = (W - pl - pr) / Math.max(1, labels.length - 1);
    labels.forEach((l, i) => { svg += `<rect data-i="${i}" x="${x(i) - bw / 2}" y="${pt}" width="${bw}" height="${H - pt - pb}" fill="transparent"/>`; });
    svg += '</svg>';
    el.innerHTML = svg;
    $$('rect[data-i]', el).forEach((r) => {
      r.addEventListener('mousemove', (e) => {
        const i = +r.dataset.i;
        $$('.pt', el).forEach((c) => { c.style.opacity = c.dataset.i == i ? 1 : 0; });
        showTip(e, `<b>${esc(labels[i])}</b><br>` + series.map((s) => `<span style="color:${s.color}">●</span> ${esc(s.name)}: <b>${esc(fmt(s.values[i]))}</b>`).join('<br>'));
      });
      r.addEventListener('mouseleave', () => { hideTip(); $$('.pt', el).forEach((c) => { c.style.opacity = ''; }); });
    });
  }

  function barChart(el, { labels, series, height = 260, fmt = fmtNum }) {
    const W = Math.max(el.clientWidth, 300), H = height, pl = 54, pr = 8, pt = 14, pb = 28;
    const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
    const y = (v) => pt + (H - pt - pb) * (1 - v / max);
    const slot = (W - pl - pr) / labels.length;
    const bw = Math.min(34, (slot * 0.7) / series.length);
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" style="height:${H}px">`;
    for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; svg += `<line class="gridline" x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${pl - 10}" y="${y(v) + 4}" text-anchor="end">${esc(fmt(v, true))}</text>`; }
    labels.forEach((l, i) => {
      const cx = pl + slot * i + slot / 2;
      const every = Math.ceil(labels.length / Math.max(2, Math.floor(W / 56)));
      if (i % every === 0) svg += `<text class="axis" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`;
      series.forEach((s, j) => {
        const v = s.values[i] || 0; const bx = cx - (bw * series.length) / 2 + j * bw + 2;
        svg += `<rect class="bar" data-i="${i}" data-j="${j}" x="${bx}" y="${y(v)}" width="${Math.max(2, bw - 4)}" height="${Math.max(0, y(0) - y(v))}" rx="${Math.min(6, bw / 3)}" fill="${s.color}" style="animation-delay:${i * 40 + j * 80}ms"/>`;
      });
    });
    el.innerHTML = svg + '</svg>';
    $$('.bar', el).forEach((b) => {
      b.addEventListener('mousemove', (e) => { const i = +b.dataset.i; showTip(e, `<b>${esc(labels[i])}</b><br>` + series.map((s) => `<span style="color:${s.color}">●</span> ${esc(s.name)}: <b>${esc(fmt(s.values[i]))}</b>`).join('<br>')); });
      b.addEventListener('mouseleave', hideTip);
    });
  }

  function donut(el, segs, { center, label, fmt = fmtNum } = {}) {
    const total = segs.reduce((s, x) => s + x.value, 0) || 1;
    const r = 70, C = 2 * Math.PI * r;
    let off = 0;
    let svg = `<svg class="donut" viewBox="0 0 190 190"><circle cx="95" cy="95" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="22"/>`;
    segs.forEach((s, i) => {
      const len = (s.value / total) * C;
      if (len > 0) svg += `<circle class="seg" data-i="${i}" cx="95" cy="95" r="${r}" stroke="${s.color}" stroke-dasharray="0 ${C}" stroke-dashoffset="${-off}" data-len="${Math.max(0, len - 2)}" data-c="${C}" style="animation-delay:${i * 80}ms"/>`;
      off += len;
    });
    svg += `<text class="center-v" x="95" y="96" text-anchor="middle" style="font-size:${String(center ?? '').length > 5 ? 20 : 30}px">${esc(center ?? '')}</text><text class="center-l" x="95" y="118" text-anchor="middle">${esc(label ?? '')}</text></svg>`;
    el.innerHTML = `<div class="donut-wrap">${svg}<div class="dlegend">${segs.map((s) => `<div><i style="background:${s.color}"></i><span>${esc(s.label)}</span><b>${esc(fmt(s.value))}</b></div>`).join('')}</div></div>`;
    requestAnimationFrame(() => setTimeout(() => {
      $$('.seg', el).forEach((c) => { c.style.transition = 'stroke-dasharray 1.2s cubic-bezier(.2,.8,.2,1)'; c.setAttribute('stroke-dasharray', `${c.dataset.len} ${c.dataset.c}`); });
    }, 60));
    $$('.seg', el).forEach((c) => {
      c.addEventListener('mousemove', (e) => { const s = segs[+c.dataset.i]; showTip(e, `<b>${esc(s.label)}</b>: ${esc(fmt(s.value))} (${Math.round((s.value / total) * 100)}%)`); });
      c.addEventListener('mouseleave', hideTip);
    });
  }

  function sparkline(values, color) {
    if (!values.length) values = [0, 0];
    const W = 300, H = 46, max = Math.max(1, ...values);
    const pts = values.map((v, i) => [(i * W) / (values.length - 1 || 1), H - 4 - (v / max) * (H - 12)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    const id = 'sp' + ++gradId;
    return `<svg class="spark chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <path class="area" d="${d} L${W},${H} L0,${H} Z" fill="url(#${id})"/><path class="line draw" d="${d}" stroke="${color}" style="--len:900;stroke-width:2"/></svg>`;
  }

  function hbars(el, rows, { fmt = money, colors } = {}) {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    el.innerHTML = rows.length ? `<div class="hbar">${rows.map((r, i) => `<div class="hbar-row"><div class="hbar-top"><span>${esc(r[0])}</span><b class="num">${esc(fmt(r[1]))}</b></div>
      <div class="hbar-track"><div class="hbar-fill" style="width:${(r[1] / max) * 100}%;animation-delay:${i * 90}ms;${colors ? `background:${colors[i % colors.length]}` : ''}"></div></div></div>`).join('')}</div>` : emptyState('No data for this period');
  }

  const emptyState = (msg, ic = 'search') => `<div class="empty">${icon(ic)}<div>${esc(msg)}</div></div>`;

  // ---------------- Table with sort + pagination ----------------
  function table(el, { columns, rows, pageSize = 12, onRow, footer, empty = 'Nothing to show yet', sort }) {
    const st = { key: sort?.[0] ?? null, dir: sort?.[1] ?? -1, page: 0 };
    const draw = () => {
      let data = rows.slice();
      if (st.key) {
        const col = columns.find((c) => c.key === st.key);
        const val = col?.sortVal || ((r) => r[st.key]);
        data.sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * st.dir; });
      }
      const pages = Math.max(1, Math.ceil(data.length / pageSize));
      st.page = Math.min(st.page, pages - 1);
      const slice = data.slice(st.page * pageSize, st.page * pageSize + pageSize);
      el.innerHTML = `<div class="table-wrap"><table class="t"><thead><tr>${columns.map((c) => `<th class="${c.align === 'r' ? 'r ' : ''}${c.nosort ? '' : 'sortable'}" data-k="${c.key}">${esc(c.label)}${st.key === c.key ? icon(st.dir > 0 ? 'arrowup' : 'arrowdown') : ''}</th>`).join('')}</tr></thead>
        <tbody>${slice.length ? slice.map((r, i) => `<tr class="${onRow ? 'click' : ''}" data-i="${rows.indexOf(r)}" style="animation-delay:${i * 25}ms">${columns.map((c) => `<td class="${c.align === 'r' ? 'r num' : ''}">${c.render ? c.render(r) : esc(r[c.key])}</td>`).join('')}</tr>`).join('')
          : `<tr><td colspan="${columns.length}">${emptyState(empty)}</td></tr>`}</tbody>
        ${footer && slice.length ? `<tfoot><tr>${footer}</tr></tfoot>` : ''}</table></div>
        ${data.length > pageSize ? `<div class="pager"><span>Showing ${st.page * pageSize + 1}–${Math.min(data.length, (st.page + 1) * pageSize)} of ${data.length}</span>
        <div class="btns"><button class="btn sm" data-p="-1" ${st.page ? '' : 'disabled'}>Previous</button><button class="btn sm" data-p="1" ${st.page < pages - 1 ? '' : 'disabled'}>Next</button></div></div>` : ''}`;
      $$('th.sortable', el).forEach((th) => th.addEventListener('click', () => { const k = th.dataset.k; st.dir = st.key === k ? -st.dir : 1; st.key = k; draw(); }));
      $$('[data-p]', el).forEach((b) => b.addEventListener('click', () => { st.page += +b.dataset.p; draw(); el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }));
      if (onRow) $$('tbody tr[data-i]', el).forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('button,a,select')) onRow(rows[+tr.dataset.i]); }));
    };
    draw();
    return { redraw: draw };
  }

  // ---------------- Login ----------------
  function showLogin(message) {
    $('#root').innerHTML = `
    <section class="login" aria-label="Sign in">
      <div class="login-bg"><div class="orb o1"></div><div class="orb o2"></div><div class="orb o3"></div><div class="login-grid"></div><div class="stars">${Array.from({ length: 40 }, () => `<i style="left:${Math.random() * 100}%;top:${Math.random() * 100}%;animation-delay:${Math.random() * 4}s"></i>`).join('')}</div></div>
      <div class="login-brand">
        <div class="brand-row"><div class="crest">${icon('crown', 'ic-lg')}</div><div><div class="brand-name">${esc(S.hotel)}</div><div class="brand-sub">Management Suite</div></div></div>
        <div class="hero">
          <h1>Every stay, <em>beautifully</em><br>managed.</h1>
          <p>Front desk, bookings, restaurant and accounts in one secure place, open only to the people you trust.</p>
          <div class="features"><span class="feature">${icon('shieldcheck')} Role-based access</span><span class="feature">${icon('lock')} Encrypted sessions</span><span class="feature">${icon('history')} Full audit trail</span></div>
        </div>
        <div class="login-foot">Authorised staff only. Every sign-in is recorded.</div>
      </div>
      <div class="login-panel">
        <form class="login-card" id="loginForm" autocomplete="on" novalidate>
          <h2>Welcome back</h2>
          <p class="lead">Sign in to your staff account to continue.</p>
          <div class="role-hint"><span>${icon('crown')} Admin</span><span>${icon('user')} Manager</span></div>
          <div id="loginMsg">${message ? `<div class="login-error">${icon('info')}<div>${esc(message)}</div></div>` : ''}</div>
          <div class="field"><input id="lu" name="username" placeholder=" " autocomplete="username" autocapitalize="none" spellcheck="false" required><label for="lu">Username</label><span class="lead-ic">${icon('user')}</span></div>
          <div class="field"><input id="lp" name="password" type="password" placeholder=" " autocomplete="current-password" required><label for="lp">Password</label><span class="lead-ic">${icon('lock')}</span>
            <button type="button" class="trail" id="togglePw" aria-label="Show password">${icon('eye')}</button></div>
          <div class="caps hidden" id="caps">${icon('alert')} Caps Lock is on</div>
          <button class="btn-login" id="loginBtn" type="submit">${icon('login')} <span>Sign in securely</span></button>
          <div class="secure-note">${icon('shieldcheck')} Protected by encrypted, time-limited sessions</div>
        </form>
      </div>
    </section>`;
    $('#boot').classList.add('done');
    const form = $('#loginForm'), pw = $('#lp');
    $('#togglePw').addEventListener('click', (e) => {
      const show = pw.type === 'password'; pw.type = show ? 'text' : 'password';
      e.currentTarget.innerHTML = icon(show ? 'eyeoff' : 'eye'); e.currentTarget.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    pw.addEventListener('keyup', (e) => $('#caps').classList.toggle('hidden', !e.getModifierState?.('CapsLock')));
    setTimeout(() => $('#lu').focus(), 300);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('#loginBtn');
      const { username, password } = formData(form);
      const fail = (msg) => {
        $('#loginMsg').innerHTML = `<div class="login-error">${icon('alert')}<div>${esc(msg)}</div></div>`;
        form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
        pw.value = ''; pw.focus();
      };
      if (!username || !password) return fail('Enter your username and password.');
      btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> <span>Verifying…</span>';
      try {
        const data = await api('/auth/login', { method: 'POST', body: { username, password } });
        S.user = data.user;
        btn.innerHTML = `${icon('check')} <span>Welcome, ${esc(S.user.full_name.split(' ')[0])}</span>`;
        $('.login').classList.add('leaving');
        setTimeout(() => startApp(true), 750);
      } catch (err) {
        btn.disabled = false; btn.innerHTML = `${icon('login')} <span>Sign in securely</span>`;
        fail(err.message);
      }
    });
  }

  // ---------------- Change password ----------------
  function strength(pw) {
    let s = 0; if (pw.length >= 10) s++; if (pw.length >= 14) s++; if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++; if (/\d/.test(pw)) s++; if (/[^A-Za-z0-9]/.test(pw)) s++;
    return Math.min(4, s);
  }
  function changePasswordModal(forced) {
    if ($('#cpForm')) return;
    const m = modal({
      title: forced ? 'Set your new password' : 'Change password', ic: 'key', width: 460, locked: forced,
      body: `${forced ? '<p class="muted" style="margin:0 0 14px">For security, please replace the temporary password before continuing.</p>' : ''}
      <form class="form" id="cpForm">
        <label class="f"><span>Current password</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
        <label class="f"><span>New password</span><input class="input" type="password" name="next" autocomplete="new-password" required>
          <div class="progress" style="margin-top:4px"><i id="pwStr" style="width:0;transition:width .4s,background .4s"></i></div><span class="hint" id="pwHint">At least 10 characters with letters and numbers.</span></label>
        <label class="f"><span>Confirm new password</span><input class="input" type="password" name="confirm" autocomplete="new-password" required></label>
      </form>`,
      foot: `${forced ? '<button class="btn" id="cpOut">Sign out</button>' : '<button class="btn" data-close>Cancel</button>'}<button class="btn gold" id="cpSave">${icon('check')} Update password</button>`,
    });
    const form = $('#cpForm', m.el);
    const bar = $('#pwStr', m.el);
    form.next.addEventListener('input', () => {
      const s = strength(form.next.value); const cols = ['#f43f5e', '#f97316', '#eab308', '#22c55e', '#10b981'];
      bar.style.width = `${(s + 1) * 20}%`; bar.style.background = cols[s];
      $('#pwHint', m.el).textContent = ['Too weak', 'Weak', 'Fair', 'Strong', 'Excellent'][s];
    });
    const out = $('#cpOut', m.el); if (out) out.addEventListener('click', () => { m.close(); logout(); });
    const save = async () => {
      const d = formData(form);
      if (d.next !== d.confirm) return showFormError(form, 'New passwords do not match.');
      await withBusy($('#cpSave', m.el), async () => {
        try {
          await api('/auth/change-password', { method: 'POST', body: { current: d.current, next: d.next } });
          S.user.must_change_password = false; m.close(); toast('Password updated. Other sessions were signed out.');
          if (forced) startApp(false);
        } catch (e) { showFormError(form, e.message); }
      });
    };
    $('#cpSave', m.el).addEventListener('click', save);
    form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  }

  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    S.user = null; closeAllOverlays(); clearInterval(S.clockTimer); clearInterval(S.idleTimer);
    location.hash = ''; showLogin('You have been signed out.');
  }
  HM.logout = logout;

  // ---------------- App shell ----------------
  const pages = [];
  HM.register = (p) => pages.push(p);
  const initials = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  function startApp(entering) {
    if (S.user.must_change_password) { $('#root').innerHTML = ''; $('#boot').classList.add('done'); changePasswordModal(true); return; }
    const u = S.user;
    const groups = [];
    pages.filter((p) => !p.hidden && can(p.perm)).forEach((p) => { let g = groups.find((x) => x.name === p.group); if (!g) groups.push((g = { name: p.group, items: [] })); g.items.push(p); });
    const collapsed = storage.get('hm-collapsed') === '1';
    $('#root').innerHTML = `
    <div class="app ${entering ? 'entering' : ''} ${collapsed ? 'collapsed' : ''}" id="app">
      <aside class="sidebar" aria-label="Main navigation">
        <div class="sb-brand"><div class="crest">${icon('crown', 'ic-lg')}</div><div class="sb-brand-text"><div class="brand-name">${esc(S.hotel)}</div><div class="brand-sub">Management Suite</div></div></div>
        <div class="sb-role"><div class="avatar ${u.role === 'manager' ? 'mgr' : ''}">${esc(initials(u.full_name))}</div><div class="who"><b>${esc(u.full_name)}</b><span class="role-chip ${u.role}">${icon(u.role === 'admin' ? 'crown' : 'user')} ${u.role}</span></div></div>
        <nav class="nav">${groups.map((g) => `<div class="nav-group"><div class="nav-label">${esc(g.name)}</div>${g.items.map((p) => `<a href="#/${p.id}" data-page="${p.id}" title="${esc(p.title)}">${icon(p.icon)}<span class="nav-txt">${esc(p.title)}</span></a>`).join('')}</div>`).join('')}</nav>
        <div class="sb-foot"><a id="sbLogout" title="Sign out">${icon('logout')}<span class="nav-txt">Sign out</span></a></div>
      </aside>
      <div class="backdrop" id="backdrop"></div>
      <div class="main">
        <header class="topbar">
          <button class="icon-btn" id="menuBtn" aria-label="Toggle menu">${icon('menu')}</button>
          <div class="page-head"><h1 class="page-title" id="pageTitle"></h1><div class="crumbs" id="crumbs"></div></div>
          <div class="clock" aria-label="Current time"><span class="dot"></span><span id="clockT">--:--:--</span><small id="clockD"></small></div>
          ${can('bookings.view') ? `<form class="gsearch" id="gsearch" role="search">${icon('search')}<input placeholder="Search guest, room, booking…" aria-label="Search bookings"></form>` : ''}
          <button class="icon-btn" id="themeBtn" aria-label="Toggle theme">${icon(document.documentElement.dataset.theme === 'light' ? 'moon' : 'sun')}</button>
          <div class="user-menu"><button class="user-btn" id="userBtn" aria-haspopup="true"><div class="avatar ${u.role === 'manager' ? 'mgr' : ''}">${esc(initials(u.full_name))}</div><span>${esc(u.username)}</span></button></div>
        </header>
        <main class="content" id="content" tabindex="-1"></main>
      </div>
    </div>`;
    $('#boot').classList.add('done');
    const app = $('#app');
    $('#menuBtn').addEventListener('click', () => {
      if (window.innerWidth <= 960) app.classList.toggle('mobile-open');
      else { app.classList.toggle('collapsed'); storage.set('hm-collapsed', app.classList.contains('collapsed') ? '1' : '0'); setTimeout(() => window.dispatchEvent(new Event('resize')), 480); }
    });
    $('#backdrop').addEventListener('click', () => app.classList.remove('mobile-open'));
    $$('.nav a').forEach((a) => a.addEventListener('click', () => app.classList.remove('mobile-open')));
    $('#sbLogout').addEventListener('click', confirmLogout);
    $('#themeBtn').addEventListener('click', (e) => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next; storage.set('hm-theme', next);
      e.currentTarget.innerHTML = icon(next === 'light' ? 'moon' : 'sun');
      const rt = S.route; if (rt && rt.page.redrawCharts) rt.page.redrawCharts();
    });
    $('#userBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleUserMenu(); });
    const gs = $('#gsearch'); if (gs) gs.addEventListener('submit', (e) => { e.preventDefault(); const q = $('input', gs).value.trim(); location.hash = `#/bookings?q=${encodeURIComponent(q)}`; });
    // Clock
    const tick = () => {
      const d = new Date();
      $('#clockT').textContent = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
      $('#clockD').textContent = d.toLocaleDateString('en-US', { weekday: 'short', day: '2-digit', month: 'short' });
    };
    tick(); clearInterval(S.clockTimer); S.clockTimer = setInterval(tick, 1000);
    startIdleWatch();
    route();
  }

  function toggleUserMenu() {
    const host = $('.user-menu'); const ex = $('.dropdown', host);
    if (ex) { ex.remove(); return; }
    const u = S.user;
    host.insertAdjacentHTML('beforeend', `<div class="dropdown" role="menu"><div class="dd-head"><b>${esc(u.full_name)}</b><div class="muted" style="font-size:12px">${esc(u.email || u.username)}</div><span class="role-chip ${u.role}" style="margin-top:6px">${u.role}</span></div>
      <button data-a="pw">${icon('key')} Change password</button><button data-a="perm">${icon('shield')} My access</button><button data-a="out" class="danger">${icon('logout')} Sign out</button></div>`);
    const dd = $('.dropdown', host);
    dd.addEventListener('click', (e) => {
      const a = e.target.closest('button')?.dataset.a; dd.remove();
      if (a === 'pw') changePasswordModal(false); else if (a === 'out') confirmLogout(); else if (a === 'perm') myAccessModal();
    });
    setTimeout(() => document.addEventListener('click', function off(e) { if (!dd.contains(e.target)) { dd.remove(); document.removeEventListener('click', off); } }), 0);
  }
  async function confirmLogout() { if (await confirmDialog({ title: 'Sign out?', message: 'You will need your password to sign back in.', confirm: 'Sign out', ic: 'logout' })) logout(); }
  function myAccessModal() {
    const all = pages.filter((p) => !p.hidden);
    modal({ title: 'My access', ic: 'shieldcheck', width: 420, body: `<p class="muted" style="margin:0 0 12px">Signed in as <b>${esc(S.user.role)}</b>. The server checks these permissions on every request.</p>
      <div class="timeline">${all.map((p) => `<div class="tl" style="grid-template-columns:38px 1fr auto"><div class="tl-ic ${can(p.perm) ? 'good' : ''}">${icon(p.icon)}</div><b>${esc(p.title)}</b>${can(p.perm) ? `<span class="yes">${icon('check')}</span>` : `<span class="no">${icon('lock')}</span>`}</div>`).join('')}</div>`,
      foot: '<button class="btn" data-close>Close</button>' });
  }

  // ---------------- Router ----------------
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const [id, qs] = h.split('?');
    return { id: id || 'dashboard', params: Object.fromEntries(new URLSearchParams(qs || '')) };
  }
  async function route() {
    if (!S.user || S.user.must_change_password || !$('#content')) return;
    const { id, params } = parseHash();
    const page = pages.find((p) => p.id === id) || pages[0];
    const content = $('#content');
    $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === page.id));
    $('#pageTitle').textContent = page.title;
    $('#crumbs').textContent = `${S.hotel} / ${page.group}`;
    document.title = `${page.title} · ${S.hotel}`;
    const old = content.firstElementChild;
    if (old) { old.classList.add('out'); await new Promise((r) => setTimeout(r, 160)); }
    const el = document.createElement('div'); el.className = 'page';
    content.innerHTML = ''; content.appendChild(el);
    S.route = { page, params, el };
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (!can(page.perm)) { restricted(el, page); return; }
    try { await page.render(el, params); }
    catch (e) { if (e.status === 403) restricted(el, page); else if (e.status !== 401) el.innerHTML = `<div class="card">${emptyState(e.message, 'alert')}</div>`; }
  }
  function restricted(el, page) {
    el.innerHTML = `<div class="restricted"><div class="lock-anim">${icon('lock')}</div><h2>Access restricted</h2>
      <p class="muted">${esc(page.title)} is available to administrators only. Your ${esc(S.user.role)} account doesn't include this area. Ask an administrator if you need it.</p>
      <a class="btn gold" href="#/dashboard" style="margin-top:16px;text-decoration:none">${icon('dashboard')} Back to dashboard</a></div>`;
  }
  HM.refresh = () => route();
  window.addEventListener('hashchange', () => { closeAllOverlays(); route(); });
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.route?.page.redrawCharts) S.route.page.redrawCharts(); }, 200); });

  // ---------------- Idle timeout ----------------
  function startIdleWatch() {
    S.lastActivity = Date.now();
    const bump = () => {
      S.lastActivity = Date.now();
      if (S.user && Date.now() - S.lastPing > 4 * 60000) { S.lastPing = Date.now(); api('/auth/me').catch(() => {}); }
    };
    if (!S.idleBound) { ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach((ev) => window.addEventListener(ev, bump, { passive: true })); S.idleBound = true; }
    clearInterval(S.idleTimer);
    S.idleTimer = setInterval(() => {
      if (!S.user || $('#idleModal')) return;
      const limit = (S.user.idle_minutes || 30) * 60000;
      if (Date.now() - S.lastActivity > limit - 60000) idleWarning();
    }, 5000);
  }
  function idleWarning() {
    let left = 60; const C = 2 * Math.PI * 36;
    const m = modal({ title: 'Still there?', ic: 'clock', width: 400, locked: true,
      body: `<div id="idleModal" style="text-align:center"><svg class="idle-ring" viewBox="0 0 84 84"><circle cx="42" cy="42" r="36" stroke="var(--surface-3)"/><circle id="idleArc" cx="42" cy="42" r="36" stroke="var(--gold)" stroke-dasharray="${C}" stroke-dashoffset="0" stroke-linecap="round" transform="rotate(-90 42 42)" style="transition:stroke-dashoffset 1s linear"/><text x="42" y="49" text-anchor="middle" font-size="20" font-weight="700" fill="var(--text)" id="idleN">60</text></svg>
        <p class="muted" style="margin:0">For security you'll be signed out automatically due to inactivity.</p></div>`,
      foot: '<button class="btn" id="idleOut">Sign out now</button><button class="btn gold" id="idleStay">Stay signed in</button>' });
    const t = setInterval(() => {
      left--; const n = $('#idleN', m.el); if (!n) return clearInterval(t);
      n.textContent = left; $('#idleArc', m.el).setAttribute('stroke-dashoffset', C * (1 - left / 60));
      if (left <= 0) { clearInterval(t); m.close(); logout(); }
    }, 1000);
    $('#idleStay', m.el).addEventListener('click', async () => { clearInterval(t); S.lastActivity = Date.now(); m.close(); try { await api('/auth/me'); toast('Session extended'); } catch { /* handled */ } });
    $('#idleOut', m.el).addEventListener('click', () => { clearInterval(t); m.close(); logout(); });
  }

  // Button ripple
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.btn, .qa, .btn-login'); if (!b) return;
    const r = b.getBoundingClientRect(); const s = Math.max(r.width, r.height);
    const sp = document.createElement('span'); sp.className = 'ripple';
    sp.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    b.appendChild(sp); setTimeout(() => sp.remove(), 600);
  });

  // ---------------- Boot ----------------
  HM.start = async () => {
    try { const c = await fetch('/api/config').then((r) => r.json()); S.hotel = c.hotel_name; } catch { /* default */ }
    try {
      const me = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (me.ok) { const d = await me.json(); S.user = d.user; startApp(true); return; }
    } catch { /* offline */ }
    showLogin();
  };

  Object.assign(HM, { $, $$, esc, icon, money, fmtNum, fmtDate, fmtDT, isoDate, addDays, api, toast, modal, overlay, confirmDialog, formData, showFormError, withBusy, countUp,
    areaChart, barChart, donut, sparkline, hbars, table, emptyState, can, STATUS_LABEL, changePasswordModal });
})();
