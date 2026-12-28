const norm = (s) => s.toLowerCase().replace(/\$|\\[,;!]|\s+|\.$/g, '').replace(/\\left|\\right/g, '')

export const sameStep = (answer, expected) => norm(answer) !== '' && norm(answer) === norm(expected)

// A retrieval card's back is what the learner types; only letters and digits count.
export const cardKey = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
export const sameBack = (answer, back) => cardKey(answer) !== '' && cardKey(answer) === cardKey(back)
