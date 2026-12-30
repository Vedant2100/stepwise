// Code handed to the learner speaks to them: an imported assignment's
// "STUDENT CODE STARTS HERE" banner reads "YOUR CODE STARTS HERE", in the
// same case. Applied when code is shown, so exercises saved before keep working.
export const yourCode = (code) => (typeof code === 'string'
  ? code.replace(/\b(STUDENT|Student|student)(\s+)(CODE|Code|code)\b/g, (_, s, gap, c) => `${s === 'STUDENT' ? 'YOUR' : s === 'Student' ? 'Your' : 'your'}${gap}${c}`)
  : code)
