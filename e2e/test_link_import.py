from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, check_errors

BOOKMARKS = '''<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p><DT><H3>AI</H3><DL><p>
<DT><A HREF="https://blog.example/attention">Attention explained</A>
<DT><A HREF="https://blog.example/softmax">Why softmax</A>
<DT><A HREF="https://blog.example/heads">Multi-head attention</A>
</DL><p>'''

errors = []
with sync_playwright() as pw:
    b = pw.chromium.launch(**LAUNCH)
    p = b.new_page(viewport={'width': 1200, 'height': 900})
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(BASE + '/')
    p.locator('input[type=file]').set_input_files({'name': 'bookmarks.html', 'mimeType': 'text/html', 'buffer': BOOKMARKS.encode()})
    expect(p.locator('.file-chip')).to_contain_text('bookmarks.html')
    expect(p.locator('.file-chip')).to_have_attribute('title', '145 characters')
    print('1. an exported bookmarks file attaches as its list of links')
    p.locator('.file-chip button').click()
    p.evaluate('''() => {
      const dt = new DataTransfer()
      dt.setData('text/uri-list', 'https://blog.example/attention\\r\\nhttps://blog.example/softmax')
      document.querySelector('form.composer').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    }''')
    expect(p.get_by_label('Message')).to_have_value('https://blog.example/attention\nhttps://blog.example/softmax')
    print('2. tabs or links dragged onto the box land in it, one per line')
    b.close()
check_errors(errors)
