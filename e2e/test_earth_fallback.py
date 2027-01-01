import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, FAKE_EMBED, check_errors
from _earth import data

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 820})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(FAKE_EMBED)
    p.add_init_script("const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : get.call(this, k, ...a) }")
    p.add_init_script(f"if (!sessionStorage.seeded) {{ localStorage.setItem('stepwise.v1', {json.dumps(json.dumps(data))}); sessionStorage.seeded = 1 }}")
    p.goto(BASE + '/')
    expect(p).to_have_url(BASE + '/new')
    expect(p.get_by_role('dialog', name='Your world')).to_have_count(0)
    p.goto(BASE + '/earth')
    alert = p.get_by_role('dialog', name='Your world').get_by_role('alert')
    expect(alert.get_by_role('heading')).to_have_text('The map can’t be drawn here')
    alert.get_by_role('button', name='Close').click()
    expect(p.get_by_role('dialog', name='Your world')).to_have_count(0)
    p.reload()
    expect(p.get_by_role('dialog', name='Your world')).to_have_count(0)
    print('Without WebGL the app opens on New goal, not the map; /earth says so plainly, and Close and reload stay out of the map')
    p.close()
    b.close()
check_errors(errors)
