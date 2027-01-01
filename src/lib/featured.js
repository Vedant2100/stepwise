export const BLOG = 'https://lilianweng.github.io/posts/2023-06-23-agent/'

// The featured post, already read: its key lines (short quotes from the post,
// kept with the post's own section headings), the ideas and questions built on
// them, and how the ideas connect. Read opens this with no model call and no
// access code, and nothing goes into Library until the learner keeps it.
const LINES = {
  brain: 'In a LLM-powered autonomous agent system, LLM functions as the agent’s brain, complemented by several key components:',
  planning: 'The agent breaks down large tasks into smaller, manageable subgoals…',
  memory: 'This provides the agent with the capability to retain and recall (infinite) information over extended periods…',
  tools: 'The agent learns to call external APIs for extra information that is missing from the model weights…',
  cot: 'The model is instructed to “think step by step” to utilize more test-time computation…',
  tot: 'Tree of Thoughts (Yao et al. 2023) extends CoT by exploring multiple reasoning possibilities at each step.',
  llmp: '…involves relying on an external classical planner to do long-horizon planning.',
  react: 'ReAct (Yao et al. 2023) integrates reasoning and acting within LLM by extending the action space…',
  reflexion: 'Reflexion (Shinn & Labash 2023) is a framework to equip agents with dynamic memory and self-reflection capabilities to improve reasoning skills.',
  sensory: 'Sensory memory as learning embedding representations for raw inputs, including text, image or other modalities;',
  short: 'Short-term memory as in-context learning.',
  long: 'Long-term memory as the external vector store that the agent can attend to at query time, accessible via fast retrieval.',
  mips: 'A standard practice is to save the embedding representation of information into a vector store database that can support…',
  extend: 'Equipping LLMs with external tools can significantly extend the model capabilities.',
  hugging: 'HuggingGPT (Shen et al. 2023) is a framework to use ChatGPT as the task planner…',
  context: 'The restricted context capacity limits the inclusion of historical information, detailed instructions, API call context,…',
  replan: 'LLMs struggle to adjust plans when faced with unexpected errors, making them less robust compared to humans…',
}

const TEXT = [
  '## Agent system overview', LINES.brain, LINES.planning, LINES.memory, LINES.tools,
  '## Component one: planning', LINES.cot, LINES.tot, LINES.llmp, LINES.react, LINES.reflexion,
  '## Component two: memory', LINES.sensory, LINES.short, LINES.long, LINES.mips,
  '## Component three: tool use', LINES.extend, LINES.hugging,
  '## Challenges', LINES.context, LINES.replan,
].join('\n\n')

const IDEAS = [
  {
    name: 'The model is the brain',
    excerpt: LINES.brain,
    takeaway: 'An agent is a language model that decides what to do, with planning, memory and tool use built around it.',
    gloss: 'The post’s frame: the language model reasons and decides, and three added parts help it act.',
    predict: { setup: 'A chatbot answers one message at a time. An autonomous agent is given a goal, like “book a trip for under 500 dollars”, and works toward it over many steps on its own.', ask: 'In an agent built on a language model, what role does the model itself play?', options: ['It only formats the final answer', 'It is the brain that reasons and decides', 'It stores the agent’s memories', 'It runs the web searches directly'], answer: 1 },
    recall: { setup: 'A team builds an agent that books travel. It searches flights, remembers your seat preference and plans the order of bookings.', ask: 'Which part does the language model play in that agent?', options: ['The planner and decision maker at the centre', 'Only the database of past trips', 'Only the flight search engine', 'None, it is replaced by rules'], answer: 0 },
  },
  {
    name: 'Think step by step',
    excerpt: LINES.cot,
    takeaway: 'Chain of thought asks the model to reason in steps, spending more computation to break a hard task into simple ones.',
    gloss: 'This is chain of thought: prompting the model to reason one step at a time before it answers.',
    predict: { setup: 'A model gets a word problem: “A train leaves at 3:10 and the trip takes 2 h 55 min. When does it arrive?” Asked for the answer alone, it often slips.', ask: 'What simple instruction makes such a model plan its work better?', options: ['“Answer in one word”', '“Think step by step”', '“Use fewer tokens”', '“Answer from memory only”'], answer: 1 },
    recall: { setup: 'You ask an agent to plan a three-city trip, and its first plan skips a connection. You add one line to the prompt and the plan comes back complete.', ask: 'Which line most likely fixed it, by the post’s account of task decomposition?', options: ['“Be concise.”', '“Do not use tools.”', '“Think step by step.”', '“Reply in JSON.”'], answer: 2 },
  },
  {
    name: 'Tree of Thoughts branches',
    excerpt: LINES.tot,
    takeaway: 'Tree of Thoughts tries several possible next steps at each point and searches among them, instead of one straight chain.',
    gloss: 'CoT is chain of thought. Tree of Thoughts branches into several candidate steps and searches among them.',
    predict: { setup: 'Chain of thought follows one line of reasoning from start to finish. If an early step is wrong, everything after it is wrong too.', ask: 'How does Tree of Thoughts change that?', options: ['It shortens the chain to one step', 'It explores several possible steps at each point', 'It hands the reasoning to a human', 'It removes reasoning and guesses directly'], answer: 1 },
    recall: { setup: 'A puzzle solver writes out three possible first moves, scores each, and keeps going only from the best two.', ask: 'Which method from the post does that match?', options: ['Chain of thought', 'Short-term memory', 'Tree of Thoughts', 'Maximum inner product search'], answer: 2 },
  },
  {
    name: 'ReAct reasons and acts',
    excerpt: LINES.react,
    takeaway: 'ReAct lets the model alternate between writing its reasoning and taking actions, such as a search, then reading what comes back.',
    gloss: 'ReAct lets the model mix written reasoning with actions such as tool calls, then use their results.',
    predict: { setup: 'Asked “Who directed the film that won Best Picture in 2010?”, a model can either answer from memory or look things up as it goes.', ask: 'What does ReAct add to the model so it can look things up mid-reasoning?', options: ['A bigger vocabulary', 'Actions alongside its reasoning', 'A second model that grades it', 'A longer training run'], answer: 1 },
    recall: { setup: 'An agent writes “I need the 2010 winner”, calls a search tool, reads the result, then writes “Now I need its director” and searches again.', ask: 'Which pattern is that?', options: ['ReAct', 'Tree of Thoughts', 'Sensory memory', 'HuggingGPT'], answer: 0 },
  },
  {
    name: 'Long-term memory is a store',
    excerpt: LINES.long,
    takeaway: 'An agent’s long-term memory is an outside database of embeddings it searches when it needs something.',
    gloss: 'The post maps human memory onto agents: long-term memory is a searchable database kept outside the model.',
    predict: { setup: 'A model only “sees” what fits in its prompt. An assistant that should remember notes from last month needs those notes kept somewhere else.', ask: 'Where does the post put an agent’s long-term memory?', options: ['Inside the prompt, all of it', 'In an external vector store it searches', 'In the model’s weights, retrained daily', 'Nowhere, agents cannot remember'], answer: 1 },
    recall: { setup: 'A support agent keeps 10,000 past tickets as embeddings and, for each new ticket, pulls the five most similar ones into its prompt.', ask: 'Which kind of memory is the ticket database, in the post’s terms?', options: ['Sensory memory', 'Short-term memory', 'Long-term memory', 'Chain of thought'], answer: 2 },
  },
  {
    name: 'The context window limits',
    excerpt: LINES.context,
    takeaway: 'A fixed context window caps how much history, instruction and tool output an agent can keep in view at once.',
    gloss: 'The first challenge the post names: the model’s context window is finite, so not everything fits.',
    predict: { setup: 'An agent has run for two hours, made 40 tool calls and got long instructions at the start. Its prompt can hold only so many words.', ask: 'What limit does the post name first among the challenges?', options: ['Too few tools to call', 'The finite context length', 'Slow internet connections', 'Models refusing to plan'], answer: 1 },
    recall: { setup: 'Late in a long task, an agent forgets an instruction it was given at the start, though nothing in its code changed.', ask: 'Which challenge from the post best explains that?', options: ['Finite context length', 'Too many tools', 'Tree of Thoughts branching', 'Sensory memory'], answer: 0 },
  },
]

// Every line that isn't an idea's is a highlight, since the post is kept only as its key lines.
const HIGHLIGHTS = [LINES.planning, LINES.memory, LINES.tools, LINES.llmp, LINES.reflexion, LINES.sensory, LINES.short, LINES.mips, LINES.extend, LINES.hugging, LINES.replan]

const GLOSSES = {
  [LINES.llmp]: 'LLM+P hands long-range planning to a classical planning program, with the model translating in and out.',
  [LINES.mips]: 'Long-term memory is usually a database of embeddings searched by similarity, called maximum inner product search.',
  [LINES.memory]: 'This is memory, the second of the three parts the post adds around the model.',
  [LINES.reflexion]: 'Reflexion has the agent review its past attempts and keep notes that steer the next try.',
  [LINES.short]: 'Short-term memory is whatever sits in the model’s prompt right now.',
  [LINES.hugging]: 'HuggingGPT uses ChatGPT to pick and run specialist models from the Hugging Face catalogue.',
  [LINES.replan]: 'The second challenge: when a step fails, agents rarely change their plan the way people would.',
}

const FLOW = [
  { from: 'The model is the brain', to: 'Think step by step', label: 'plans by' },
  { from: 'Think step by step', to: 'Tree of Thoughts branches', label: 'generalized by' },
  { from: 'Think step by step', to: 'ReAct reasons and acts', label: 'extended by' },
  { from: 'The model is the brain', to: 'Long-term memory is a store', label: 'remembers with' },
  { from: 'Long-term memory is a store', to: 'The context window limits', label: 'works around' },
]

export const FEATURED_READING = {
  title: 'LLM-powered autonomous agents',
  url: BLOG,
  text: TEXT,
  ideas: IDEAS,
  flow: FLOW,
  highlights: HIGHLIGHTS,
  glosses: GLOSSES,
}

export const FEATURED = { [BLOG]: FEATURED_READING }
