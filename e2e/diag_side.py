import json, time
from playwright.sync_api import sync_playwright
from _env import BASE, LAUNCH, open_goals
now = int(time.time() * 1000)
SEED = {'tracks': [{'id': 'u0', 'kind': 'reading', 'objective': 'https://a.example/x', 'title': 'Why agents forget memory', 'source': 'x', 'concepts': [], 'log': [], 'createdAt': now,
  'reading': {'url': 'https://a.example/x', 'ideas': [], 'flow': [], 'highlights': [], 'glosses': {}, 'claims': [], 'status': 'unread', 'goalId': None}}], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}
JS = """() => {
  const out = []
  for (const sel of ['.side-read', '.side-read-open', '.side-read-open > span', '.side-read-open > small', '.side-read-x']) {
    const el = document.querySelector(sel); if (!el) { out.push(sel + ' MISSING'); continue }
    const cs = getComputedStyle(el)
    out.push(sel + ' :: display=' + cs.display + ' flex-dir=' + cs.flexDirection + ' align-items=' + cs.alignItems + ' justify=' + cs.justifyContent + ' text-align=' + cs.textAlign + ' align-self=' + cs.alignSelf + ' margin=' + cs.margin + ' width=' + cs.width + ' padding=' + cs.padding + ' opacity=' + cs.opacity)
    for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules } catch { continue }
      const walk = (rs) => { for (const r of rs) { if (r.cssRules && !r.selectorText) walk(r.cssRules); else if (r.selectorText) { try { if (el.matches(r.selectorText)) out.push('   ' + r.cssText.slice(0, 300)) } catch {} } } }
      walk(rules) }
  }
  return out.join('\\n')
}"""
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1280, 'height': 860})
    p.add_init_script("localStorage.setItem('stepwise.code','x'); localStorage.setItem('stepwise.v1', " + json.dumps(json.dumps(SEED)) + ")")
    p.goto(BASE + '/'); p.wait_for_timeout(1500)
    open_goals(p); p.wait_for_timeout(800)
    print(p.evaluate(JS))
    b.close()
