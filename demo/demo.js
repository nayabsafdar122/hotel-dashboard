/* DEMO ONLY: quick sign-in buttons, demo label, and stand-ins for print/download (blocked in the preview frame). */
(() => {
  const { $, icon, toast } = window.HM;
  const creds = window.HM_DEMO.creds;
  const enhance = () => {
    const card = $('.login-card');
    if (card && !card.dataset.demo) {
      card.dataset.demo = '1';
      const hint = $('.role-hint', card);
      hint.style.display = 'flex';
      hint.innerHTML = `<button type="button" class="demo-role" data-r="admin">${icon('crown')}<span><b>Try as Admin</b><small>Full access</small></span></button><button type="button" class="demo-role" data-r="manager">${icon('user')}<span><b>Try as Manager</b><small>Limited access</small></span></button>`;
      hint.insertAdjacentHTML('afterend', `<div class="demo-note">${icon('info')} <span>Live demo with made-up sample data. Changes reset when you reload. Or sign in with <b>admin</b> / <b>${creds.admin}</b> or <b>manager</b> / <b>${creds.manager}</b>.</span></div>`);
      hint.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', async () => {
        const r = b.dataset.r, u = $('#lu'), p = $('#lp');
        u.value = ''; p.value = '';
        for (const ch of r) { u.value += ch; await new Promise((x) => setTimeout(x, 35)); }
        for (let i = 0; i < creds[r].length; i++) { p.value += creds[r][i]; await new Promise((x) => setTimeout(x, 25)); }
        $('#loginBtn').click();
      }));
    }
    if ($('#app') && !$('#demoBadge')) document.body.insertAdjacentHTML('beforeend', `<div id="demoBadge" class="demo-badge">${icon('sparkles')} Demo · sample data</div>`);
    if (!$('#app')) { const b = $('#demoBadge'); if (b) b.remove(); }
  };
  new MutationObserver(enhance).observe(document.getElementById('root'), { childList: true, subtree: true });
  window.print = () => toast('Printing works in the installed version. The preview window blocks it.', 'info');
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="/api/"]');
    if (a) { e.preventDefault(); fetch(a.getAttribute('href')).then((r) => toast(r.ok ? 'In the installed version this downloads guests.csv. Downloads are blocked in the preview.' : 'You do not have permission to export.', r.ok ? 'info' : 'err')); }
  }, true);
})();
