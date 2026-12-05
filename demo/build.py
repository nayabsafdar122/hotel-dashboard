import re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
pub = root / 'public'
html = (pub / 'index.html').read_text()
css = (pub / 'css/app.css').read_text() + '\n' + (root / 'demo/demo.css').read_text()
js = lambda p: (p).read_text().replace('</script', '<\\/script')
head_extra = ('<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500&family=Playfair+Display:ital,wght@0,500;1,500&display=swap">')
html = html.replace('viewport-fit=cover', '').replace(', initial-scale=1, ', ', initial-scale=1')
html = html.replace('<title>Hotel Management</title>', '<title>Hotel Dashboard Demo</title>')
html = html.replace('<script src="/js/theme.js"></script>', '<script>' + js(pub/'js/theme.js') + '</script>')
html = html.replace('<link rel="stylesheet" href="/css/app.css">', head_extra + '<style>' + css + '</style>')
scripts = '\n'.join('<script>' + js(p) + '</script>' for p in [pub/'js/icons.js', root/'demo/mock.js', pub/'js/core.js'])
pages = js(pub/'js/pages.js').replace('  window.HM.start();\n})();', '})();')
assert pages != js(pub/'js/pages.js')
scripts += '\n<script>' + pages + '</script>\n<script>' + js(root/'demo/demo.js') + '</script>\n<script>window.HM.start();</script>'
html = re.sub(r'<script src="/js/icons.js"></script>\s*<script src="/js/core.js"></script>\s*<script src="/js/pages.js"></script>', lambda m: scripts, html)
assert 'src="/js' not in html
(root / 'demo/index.html').write_text(html)
print('ok', len(html))
