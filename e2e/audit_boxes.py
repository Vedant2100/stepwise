# Lists every boxed element on each screen: a visible border on three or more sides, or a fill that differs
# from what sits behind it. Prints one line per box and saves a screenshot per screen.
import json
from playwright.sync_api import sync_playwright
from _env import BASE, LAUNCH, OUT

JS = r"""
() => {
  const rgba = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
  const bgOf = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c && c.a > 0.05) return c } return rgba(getComputedStyle(document.body).backgroundColor) }
  const diff = (a, b) => a && b && (Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b)) > 5
  const out = []
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect()
    if (r.width < 90 || r.height < 30 || r.bottom < 0 || r.top > innerHeight) continue
    const s = getComputedStyle(el)
    if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) continue
    if (['INPUT', 'TEXTAREA', 'SELECT', 'CANVAS', 'IMG', 'SVG', 'svg', 'IFRAME', 'VIDEO'].includes(el.tagName)) continue
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((k) => parseFloat(s[`border${k}Width`]) > 0 && (rgba(s[`border${k}Color`])?.a ?? 0) > 0.05).length
    const fill = rgba(s.backgroundColor)
    const filled = fill && fill.a > 0.05 && diff(fill, bgOf(el))
    const shadow = s.boxShadow !== 'none'
    if (sides >= 3 || (filled && (parseFloat(s.borderRadius) > 0 || shadow))) {
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''
      out.push({ el: el.tagName.toLowerCase() + (cls ? '.' + cls : ''), w: Math.round(r.width), h: Math.round(r.height), border: sides, fill: filled, text: (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 50) })
    }
  }
  return out
}
"""

def audit(p, name):
    p.wait_for_timeout(700)
    p.screenshot(path=f'{OUT}/box-{name}.png')
    boxes = p.evaluate(JS)
    print(f'### {name}: {len(boxes)} boxes')
    for b in boxes: print('   ', json.dumps(b))

with sync_playwright() as pw:
    br = pw.chromium.launch(**LAUNCH)
    for label, vp in (('pc', {'width': 1280, 'height': 820}), ('phone', {'width': 390, 'height': 844})):
        p = br.new_page(viewport=vp)
        p.goto(BASE + '/'); audit(p, f'{label}-home')
        p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
        p.locator('.ws.open').first.wait_for(timeout=20000)
        audit(p, f'{label}-step')
        for path in ('/settings', '/climbs', '/progress', '/history', '/new'):
            p.goto(BASE + path); audit(p, f'{label}{path.replace("/", "-")}')
        goal = [t for t in json.loads(p.evaluate("localStorage.getItem('stepwise.v1')"))['tracks']][0]['id']
        p.goto(BASE + f'/goal/{goal}'); audit(p, f'{label}-goal')
        p.goto(BASE + f'/goal/{goal}/reps'); audit(p, f'{label}-reps')
        p.goto(BASE + f'/goal/{goal}')
        try:
            p.get_by_role('button', name='Share').first.click(timeout=3000); audit(p, f'{label}-share'); p.keyboard.press('Escape')
        except Exception as e: print('share:', e)
        p.goto(BASE + '/settings')
        try:
            p.get_by_role('button', name='Sign in').first.click(timeout=3000); audit(p, f'{label}-signin')
        except Exception as e: print('signin:', e)
        # Panels from the bar, and the + menu.
        try:
            p.goto(BASE + f'/goal/{goal}'); p.get_by_role('button', name='Goals', exact=True).click(); p.wait_for_timeout(500); audit(p, f'{label}-panel-goals'); p.keyboard.press('Escape')
        except Exception as e: print('panel-goals', e)
        for path, name in (('/settings', 'settings'), ('/climbs', 'climbs'), ('/progress', 'progress')):
            try: p.goto(BASE + path); p.wait_for_timeout(500); audit(p, f'{label}-panel-{name}')
            except Exception as e: print('panel', name, e)
        try:
            p.goto(BASE + '/new'); p.locator('.composer .att').first.click(); p.wait_for_timeout(400); audit(p, f'{label}-plus-menu'); p.keyboard.press('Escape')
        except Exception as e: print('plus-menu', e)
        # Error states: the AI out of allowance, and a post that can't be read.
        def fail(route):
            route.fulfill(status=503, content_type='application/json', body=json.dumps({'error': 'Stepwise has used up its AI allowance for now.', 'code': 'out_of_credit', 'resetAt': '2027-01-01T00:00:00.000Z'}))
        p.route('**/api/llm', fail); p.route('**/api/ingest*', fail)
        for path, text, name in (('/new', 'Teach me how B-trees split', 'err-chat'), ('/new', 'https://blog.example/post', 'err-link')):
            try:
                p.goto(BASE + path); box = p.get_by_role('textbox').first; box.fill(text); box.press('Enter'); p.wait_for_timeout(3500); audit(p, f'{label}-{name}')
            except Exception as e: print(name, e)
        try:
            p.goto(BASE + f'/goal/{goal}'); p.wait_for_timeout(500)
            p.locator('.bar-new').first.click(); p.wait_for_timeout(400)
            box = p.get_by_role('textbox').first; box.fill('github.com/acme/drills'); box.press('Enter'); p.wait_for_timeout(3500); audit(p, f'{label}-err-from-climb')
        except Exception as e: print('err-from-climb', e)
        try:
            p.goto(BASE + f'/goal/{goal}/reps'); p.wait_for_timeout(3000); audit(p, f'{label}-err-reps')
        except Exception as e: print('err-reps', e)
        p.unroute('**/api/llm'); p.unroute('**/api/ingest*')
        p.route('**/api/auth*', lambda r: r.fulfill(status=401, content_type='application/json', body=json.dumps({'error': 'Wrong username or password.'})))
        try:
            p.goto(BASE + '/settings'); p.get_by_role('button', name='Sign in').first.click(timeout=3000)
            d = p.get_by_role('dialog').last; d.get_by_label('Username').fill('someone'); d.get_by_label('Password').fill('not the one')
            d.get_by_role('button', name='Sign in').last.click(); p.wait_for_timeout(1200); audit(p, f'{label}-err-signin')
        except Exception as e: print('err-signin', e)
        p.close()
    br.close()
