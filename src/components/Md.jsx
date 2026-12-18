import { useEffect, useState } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'

let math = null

export default function Md({ children }) {
  const [plugins, setPlugins] = useState(null)
  const needs = typeof children === 'string' && /\$[^$\n]+\$|\$\$|\\\(|\\\[/.test(children)
  useEffect(() => { if (needs && !plugins) (math ??= Promise.all([import('remark-math'), import('rehype-katex'), import('katex/dist/katex.min.css')]).then(([r, k]) => ({ remark: [r.default], rehype: [k.default] }))).then(setPlugins) }, [needs, plugins])
  return <Markdown remarkPlugins={[gfm, ...(plugins?.remark ?? [])]} rehypePlugins={plugins?.rehype}>{children}</Markdown>
}
