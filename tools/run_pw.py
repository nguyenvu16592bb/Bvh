import sys, json, asyncio
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1400, 'height': 900})
    errs = []; logs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: logs.append(m.type + ': ' + m.text))
    pg.goto('file://' + __import__('os').path.abspath('bvh.html') + ''); pg.wait_for_timeout(2500)
    pg.screenshot(path='shot1.png')
    print('errors', errs[:5]); print('\n'.join(l for l in logs if 'error' in l.lower() or 'LỖI' in l)[:2000])
    print(pg.inner_text('#log')[:1500])
    if '--tests' in sys.argv:
        pg.click('button[data-t=test]'); pg.click('#bTests'); pg.wait_for_function("document.querySelector('#bTests').disabled===false && document.querySelector('#tTable').rows.length>3", timeout=400000)
        pg.screenshot(path='shot_tests.png', full_page=False)
        rows = pg.evaluate("BVHAPP.S.testRows")
        for r in rows: print(r['status'], r['group'], r['name'], '|', r['value'], '|', r['detail'][:60])
    print('errors', errs[:5])
    b.close()
