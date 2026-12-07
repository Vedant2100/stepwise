import { useEffect, useState } from 'react'
import Markdown from 'react-markdown'

let math = null
const loadMath = () => (math ??= Promise.all([import('remark-math'), import('rehype-katex'), import('katex/dist/katex.min.css')]).then(([r, k]) => ({ remark: [r.default], rehype: [k.default] })))

export default function Md({ children }) {
  const [plugins, setPlugins] = useState(null)
  const needs = typeof children === 'string' && /\$[^$\n]+\$|\$\$|\\\(|\\\[/.test(children)
  useEffect(() => { if (needs && !plugins) loadMath().then(setPlugins) }, [needs, plugins])
  return <Markdown remarkPlugins={plugins?.remark} rehypePlugins={plugins?.rehype}>{children}</Markdown>
}
