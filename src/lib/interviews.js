import { BKT } from './learner.js'

const SEEDS = {
  recruiter: {
    title: 'Recruiter screen',
    concepts: [
      ['intro', 'Tell me about yourself', 'The opener. A 60–90 second story: who you are, the most relevant things you have done, and what you want next. Also asked as "Walk me through your background" or "Walk me through your resume".'],
      ['project', 'Walk me through a project', 'One project told clearly: the problem, your part in it, what you did, and the result, in plain words a non-specialist follows. Also asked as "Tell me about something you are proud of".'],
      ['why-company', 'Why this company?', 'What specifically draws you to this company: its product, its customers, how it works. Shows you looked into it.'],
      ['why-role', 'Why this role, and why now?', 'How the role fits what you have done and where you want to go, and why this is the right time.'],
      ['fit', 'How does your experience fit this job?', 'Matching your experience to what the role needs, with one or two concrete examples, and being honest about gaps.'],
      ['work-auth', 'Are you authorized to work in the US? Will you need sponsorship?', 'Asked early, and for international students it often decides the call. Say your status plainly (for example F-1 with OPT or CPT, STEM OPT for up to three years more) and what it means for the employer: no cost or paperwork now, sponsorship later only if you stay long term.'],
      ['start', 'What is your earliest start date?', 'A specific date and what it depends on: graduation, notice period, or work authorization (an OPT start date, or CPT approval through your school).'],
      ['logistics', 'Location, other interviews and salary expectations', 'Relocation or on-site questions, other processes you are in, and how you answer salary expectations without boxing yourself in.'],
      ['questions', 'What questions do you have for me?', 'Two or three good questions for the recruiter about the team, the role and the next steps.'],
    ],
  },
  behavioral: {
    title: 'Behavioral interview',
    concepts: [
      ['ownership', 'A time you took ownership', 'A STAR story (situation, task, action, result) where you owned a problem end to end.'],
      ['conflict', 'A time you disagreed with someone', 'A STAR story about a disagreement or conflict and how you resolved it.'],
      ['failure', 'A time something went wrong', 'A STAR story about a mistake or failure and what you changed afterwards.'],
      ['pressure', 'Working under pressure', 'A STAR story about a deadline, an outage or a customer escalation.'],
      ['learning', 'Learning something fast', 'A STAR story about picking up a new skill or system quickly.'],
      ['teamwork', 'Working with a team or a customer', 'A STAR story about collaboration, especially with people outside your field.'],
    ],
  },
}

export const isInterview = (text = '') => /\binterview|recruiter|phone screen|hr screen|screening call|hiring manager|onsite\b/i.test(text)

export function interviewFormat(text = '') {
  if (/recruiter|hr screen|phone screen|screening call|non-?technical|not technical|too technical|about (me|myself|yourself)|my background|candidate background|motivation|why (this|the) (company|role)/i.test(text)) return 'recruiter'
  if (/behaviou?ral|star stor/i.test(text)) return 'behavioral'
  if (/technical/i.test(text)) return 'technical'
  return null
}

const FIELD = ['field', 'Are you comfortable with travel, shifts and on-site work?', 'Field roles mean time at customer sites: travel, nights or weekends during go-lives, and hands-on work with robots on a warehouse floor. Say what you can do, give an example of hands-on or on-site work, and be honest about limits.']

export function seededPlan(format, text = '') {
  const seed = SEEDS[format]
  const rows = format === 'recruiter' && /field|on-?site|deploy|service engineer|technician/i.test(text) ? [...seed.concepts.slice(0, 5), FIELD, ...seed.concepts.slice(5)] : seed.concepts
  return {
    title: seed.title,
    concepts: rows.map(([id, name, summary]) => ({ id, name, type: 'interview', summary, quote: '', grounded: null, prereqs: [], pL: BKT.init, attempts: 0, review: null })),
  }
}

// The questions for the seeded rounds, written out so a seeded climb opens its
// interview room without a model call. Each step asks its core question the way
// recruiters do, with what a strong answer covers and a follow-up for a weak one.
const ROUNDS = {
  intro: { seconds: 90, ask: 'Tell me about yourself.', strong: ['Opens with who you are now: your degree or current role', 'Names the one or two most relevant things you have done, with a concrete result', 'Ends on what you want next and why this role fits it', 'Stays within about 90 seconds'], followup: 'Of everything you mentioned, which experience best prepares you for this role, and why?' },
  project: { seconds: 120, ask: 'Walk me through a project you are proud of.', strong: ['States the problem and why it mattered', 'Says clearly what you did yourself, not only the team', 'Explains the approach in plain words a non-specialist follows', 'Ends with a measurable result or what you learned'], followup: 'What was the hardest decision you made on that project, and what did you choose?' },
  'why-company': { seconds: 60, ask: 'Why do you want to work at this company?', strong: ['Names something specific about the company: its product, customers or way of working', 'Connects it to your own experience or interests', 'Shows you looked into the company beyond its homepage'], followup: 'What do you know about the customers this company serves, and why does that appeal to you?' },
  'why-role': { seconds: 60, ask: 'Why this role, and why now?', strong: ['Links the role to what you have already done', 'Says where you want to grow and how the role gets you there', 'Gives a clear reason the timing is right'], followup: 'Where do you see this role taking you in the next two years?' },
  fit: { seconds: 90, ask: 'How does your experience fit what this job needs?', strong: ['Picks two needs of the role and matches each to something you did', 'Gives one concrete example with a result', 'Names a gap honestly and how you are closing it'], followup: 'Which part of this job would be newest to you, and how would you get up to speed?' },
  field: { seconds: 60, ask: 'Are you comfortable with travel, shifts and on-site work?', strong: ['Gives a direct answer first', 'Says how much travel and which shifts you can do', 'Backs it with an example of hands-on or on-site work', 'Is honest about any limits'], followup: 'Tell me about a time you worked hands-on with hardware at a customer or test site.' },
  'work-auth': { seconds: 45, ask: 'Are you authorized to work in the US, and will you need sponsorship?', strong: ['States your status plainly, for example F-1 with OPT', 'Says what it means for the employer now: no cost or paperwork', 'Says when sponsorship would come up, if ever', 'Stays short and calm'], followup: 'How long does your current work authorization let you work before sponsorship would be needed?' },
  start: { seconds: 30, ask: 'What is your earliest start date?', strong: ['Gives a specific date', 'Says what the date depends on: graduation, notice period or work authorization', 'Mentions any flexibility'], followup: 'If we needed you two weeks earlier, could you make that work?' },
  logistics: { seconds: 60, ask: 'Where are you based, are you interviewing elsewhere, and what are your salary expectations?', strong: ['Answers location and relocation directly', 'Mentions other processes without naming every company', 'Gives a researched range or asks for the role’s band, without boxing yourself in'], followup: 'If we came in below your range, what would matter most to you in the offer?' },
  questions: { seconds: 60, ask: 'What questions do you have for me?', strong: ['Asks two or three real questions', 'Covers the team, the work in the first months and the next steps', 'Avoids questions the job post already answers'], followup: 'Is there anything about the role or the team you would want to know before the next round?' },
}

// A seeded round's step, as an interview room exercise. Null for any other step.
export function seededRound(track, concept) {
  if (track?.interview !== 'recruiter' || !ROUNDS[concept?.id]) return null
  const q = ROUNDS[concept.id]
  return { role: 'Recruiter', questions: [{ ask: q.ask, seconds: q.seconds, strong: q.strong, followup: q.followup }] }
}

export const TECHNICAL_NOTE = '\nThis is technical interview preparation. Make every concept a technical area the interviewer will probe for this role. Give each the type that practices it best (skill for writing code, algorithm for tracing, reading for spotting bugs, recall for facts, procedure for derivations), and end with one or two concepts of type interview that the candidate explains out loud.'

export const INTERVIEW_NOTE = '\nEvery concept is a question or topic the interviewer will put to the candidate in this round (about the candidate, their work, the role, or the field). Never make a concept about this practice app, the "interview room", the interview format, or how the interview process works.'

const META = /interview (room|environment|format|process|structure|logistics)|practice (room|environment|session)|\benvironment and format\b/i

export const asInterview = (plan, mixed = false) => {
  const kept = plan.concepts.filter((c) => !META.test(`${c.name} ${c.summary ?? ''}`))
  const concepts = kept.length ? kept : plan.concepts
  if (!mixed) return { ...plan, concepts: concepts.map((c) => ({ ...c, type: 'interview' })) }
  return { ...plan, concepts: concepts.map((c, i) => (i === concepts.length - 1 ? { ...c, type: 'interview' } : c)) }
}
