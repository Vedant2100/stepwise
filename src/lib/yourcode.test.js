import { describe, expect, it } from 'vitest'
import { yourCode } from './yourcode.js'

describe('yourCode', () => {
  it('turns the student code banner into your code, keeping its case', () => {
    expect(yourCode('# ====\n# STUDENT CODE STARTS HERE\n# ====')).toBe('# ====\n# YOUR CODE STARTS HERE\n# ====')
    expect(yourCode('# Student code ends here')).toBe('# Your code ends here')
    expect(yourCode('write student code below')).toBe('write your code below')
  })
  it('leaves other code alone', () => {
    expect(yourCode('students = 3\ncode = 1')).toBe('students = 3\ncode = 1')
    expect(yourCode(undefined)).toBe(undefined)
  })
})
