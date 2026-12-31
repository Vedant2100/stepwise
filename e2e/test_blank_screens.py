import secrets
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, FAKE_EMBED, check_errors

# Paths through the app that used to leave a blank page, each at phone and computer width.
errs = []
SIZES = [('phone', {'width': 390, 'height': 844}), ('computer', {'width': 1280, 'height': 820})]
FRESH = "try { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); sessionStorage.setItem('seeded', '1') } } catch {}"


def page(b, size, mobile=False):
    ctx = b.new_context(viewport=size, is_mobile=mobile, has_touch=mobile)
    p = ctx.new_page()
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.add_init_script(FAKE_EMBED)
    p.add_init_script(FRESH)
    return p


with sync_playwright() as pw:
    for label, size in SIZES:
        b = pw.chromium.launch(**LAUNCH)
        p = page(b, size, label == 'phone')
        p.goto(BASE + '/')
        # A step left open in one climb, then another climb opened from Goals.
        p.locator('article', has_text='Papers from scratch').get_by_role('button', name='Start').click()
        expect(p.get_by_role('region', name='Steps in this climb')).to_be_visible()
        p.locator('.row-go').nth(1).click()
        expect(p.get_by_role('dialog', name='LLaMA-style', exact=False)).to_be_visible()
        p.get_by_role('button', name='Back').first.click()
        p.get_by_role('button', name='New goal').click()
        p.locator('.climb-hero').get_by_role('button', name='Start the climb').click()
        expect(p.get_by_role('dialog', name='Feel the learning rate', exact=False)).to_be_visible()
        p.get_by_role('button', name='Back').first.click()
        p.get_by_role('button', name='Goals').click()
        p.get_by_role('complementary', name='Objectives').get_by_role('button', name='Papers from scratch', exact=False).click()
        expect(p.get_by_role('heading', level=1, name='Papers from scratch in PyTorch', exact=False)).to_be_visible()
        expect(p.locator('.crash')).to_have_count(0)
        print(f'1. {label}: opening another climb while a step of the first is open shows that climb')

        # A piece of the app that can't load (an open tab after an update) reloads once, then says so with a way back.
        p.route('**/ShareDialog.jsx*', lambda r: r.abort())
        with p.expect_navigation():
            p.get_by_role('button', name='Share').click()
        expect(p.get_by_role('heading', level=1, name='Papers from scratch in PyTorch', exact=False)).to_be_visible()
        p.get_by_role('button', name='Share').click()
        expect(p.get_by_role('heading', name='Something went wrong')).to_be_visible()
        expect(p.get_by_role('button', name='Back to Home')).to_be_visible()
        expect(p.get_by_text('dynamically imported', exact=False)).not_to_be_visible()  # the browser's words stay folded under Details
        p.get_by_role('button', name='Back to Home').click()
        expect(p.get_by_role('button', name='Goals')).to_be_visible()
        print(f'2. {label}: a part that fails to load reloads once, then shows Something went wrong with Back to Home')
        b.close()

    # Sign-in with fields filled the way a phone's password autofill does it: values set with no typing events.
    b = pw.chromium.launch(**LAUNCH)
    p = page(b, SIZES[0][1], True)
    p.goto(BASE + '/')
    p.get_by_role('button', name='Goals').click()
    p.get_by_role('button', name='Sign in to sync').click()
    p.get_by_role('button', name='Create an account').click()
    name = 'auto_' + secrets.token_hex(4)
    p.evaluate("""([u, pw]) => {
      const set = (el, v) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)
      set(document.querySelector('input[name=username]'), u)
      set(document.querySelector('input[name=password]'), pw)
    }""", [name, secrets.token_hex(8)])
    p.get_by_role('button', name='Create account').click()
    expect(p.get_by_text('Enter a username.')).to_have_count(0)
    expect(p.get_by_role('dialog', name='Create your account')).to_have_count(0)
    print('3. sign-in takes autofilled fields even when the browser sent no typing events')

    # A browser with no push service: the row says so in plain words, never the browser's raw error.
    p.context.grant_permissions(['notifications'])
    p.route('**/api/push', lambda r: r.fulfill(json={'key': 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'}) if r.request.method == 'GET' else r.continue_())
    p.evaluate("() => { PushManager.prototype.subscribe = () => Promise.reject(new DOMException('Registration failed - push service error', 'AbortError')) }")
    p.get_by_role('button', name='Settings').click()
    p.get_by_role('switch', name='Notify me in the morning when reviews are due').click()
    status = p.get_by_text('Not available', exact=True)
    expect(status).to_be_visible()
    assert status.evaluate('el => el.scrollWidth <= el.clientWidth'), 'the row status is cut off'
    label = p.get_by_text('Morning note when reviews are due', exact=True)
    assert label.evaluate('el => el.scrollWidth <= el.clientWidth'), 'the row label is cut off'
    expect(p.locator('body')).not_to_contain_text('push service')
    print('4. a browser without push says Not available on the row, whole at 390 px, with no raw error')
    b.close()
check_errors(errs, allow=('dynamically imported', 'Failed to fetch'))
