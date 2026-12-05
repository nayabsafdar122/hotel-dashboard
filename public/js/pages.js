/* Pages. Every action here is also checked on the server; `can()` only decides what to show. */
(() => {
  'use strict';
  const { $, $$, esc, icon, money, fmtNum, fmtDate, fmtDT, isoDate, addDays, api, toast, modal, overlay, confirmDialog, formData, showFormError, withBusy, countUp,
    areaChart, barChart, donut, sparkline, hbars, table, emptyState, can, STATUS_LABEL, S } = window.HM;
  const reg = window.HM.register;
  const ROOM_COLORS = { available: '#14b8a6', occupied: '#f59e0b', reserved: '#4f6bed', dirty: '#b9a35e', unprepared: '#3b82f6', prepared: '#94a3b8', checkout: '#ef4444', closing: '#8b5cf6' };
  const pill = (s) => `<span class="pill ${esc(s)}">${esc(STATUS_LABEL[s] || s)}</span>`;
  const skeleton = (n = 4, h = 140) => `<div class="grid g-4">${Array.from({ length: n }, () => `<div class="sk" style="height:${h}px"></div>`).join('')}</div><div class="sk" style="height:320px;margin-top:20px"></div>`;
  const dayLabel = (s) => { const d = new Date(s + 'T12:00:00'); return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}`; };
  const fillDays = (rows, n, key = 'd', fields = ['c']) => {
    const out = []; const today = isoDate();
    for (let i = n - 1; i >= 0; i--) { const d = addDays(today, -i); const r = rows.find((x) => x[key] === d) || {}; out.push({ d, ...Object.fromEntries(fields.map((f) => [f, r[f] || 0])) }); }
    return out;
  };

  // ================= DASHBOARD =================
  reg({
    id: 'dashboard', title: 'Dashboard', icon: 'dashboard', group: 'Overview', perm: 'dashboard.view',
    async render(el) {
      el.innerHTML = skeleton();
      const d = await api('/dashboard');
      const fin = d.finance;
      const hr = new Date().getHours();
      const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
      const occupied = (d.rooms.find((r) => r.status === 'occupied') || {}).c || 0;
      const occ = d.total_rooms ? Math.round((occupied / d.total_rooms) * 100) : 0;
      const checkins = fillDays(d.weekly_checkins, 14);

      const quick = [
        { t: 'New Booking', s: 'Reserve or check in', ic: 'plus', c: ['#4f7cff', '#2747d6'], perm: 'bookings.create', go: () => window.HM.newBooking() },
        { t: 'Booking History', s: 'All reservations', ic: 'list', c: ['#3657d8', '#1f2f8a'], perm: 'bookings.view', href: '#/bookings' },
        { t: 'Current Guests', s: `${d.current_guests} in-house`, ic: 'users', c: ['#0ea5a4', '#0b766f'], perm: 'bookings.view', href: '#/bookings?status=checked_in' },
        { t: 'Checkout Guest', s: `${d.departures_today} due today`, ic: 'logout', c: ['#f43f5e', '#b4173a'], perm: 'bookings.checkout', href: '#/frontdesk?filter=occupied' },
        { t: 'Availability', s: 'Free rooms now', ic: 'calcheck', c: ['#8b5cf6', '#5b2bc4'], perm: 'frontdesk.view', href: '#/frontdesk?filter=available' },
        { t: 'Restaurant POS', s: 'Take an order', ic: 'utensils', c: ['#f59e0b', '#c2410c'], perm: 'restaurant.order', href: '#/restaurant' },
        can('finance.view')
          ? { t: 'Transactions', s: 'Cash in & out', ic: 'wallet', c: ['#10b981', '#047857'], perm: 'finance.view', href: '#/accounts' }
          : { t: 'Assets', s: 'Inventory & supplies', ic: 'box', c: ['#10b981', '#047857'], perm: 'assets.view', href: '#/assets' },
        { t: 'Customer List', s: 'Guest directory', ic: 'user', c: ['#0ea5e9', '#0369a1'], perm: 'guests.view', href: '#/guests' },
      ].filter((q) => can(q.perm));

      const kpis = [
        { l: 'In-house guests', v: d.current_guests, ic: 'bed', k: ['#14b8a6', '#0e7490'], foot: `${occ}% occupancy`, spark: checkins.map((x) => x.c), href: '#/bookings?status=checked_in' },
        { l: 'Upcoming bookings', v: d.upcoming, ic: 'calendar', k: ['#4f7cff', '#3046c4'], foot: `${d.arrivals_today} arriving today`, spark: checkins.map((x) => x.c).reverse(), href: '#/bookings?status=reserved' },
        { l: 'Total checkouts', v: d.total_checkouts, ic: 'door', k: ['#f43f5e', '#be123c'], foot: `${d.departures_today} departures today`, spark: checkins.map((x) => x.c), href: '#/bookings?status=checked_out' },
        fin ? { l: 'Booked this month', v: fin.month_booked, money: true, ic: 'coins', k: ['#8b5cf6', '#6d28d9'], foot: `${money(fin.outstanding, true)} outstanding`, spark: fill30(fin.daily).map((x) => x.income), href: '#/reports' }
          : { l: 'Arrivals today', v: d.arrivals_today, ic: 'sparkles', k: ['#8b5cf6', '#6d28d9'], foot: 'Expected check-ins', spark: checkins.map((x) => x.c), href: '#/bookings?status=reserved' },
      ];

      el.innerHTML = `
        <div class="welcome"><div><h2>${greet}, ${esc(S.user.full_name.split(' ')[0])} <span class="wave">👋</span></h2><p>Here's what's happening at ${esc(S.hotel)} today.</p></div>
          <button class="btn" id="dashRefresh">${icon('refresh')} Refresh</button></div>
        <div class="quick stagger">${quick.map((q, i) => `<${q.href ? `a href="${q.href}"` : 'button'} class="qa" data-q="${i}" style="--c1:${q.c[0]};--c2:${q.c[1]}"><span class="qa-ic">${icon(q.ic)}</span><span><b>${q.t}</b><small>${esc(q.s)}</small></span>${icon('arrowright', 'arrow')}</${q.href ? 'a' : 'button'}>`).join('')}</div>
        <div class="grid g-4 stagger">${kpis.map((k, i) => `<a class="card kpi" href="${k.href}" style="--k1:${k.k[0]};--k2:${k.k[1]};text-decoration:none;color:inherit">
          <div class="kpi-top"><div><div class="kpi-label">${k.l}</div><div class="kpi-value" data-kv="${i}">0</div></div><div class="kpi-ic">${icon(k.ic)}</div></div>
          <div class="kpi-foot">${esc(k.foot)}</div>${sparkline(k.spark, k.k[0])}</a>`).join('')}</div>
        <div class="grid g-main section stagger">
          <div class="card"><div class="card-head"><div><h3 class="card-title">${icon(fin ? 'trendup' : 'activity')} ${fin ? 'Revenue vs expenses' : 'Check-ins'}</h3><div class="card-sub">${fin ? 'Last 30 days, from recorded transactions' : 'Arrivals over the last 14 days'}</div></div>
            ${fin ? `<div class="legend"><span><i style="background:#e0b25b"></i>Income ${money(fin.month_income, true)}</span><span><i style="background:#4f7cff"></i>Expenses ${money(fin.month_expense, true)}</span></div>` : ''}</div>
            <div id="mainChart"></div></div>
          <div class="card"><div class="card-head"><div><h3 class="card-title">${icon('bed')} Room status</h3><div class="card-sub">${d.total_rooms} rooms across all floors</div></div><a class="btn sm" href="#/frontdesk">Front desk ${icon('chevron')}</a></div><div id="roomDonut"></div></div>
        </div>
        <div class="card section" style="animation:rise .7s .3s var(--ease) both">
          <div class="card-head"><div><h3 class="card-title">${icon('receipt')} Latest bookings</h3><div class="card-sub">Most recent reservations and stays</div></div>
            <div class="toolbar" style="margin:0"><div class="search-box">${icon('search')}<input class="input" id="recentQ" placeholder="Filter…"></div><a class="btn primary" href="#/bookings">${icon('eye')} View all</a></div></div>
          <div id="recentTbl"></div></div>`;

      $('#dashRefresh', el).addEventListener('click', () => window.HM.refresh());
      $$('[data-q]', el).forEach((b) => { const q = quick[+b.dataset.q]; if (q.go) b.addEventListener('click', q.go); });
      kpis.forEach((k, i) => countUp($(`[data-kv="${i}"]`, el), k.v, { prefix: k.money ? 'Rs ' : '' }));

      const drawCharts = () => {
        const mc = $('#mainChart', el); if (!mc) return;
        if (fin) {
          const days = fill30(fin.daily);
          areaChart(mc, { labels: days.map((x) => dayLabel(x.d)), series: [{ name: 'Income', color: '#e0b25b', values: days.map((x) => x.income) }, { name: 'Expenses', color: '#4f7cff', values: days.map((x) => x.expense) }], fmt: (v, s) => money(v, s) });
        } else {
          barChart(mc, { labels: checkins.map((x) => dayLabel(x.d)), series: [{ name: 'Check-ins', color: '#4f7cff', values: checkins.map((x) => x.c) }] });
        }
        const order = ['occupied', 'available', 'reserved', 'dirty', 'unprepared', 'prepared', 'checkout', 'closing'];
        donut($('#roomDonut', el), order.map((s) => ({ label: s[0].toUpperCase() + s.slice(1), value: (d.rooms.find((r) => r.status === s) || {}).c || 0, color: ROOM_COLORS[s] })).filter((x) => x.value), { center: occ + '%', label: 'Occupancy' });
      };
      this.redrawCharts = drawCharts;
      requestAnimationFrame(drawCharts);

      const cols = [
        { key: 'code', label: 'Order ID', render: (r) => `<span class="code">#${esc(r.code)}</span>` },
        { key: 'created_at', label: 'Date', render: (r) => `<span class="muted">${fmtDT(r.created_at)}</span>` },
        { key: 'guest', label: 'Customer', render: (r) => `<b>${esc(r.guest)}</b>` },
        { key: 'room', label: 'Room' },
        { key: 'check_in', label: 'Check-in', render: (r) => fmtDate(r.check_in) },
        { key: 'check_out', label: 'Check-out', render: (r) => fmtDate(r.check_out) },
        { key: 'status', label: 'Status', render: (r) => pill(r.status) },
      ];
      if (fin) cols.push({ key: 'total', label: 'Price', align: 'r', render: (r) => money(r.total) });
      const drawTbl = (rows) => table($('#recentTbl', el), { columns: cols, rows, pageSize: 8, onRow: (r) => window.HM.openBooking(r.id) });
      drawTbl(d.recent);
      $('#recentQ', el).addEventListener('input', (e) => { const q = e.target.value.toLowerCase(); drawTbl(d.recent.filter((r) => `${r.code} ${r.guest} ${r.room} ${r.status}`.toLowerCase().includes(q))); });
    },
  });
  function fill30(daily) { return fillDays(daily, 30, 'd', ['income', 'expense']); }

  // ================= FRONT DESK =================
  reg({
    id: 'frontdesk', title: 'Front Desk', icon: 'desk', group: 'Overview', perm: 'frontdesk.view',
    async render(el, params) {
      el.innerHTML = skeleton(8, 70);
      const data = await api('/rooms');
      let filter = params.filter || null;
      const counts = Object.fromEntries(data.statuses.map((s) => [s, data.rooms.filter((r) => r.status === s).length]));
      el.innerHTML = `
        <div class="toolbar"><div class="search-box">${icon('search')}<input class="input" id="roomQ" placeholder="Find room or guest…"></div><span class="spacer"></span>
          <button class="btn" id="fdRefresh">${icon('refresh')} Refresh</button>${can('bookings.create') ? `<button class="btn gold" id="fdBook">${icon('plus')} New booking</button>` : ''}</div>
        <div class="status-bar stagger">${data.statuses.map((s) => `<button class="st-chip st-${s} ${filter === s ? 'on' : ''}" data-s="${s}"><b class="num">${counts[s]}</b><span>${s}</span></button>`).join('')}</div>
        <div id="floors"></div>`;
      const drawRooms = () => {
        const q = ($('#roomQ', el).value || '').toLowerCase();
        const floors = [...new Set(data.rooms.map((r) => r.floor))].sort();
        let n = 0;
        $('#floors', el).innerHTML = floors.map((f) => `<div class="floor"><div class="floor-label">Floor ${f}</div><div class="rooms">${data.rooms.filter((r) => r.floor === f).map((r) => {
          const hit = (!filter || r.status === filter) && (!q || r.number.includes(q) || (r.booking && r.booking.guest.toLowerCase().includes(q)));
          return `<button class="room st-${r.status} ${hit ? '' : 'dim'}" data-id="${r.id}" data-st="${r.status}" style="animation-delay:${n++ * 30}ms">${icon('door', 'door')}
            <div class="room-no">${esc(r.number)}</div><div class="room-type">${esc(r.type)} · ${money(r.rate, true)}</div>
            ${r.booking ? `<div class="room-guest">${icon('user')} ${esc(r.booking.guest)}</div>` : ''}<span class="room-st">${r.status}</span></button>`;
        }).join('')}</div></div>`).join('');
        $$('.room', el).forEach((b) => b.addEventListener('click', () => roomDrawer(data.rooms.find((r) => r.id === +b.dataset.id), data, () => window.HM.refresh())));
      };
      drawRooms();
      $$('.st-chip', el).forEach((c) => c.addEventListener('click', () => { filter = filter === c.dataset.s ? null : c.dataset.s; $$('.st-chip', el).forEach((x) => x.classList.toggle('on', x.dataset.s === filter)); drawRooms(); }));
      $('#roomQ', el).addEventListener('input', drawRooms);
      $('#fdRefresh', el).addEventListener('click', () => window.HM.refresh());
      const nb = $('#fdBook', el); if (nb) nb.addEventListener('click', () => window.HM.newBooking());
    },
  });

  function roomDrawer(room, data, done) {
    const b = room.booking;
    const due = b ? b.total - b.paid : 0;
    const pct = b && b.total ? Math.min(100, Math.round((b.paid / b.total) * 100)) : 0;
    const type = data.types.find((t) => t.id === room.type_id);
    const d = overlay(`<aside class="drawer st-${room.status}" role="dialog" aria-label="Room ${esc(room.number)}">
      <div class="drawer-hero"><button class="icon-btn" data-close style="position:absolute;right:16px;top:16px" aria-label="Close">${icon('x')}</button>
        <div class="muted" style="font-size:12px;text-transform:uppercase;letter-spacing:1.5px">Room</div><div class="room-no">${esc(room.number)}</div>
        <div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="room-st" style="--c:${ROOM_COLORS[room.status]}">${room.status}</span><span class="muted">${esc(room.type)} · ${money(room.rate)}/night · Floor ${room.floor}</span></div></div>
      <div class="drawer-body">
        ${b ? `<div><h4 style="margin:0 0 10px">Current guest</h4><dl class="kv"><dt>Guest</dt><dd>${esc(b.guest)}</dd><dt>Phone</dt><dd>${esc(b.phone || '—')}</dd><dt>Booking</dt><dd><span class="code">#${esc(b.code)}</span></dd>
          <dt>Stay</dt><dd>${fmtDate(b.check_in)} → ${fmtDate(b.check_out)}</dd></dl></div>
          <div class="bill"><div class="row"><span>Total bill</span><b class="num">${money(b.total)}</b></div><div class="row"><span>Paid</span><span class="num amt-in">${money(b.paid)}</span></div>
            <div class="row total"><span>Balance due</span><span class="num ${due > 0 ? 'due' : ''}">${money(due)}</span></div><div class="progress"><i style="width:${pct}%"></i></div></div>
          <div style="display:grid;gap:8px">
            <button class="btn" data-a="view">${icon('receipt')} Open booking</button>
            ${can('bookings.checkout') ? `<button class="btn danger" data-a="checkout">${icon('logout')} Check out${due > 0 ? ` & collect ${money(due)}` : ''}</button>` : ''}
          </div>`
        : `${can('bookings.create') && ['available', 'prepared', 'reserved'].includes(room.status) ? `<button class="btn gold" data-a="book">${icon('plus')} Book / check in this room</button>` : ''}`}
        ${can('frontdesk.edit') && !b ? `<div><h4 style="margin:0 0 10px">Housekeeping status</h4><div class="status-picker">${data.statuses.filter((s) => s !== 'occupied').map((s) => `<button class="${s === room.status ? 'on' : ''}" data-s="${s}" style="--c:${ROOM_COLORS[s]}">${s}</button>`).join('')}</div></div>` : ''}
        ${can('rooms.rates') && type ? `<div><h4 style="margin:0 0 10px">${esc(type.name)} nightly rate <span class="pill admin" style="margin-left:6px">Admin</span></h4>
          <form class="toolbar" id="rateForm" style="margin:0"><input class="input" name="rate" type="number" min="1" value="${type.rate}" style="flex:1"><button class="btn">${icon('check')} Save</button></form>
          <div class="muted" style="font-size:12px">Applies to new bookings for every ${esc(type.name)} room.</div></div>` : ''}
      </div></aside>`, { drawer: true });
    const act = async (fn) => { try { await fn(); d.close(); done(); } catch (e) { toast(e.message, 'err'); } };
    $$('[data-s]', d.el).forEach((btn) => btn.addEventListener('click', () => act(async () => { await api(`/rooms/${room.id}/status`, { method: 'PATCH', body: { status: btn.dataset.s } }); toast(`Room ${room.number} marked ${btn.dataset.s}`); })));
    const on = (a, fn) => { const x = $(`[data-a="${a}"]`, d.el); if (x) x.addEventListener('click', fn); };
    on('view', () => { d.close(); window.HM.openBooking(b.id); });
    on('book', () => { d.close(); window.HM.newBooking({ room_id: room.id }); });
    on('checkout', async () => {
      if (await confirmDialog({ title: `Check out room ${room.number}?`, message: due > 0 ? `The remaining balance of <b>${money(due)}</b> will be recorded as collected.` : 'The bill is fully paid.', confirm: 'Check out', danger: true, ic: 'logout' })) {
        act(async () => { await api(`/bookings/${b.id}`, { method: 'PATCH', body: { action: 'checkout' } }); toast(`${b.guest} checked out. Room set to dirty.`); });
      }
    });
    const rf = $('#rateForm', d.el);
    if (rf) rf.addEventListener('submit', (e) => { e.preventDefault(); act(async () => { await api(`/room-types/${type.id}`, { method: 'PUT', body: { rate: rf.rate.value } }); toast('Rate updated'); }); });
  }

  // ================= BOOKINGS =================
  reg({
    id: 'bookings', title: 'Bookings', icon: 'calendar', group: 'Operations', perm: 'bookings.view',
    async render(el, params) {
      const st = { status: params.status || '', q: params.q || '', from: params.from || '', to: params.to || '' };
      el.innerHTML = `
        <div class="toolbar">
          <div class="tabs" id="bTabs">${[['', 'All'], ['reserved', 'Reserved'], ['checked_in', 'In-house'], ['checked_out', 'Checked out'], ['cancelled', 'Cancelled']].map(([v, l]) => `<button data-v="${v}" class="${st.status === v ? 'on' : ''}">${l}</button>`).join('')}</div>
          <span class="spacer"></span>
          ${can('bookings.create') ? `<button class="btn gold" id="bNew">${icon('plus')} New booking</button>` : ''}
        </div>
        <div class="card">
          <form class="toolbar" id="bFilter">
            <div class="search-box">${icon('search')}<input class="input" name="q" value="${esc(st.q)}" placeholder="Guest, phone, booking ID, room"></div>
            <input class="input" type="date" name="from" value="${esc(st.from)}" aria-label="From date"><input class="input" type="date" name="to" value="${esc(st.to)}" aria-label="To date">
            <button class="btn primary">${icon('filter')} Apply</button><span class="spacer"></span><button class="btn" type="button" id="bPrint">${icon('printer')} Print</button>
          </form>
          <div id="bSummary"></div><div id="bTable" class="printable"></div>
        </div>`;
      const load = async () => {
        const qs = new URLSearchParams(Object.entries(st).filter(([, v]) => v)).toString();
        $('#bTable', el).innerHTML = '<div class="sk" style="height:300px"></div>';
        const d = await api('/bookings?' + qs);
        const t = d.totals;
        $('#bSummary', el).innerHTML = `<div class="summary-box" style="margin-bottom:16px"><div><small>Bookings</small><b>${d.bookings.length}</b></div><div><small>Total billed</small><b>${money(t.total)}</b></div><div><small>Collected</small><b class="amt-in">${money(t.paid)}</b></div><div><small>Outstanding</small><b class="${t.total - t.paid > 0 ? 'due' : ''}">${money(t.total - t.paid)}</b></div></div>`;
        table($('#bTable', el), {
          rows: d.bookings, pageSize: 15, onRow: (r) => window.HM.openBooking(r.id), empty: 'No bookings match these filters',
          columns: [
            { key: 'code', label: 'Booking', render: (r) => `<span class="code">#${esc(r.code)}</span>` },
            { key: 'guest', label: 'Guest', render: (r) => `<b>${esc(r.guest)}</b><div class="muted" style="font-size:12px">${esc(r.phone || '')}</div>` },
            { key: 'room', label: 'Room', render: (r) => `${esc(r.room)} <span class="muted">· ${esc(r.room_type)}</span>` },
            { key: 'check_in', label: 'Check-in', render: (r) => fmtDate(r.check_in) },
            { key: 'check_out', label: 'Check-out', render: (r) => fmtDate(r.check_out) },
            { key: 'total', label: 'Total', align: 'r', render: (r) => money(r.total) },
            { key: 'paid', label: 'Paid', align: 'r', render: (r) => money(r.paid) },
            { key: 'due', label: 'Due', align: 'r', sortVal: (r) => r.total - r.paid, render: (r) => (r.total - r.paid > 0 ? `<span class="due">${money(r.total - r.paid)}</span>` : '<span class="muted">—</span>') },
            { key: 'status', label: 'Status', render: (r) => pill(r.status) },
          ],
        });
      };
      $$('#bTabs button', el).forEach((b) => b.addEventListener('click', () => { st.status = b.dataset.v; $$('#bTabs button', el).forEach((x) => x.classList.toggle('on', x === b)); load(); }));
      $('#bFilter', el).addEventListener('submit', (e) => { e.preventDefault(); Object.assign(st, formData(e.target)); load(); });
      $('#bPrint', el).addEventListener('click', () => window.print());
      const nb = $('#bNew', el); if (nb) nb.addEventListener('click', () => window.HM.newBooking());
      await load();
    },
  });

  // ---- New booking modal ----
  window.HM.newBooking = async (pre = {}) => {
    if (!can('bookings.create')) return toast('You do not have permission to create bookings.', 'err');
    const { rooms } = await api('/rooms');
    const today = isoDate();
    const m = modal({
      title: 'New booking', ic: 'calendar', width: 720,
      body: `<form class="form" id="nbForm" autocomplete="off">
        <div class="f" style="position:relative"><span>Guest</span>
          <div class="search-box">${icon('search')}<input class="input" id="gSearch" placeholder="Type guest name or phone (returning guests appear here)" style="width:100%"></div>
          <div id="gResults" class="dropdown hidden" style="left:0;right:0;width:auto;top:68px;max-height:240px;overflow:auto"></div>
          <input type="hidden" name="guest_id"></div>
        <div id="gChosen" class="hidden"></div>
        <div id="newGuest" class="form-row" style="--cols:2">
          <label class="f"><span>Full name *</span><input class="input" name="g_name" maxlength="80"></label>
          <label class="f"><span>Phone</span><input class="input" name="g_phone" inputmode="tel" maxlength="20" placeholder="03xx xxxxxxx"></label>
          <label class="f"><span>CNIC / Passport</span><input class="input" name="g_cnic" maxlength="20"></label>
          <label class="f"><span>City / Address</span><input class="input" name="g_address" maxlength="200"></label>
        </div>
        <div class="form-row" style="--cols:3">
          <label class="f"><span>Room *</span><select class="select" name="room_id" required><option value="">Choose a room</option>${rooms.map((r) => `<option value="${r.id}" data-rate="${r.rate}" data-st="${r.status}" ${pre.room_id === r.id ? 'selected' : ''}>${esc(r.number)} · ${esc(r.type)} · ${money(r.rate)} ${r.status !== 'available' ? `(${r.status})` : ''}</option>`).join('')}</select></label>
          <label class="f"><span>Check-in *</span><input class="input" type="date" name="check_in" value="${today}" required></label>
          <label class="f"><span>Check-out *</span><input class="input" type="date" name="check_out" value="${addDays(today, 1)}" required></label>
        </div>
        <div class="form-row" style="--cols:4">
          <label class="f"><span>Discount</span><input class="input" type="number" name="discount" min="0" value="0"></label>
          <label class="f"><span>Service charge</span><input class="input" type="number" name="service_charge" min="0" value="0"></label>
          <label class="f"><span>Advance paid</span><input class="input" type="number" name="paid" min="0" value="0"></label>
          <label class="f"><span>Method</span><select class="select" name="method"><option value="cash">Cash</option><option value="card">Card</option><option value="cheque">Cheque</option><option value="transfer">Bank transfer</option></select></label>
        </div>
        <label class="switch"><input type="checkbox" name="check_in_now" checked><i></i> Check the guest in now</label>
        <div class="summary-box" id="nbSum"></div>
      </form>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn gold" id="nbSave">${icon('check')} Confirm booking</button>`,
    });
    const f = $('#nbForm', m.el);
    const calc = () => {
      const opt = f.room_id.selectedOptions[0]; const rate = +(opt?.dataset.rate || 0);
      const nights = Math.max(0, Math.round((Date.parse(f.check_out.value) - Date.parse(f.check_in.value)) / 864e5)) || 0;
      const total = Math.max(0, rate * nights + +f.service_charge.value - +f.discount.value);
      $('#nbSum', m.el).innerHTML = `<div><small>Nights</small><b>${nights}</b></div><div><small>Rate</small><b>${money(rate)}</b></div><div><small>Total</small><b class="bump">${money(total)}</b></div><div><small>Balance</small><b class="${total - f.paid.value > 0 ? 'due' : ''}">${money(total - +f.paid.value)}</b></div>`;
      if (f.check_in.value > today) f.check_in_now.checked = false;
    };
    f.addEventListener('input', calc); calc();
    f.g_name.addEventListener('input', () => { f.g_name.dataset.touched = '1'; });
    m.el.addEventListener('mousedown', (e) => { if (!e.target.closest('#gResults, #gSearch')) $('#gResults', m.el).classList.add('hidden'); });
    // Guest lookup
    let tmr;
    $('#gSearch', m.el).addEventListener('input', (e) => {
      clearTimeout(tmr); const q = e.target.value.trim(); const box = $('#gResults', m.el);
      if (!f.guest_id.value && !f.g_name.dataset.touched) f.g_name.value = q;
      if (q.length < 2) { box.classList.add('hidden'); return; }
      tmr = setTimeout(async () => {
        const { guests } = await api('/guests?q=' + encodeURIComponent(q));
        box.innerHTML = guests.length ? guests.slice(0, 8).map((g) => `<button type="button" data-g="${g.id}">${icon('user')}<span><b>${esc(g.name)}</b><br><small class="muted">${esc(g.phone || '')} · ${esc(g.address || '')} · ${g.stays} stays</small></span></button>`).join('') : '<div class="muted" style="padding:10px">No match. Fill in the new guest details below.</div>';
        box.classList.remove('hidden');
        $$('[data-g]', box).forEach((b) => b.addEventListener('click', () => {
          const g = guests.find((x) => x.id === +b.dataset.g);
          f.guest_id.value = g.id; box.classList.add('hidden'); $('#newGuest', m.el).classList.add('hidden');
          const ch = $('#gChosen', m.el); ch.classList.remove('hidden');
          ch.innerHTML = `<div class="bill" style="display:flex;align-items:center;gap:12px"><div class="avatar">${esc(g.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</div><div><b>${esc(g.name)}</b><div class="muted" style="font-size:12px">${esc(g.phone || '')} · ${g.stays} previous stays</div></div><button type="button" class="btn sm" style="margin-left:auto" id="gClear">Change</button></div>`;
          $('#gClear', m.el).addEventListener('click', () => { f.guest_id.value = ''; ch.classList.add('hidden'); $('#newGuest', m.el).classList.remove('hidden'); });
        }));
      }, 250);
    });
    const save = () => withBusy($('#nbSave', m.el), async () => {
      const d = formData(f);
      const body = { room_id: d.room_id, check_in: d.check_in, check_out: d.check_out, discount: d.discount, service_charge: d.service_charge, paid: d.paid, method: d.method, check_in_now: d.check_in_now };
      if (d.guest_id) body.guest_id = d.guest_id;
      else body.guest = { name: d.g_name, phone: d.g_phone, cnic: d.g_cnic, address: d.g_address };
      try {
        const r = await api('/bookings', { method: 'POST', body });
        m.close(); toast(`Booking #${r.code} confirmed${d.check_in_now ? ' and guest checked in' : ''}.`);
        window.HM.refresh();
      } catch (e) { showFormError(f, e.message); }
    });
    $('#nbSave', m.el).addEventListener('click', save);
    f.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  };

  // ---- Booking detail ----
  window.HM.openBooking = async (id) => {
    const { booking: b, guest: g, orders, payments } = await api(`/bookings/${id}`);
    const due = b.total - b.paid;
    const m = modal({
      title: `Booking #${b.code}`, ic: 'receipt', width: 760,
      body: `<div class="printable" id="invoice">
        <div class="print-only" style="text-align:center;margin-bottom:16px"><h2 style="margin:0">${esc(S.hotel)}</h2><div>Guest invoice · #${esc(b.code)}</div><div>Printed ${new Date().toLocaleString()}</div></div>
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap">${pill(b.status)}<span class="muted">Created ${fmtDT(b.created_at)}</span></div>
        <div class="grid g-2" style="gap:16px">
          <div class="bill"><h4 style="margin:0 0 10px">${icon('user')} Guest</h4><dl class="kv"><dt>Name</dt><dd>${esc(g.name)}</dd><dt>Phone</dt><dd>${esc(g.phone || '—')}</dd><dt>CNIC</dt><dd>${esc(g.cnic || '—')}</dd><dt>Address</dt><dd>${esc(g.address || '—')}</dd></dl></div>
          <div class="bill"><h4 style="margin:0 0 10px">${icon('bed')} Stay</h4><dl class="kv"><dt>Room</dt><dd>${esc(b.room)} · ${esc(b.room_type)}</dd><dt>Check-in</dt><dd>${fmtDate(b.check_in)}</dd><dt>Check-out</dt><dd>${fmtDate(b.check_out)}</dd><dt>Nights</dt><dd>${Math.round((Date.parse(b.check_out) - Date.parse(b.check_in)) / 864e5)}</dd></dl></div>
        </div>
        <div class="bill" style="margin-top:16px">
          <div class="row"><span>Room rent</span><span class="num">${money(b.room_rent)}</span></div>
          <div class="row"><span>Restaurant</span><span class="num">${money(b.restaurant_bill)}</span></div>
          <div class="row"><span>Service charges</span><span class="num">${money(b.service_charge)}</span></div>
          ${b.discount ? `<div class="row"><span>Discount</span><span class="num amt-out">− ${money(b.discount)}</span></div>` : ''}
          ${b.tax ? `<div class="row"><span>Tax</span><span class="num">${money(b.tax)}</span></div>` : ''}
          <div class="row total"><span>Total</span><span class="num">${money(b.total)}</span></div>
          <div class="row"><span>Paid</span><span class="num amt-in">${money(b.paid)}</span></div>
          <div class="row"><b>Balance due</b><b class="num ${due > 0 ? 'due' : ''}">${money(due)}</b></div>
          <div class="progress no-print"><i style="width:${b.total ? Math.min(100, (b.paid / b.total) * 100) : 0}%"></i></div>
        </div>
        ${payments.length ? `<h4 style="margin:18px 0 8px">Payments</h4><div class="timeline">${payments.map((p) => `<div class="tl"><div class="tl-ic good">${icon('coins')}</div><div><b>${money(p.amount)}</b><small>${esc(p.method)} · ${esc(p.note || '')}</small></div><time>${fmtDT(p.created_at)}</time></div>`).join('')}</div>` : ''}
        ${orders.length ? `<h4 style="margin:18px 0 8px">Restaurant orders</h4><div class="timeline">${orders.map((o) => `<div class="tl"><div class="tl-ic gold">${icon('utensils')}</div><div><b>${money(o.total)}</b><small>${o.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</small></div><time>${fmtDT(o.created_at)}</time></div>`).join('')}</div>` : ''}
        <div class="print-only sig-row"><span>Guest signature ____________</span><span>Verified by ____________</span></div>
      </div>
      <div id="payBox" class="hidden" style="margin-top:16px"><form class="toolbar bill" id="payForm" style="margin:0"><input class="input" name="amount" type="number" min="1" max="${Math.max(0, due)}" value="${Math.max(0, due)}" style="flex:1" aria-label="Amount"><select class="select" name="method"><option value="cash">Cash</option><option value="card">Card</option><option value="cheque">Cheque</option><option value="transfer">Transfer</option></select><button class="btn success">${icon('check')} Record</button></form></div>`,
      foot: `${can('bookings.delete') && b.status !== 'checked_in' ? `<button class="btn ghost-danger" data-a="delete" style="margin-right:auto">${icon('trash')} Delete</button>` : ''}
        <button class="btn" data-a="print">${icon('printer')} Print invoice</button>
        ${b.status === 'reserved' ? `<button class="btn" data-a="cancel">${icon('x')} Cancel</button><button class="btn primary" data-a="checkin">${icon('login')} Check in</button>` : ''}
        ${['reserved', 'checked_in'].includes(b.status) && due > 0 ? `<button class="btn" data-a="pay">${icon('coins')} Payment</button>` : ''}
        ${b.status === 'checked_in' && can('bookings.checkout') ? `<button class="btn danger" data-a="checkout">${icon('logout')} Check out</button>` : ''}`,
    });
    const act = async (body, msg) => { try { await api(`/bookings/${b.id}`, { method: 'PATCH', body }); toast(msg); m.close(); window.HM.refresh(); } catch (e) { toast(e.message, 'err'); } };
    const on = (a, fn) => { const x = $(`[data-a="${a}"]`, m.el); if (x) x.addEventListener('click', fn); };
    on('print', () => window.print());
    on('checkin', () => act({ action: 'checkin' }, `${g.name} checked in to room ${b.room}.`));
    on('cancel', async () => { if (await confirmDialog({ title: 'Cancel this reservation?', message: 'The room will be released.', confirm: 'Cancel reservation', danger: true })) act({ action: 'cancel' }, 'Reservation cancelled.'); });
    on('checkout', async () => { if (await confirmDialog({ title: 'Check out guest?', message: due > 0 ? `Remaining <b>${money(due)}</b> will be recorded as collected.` : 'Bill is fully paid.', confirm: 'Check out', danger: true, ic: 'logout' })) act({ action: 'checkout' }, `${g.name} checked out.`); });
    on('pay', () => { $('#payBox', m.el).classList.toggle('hidden'); $('#payForm input', m.el).focus(); });
    on('delete', async () => {
      if (await confirmDialog({ title: 'Delete booking permanently?', message: `Booking #${esc(b.code)} will be removed. Linked payments are kept in Accounts. This cannot be undone and will be recorded in the audit log.`, confirm: 'Delete', danger: true, ic: 'trash' })) {
        try { await api(`/bookings/${b.id}`, { method: 'DELETE' }); toast('Booking deleted.'); m.close(); window.HM.refresh(); } catch (e) { toast(e.message, 'err'); }
      }
    });
    $('#payForm', m.el).addEventListener('submit', (e) => { e.preventDefault(); const d = formData(e.target); act({ action: 'payment', amount: d.amount, method: d.method }, `${money(d.amount)} payment recorded.`); });
  };

  // ================= GUESTS =================
  reg({
    id: 'guests', title: 'Guests', icon: 'users', group: 'Operations', perm: 'guests.view',
    async render(el) {
      el.innerHTML = `<div class="card">
        <div class="toolbar"><form class="search-box" id="gq">${icon('search')}<input class="input" name="q" placeholder="Search name, phone, city"></form><span class="spacer"></span>
          ${can('guests.export') ? `<a class="btn" href="/api/guests/export.csv" download>${icon('download')} Export CSV</a>` : ''}
          ${can('guests.create') ? `<button class="btn gold" id="gAdd">${icon('plus')} Add guest</button>` : ''}</div>
        <div id="gNote"></div><div id="gTbl"></div></div>`;
      const load = async (q = '') => {
        const d = await api('/guests?q=' + encodeURIComponent(q));
        $('#gNote', el).innerHTML = d.masked ? `<div class="bill" style="display:flex;gap:10px;align-items:center;margin-bottom:14px;font-size:13px">${icon('shield', 'gold')} ID numbers and emails are partly hidden for your role. Administrators can see full details.</div>` : '';
        table($('#gTbl', el), {
          rows: d.guests, pageSize: 15, empty: 'No guests found',
          columns: [
            { key: 'name', label: 'Name', render: (r) => `<div style="display:flex;gap:10px;align-items:center"><div class="avatar" style="width:32px;height:32px;font-size:11px">${esc(r.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</div><b>${esc(r.name)}</b></div>` },
            { key: 'phone', label: 'Phone' }, { key: 'cnic', label: 'CNIC', render: (r) => `<span class="num">${esc(r.cnic || '—')}</span>` },
            { key: 'email', label: 'Email', render: (r) => esc(r.email || '—') }, { key: 'address', label: 'City' },
            { key: 'stays', label: 'Stays', align: 'r' }, { key: 'last_stay', label: 'Last stay', render: (r) => fmtDate(r.last_stay) },
          ],
        });
      };
      let t; $('#gq input', el).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => load(e.target.value), 250); });
      $('#gq', el).addEventListener('submit', (e) => e.preventDefault());
      const add = $('#gAdd', el);
      if (add) add.addEventListener('click', () => {
        const m = modal({ title: 'Add guest', ic: 'user', width: 520, body: `<form class="form" id="agf"><label class="f"><span>Full name *</span><input class="input" name="name" required maxlength="80"></label>
          <div class="form-row"><label class="f"><span>Phone</span><input class="input" name="phone" maxlength="20"></label><label class="f"><span>CNIC / Passport</span><input class="input" name="cnic" maxlength="20"></label></div>
          <div class="form-row"><label class="f"><span>Email</span><input class="input" name="email" type="email" maxlength="100"></label><label class="f"><span>City / Address</span><input class="input" name="address" maxlength="200"></label></div></form>`,
        foot: `<button class="btn" data-close>Cancel</button><button class="btn gold" id="agSave">${icon('check')} Save guest</button>` });
        const f = $('#agf', m.el);
        const save = () => withBusy($('#agSave', m.el), async () => { try { await api('/guests', { method: 'POST', body: formData(f) }); m.close(); toast('Guest added.'); load(); } catch (e) { showFormError(f, e.message); } });
        $('#agSave', m.el).addEventListener('click', save); f.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      });
      await load();
    },
  });

  // ================= RESTAURANT =================
  reg({
    id: 'restaurant', title: 'Restaurant', icon: 'utensils', group: 'Operations', perm: 'restaurant.view',
    async render(el, params) {
      const tab = params.tab || (can('restaurant.order') ? 'pos' : 'menu');
      el.innerHTML = `<div class="toolbar"><div class="tabs" id="rTabs">${can('restaurant.order') ? `<button data-t="pos" class="${tab === 'pos' ? 'on' : ''}">Point of sale</button>` : ''}<button data-t="menu" class="${tab === 'menu' ? 'on' : ''}">Menu list</button><button data-t="orders" class="${tab === 'orders' ? 'on' : ''}">Sales history</button></div></div><div id="rBody"></div>`;
      $$('#rTabs button', el).forEach((b) => b.addEventListener('click', () => { location.hash = `#/restaurant?tab=${b.dataset.t}`; }));
      const body = $('#rBody', el);
      if (tab === 'pos') return pos(body);
      if (tab === 'orders') return orderHistory(body);
      return menuList(body);
    },
  });

  async function pos(el) {
    const [{ items }, inhouse] = await Promise.all([api('/menu'), api('/bookings?status=checked_in')]);
    const menu = items.filter((i) => i.active);
    const cats = ['All', ...new Set(menu.map((i) => i.category))];
    const cart = new Map(); let cat = 'All';
    el.innerHTML = `<div class="pos"><div><div class="toolbar"><div class="search-box" style="flex:1">${icon('search')}<input class="input" id="posQ" placeholder="Search menu or barcode" style="width:100%"></div></div>
      <div class="cats" id="cats">${cats.map((c) => `<button data-c="${esc(c)}" class="${c === cat ? 'on' : ''}">${esc(c)}</button>`).join('')}</div><div class="menu-grid" id="mGrid"></div></div>
      <div class="card cart"><div class="card-head"><h3 class="card-title">${icon('cart')} Current order</h3><button class="btn sm" id="cClear">Clear</button></div>
        <label class="f" style="margin-bottom:12px"><span>Charge to</span><select class="select" id="chargeTo"><option value="">Walk-in customer (cash)</option>${inhouse.bookings.map((b) => `<option value="${b.id}">Room ${esc(b.room)} · ${esc(b.guest)}</option>`).join('')}</select></label>
        <div class="cart-lines" id="cLines"></div><div class="cart-total"><span class="muted">Total</span><b id="cTotal" class="num">Rs 0</b></div>
        <button class="btn gold" id="cPlace" style="width:100%;height:48px">${icon('check')} Place order</button></div></div>`;
    const drawMenu = () => {
      const q = $('#posQ', el).value.toLowerCase();
      const list = menu.filter((i) => (cat === 'All' || i.category === cat) && (!q || i.name.toLowerCase().includes(q) || (i.barcode || '').toLowerCase().includes(q)));
      $('#mGrid', el).innerHTML = list.length ? list.map((i, n) => `<button class="mi" data-id="${i.id}" style="animation-delay:${n * 20}ms"><span class="mi-cat">${esc(i.category)}</span><b>${esc(i.name)}</b><span class="price">${money(i.price)}</span><span class="add">${icon('plus')}</span></button>`).join('') : emptyState('No items');
      $$('.mi', el).forEach((b) => b.addEventListener('click', () => { const it = menu.find((x) => x.id === +b.dataset.id); cart.set(it.id, { ...it, qty: (cart.get(it.id)?.qty || 0) + 1 }); drawCart(); }));
    };
    const drawCart = () => {
      const lines = [...cart.values()];
      $('#cLines', el).innerHTML = lines.length ? lines.map((l) => `<div class="cl"><b>${esc(l.name)}</b><span class="num">${money(l.price * l.qty)}</span><span class="muted" style="font-size:12px">${money(l.price)} each</span>
        <span class="qty"><button data-m="${l.id}" aria-label="Less">${icon('minus')}</button><span>${l.qty}</span><button data-p="${l.id}" aria-label="More">${icon('plus')}</button></span></div>`).join('') : emptyState('Tap menu items to add them', 'cart');
      const tot = lines.reduce((s, l) => s + l.price * l.qty, 0);
      const t = $('#cTotal', el); t.textContent = money(tot); t.classList.remove('bump'); void t.offsetWidth; t.classList.add('bump');
      $$('[data-m]', el).forEach((b) => b.addEventListener('click', () => { const l = cart.get(+b.dataset.m); if (--l.qty <= 0) cart.delete(l.id); drawCart(); }));
      $$('[data-p]', el).forEach((b) => b.addEventListener('click', () => { cart.get(+b.dataset.p).qty++; drawCart(); }));
    };
    $$('#cats button', el).forEach((b) => b.addEventListener('click', () => { cat = b.dataset.c; $$('#cats button', el).forEach((x) => x.classList.toggle('on', x === b)); drawMenu(); }));
    $('#posQ', el).addEventListener('input', drawMenu);
    $('#cClear', el).addEventListener('click', () => { cart.clear(); drawCart(); });
    $('#cPlace', el).addEventListener('click', (e) => withBusy(e.currentTarget, async () => {
      if (!cart.size) return toast('Add at least one item.', 'err');
      try {
        const r = await api('/orders', { method: 'POST', body: { booking_id: $('#chargeTo', el).value || null, items: [...cart.values()].map((l) => ({ id: l.id, qty: l.qty })) } });
        toast(`Order placed · ${money(r.total)}${$('#chargeTo', el).value ? ' added to room bill' : ''}`); cart.clear(); drawCart();
      } catch (err) { toast(err.message, 'err'); }
    }));
    drawMenu(); drawCart();
  }

  async function menuList(el) {
    const { items } = await api('/menu');
    el.innerHTML = `<div class="card"><div class="toolbar"><div class="search-box">${icon('search')}<input class="input" id="mlQ" placeholder="Search menu"></div><span class="spacer"></span>${can('restaurant.menu') ? `<button class="btn gold" id="mlAdd">${icon('plus')} New item</button>` : ''}</div><div id="mlT"></div></div>`;
    const draw = (rows) => table($('#mlT', el), {
      rows, pageSize: 15, onRow: can('restaurant.menu') ? (r) => editItem(r) : null,
      columns: [
        { key: 'name', label: 'Name', render: (r) => `<b>${esc(r.name)}</b>` }, { key: 'barcode', label: 'Barcode', render: (r) => `<span class="code">${esc(r.barcode || '—')}</span>` },
        { key: 'category', label: 'Category' }, { key: 'price', label: 'Price', align: 'r', render: (r) => money(r.price) },
        { key: 'active', label: 'Status', render: (r) => (r.active ? '<span class="pill in">Active</span>' : '<span class="pill off">Hidden</span>') },
        ...(can('restaurant.delete') ? [{ key: 'x', label: '', nosort: true, render: (r) => `<button class="btn sm ghost-danger" data-del="${r.id}" aria-label="Delete">${icon('trash')}</button>` }] : []),
      ],
    });
    const bindDel = () => $$('[data-del]', el).forEach((b) => b.addEventListener('click', async () => {
      const it = items.find((x) => x.id === +b.dataset.del);
      if (await confirmDialog({ title: `Delete ${esc(it.name)}?`, message: 'It will no longer appear in the POS.', confirm: 'Delete', danger: true, ic: 'trash' })) {
        try { await api(`/menu/${it.id}`, { method: 'DELETE' }); toast('Item deleted.'); window.HM.refresh(); } catch (e) { toast(e.message, 'err'); }
      }
    }));
    const redraw = (rows) => { draw(rows); bindDel(); };
    redraw(items);
    $('#mlQ', el).addEventListener('input', (e) => { const q = e.target.value.toLowerCase(); redraw(items.filter((i) => `${i.name} ${i.category} ${i.barcode}`.toLowerCase().includes(q))); });
    const add = $('#mlAdd', el); if (add) add.addEventListener('click', () => editItem(null));
    function editItem(it) {
      const cats = [...new Set(items.map((i) => i.category))];
      const m = modal({ title: it ? 'Edit menu item' : 'New menu item', ic: 'utensils', width: 520, body: `<form class="form" id="mif">
        <label class="f"><span>Name *</span><input class="input" name="name" value="${esc(it?.name || '')}" required maxlength="80"></label>
        <div class="form-row" style="--cols:3"><label class="f"><span>Category *</span><input class="input" name="category" list="catList" value="${esc(it?.category || '')}" required><datalist id="catList">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
        <label class="f"><span>Barcode</span><input class="input" name="barcode" value="${esc(it?.barcode || '')}"></label><label class="f"><span>Price *</span><input class="input" type="number" min="1" name="price" value="${it?.price || ''}" required></label></div>
        ${it ? `<label class="switch"><input type="checkbox" name="active" ${it.active ? 'checked' : ''}><i></i> Show in point of sale</label>` : ''}</form>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn gold" id="miSave">${icon('check')} Save</button>` });
      const f = $('#mif', m.el);
      const save = () => withBusy($('#miSave', m.el), async () => {
        try { await api(it ? `/menu/${it.id}` : '/menu', { method: it ? 'PUT' : 'POST', body: formData(f) }); m.close(); toast('Menu updated.'); window.HM.refresh(); } catch (e) { showFormError(f, e.message); }
      });
      $('#miSave', m.el).addEventListener('click', save); f.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    }
  }

  async function orderHistory(el) {
    const { orders } = await api('/orders');
    const total = orders.reduce((s, o) => s + o.total, 0);
    el.innerHTML = `<div class="card"><div class="summary-box" style="margin-bottom:16px;grid-template-columns:repeat(3,1fr)"><div><small>Orders</small><b>${orders.length}</b></div><div><small>Sales</small><b>${money(total)}</b></div><div><small>Average</small><b>${money(orders.length ? total / orders.length : 0)}</b></div></div><div id="ohT"></div></div>`;
    table($('#ohT', el), {
      rows: orders, pageSize: 15, columns: [
        { key: 'id', label: '#', render: (r) => `<span class="code">#${r.id}</span>` }, { key: 'created_at', label: 'Time', render: (r) => fmtDT(r.created_at) },
        { key: 'items', label: 'Items', nosort: true, render: (r) => `<span style="white-space:normal">${r.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</span>` },
        { key: 'room', label: 'Charged to', render: (r) => (r.room ? `Room ${esc(r.room)}` : '<span class="muted">Walk-in</span>') },
        { key: 'by_user', label: 'By' }, { key: 'total', label: 'Total', align: 'r', render: (r) => money(r.total) },
      ],
    });
  }

  // ================= ASSETS =================
  reg({
    id: 'assets', title: 'Assets', icon: 'box', group: 'Operations', perm: 'assets.view',
    async render(el) {
      const { assets } = await api('/assets');
      const total = assets.reduce((s, a) => s + a.total_cost, 0);
      el.innerHTML = `<div class="card"><div class="toolbar"><div class="search-box">${icon('search')}<input class="input" id="aQ" placeholder="Search assets"></div><span class="spacer"></span>${can('assets.edit') ? `<button class="btn gold" id="aAdd">${icon('plus')} New asset</button>` : ''}</div>
        <div class="summary-box" style="margin-bottom:16px;grid-template-columns:repeat(3,1fr)"><div><small>Items</small><b>${assets.length}</b></div><div><small>Total quantity</small><b>${fmtNum(assets.reduce((s, a) => s + a.quantity, 0))}</b></div><div><small>Total value</small><b>${money(total)}</b></div></div><div id="aT"></div></div>`;
      const draw = (rows) => {
        table($('#aT', el), { rows, pageSize: 15, columns: [
          { key: 'name', label: 'Name', render: (r) => `<b>${esc(r.name)}</b>` }, { key: 'type', label: 'Type' }, { key: 'quantity', label: 'Qty', align: 'r', render: (r) => fmtNum(r.quantity) },
          { key: 'unit_cost', label: 'Unit cost', align: 'r', render: (r) => money(r.unit_cost) }, { key: 'total_cost', label: 'Total', align: 'r', render: (r) => money(r.total_cost) },
          { key: 'purchase_date', label: 'Purchased', render: (r) => fmtDate(r.purchase_date) }, { key: 'status', label: 'Status', render: () => '<span class="pill in">Active</span>' },
          ...(can('assets.delete') ? [{ key: 'x', label: '', nosort: true, render: (r) => `<button class="btn sm ghost-danger" data-del="${r.id}" aria-label="Delete">${icon('trash')}</button>` }] : []),
        ] });
        $$('[data-del]', el).forEach((b) => b.addEventListener('click', async () => {
          if (await confirmDialog({ title: 'Delete asset?', message: 'This is recorded in the audit log.', confirm: 'Delete', danger: true, ic: 'trash' })) { try { await api(`/assets/${b.dataset.del}`, { method: 'DELETE' }); toast('Asset deleted.'); window.HM.refresh(); } catch (e) { toast(e.message, 'err'); } }
        }));
      };
      draw(assets);
      $('#aQ', el).addEventListener('input', (e) => { const q = e.target.value.toLowerCase(); draw(assets.filter((a) => `${a.name} ${a.type}`.toLowerCase().includes(q))); });
      const add = $('#aAdd', el);
      if (add) add.addEventListener('click', () => {
        const m = modal({ title: 'New asset', ic: 'box', width: 540, body: `<form class="form" id="af"><div class="form-row"><label class="f"><span>Name *</span><input class="input" name="name" required></label><label class="f"><span>Type *</span><input class="input" name="type" required placeholder="Linen, Equipment…"></label></div>
          <div class="form-row" style="--cols:3"><label class="f"><span>Quantity</span><input class="input" type="number" min="0" name="quantity" value="1"></label><label class="f"><span>Unit cost</span><input class="input" type="number" min="0" name="unit_cost" value="0"></label><label class="f"><span>Purchase date</span><input class="input" type="date" name="purchase_date" value="${isoDate()}"></label></div></form>`,
        foot: `<button class="btn" data-close>Cancel</button><button class="btn gold" id="afSave">${icon('check')} Save</button>` });
        const f = $('#af', m.el);
        const save = () => withBusy($('#afSave', m.el), async () => { try { await api('/assets', { method: 'POST', body: formData(f) }); m.close(); toast('Asset added.'); window.HM.refresh(); } catch (e) { showFormError(f, e.message); } });
        $('#afSave', m.el).addEventListener('click', save); f.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      });
    },
  });

  // ================= ACCOUNTS (admin) =================
  reg({
    id: 'accounts', title: 'Accounts', icon: 'wallet', group: 'Administration', perm: 'finance.view',
    async render(el, params) {
      const st = { kind: params.kind || '', from: params.from || addDays(isoDate(), -29), to: params.to || isoDate() };
      el.innerHTML = `<div class="toolbar"><div class="tabs" id="kTabs">${[['', 'All'], ['in', 'Received'], ['out', 'Paid']].map(([v, l]) => `<button data-v="${v}" class="${st.kind === v ? 'on' : ''}">${l}</button>`).join('')}</div><span class="spacer"></span>
        ${can('finance.edit') ? `<button class="btn success" data-new="in">${icon('arrowdown')} Cash / cheque receive</button><button class="btn danger" data-new="out">${icon('arrowup')} Cash / cheque pay</button>` : ''}</div>
        <div class="grid g-3 stagger" id="accKpi"></div>
        <div class="card section"><form class="toolbar" id="accF"><input class="input" type="date" name="from" value="${st.from}" aria-label="From"><input class="input" type="date" name="to" value="${st.to}" aria-label="To"><button class="btn primary">${icon('filter')} Apply</button><span class="spacer"></span><button class="btn" type="button" id="accPrint">${icon('printer')} Print cash book</button></form><div id="accT" class="printable"></div></div>`;
      const load = async () => {
        const { transactions } = await api('/transactions?' + new URLSearchParams(Object.entries(st).filter(([, v]) => v)));
        const inc = transactions.filter((t) => t.kind === 'in').reduce((s, t) => s + t.amount, 0);
        const exp = transactions.filter((t) => t.kind === 'out').reduce((s, t) => s + t.amount, 0);
        $('#accKpi', el).innerHTML = [['Received', inc, 'trendup', ['#10b981', '#047857']], ['Paid out', exp, 'trenddown', ['#f43f5e', '#be123c']], ['Net balance', inc - exp, 'wallet', ['#e0b25b', '#b7832b']]]
          .map(([l, v, ic, k], i) => `<div class="card kpi" style="--k1:${k[0]};--k2:${k[1]};min-height:0;padding-bottom:20px"><div class="kpi-top"><div><div class="kpi-label">${l}</div><div class="kpi-value" data-v="${i}">0</div></div><div class="kpi-ic">${icon(ic)}</div></div><div class="kpi-foot">${fmtDate(st.from)} – ${fmtDate(st.to)}</div></div>`).join('');
        [inc, exp, inc - exp].forEach((v, i) => countUp($(`[data-v="${i}"]`, el), v, { prefix: 'Rs ' }));
        table($('#accT', el), { rows: transactions, pageSize: 15, empty: 'No transactions in this period', columns: [
          { key: 'created_at', label: 'Date', render: (r) => fmtDT(r.created_at) }, { key: 'kind', label: 'Type', render: (r) => `<span class="pill ${r.kind}">${r.kind === 'in' ? 'Received' : 'Paid'}</span>` },
          { key: 'category', label: 'Account' }, { key: 'method', label: 'Method', render: (r) => `<span style="text-transform:capitalize">${esc(r.method)}</span>` },
          { key: 'note', label: 'Note', render: (r) => `<span class="muted">${esc(r.note || '')}</span>` }, { key: 'by_user', label: 'By' },
          { key: 'amount', label: 'Amount', align: 'r', render: (r) => `<span class="${r.kind === 'in' ? 'amt-in' : 'amt-out'}">${r.kind === 'in' ? '+' : '−'} ${money(r.amount)}</span>` },
        ] });
      };
      $$('#kTabs button', el).forEach((b) => b.addEventListener('click', () => { st.kind = b.dataset.v; $$('#kTabs button', el).forEach((x) => x.classList.toggle('on', x === b)); load(); }));
      $('#accF', el).addEventListener('submit', (e) => { e.preventDefault(); Object.assign(st, formData(e.target)); load(); });
      $('#accPrint', el).addEventListener('click', () => window.print());
      $$('[data-new]', el).forEach((b) => b.addEventListener('click', () => {
        const kind = b.dataset.new;
        const cats = kind === 'in' ? ['Room Revenue', 'Restaurant', 'Laundry', 'Hall Booking', 'Other Income'] : ['Salaries', 'Utilities', 'Kitchen Supplies', 'Maintenance', 'Marketing', 'Rent', 'Other Expense'];
        const m = modal({ title: kind === 'in' ? 'Receive cash / cheque' : 'Pay cash / cheque', ic: kind === 'in' ? 'arrowdown' : 'arrowup', width: 500,
          body: `<form class="form" id="txf"><div class="form-row"><label class="f"><span>Account *</span><select class="select" name="category">${cats.map((c) => `<option>${c}</option>`).join('')}</select></label><label class="f"><span>Amount *</span><input class="input" type="number" min="1" name="amount" required></label></div>
            <div class="form-row"><label class="f"><span>Method</span><select class="select" name="method"><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="card">Card</option><option value="transfer">Bank transfer</option></select></label><label class="f"><span>Note</span><input class="input" name="note" maxlength="200"></label></div></form>`,
          foot: `<button class="btn" data-close>Cancel</button><button class="btn ${kind === 'in' ? 'success' : 'danger'}" id="txSave">${icon('check')} Record</button>` });
        const f = $('#txf', m.el);
        const save = () => withBusy($('#txSave', m.el), async () => { try { await api('/transactions', { method: 'POST', body: { ...formData(f), kind } }); m.close(); toast('Transaction recorded.'); load(); } catch (e) { showFormError(f, e.message); } });
        $('#txSave', m.el).addEventListener('click', save); f.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      }));
      await load();
    },
  });

  // ================= REPORTS (admin) =================
  reg({
    id: 'reports', title: 'Reports', icon: 'bars', group: 'Administration', perm: 'reports.view',
    async render(el, params) {
      const range = params.range || '90';
      const from = params.from || addDays(isoDate(), -(+range - 1)); const to = params.to || isoDate();
      el.innerHTML = `<div class="toolbar"><div class="tabs" id="rr">${[['30', '30 days'], ['90', '90 days'], ['180', '6 months'], ['365', '12 months']].map(([v, l]) => `<button data-v="${v}" class="${range === v && !params.from ? 'on' : ''}">${l}</button>`).join('')}</div><span class="spacer"></span><button class="btn" id="rPrint">${icon('printer')} Print</button></div>${skeleton()}`;
      const d = await api(`/reports/summary?from=${from}&to=${to}`);
      const margin = d.income ? Math.round((d.profit / d.income) * 100) : 0;
      el.innerHTML = `<div class="toolbar"><div class="tabs" id="rr">${[['30', '30 days'], ['90', '90 days'], ['180', '6 months'], ['365', '12 months']].map(([v, l]) => `<button data-v="${v}" class="${range === v ? 'on' : ''}">${l}</button>`).join('')}</div><span class="muted">${fmtDate(d.from)} – ${fmtDate(d.to)}</span><span class="spacer"></span><button class="btn" id="rPrint">${icon('printer')} Print</button></div>
        <div class="printable">
        <div class="grid g-4 stagger">${[['Total income', d.income, 'trendup', ['#10b981', '#047857'], true], ['Total expenses', d.expense, 'trenddown', ['#f43f5e', '#be123c'], true], ['Net profit', d.profit, 'coins', ['#e0b25b', '#b7832b'], true], ['Profit margin', margin, 'activity', ['#8b5cf6', '#6d28d9'], false]]
          .map(([l, v, ic, k, isMoney], i) => `<div class="card kpi" style="--k1:${k[0]};--k2:${k[1]};min-height:0;padding-bottom:20px"><div class="kpi-top"><div><div class="kpi-label">${l}</div><div class="kpi-value" data-v="${i}">0</div></div><div class="kpi-ic">${icon(ic)}</div></div><div class="kpi-foot">${isMoney ? 'Profit & loss account' : 'Net profit ÷ income'}</div></div>`).join('')}</div>
        <div class="grid g-main section stagger"><div class="card"><div class="card-head"><div><h3 class="card-title">${icon('bars')} Monthly income vs expenses</h3><div class="card-sub">Cash flow statement</div></div><div class="legend"><span><i style="background:#10b981"></i>Income</span><span><i style="background:#f43f5e"></i>Expenses</span></div></div><div id="rMonthly"></div></div>
          <div class="card"><div class="card-head"><h3 class="card-title">${icon('wallet')} Expense breakdown</h3></div><div id="rExp"></div></div></div>
        <div class="grid g-3 section stagger"><div class="card"><div class="card-head"><h3 class="card-title">${icon('trendup')} Income by source</h3></div><div id="rInc"></div></div>
          <div class="card"><div class="card-head"><h3 class="card-title">${icon('bed')} Room revenue by type</h3></div><div id="rRooms"></div></div>
          <div class="card"><div class="card-head"><h3 class="card-title">${icon('utensils')} Top restaurant items</h3></div><div id="rItems"></div></div></div></div>`;
      [d.income, d.expense, d.profit].forEach((v, i) => countUp($(`[data-v="${i}"]`, el), v, { prefix: 'Rs ' }));
      countUp($('[data-v="3"]', el), margin); setTimeout(() => { const x = $('[data-v="3"]', el); if (x) x.textContent += '%'; }, 1250);
      $$('#rr button', el).forEach((b) => b.addEventListener('click', () => { location.hash = `#/reports?range=${b.dataset.v}`; }));
      $('#rPrint', el).addEventListener('click', () => window.print());
      const pal = ['#f43f5e', '#f59e0b', '#8b5cf6', '#4f7cff', '#14b8a6', '#e0b25b', '#94a3b8'];
      this.redrawCharts = () => {
        const mm = $('#rMonthly', el); if (!mm) return;
        barChart(mm, { labels: d.monthly.map((m) => { const [y, mo] = m.m.split('-'); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+mo - 1]} ${y.slice(2)}`; }), series: [{ name: 'Income', color: '#10b981', values: d.monthly.map((m) => m.income) }, { name: 'Expenses', color: '#f43f5e', values: d.monthly.map((m) => m.expense) }], fmt: (v, s) => money(v, s) });
        const exp = d.byCat.filter((c) => c.kind === 'out');
        donut($('#rExp', el), exp.map((c, i) => ({ label: c.category, value: c.total, color: pal[i % pal.length] })), { center: money(d.expense, true), label: 'Expenses', fmt: (v) => money(v, true) });
        hbars($('#rInc', el), d.byCat.filter((c) => c.kind === 'in').map((c) => [c.category, c.total]), { colors: ['linear-gradient(90deg,#10b981,#34d399)'] });
        hbars($('#rRooms', el), d.roomTypes.map((r) => [`${r.name} (${r.bookings})`, r.revenue]));
        hbars($('#rItems', el), d.topItems, { colors: ['linear-gradient(90deg,#e0b25b,#f6d98f)'] });
      };
      requestAnimationFrame(() => this.redrawCharts());
    },
  });

  // ================= USERS (admin) =================
  reg({
    id: 'users', title: 'Users & Access', icon: 'shield', group: 'Administration', perm: 'users.manage',
    async render(el) {
      const [{ users }, { sessions }] = await Promise.all([api('/users'), api('/sessions')]);
      const matrix = [
        ['Dashboard & occupancy', 1, 1], ['Financial figures on dashboard', 1, 0], ['Front desk & room status', 1, 1], ['Create bookings, check in/out, payments', 1, 1], ['Delete bookings', 1, 0],
        ['Guest directory', 1, 1], ['Full CNIC & email of guests', 1, 0], ['Export guest data', 1, 0], ['Restaurant POS & menu', 1, 1], ['Delete menu items / assets', 1, 0],
        ['Change room rates', 1, 0], ['Accounts & cash book', 1, 0], ['Reports, P&L, cash flow', 1, 0], ['Manage users & reset passwords', 1, 0], ['Audit log', 1, 0],
      ];
      el.innerHTML = `<div class="grid g-main stagger">
        <div class="card"><div class="card-head"><div><h3 class="card-title">${icon('users')} Staff accounts</h3><div class="card-sub">Only Admin and Manager roles can sign in.</div></div><button class="btn gold" id="uAdd">${icon('plus')} Add user</button></div><div id="uT"></div></div>
        <div class="card"><div class="card-head"><div><h3 class="card-title">${icon('shieldcheck')} Role permissions</h3><div class="card-sub">Enforced by the server on every request</div></div></div>
          <div class="table-wrap"><table class="t matrix"><thead><tr><th>Capability</th><th>Admin</th><th>Manager</th></tr></thead><tbody>${matrix.map(([l, a, mg], i) => `<tr style="animation-delay:${i * 30}ms"><td style="white-space:normal">${l}</td><td>${a ? `<span class="yes">${icon('check')}</span>` : `<span class="no">${icon('lock')}</span>`}</td><td>${mg ? `<span class="yes">${icon('check')}</span>` : `<span class="no">${icon('lock')}</span>`}</td></tr>`).join('')}</tbody></table></div></div></div>
        <div class="card section"><div class="card-head"><div><h3 class="card-title">${icon('monitor')} Active sessions</h3><div class="card-sub">Signed-in devices. Sessions end after inactivity, on sign-out, or when a user is disabled.</div></div></div><div id="sT"></div></div>`;
      table($('#uT', el), { rows: users, pageSize: 20, columns: [
        { key: 'full_name', label: 'User', render: (r) => `<div style="display:flex;gap:10px;align-items:center"><div class="avatar ${r.role === 'manager' ? 'mgr' : ''}" style="width:34px;height:34px;font-size:11px">${esc(r.full_name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</div><div><b>${esc(r.full_name)}</b><div class="muted" style="font-size:12px">@${esc(r.username)}${r.id === S.user.id ? ' · you' : ''}</div></div></div>` },
        { key: 'role', label: 'Role', render: (r) => (r.id === S.user.id ? `<span class="pill ${r.role}">${r.role}</span>` : `<select class="select" data-role="${r.id}" style="height:32px">${['admin', 'manager'].map((x) => `<option ${x === r.role ? 'selected' : ''}>${x}</option>`).join('')}</select>`) },
        { key: 'active', label: 'Status', render: (r) => (r.locked ? '<span class="pill out">Locked</span>' : r.active ? '<span class="pill in">Active</span>' : '<span class="pill off">Disabled</span>') + (r.must_change_password ? ' <span class="pill reserved">Temp password</span>' : '') },
        { key: 'last_login', label: 'Last sign-in', render: (r) => (r.last_login ? fmtDT(r.last_login) : '<span class="muted">Never</span>') },
        { key: 'x', label: '', nosort: true, render: (r) => `<div style="display:flex;gap:6px;justify-content:flex-end">${r.locked ? `<button class="btn sm" data-unlock="${r.id}">${icon('unlock')} Unlock</button>` : ''}<button class="btn sm" data-reset="${r.id}" title="Reset password">${icon('key')}</button>${r.id !== S.user.id ? `<button class="btn sm ${r.active ? 'ghost-danger' : ''}" data-toggle="${r.id}">${r.active ? 'Disable' : 'Enable'}</button>` : ''}</div>` },
      ] });
      table($('#sT', el), { rows: sessions, pageSize: 10, empty: 'No active sessions', columns: [
        { key: 'username', label: 'User', render: (r) => `<b>${esc(r.username)}</b> <span class="pill ${r.role}">${r.role}</span>${r.current ? ' <span class="pill in">This device</span>' : ''}` },
        { key: 'ip', label: 'IP address', render: (r) => `<span class="code">${esc(r.ip)}</span>` }, { key: 'user_agent', label: 'Device', render: (r) => `<span class="muted" style="white-space:normal">${esc((r.user_agent || '').slice(0, 70))}</span>` },
        { key: 'created_at', label: 'Signed in', render: (r) => new Date(r.created_at).toLocaleString() }, { key: 'last_seen', label: 'Last active', render: (r) => new Date(r.last_seen).toLocaleTimeString() },
      ] });
      const patch = async (id, body, msg) => { try { const r = await api(`/users/${id}`, { method: 'PATCH', body }); if (r.temp_password) showTemp(users.find((u) => u.id === id).username, r.temp_password); else toast(msg); window.HM.refresh(); } catch (e) { toast(e.message, 'err'); window.HM.refresh(); } };
      $$('[data-role]', el).forEach((s) => s.addEventListener('change', async () => { const u = users.find((x) => x.id === +s.dataset.role); if (await confirmDialog({ title: `Make ${esc(u.full_name)} ${s.value}?`, message: 'Their access changes immediately and they will be signed out.', confirm: 'Change role', ic: 'shield' })) patch(u.id, { role: s.value }, 'Role updated.'); else s.value = u.role; }));
      $$('[data-toggle]', el).forEach((b) => b.addEventListener('click', async () => { const u = users.find((x) => x.id === +b.dataset.toggle); if (!u.active || await confirmDialog({ title: `Disable ${esc(u.full_name)}?`, message: 'They will be signed out everywhere and cannot sign in until enabled again.', confirm: 'Disable', danger: true })) patch(u.id, { active: !u.active }, u.active ? 'User disabled.' : 'User enabled.'); }));
      $$('[data-reset]', el).forEach((b) => b.addEventListener('click', async () => { const u = users.find((x) => x.id === +b.dataset.reset); if (await confirmDialog({ title: `Reset password for ${esc(u.full_name)}?`, message: 'A one-time temporary password will be generated. They must choose a new one at next sign-in.', confirm: 'Reset', ic: 'key' })) patch(u.id, { reset_password: true }); }));
      $$('[data-unlock]', el).forEach((b) => b.addEventListener('click', () => patch(+b.dataset.unlock, { unlock: true }, 'Account unlocked.')));
      $('#uAdd', el).addEventListener('click', () => {
        const m = modal({ title: 'Add staff user', ic: 'user', width: 500, body: `<form class="form" id="uf"><div class="form-row"><label class="f"><span>Full name *</span><input class="input" name="full_name" required></label><label class="f"><span>Username *</span><input class="input" name="username" required pattern="[a-z0-9._-]{3,32}" autocapitalize="none"></label></div>
          <div class="form-row"><label class="f"><span>Email</span><input class="input" type="email" name="email"></label><label class="f"><span>Role *</span><select class="select" name="role"><option value="manager">Manager</option><option value="admin">Admin</option></select></label></div>
          <p class="muted" style="margin:0;font-size:12.5px">${icon('info')} A temporary password is generated. The user must change it at first sign-in.</p></form>`,
        foot: `<button class="btn" data-close>Cancel</button><button class="btn gold" id="ufSave">${icon('check')} Create user</button>` });
        const f = $('#uf', m.el);
        const save = () => withBusy($('#ufSave', m.el), async () => { try { const d = formData(f); const r = await api('/users', { method: 'POST', body: d }); m.close(); showTemp(d.username, r.temp_password); window.HM.refresh(); } catch (e) { showFormError(f, e.message); } });
        $('#ufSave', m.el).addEventListener('click', save); f.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      });
    },
  });
  function showTemp(username, pw) {
    modal({ title: 'Temporary password', ic: 'key', width: 440, body: `<p style="margin:0 0 12px">Give this to <b>@${esc(username)}</b> in person. It is shown <b>only once</b> and must be changed at first sign-in.</p><div class="secret">${esc(pw)}</div>`,
      foot: '<button class="btn gold" data-close>I\'ve saved it</button>' });
  }

  // ================= AUDIT (admin) =================
  reg({
    id: 'audit', title: 'Audit Log', icon: 'history', group: 'Administration', perm: 'audit.view',
    async render(el) {
      el.innerHTML = `<div class="card"><div class="toolbar"><div class="search-box">${icon('search')}<input class="input" id="auQ" placeholder="Search action, user, record"></div><span class="spacer"></span><span class="muted" style="font-size:12.5px">${icon('shield')} Every sign-in, change and blocked attempt is recorded.</span></div><div id="auL"></div></div>`;
      const look = (a) => (a.includes('failed') || a.includes('denied') || a.includes('blocked') || a.includes('delete') || a.includes('disable') ? ['warn', 'alert'] : a.startsWith('login') ? ['good', 'login'] : a.startsWith('booking') ? ['gold', 'calendar'] : a.startsWith('user') || a.startsWith('password') ? ['gold', 'shield'] : a.startsWith('order') || a.startsWith('menu') ? ['', 'utensils'] : a.startsWith('transaction') ? ['', 'wallet'] : ['', 'activity']);
      const load = async (q = '') => {
        const { entries } = await api('/audit?q=' + encodeURIComponent(q));
        $('#auL', el).innerHTML = entries.length ? `<div class="timeline">${entries.map((e, i) => { const [cls, ic] = look(e.action); return `<div class="tl" style="animation-delay:${Math.min(i, 20) * 20}ms"><div class="tl-ic ${cls}">${icon(ic)}</div><div style="min-width:0"><b>${esc(e.action.replace(/[._]/g, ' '))}</b>${e.entity_id ? ` <span class="code">${esc(e.entity)} ${esc(e.entity_id)}</span>` : ''}<small>${esc(e.username || 'unknown')} · ${esc(e.ip || '')}${e.details ? ' · ' + esc(e.details) : ''}</small></div><time>${fmtDT(e.created_at)}</time></div>`; }).join('')}</div>` : emptyState('No matching entries');
      };
      let t; $('#auQ', el).addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => load(e.target.value), 250); });
      await load();
    },
  });

  window.HM.start();
})();
