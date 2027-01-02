import { useId, useState } from 'react'
import { plain } from '../lib/plain.js'
import '../styles/reader-map.css'

// Each stem belongs to one topic. The branches show membership only, so
// reading order doesn't imply that one idea is a prerequisite for another.
function Topic({ section, indices, ideas, active, onChoose }) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const topic = plain(section.name)
  const compact = indices.length > 4
  const pinActive = indices.indexOf(active) >= 3
  const visible = expanded || !compact ? indices : pinActive ? [...indices.slice(0, 2), active] : indices.slice(0, 3)
  return (
    <div className="reader-map-topic">
      {topic && <h3 title={plain(section.link) || undefined}>{topic}</h3>}
      <ol id={id} aria-label={topic || 'Ideas'}>
        {visible.map((index) => {
          const idea = ideas[index]
          const label = plain(idea.name || idea.takeaway)
          return (
            <li key={idea.id ?? index} value={index + 1}>
              <button type="button" className="reader-map-node" aria-current={index === active ? 'location' : undefined}
                aria-label={`Idea ${index + 1}: ${label}`} title={label} onClick={() => onChoose(index)}>
                <span aria-hidden="true">{index + 1}</span>
                <span>{label}</span>
              </button>
            </li>
          )
        })}
      </ol>
      {compact && (
        <button type="button" className="reader-map-more" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show fewer' : `Show all ${indices.length} ideas`}
        </button>
      )}
    </div>
  )
}

export default function ReaderMap({ sections, ideas, active, onChoose }) {
  const groups = sections.map((section) => ({ ...section, indices: section.indices.filter((i) => ideas[i]) })).filter((s) => s.indices.length)
  if (!groups.length) return null
  return (
    <nav className="reader-map" aria-label="Ideas by topic">
      {groups.map((section, i) => (
        <Topic key={i} section={section} indices={section.indices} ideas={ideas} active={active} onChoose={onChoose} />
      ))}
    </nav>
  )
}
