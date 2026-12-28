// Interactive courses keep their upstream program running in a cross-origin
// frame; the checkpoint remains a regular Stepwise exercise. Only the routes
// explicitly catalogued here can become frames, never a user/model-supplied URL.
const SYSTEM_DESIGN_ROOT = 'https://sohumdamani.github.io/SystemDesign-Projects/'
const SYSTEM_DESIGN_ID = 'system-design-lab'
const SYSTEM_DESIGN_GROUPS = ["Foundations","Core concepts","Classic design questions","Advanced design questions","More design questions"]
export const SYSTEM_DESIGN_LESSONS = Object.freeze([
  "scale",
  "estimation",
  "framework",
  "load-balancer",
  "cache",
  "queueing",
  "bloom-filter",
  "sharding",
  "replication",
  "consensus",
  "storage-engines",
  "resilience",
  "gossip",
  "rate-limiter",
  "consistent-hashing",
  "key-value-store",
  "unique-id",
  "url-shortener",
  "web-crawler",
  "notification",
  "news-feed",
  "chat",
  "autocomplete",
  "youtube",
  "google-drive",
  "proximity",
  "nearby-friends",
  "google-maps",
  "message-queue",
  "metrics-monitoring",
  "ad-click",
  "hotel",
  "email",
  "object-storage",
  "leaderboard",
  "payment",
  "wallet",
  "stock-exchange",
  "ride-sharing",
  "pagination",
  "ticketing",
  "job-scheduler",
  "collab-editor"
])
const SYSTEM_DESIGN_ROUTES = new Map(SYSTEM_DESIGN_LESSONS.map(id => [id, '#/learn/' + id]))
SYSTEM_DESIGN_ROUTES.set('rate-limiter-build', '#/build/rate-limiter')

export function interactiveLabFor(track, concept) {
  if (!track || !concept) return null
  // The title/source fallback covers imports saved before grand metadata was
  // supported. The original import IDs and progress are never changed.
  const legacy = SYSTEM_DESIGN_GROUPS.some((name, i) => track.title === 'System Design Lab ' + (i + 1) + ' — ' + name)
    && typeof track.source === 'string' && track.source.includes(SYSTEM_DESIGN_ROOT)
  if (track.grand?.id !== SYSTEM_DESIGN_ID && !legacy) return null
  const route = SYSTEM_DESIGN_ROUTES.get(concept.id)
  if (!route) return null
  return {
    id: concept.id,
    title: concept.name,
    provider: 'System Design Lab · Sohum Damani',
    url: SYSTEM_DESIGN_ROOT + route,
    checkpointEnv: concept.id === 'estimation' ? 'steps' : 'explain',
  }
}

// Remove only the exact launch paragraphs from the old link-only import.
// This is a display migration, not a destructive rewrite of learner data.
export function labCheckpoint(exercise, lab) {
  if (!lab || !exercise) return exercise
  const field = typeof exercise.question === 'string' ? 'question' : typeof exercise.problem === 'string' ? 'problem' : null
  if (!field) return exercise
  const paragraphs = exercise[field].split(/\n{2,}/)
  const launch = paragraphs[0]?.match(/^\[Open the original (?:interactive lesson|drag-and-connect build challenge) ↗\]\(([^)]+)\)$/)
  if (!launch || launch[1] !== lab.url) return exercise
  paragraphs.shift()
  if (paragraphs[0]?.startsWith('Complete its interactive experiments, calculations, source-code inspection and interview prompts where provided.')) paragraphs.shift()
  return { ...exercise, [field]: paragraphs.filter(p => !p.startsWith('**Course resources:**')).join('\n\n').trim() }
}
