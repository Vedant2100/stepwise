from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from secrets import token_urlsafe, token_hex
from urllib.parse import urlencode, urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

errors = []


class Callback(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):
        pass


with HTTPServer(('127.0.0.1', 0), Callback) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    callback = f'http://127.0.0.1:{server.server_port}/callback'

    browser = pw.chromium.launch(**LAUNCH)
    context = browser.new_context(viewport={'width': 375, 'height': 780})
    client = context.request.post(BASE + '/oauth/register', data={
        'client_name': 'Test agent', 'redirect_uris': [callback],
    }).json()['client_id']

    def begin(state):
        page = context.new_page()
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.goto(BASE + '/oauth/authorize?' + urlencode(dict(
            response_type='code', client_id=client, redirect_uri=callback,
            code_challenge_method='S256', code_challenge=token_urlsafe(32), state=state,
        )))
        return page

    def click(page, name):
        page.get_by_role('button', name=name, exact=True).click(timeout=5000)

    first = begin('first')
    expect(first.get_by_label('Username')).to_be_visible()
    click(first, 'Forgot password?')
    click(first, 'Back to sign in')
    click(first, 'Create an account')
    username = 'oauth_' + token_hex(5)
    first.get_by_label('Username').fill(username)
    password = token_hex(16)
    first.get_by_label('Password', exact=True).fill(password)
    click(first, 'Create account')
    expect(first.get_by_text('Signed in as ' + username, exact=False)).to_be_visible()
    second = begin('second')
    expect(second.get_by_role('heading', name='Connect Test agent?')).to_be_visible()
    expect(second.get_by_label('Password')).to_have_count(0)
    with second.expect_popup() as opened:
        second.get_by_role('link', name='Privacy').click()
    policy = opened.value
    expect(policy.get_by_role('heading', level=1)).to_have_text('Privacy policy')
    policy.close()
    click(second, 'Switch account')
    expect(second.get_by_label('Username')).to_be_visible()
    click(second, 'Back')
    for page, button, state in [(first, 'Allow access', 'first'), (second, 'Cancel', 'second')]:
        click(page, button)
        page.wait_for_url(callback + '*', timeout=5000)
        params = parse_qs(urlparse(page.url).query)
        assert params['state'] == [state]
        if state == 'first':
            assert params['code'][0].startswith('sw_code_')
        else:
            assert params['error'] == ['access_denied']
    first.goto(BASE + '/connect#expired')
    expect(first.get_by_text('Start a new connection')).to_be_visible()
    context.clear_cookies()
    login = begin('returning')
    login.get_by_label('Username').fill(username)
    login.get_by_label('Password', exact=True).fill(password)
    click(login, 'Sign in')
    expect(login.get_by_text('Signed in as ' + username, exact=False)).to_be_visible()
    browser.close()
    server.shutdown()
check_errors(errors)
