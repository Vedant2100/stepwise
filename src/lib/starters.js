export const STARTERS = [
  'Gradient descent, from scratch',
  'Catch me up on reasoning models trained with reinforcement learning',
  'Understand and implement scaled dot-product attention',
  'Binary search, well enough for interviews',
  'Robotics field engineer interview prep (warehouse robot fleets)',
]

export const STARTER_LABELS = {
  'Gradient descent, from scratch': 'Gradient descent, from scratch',
  'Catch me up on reasoning models trained with reinforcement learning': 'Catch me up: RL for reasoning',
  'Understand and implement scaled dot-product attention': 'Attention, from scratch',
  'Binary search, well enough for interviews': 'Binary search',
  'Robotics field engineer interview prep (warehouse robot fleets)': 'Robotics interview prep',
}

export const WARM_LEVELS = [
  { pL: 0.1, attempts: [0, 1, 2] },
  { pL: 0.47, attempts: [1, 2, 3] },
]

// "Catch me up on X": the learner doesn't know the sources yet, so Stepwise finds them first.
export const CATCH_UP = /^\s*(catch me up( on)?|get me up to speed( on)?|what'?s new in|keep me up to date( on)?)\s+/i
export const isCatchUp = (text) => CATCH_UP.test(text)
export const catchUpTopic = (text) => text.replace(CATCH_UP, '').trim()
