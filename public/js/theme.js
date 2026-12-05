try { document.documentElement.dataset.theme = localStorage.getItem('hm-theme') || 'dark'; } catch (e) { /* storage unavailable */ }
