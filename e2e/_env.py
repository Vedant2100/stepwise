import os, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get('BASE', 'http://localhost:5179').rstrip('/')
OUT = os.environ.get('OUT', str(ROOT / 'e2e' / 'out'))
PYO = ROOT / 'node_modules' / 'pyodide'
LAUNCH = {'args': ['--no-proxy-server'], **({'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {})}
Path(OUT).mkdir(parents=True, exist_ok=True)


def check_errors(errors, allow=()):
    real = [e for e in errors if not any(a in e for a in allow)]
    print('page errors:', real or 'none')
    if real:
        raise SystemExit(1)


def route_reply(prompt):
    m = re.search(r'LEARNER SAYS: """(.*?)"""', prompt, re.S)
    return {"action": "learn", "topic": m.group(1), "say": "", "suggest": []} if m else None


if os.environ.get('SCALE'):
    from playwright.sync_api._generated import Browser
    _new_context = Browser.new_context
    Browser.new_context = lambda self, **kw: _new_context(self, **{'device_scale_factor': float(os.environ['SCALE']), **kw})
    _new_page = Browser.new_page
    Browser.new_page = lambda self, **kw: _new_page(self, **{'device_scale_factor': float(os.environ['SCALE']), **kw})


FAKE_EMBED = """window.__stepwiseEmbedWorker = () => {
  const ls = new Set()
  const vec = (t) => {
    const v = new Float32Array(64)
    for (const w of t.toLowerCase().match(/[a-z]{3,}/g) || []) { let h = 7; for (const c of w.replace(/s$/, '')) h = (h * 31 + c.charCodeAt(0)) % 64; v[h] += 1 }
    const mean = v.reduce((a, b) => a + b, 0) / v.length
    const c = v.map((x) => x - mean)
    const n = Math.hypot(...c) || 1
    return c.map((x) => x / n)
  }
  return {
    addEventListener: (_, f) => ls.add(f),
    removeEventListener: (_, f) => ls.delete(f),
    postMessage: ({ id, texts }) => setTimeout(() => {
      const data = new Float32Array(texts.length * 64)
      texts.forEach((t, i) => data.set(vec(t), i * 64))
      ls.forEach((f) => f({ data: { id, dim: 64, data } }))
    }, 0),
  }
}"""


def open_goals(p):
    """On a computer your goals sit in the left sidebar already; on a phone they open from the tab bar."""
    if (p.viewport_size or {}).get('width', 1280) > 760:
        return
    p.get_by_role('button', name='Goals', exact=True).click()


def message(p):
    """The message box. Away from Home on a computer it is a command menu that opens with Ctrl+K."""
    box = p.get_by_label('Message')
    if (p.viewport_size or {}).get('width', 1280) > 760 and not box.first.is_visible():
        p.keyboard.press('Control+k')
    return box
