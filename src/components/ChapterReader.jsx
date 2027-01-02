import { useEffect, useMemo, useRef, useState } from 'react'
import { chapterFor } from '../lib/reader.js'
import { namePosts, nextCheckAt, pendingIdeas } from '../lib/many.js'
import AskPanel, { useAskShortcut } from './AskPanel.jsx'
import Reader, { ReaderTools, IdeaMarker } from './Reader.jsx'
import ReaderMap from './ReaderMap.jsx'
import Md from './Md.jsx'

function Evidence({ sources, posts, preview }) {
  const grouped = new Map()
  for (const s of sources) {
    if (!posts[s.post] || !s.quote) continue
    if (!grouped.has(s.post)) grouped.set(s.post, new Set())
    grouped.get(s.post).add(s.quote)
  }
  return <aside className="skim-note evidence" aria-label="Source passages">
    {[...grouped].map(([index, quotes]) => {
      const post = posts[index]
      return <div key={index}>
        <details>
          <summary>{post.title || post.url || 'Notes'}</summary>
          {[...quotes].map(q => <blockquote key={q}>{q}</blockquote>)}
          {/^https?:\/\//i.test(post.url) && <a href={post.url} target="_blank" rel="noreferrer">Open article ↗</a>}
        </details>
        {preview?.post === index && <p className="evidence-preview">{preview.quote}</p>}
      </div>
    })}
  </aside>
}

function ChapterIdea({ idea, index, posts, active, jump, first, last, flow, ideas }) {
  const { explanation, explanationIsQuote, explanationSource } = idea
  const vague = explanationIsQuote && /\b(a lot|significantly|substantially|much more)\b/i.test(idea.takeaway) && /\d/.test(explanation)
  const repeated = idea.takeaway.toLowerCase().startsWith(idea.name.toLowerCase())
  const preview = !vague && explanationIsQuote && explanation.length < 350 ? explanationSource : null
  const incoming = flow.filter(l => l.to === idea.name)
  const spine = first && last ? '' : ` spine${first ? ' top' : ''}${last ? ' bottom' : ''}`
  return <div className={`skim-row chapter-idea${active === index ? ' active' : ''}`} data-idea={index}>
    <div className={`skim-gutter${spine}`}>
      <IdeaMarker idea={idea} index={index} jump={jump} />
    </div>
    <div className="skim-text">
      {(!repeated || vague) && <h3><Md inline>{idea.name}</Md></h3>}
      <p><Md inline>{idea.takeaway}</Md></p>
      {vague && <blockquote>{explanation}<cite>{posts[explanationSource.post]?.title}</cite></blockquote>}
      {explanation && !explanationIsQuote && <p><Md inline>{explanation}</Md></p>}
      {idea.connection && <p className="chapter-link">{idea.connection}</p>}
      {incoming.map(l => <button key={l.from} type="button" className="chapter-cross" onClick={() => jump(ideas.findIndex(x => x.name === l.from))}>{l.label} · {l.from}</button>)}
    </div>
    <Evidence sources={idea.sources} posts={posts} preview={preview} />
  </div>
}

export default function ChapterReader({ item, title, onClose, onStudy, onMedia, onPractice, notice, children }) {
  const { many } = item.reading
  const { posts } = many
  const { ideas, sections, flow } = useMemo(() => chapterFor(many), [many])
  const [active, setActive] = useState(0)
  const [showMap, setShowMap] = useState(false)
  const [asking, setAsking] = useState(false)
  const toggleAsk = () => setAsking(a => !a)
  useAskShortcut(true, toggleAsk)
  useEffect(() => {
    if (asking) return
    const escape = e => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [asking, onClose])
  const root = useRef(null)
  const current = ideas[active]
  const pending = pendingIdeas(many).length
  const skipped = many.ideas.length - ideas.length
  const next = many.checks.map(nextCheckAt).filter(t => t != null).sort((a, b) => a - b)[0]
  const days = Math.max(1, Math.round((next - Date.now()) / 86400000))
  return <div className="reps ingest many chapter" role="dialog" aria-label={`Reading: ${title}`}>
    <header className="reps-head">
      <button className="icon-btn x-btn" onClick={onClose} aria-label="Close">×</button>
      <span className="ingest-phase">Just the ideas</span>
      {ideas.length > 0 && <button className="btn ghost sm chapter-media" onClick={onMedia} aria-label="Comics or video"><span>Comics or video</span><span>Media</span></button>}
      <ReaderTools onStudy={pending ? onStudy : null} asking={asking} toggleAsk={toggleAsk} />
    </header>
    <div className="ingest-body">
      <main className="ingest-main" ref={root}>
        <Reader title={title} ideas={ideas} onActive={setActive}>
          {({ active, jump, heading }) => <>
            <header className="skim-head">
              {heading}
              <p className="skim-meta"><span>{posts.length} sources</span> · <span className="chapter-count">{ideas.length} new idea{ideas.length === 1 ? '' : 's'}</span>
                {skipped > 0 && <> · <span>Skipped {skipped} you already knew.</span></>}
              </p>
              {notice && <p className="many-instead" role="status">{notice}</p>}
              {ideas.length > 0 && <button className="chapter-outline" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>{showMap ? 'Hide topic map' : 'Show topic map'}</button>}
              <ReaderMap sections={sections} ideas={ideas} active={active} onChoose={jump} />
            </header>
            {many.assumes?.length > 0 && <div className="skim-row">
              <details className="skim-text chapter-terms">
                <summary>Key terms</summary>
                {many.assumes.map(({ term, primer }, i) => <p key={i}><strong>{term}</strong> <Md inline>{primer}</Md></p>)}
              </details>
            </div>}
            {sections.map((section, i) => <section key={i} className="chapter-section">
              {section.name && <div className="skim-row chapter-section-head">
                <div className="skim-gutter" />
                <div className="skim-text"><h2><Md inline>{section.name}</Md></h2>
                  {section.link && <p>{section.link}</p>}
                </div>
              </div>}
              {section.indices.map(k => <ChapterIdea key={ideas[k].id} idea={ideas[k]} index={k} posts={posts} active={active} jump={jump} first={k === section.indices[0]} last={k === section.indices.at(-1)} flow={flow} ideas={ideas} />)}
            </section>)}
            {many.tensions?.length > 0 && <section className="chapter-section">
              <div className="skim-row"><div className="skim-text"><h2>Where the sources disagree</h2></div></div>
              {many.tensions.map((t, i) => <div className="skim-row" key={i}>
                <div className="skim-text"><p>{namePosts(t.on, posts)}</p></div>
                <Evidence posts={posts} sources={t.sources} />
              </div>)}
            </section>}
            <footer className="skim-end">
              {skipped > 0 && <details><summary>Previously covered</summary>
                {many.ideas.filter(x => x.status === 'known').map(x => <div key={x.id}><p>{x.claim}</p><Evidence posts={posts} sources={x.sources} /></div>)}
              </details>}
              {many.aside?.length > 0 && <details><summary>Outside this topic</summary>{many.aside.map(a => <p key={a.post}>{posts[a.post]?.title} — {a.why}</p>)}</details>}
              {children}
              {next && <p>Your recall check on these is due in {days} day{days === 1 ? '' : 's'}.</p>}
              <div className="row">
                {pending > 0 && <button className="btn" onClick={onStudy}>Study {pending} idea{pending === 1 ? '' : 's'}</button>}
                {onPractice && ideas.length > 0 && <button className="btn ghost" onClick={onPractice}>{many.after?.practice ? 'Open the practice' : 'Practice with worked examples'}</button>}
                <button className="btn ghost" onClick={onClose}>Done</button>
              </div>
            </footer>
          </>}
        </Reader>
      </main>
      {asking && <AskPanel track={{ source: item.source }} concept={{ name: current?.name || title }} env="Reading a chapter"
        exercise={{ title, idea: current?.claim, explanation: current?.explanation, sources: current?.sources.map(s => ({ title: posts[s.post]?.title, quote: s.quote })) }}
        suggested={['Explain this more simply', 'How do the sources compare?', 'Give me an example']} placeholder="Ask about this chapter"
        workRoot={root} onClose={() => setAsking(false)} />}
    </div>
  </div>
}
