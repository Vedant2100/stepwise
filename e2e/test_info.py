from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH

pages = {'privacy': 'Privacy policy', 'terms': 'Terms of use', 'support': 'Support'}
with sync_playwright() as pw:
    browser = pw.chromium.launch(**LAUNCH)
    for width, theme in [(375, 'dark'), (1280, 'light')]:
        page = browser.new_page(java_script_enabled=False, viewport={'width': width, 'height': 800}, color_scheme=theme)
        for slug, title in pages.items():
            assert page.goto(f'{BASE}/{slug}.html').ok
            expect(page.get_by_role('heading', level=1)).to_have_text(title)
            expect(page.locator('[aria-current="page"]')).to_have_attribute('href', f'/{slug}.html')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert page.evaluate('document.querySelector("header").offsetHeight > 60')
            assert page.locator('a[href^="mailto:"]').count() > 0
            assert page.goto(f'{BASE}/{slug}').ok
            expect(page.get_by_role('heading', level=1)).to_have_text(title)
        page.close()
    browser.close()
