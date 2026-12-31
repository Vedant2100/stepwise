import secrets
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors
errors = []
USER = f'acct{secrets.token_hex(3)}'
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_context(viewport={'width': 1280, 'height': 860}).new_page()
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/settings')
    s = p.get_by_role('dialog')
    s.get_by_role('button', name='Create account').click()
    dlg = p.get_by_role('dialog').last
    dlg.get_by_label('Username').fill(USER); dlg.get_by_label('Password').fill('first password')
    dlg.get_by_role('button', name='Create account').click()
    expect(p.get_by_text('Create your account')).to_have_count(0)
    p.goto(BASE + '/settings'); s = p.get_by_role('dialog')
    expect(s.locator('.li', has_text=USER).first).to_be_visible()
    expect(s).not_to_contain_text('Signed in as')
    s.get_by_role('button', name='Change password').first.click()
    s.get_by_label('Current password').fill('wrong password'); s.get_by_label('New password').fill('second password')
    s.get_by_role('form', name='Change password').get_by_role('button', name='Save').click()
    expect(s).to_contain_text('That password isn’t right.')
    s.get_by_label('Current password').fill('first password')
    s.get_by_role('form', name='Change password').get_by_role('button', name='Save').click()
    expect(s).to_contain_text('Password changed. Other devices are signed out.')
    print('1. change password needs the current one')
    s.get_by_role('button', name='Delete account').click()
    expect(s.get_by_role('form', name='Delete account').get_by_label('Current password')).to_be_visible()
    p.screenshot(path=f'{OUT}/account-delete.png')
    s.get_by_label('Current password').fill('second password')
    s.get_by_role('form', name='Delete account').get_by_role('button', name='Delete').click()
    expect(s).to_contain_text('Your account is deleted.')
    expect(s.get_by_role('button', name='Create account')).to_be_visible()
    print('2. deleting the account signs out and erases it')
    b.close()
check_errors(errors)
