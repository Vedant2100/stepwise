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
    """Opens the Goals panel from the bar."""
    p.get_by_role('button', name='Goals', exact=True).click()


def message(p):
    """The message box. Away from Home on a computer it is a command menu that opens with Ctrl+K."""
    box = p.get_by_label('Message')
    if (p.viewport_size or {}).get('width', 1280) > 760 and not box.first.is_visible():
        p.keyboard.press('Control+k')
    return box


def _wav(seconds=0.1, rate=24000):
    import struct
    n = int(seconds * rate)
    return b'RIFF' + struct.pack('<I', 36 + n * 2) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, rate, rate * 2, 2, 16) + b'data' + struct.pack('<I', n * 2) + b'\0' * (n * 2)


def fake_voice(p, said=None, heard=lambda n: 'the halving step assumes order'):
    """Stands in for the server's voice: records what is read aloud, returns a short silent WAV, and transcribes speech pieces."""
    said = [] if said is None else said
    pieces = [0]
    def answer(route):
        r = route.request
        if 'action=warm' in r.url: return route.fulfill(json={'ready': True})
        if 'action=speak' in r.url:
            from urllib.parse import urlparse, parse_qs
            said.append(parse_qs(urlparse(r.url).query)['text'][0])
            return route.fulfill(body=_wav(), headers={'content-type': 'audio/wav'})
        pieces[0] += 1
        return route.fulfill(json={'text': heard(pieces[0])})
    p.route('**/api/voice?*', answer)
    return said


WORLD_RULES = r"""() => {
  const out = []
  const earth = document.querySelector('.earth')
  if (!earth) return ['World is not open']
  const W = innerWidth, H = innerHeight, phone = W <= 760
  const seen = (n) => { const s = getComputedStyle(n); const b = n.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0 && b.width > 0 && b.height > 0 && b.right > 0 && b.bottom > 0 && b.left < W && b.top < H }
  const name = (n) => (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/).join('.') : n.tagName) + ' "' + (n.innerText || '').trim().slice(0, 40) + '"'
  // 1. No green text anywhere on World.
  const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number)
  // Green is any hue from yellow-green to teal with some colour in it.
  const green = (c) => {
    const [r, g, b, a = 1] = rgb(c); if (a < 0.3) return false
    const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn, l = (mx + mn) / 2
    if (d < 0.06) return false
    const sat = d / (1 - Math.abs(2 * l - 1))
    const h = mx === g / 255 ? 60 * ((b - r) / 255 / d + 2) : mx === r / 255 ? 60 * (((g - b) / 255 / d) % 6) : 60 * ((r - g) / 255 / d + 4)
    return sat > 0.15 && h >= 85 && h <= 175
  }
  for (const n of earth.querySelectorAll('*')) {
    if (!seen(n) || n.closest('svg')) continue
    const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())
    if (own && green(getComputedStyle(n).color)) out.push('green text: ' + name(n))
  }
  // 2. Panels are the one shared sheet: full height beside the bar on a computer, a bottom sheet on a phone.
  for (const n of earth.querySelectorAll('section, aside, [role="region"]')) {
    if (!seen(n) || n.closest('.earth-head')) continue
    if (!n.matches('.earth-sheet')) { const s = getComputedStyle(n); if (s.position === 'absolute' || s.position === 'fixed') out.push('floating panel: ' + name(n)) ; continue }
    const b = n.getBoundingClientRect()
    if (phone ? Math.abs(b.bottom - H) > 2 || b.width < W - 2 : b.top > 16 || H - b.bottom > 16 || b.left > 80) out.push('sheet not docked: ' + name(n) + ` ${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.right)},${Math.round(b.bottom)}`)
  }
  // 3. Nothing on the map overlaps: names, the title, the message bar and the sheet.
  const boxes = [...earth.querySelectorAll('.earth-label, .earth-head, .earth-dock, .earth-sheet')].filter(seen).map((n) => [n, n.getBoundingClientRect()])
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, A] = boxes[i], [b, B] = boxes[j]
    if (a.contains(b) || b.contains(a)) continue
    if (A.left < B.right - 1 && A.right > B.left + 1 && A.top < B.bottom - 1 && A.bottom > B.top + 1) out.push('overlap: ' + name(a) + ' and ' + name(b))
  }
  // 4. Names are whole, never cut with an ellipsis.
  for (const [n] of boxes) for (const t of [n, ...n.querySelectorAll('*')]) {
    if (!seen(t)) continue
    const st = getComputedStyle(t)
    if (st.fontSize === '0px') continue // a phone shows ideas as dots until tapped
    if (t.scrollWidth > t.clientWidth + 1 && st.textOverflow === 'ellipsis') out.push('cut short: ' + name(t))
  }
  // 5. No subtitles, dot separators or dot rows; every button says what it does.
  const text = earth.innerText
  for (const bad of ['·', 'To reach', 'New land', 'at the summit', 'Saved link\n', 'scroll to zoom']) if (text.includes(bad)) out.push('banned text: ' + bad)
  if ([...earth.querySelectorAll('.isle-dots, .now-label, .earth-meta, .earth-change')].some(seen)) out.push('subtitle or dot row on World')
  // The close cross and the message bar's own buttons are the app's shared controls.
  for (const n of earth.querySelectorAll('button')) if (seen(n) && !(n.innerText || '').trim() && !n.closest('.earth-dock') && !/^Close/.test(n.getAttribute('aria-label') || '')) out.push('button without words: ' + (n.getAttribute('aria-label') || name(n)))
  return out
}"""


def check_world(p, where=''):
    """Fails on anything World's rules forbid: green text, a floating panel, overlaps, cut names, subtitles, wordless buttons."""
    p.wait_for_timeout(400)
    broken = p.evaluate(WORLD_RULES)
    if broken:
        raise AssertionError(f'World rules broken {where}:\n  ' + '\n  '.join(broken))
