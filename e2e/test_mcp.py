import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

endpoint = 'https://trystepwise.vercel.app/api/mcp'
errors = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(**LAUNCH)
    for width in (375, 1280):
        page = browser.new_page(viewport={'width': width, 'height': 800}, permissions=['clipboard-read', 'clipboard-write'])
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(BASE + '/')
        if width < 761:
            # Agent setup happens on a computer, so phones don't offer the link; the page still works if opened.
            expect(page.get_by_role('heading', name='What do you want to learn?')).to_be_visible()
            expect(page.get_by_role('link', name='Connect your AI')).to_have_count(0)
            page.goto(BASE + '/mcp')
        else:
            page.get_by_role('link', name='Connect your AI').click(timeout=10000)
        expect(page.locator('pre')).to_have_text(endpoint)
        for name in ['Server URL', 'Claude Code', 'Codex', 'Cursor', 'VS Code', 'Other agents', 'Stdio']:
            page.get_by_role('button', name=name, exact=True).click()
            value = page.locator('pre').inner_text()
            assert endpoint in value
            page.locator('.mcp-actions button').click()
            expect(page.get_by_role('status')).to_have_text('Copied')
            assert page.evaluate('navigator.clipboard.readText()') == value
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            if value.startswith('{'):
                with page.expect_download() as download:
                    page.get_by_text('Download mcp.json').click()
                data = json.loads(download.value.path().read_text())
                assert data == json.loads(value)
                entry = data['servers' if name == 'VS Code' else 'mcpServers']['stepwise']
                if name == 'Stdio':
                    assert entry['command'] == 'npx' and entry['args'][-1] == endpoint
                else:
                    assert entry['url'] == endpoint
        page.reload()
        expect(page.locator('pre')).to_have_text(endpoint)
        page.close()
    browser.close()
check_errors(errors)
