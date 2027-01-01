import json, re
from playwright.sync_api import sync_playwright, expect
from _env import BASE, LAUNCH, OUT, check_errors, fake_voice

# The three ready-made flows a visitor meets on Home, with no access code: every
# model and link-reading call answers 401, as the live site does without a code.
#  1. Read on the featured post opens the reading at once: no code prompt, no chat
#     bubble with the link, and nothing in Library until it is kept.
#  2. The recruiter screen's Start and its question rows open the interview room,
#     and an answer is checked against what a strong one covers.
#  3. Continue on Home opens the step to continue, not the climb page.
NO_SR = "window.webkitSpeechRecognition = undefined; window.SpeechRecognition = undefined; Object.defineProperty(navigator, 'mediaDevices', { value: undefined });"

def no_code(calls):
    def answer(route):
        calls.append(route.request.url)
        route.fulfill(status=401, json={'error': 'Wrong or missing access code.'})
    return answer

def tracks(p):
    return json.loads(p.evaluate("localStorage.getItem('stepwise.v1')") or '{"tracks":[]}')['tracks']

def run(width, height, tag):
    errors, llm, ingest = [], [], []
    with sync_playwright() as pw:
        b = pw.chromium.launch(**LAUNCH)
        p = b.new_page(viewport={'width': width, 'height': height})
        p.add_init_script(NO_SR)
        p.route('**/api/llm', no_code(llm))
        p.route('**/api/ingest', no_code(ingest))
        fake_voice(p)
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto(BASE + '/')

        # 1. Featured Read
        p.locator('.climb-card', has_text='LLM-powered autonomous agents').locator('.card-go').click()
        reading = p.get_by_role('dialog', name='Reading: LLM-powered autonomous agents')
        expect(reading).to_be_visible()
        expect(reading.get_by_text('functions as the agent’s brain').first).to_be_visible()
        p.wait_for_timeout(600)
        expect(p.get_by_text('Access code required')).to_have_count(0)
        expect(p.get_by_text('lilianweng.github.io')).to_have_count(0)
        assert not llm and not ingest, (llm, ingest)
        assert not [t for t in tracks(p) if t.get('kind') == 'reading'], 'opening the featured post filed it in Library'
        p.screenshot(path=f'{OUT}/featured-read-{tag}.png')
        if width < 760:
            nxt = reading.get_by_role('button', name='Next page')
            for _ in range(12):
                if nxt.is_disabled(): break
                nxt.click(); p.wait_for_timeout(350)
            expect(reading.get_by_role('paragraph').filter(has_text='Keep this post?')).to_be_in_viewport()
            print(f'1a ({tag}). the last page, with Keep this post, can be reached')
        reading.get_by_role('button', name='Stop').click()
        expect(reading).to_have_count(0)
        assert not tracks(p), 'closing the featured post left something in Library or Goals'
        print(f'1 ({tag}). Read opens the built-in reading: no code, no link bubble, no model call, nothing kept')

        p.locator('.climb-card', has_text='LLM-powered autonomous agents').locator('.card-go').click()
        expect(reading).to_be_visible()
        reading.get_by_role('button', name='Remember it').first.click()
        expect(reading.get_by_text('Guess first').or_(reading.locator('.reps-options')).first).to_be_visible()
        kept = [t for t in tracks(p) if (t.get('reading') or {}).get('url', '').startswith('https://lilianweng.github.io')]
        assert len(kept) == 1 and kept[0]['reading']['status'] == 'remembered', kept
        assert not llm and not ingest, (llm, ingest)
        reading.get_by_role('button', name=re.compile('Stop|Close')).click()
        print(f'1b ({tag}). Remember it keeps the post once, as a climb, still with no model call')

        # With a climb in place, closing a reading opened from Home goes back to Home, not to that climb.
        p.goto(BASE + '/home')
        p.locator('.climb-card', has_text='LLM-powered autonomous agents').locator('.card-go').click()
        expect(reading).to_be_visible()
        expect(reading.get_by_text('Original post')).to_have_count(0)
        reading.get_by_role('button', name='Stop').click()
        expect(reading).to_have_count(0)
        expect(p.locator('.climb-card', has_text='LLM-powered autonomous agents')).to_be_visible()
        assert p.evaluate('location.pathname') == '/home', p.evaluate('location.pathname')
        print(f'1c ({tag}). closing a reading opened from Home lands on Home; no visible source link')

        # 2. Recruiter screen
        p.goto(BASE + '/home')
        p.locator('.climb-card', has_text='Robotics recruiter screen').locator('.card-go').click()
        room = p.locator('.pane.interview').locator('visible=true')
        expect(room).to_be_visible(timeout=15000)
        expect(room.locator('.iv-q')).to_have_text('Tell me about yourself.')
        expect(p.get_by_text('Access code required')).to_have_count(0)
        p.screenshot(path=f'{OUT}/recruiter-room-{tag}.png')
        room.get_by_role('button', name='Start the clock').click()
        room.get_by_label('Your answer').fill('I am finishing an MS in CS at UCR and built agent evals at CompFly.')
        room.get_by_role('button', name='Done answering').click()
        expect(room.get_by_text('No AI review here, so check it yourself')).to_be_visible()
        expect(room.locator('.bad')).to_have_count(0)
        ticks = room.locator('.iv-tick')
        assert ticks.count() == 3, ticks.count()
        ticks.nth(0).click(); ticks.nth(1).click()
        expect(ticks.nth(0)).to_have_attribute('aria-pressed', 'true')
        p.screenshot(path=f'{OUT}/recruiter-self-check-{tag}.png')
        room.get_by_role('button', name='Score it').click()
        expect(room.locator('.score')).to_contain_text('67')
        expect(room.get_by_text('Covered 2 of 3')).to_be_visible()
        expect(room.get_by_role('button', name='Take the follow-up')).to_be_visible()
        p.screenshot(path=f'{OUT}/recruiter-scored-{tag}.png')
        print(f'2 ({tag}). Start opens the recruiter room with no code; the answer is checked by ticking what a strong one covers (2 of 3 -> 67, follow-up offered)')

        # 3. Continue on Home opens the step left open
        p.goto(BASE + '/home')
        card = p.locator('.climb-card', has_text='Robotics recruiter screen')
        expect(card.get_by_role('button', name='Continue')).to_be_visible()
        card.get_by_role('button', name='Continue').click()
        expect(room).to_be_visible(timeout=15000)
        expect(room.locator('.iv-q')).to_contain_text('Tell me about yourself')
        p.screenshot(path=f'{OUT}/continue-step-{tag}.png')
        print(f'3 ({tag}). Continue on Home opens the step, not the climb page')

        # 2b. A question row on the climb page opens its own question
        p.get_by_role('button', name='Back', exact=True).first.click()
        expect(room).to_have_count(0)
        row = p.locator('.ws-ahead li', has_text='What is your earliest start date?').first
        row.locator('.row-go').click()
        expect(room).to_be_visible(timeout=15000)
        expect(room.locator('.iv-q')).to_have_text('What is your earliest start date?')
        print(f'2b ({tag}). A question row opens that question in the room')

        assert not llm or all('/api/llm' in u for u in llm)
        check_errors(errors)
        b.close()

run(390, 844, 'phone')
run(1280, 860, 'desktop')
print('Featured flows passed.')
