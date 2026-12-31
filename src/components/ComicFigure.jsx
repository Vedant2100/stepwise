// The comic's cast, drawn in SVG so no image model is needed. Each post gets
// one of six looks by its place in the list; "you" is the learner.
const LOOKS = [
  { head: 'square', fill: '#5c5c5c' },
  { head: 'round', fill: '#d98e0b' },
  { head: 'tall', fill: '#2f7a8a' },
  { head: 'hex', fill: '#7a4e8c' },
  { head: 'wide', fill: '#b5533a' },
  { head: 'drop', fill: '#55606e' },
]
const YOU = { head: 'you', fill: '#8a8f98' }
export const lookFor = (who) => (who === 'you' ? YOU : LOOKS[who % LOOKS.length])

function Head({ head, fill }) {
  if (head === 'square') return <rect x="18" y="14" width="52" height="46" rx="10" fill={fill} />
  if (head === 'round') return <circle cx="44" cy="38" r="26" fill={fill} />
  if (head === 'tall') return <rect x="24" y="8" width="40" height="56" rx="20" fill={fill} />
  if (head === 'hex') return <path d="M44 10 L68 24 L68 52 L44 66 L20 52 L20 24 Z" fill={fill} />
  if (head === 'wide') return <ellipse cx="44" cy="40" rx="32" ry="22" fill={fill} />
  if (head === 'drop') return <path d="M44 8 C62 30 70 40 70 48 A26 26 0 0 1 18 48 C18 40 26 30 44 8 Z" fill={fill} />
  return <circle cx="44" cy="38" r="22" fill={fill} />
}

function Face({ face }) {
  const eyes = face === 'glad'
    ? <><path d="M32 36 q4 -5 8 0" /><path d="M48 36 q4 -5 8 0" /></>
    : <><circle cx="36" cy="36" r="3.5" fill="#fff" stroke="none" /><circle cx="52" cy="36" r="3.5" fill="#fff" stroke="none" /></>
  const mouth = { calm: 'M36 48 h16', glad: 'M34 46 q10 8 20 0', puzzled: 'M36 49 q5 -4 10 0 t8 0', worried: 'M34 51 q10 -7 20 0' }[face] ?? 'M36 48 h16'
  return (
    <g stroke="#fff" strokeWidth="3" strokeLinecap="round" fill="none">
      {eyes}
      <path d={mouth} />
      {face === 'puzzled' && <path d="M50 26 l8 -3" />}
    </g>
  )
}

// A small picture of what the line is about, held beside the figure.
function Prop({ prop }) {
  const s = { stroke: 'currentColor', strokeWidth: 2.5, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' }
  const g = {
    search: <><circle cx="74" cy="78" r="8" {...s} /><path d="M80 84 l6 6" {...s} /></>,
    book: <><path d="M64 74 h10 v18 h-10 z" {...s} /><path d="M74 74 h10 v18 h-10" {...s} /></>,
    chart: <><path d="M64 94 v-20 M64 94 h24" {...s} /><path d="M66 90 l6 -6 5 4 9 -12" {...s} /></>,
    gear: <><circle cx="76" cy="82" r="5" {...s} /><path d="M76 72 v4 M76 88 v4 M66 82 h4 M82 82 h4 M69 75 l3 3 M80 86 l3 3 M69 89 l3 -3 M80 78 l3 -3" {...s} /></>,
    moon: <path d="M82 72 a10 10 0 1 0 6 16 a8 8 0 0 1 -6 -16 z" {...s} />,
    bulb: <><path d="M70 84 a7 7 0 1 1 10 0 v4 h-10 z" {...s} /><path d="M71 92 h8" {...s} /></>,
    question: <><path d="M70 76 a6 6 0 1 1 8 6 v4" {...s} /><circle cx="78" cy="92" r="1.5" fill="currentColor" /></>,
    warning: <><path d="M76 72 l12 20 h-24 z" {...s} /><path d="M76 79 v6" {...s} /><circle cx="76" cy="89" r="1.2" fill="currentColor" /></>,
  }[prop]
  return g ? <g className="comic-prop">{g}</g> : null
}

export default function ComicFigure({ who, name, face = 'calm', prop = 'none' }) {
  const look = lookFor(who)
  return (
    <figure className="comic-fig">
      <svg viewBox="0 0 96 104" role="img" aria-label={`${name}, looking ${face}${prop !== 'none' ? `, with a ${prop}` : ''}`}>
        <Head {...look} />
        <Face face={face} />
        <rect x="30" y="68" width="28" height="28" rx="8" fill={look.fill} opacity=".75" />
        <Prop prop={prop} />
      </svg>
      <figcaption>{name}</figcaption>
    </figure>
  )
}
