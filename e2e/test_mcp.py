import json
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

endpoint = 'https://trystepwise.vercel.app/api/mcp'
errors = []
AGENTS = ['Claude Code', 'Codex', 'Cursor', 'VS Code', 'Server URL', 'Other agents', 'Stdio']


def check_agents(page, where):
    for name in AGENTS:
        where.get_by_role('combobox', name='Agent').select_option(name)
        value = where.locator('pre').inner_text()
        assert endpoint in value
        where.get_by_role('button', name='Copy').click()
        expect(where.get_by_role('button', name='Copied')).to_be_visible()
        assert page.evaluate('navigator.clipboard.readText()') == value
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if value.startswith('{'):
            with page.expect_download() as download:
                where.get_by_role('link', name='Download mcp.json').click()
            data = json.loads(download.value.path().read_text())
            assert data == json.loads(value)
            entry = data['servers' if name == 'VS Code' else 'mcpServers']['stepwise']
            if name == 'Stdio':
                assert entry['command'] == 'npx' and entry['args'][-1] == endpoint
            else:
                assert entry['url'] == endpoint


with sync_playwright() as pw:
    browser = pw.chromium.launch(**LAUNCH)
    for width in (390, 1280):
        page = browser.new_page(viewport={'width': width, 'height': 800}, permissions=['clipboard-read', 'clipboard-write'])
        page.on('pageerror', lambda e: errors.append(str(e)))
        # Connect an agent opens inside the Settings sheet, on a phone too, with a way back to Settings.
        page.goto(BASE + '/settings')
        sheet = page.get_by_role('dialog', name='Settings')
        sheet.get_by_role('button', name='Connect an agent with MCP').click()
        sheet = page.get_by_role('dialog', name='Connect an agent')
        expect(sheet.get_by_role('heading', name='Connect an agent')).to_be_visible()
        assert len(page.context.pages) == 1
        check_agents(page, sheet)
        sheet.get_by_role('button', name='Back to Settings').click()
        expect(page.get_by_role('dialog', name='Settings').get_by_role('button', name='Connect an agent with MCP')).to_be_visible()
        print(f'1. {width}px: Connect an agent opens in the Settings sheet and goes back to Settings')
        # The page works when opened directly from a link.
        page.goto(BASE + '/mcp')
        expect(page.locator('pre')).to_have_text('claude mcp add --transport http stepwise ' + endpoint)
        check_agents(page, page)
        print(f'2. {width}px: /mcp opened directly offers the same setup')
        page.close()
    browser.close()
check_errors(errors)
