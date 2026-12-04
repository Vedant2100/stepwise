// The ready-made climbs: the three that show Stepwise best. A link is a post to read.
export const BLOG = 'https://lilianweng.github.io/posts/2023-06-23-agent/'
export const STARTERS = [
  'Gradient descent, from scratch',
  'Robotics field engineer interview prep (warehouse robot fleets)',
  BLOG,
]

export const STARTER_LABELS = {
  'Gradient descent, from scratch': 'Gradient descent, from scratch',
  'Robotics field engineer interview prep (warehouse robot fleets)': 'Robotics interview prep',
  [BLOG]: 'Read a post: LLM-powered autonomous agents',
}

export const isLinkStarter = (s) => /^https?:\/\//.test(s)

export const WARM_LEVELS = [
  { pL: 0.1, attempts: [0, 1, 2] },
  { pL: 0.47, attempts: [1, 2, 3] },
]
