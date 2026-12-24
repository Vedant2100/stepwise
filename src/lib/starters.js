import { CS336, CS336_LECTURES } from './grands.js'

export const BLOG = 'https://lilianweng.github.io/posts/2023-06-23-agent/'
export const REPO = 'https://github.com/Taosheng-ty/llm_exercise'
export const RIE = 'https://github.com/Vedant2100/research-implementation-engine'
export const NEETCODE = 'https://github.com/neetcode-gh/leetcode'
export { CS336, CS336_LECTURES }
export const STARTERS = [
  'Gradient descent, from scratch',
  'Recruiter screen for a robotics field engineer role at a warehouse robotics company like Nimble or Contoro',
  BLOG,
  CS336,
  CS336_LECTURES,
  RIE,
  NEETCODE,
]

export const STARTER_LABELS = {
  'Gradient descent, from scratch': 'Gradient descent, from scratch',
  'Recruiter screen for a robotics field engineer role at a warehouse robotics company like Nimble or Contoro': 'Robotics recruiter screen',
  [BLOG]: 'Read a post: LLM-powered autonomous agents',
  [REPO]: 'LLM and RL training exercises',
  [CS336]: 'Stanford CS336: language models from scratch',
  [CS336_LECTURES]: 'CS336 lectures, Spring 2026',
  [RIE]: 'Papers from scratch in PyTorch',
  [NEETCODE]: 'NeetCode 150',
}

export const isLinkStarter = (s) => /^https?:\/\//.test(s)

export const WARM_LEVELS = [
  { pL: 0.1, attempts: [0, 1, 2] },
  { pL: 0.47, attempts: [1, 2, 3] },
]
