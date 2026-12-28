import Md from './Md.jsx'

function ReadingOrder({ map }) {
  const into = (doc) => map.links.filter((l) => l.to === doc)
  return (
    <ol className="rmap-flow">
      {map.steps.map((s, i) => {
        const doc = map.docs[s.doc]
        return (
          <li key={s.doc}>
            <div className="rmap-node">
              <span className="rmap-num">{i + 1}</span>
              <div>
                <a href={doc.url} target="_blank" rel="noreferrer">{doc.title}</a>
                {s.ideas.length > 0 ? <ul>{s.ideas.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="why">{doc.summary}</p>}
                {into(s.doc).map((l) => (
                  <small key={l.from} className="rmap-link">Builds on {map.steps.findIndex((x) => x.doc === l.from) + 1}: <Md inline>{l.why}</Md></small>
                ))}
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function Idea({ idea, docs }) {
  return (
    <details className="rmap-idea">
      <summary>
        <b><Md inline>{idea.name}</Md></b>
        <span className="rmap-count">{idea.split ? 'Posts disagree' : idea.posts > 1 ? `In ${idea.posts} posts` : 'In 1 post'}</span>
        <span className="rmap-gist"><Md inline>{idea.gist}</Md></span>
      </summary>
      {idea.split && <p className="rmap-split"><Md inline>{idea.split}</Md></p>}
      <ul className="rmap-quotes">
        {idea.from.map((p) => (
          <li key={p.quote}>
            <q>{p.quote}</q>
            <a href={docs[p.doc].url} target="_blank" rel="noreferrer">{docs[p.doc].title}</a>
          </li>
        ))}
      </ul>
    </details>
  )
}

export default function ReadingMap({ map }) {
  const big = map.themes.some((t) => typeof t === 'object')
  if (!big) {
    return (
      <div className="rmap">
        {map.themes.length > 0 && <div className="rmap-themes">{map.themes.map((t) => <span key={t}>{t}</span>)}</div>}
        <ReadingOrder map={map} />
      </div>
    )
  }
  return (
    <div className="rmap">
      {map.themes.map((t) => (
        <section key={t.name} className="rmap-theme">
          <h4><Md inline>{t.name}</Md></h4>
          {t.ideas.map((x) => <Idea key={x.name} idea={x} docs={map.docs} />)}
        </section>
      ))}
      <details className="rmap-order">
        <summary>Reading order</summary>
        <ReadingOrder map={map} />
      </details>
    </div>
  )
}
