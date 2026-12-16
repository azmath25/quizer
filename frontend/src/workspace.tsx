import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { ReactNode } from 'react'
import { onLeave } from '@app/core/router.js'
import { latexHTML } from '@app/components/math-content.js'

// MathJax, ink and the keyboard controller bind to committed elements.
// Child roots are released before their parent, including paged previews.
export function workspace() {
  const roots = new Map<Element, Root>()
  let closed = false
  function release(container: Element) {
    for (const [target, root] of [...roots].reverse())
      if (target === container || container.contains(target)) {
        roots.delete(target)
        root.unmount()
      }
  }
  onLeave(() => {
    closed = true
    for (const root of [...roots.values()].reverse()) root.unmount()
    roots.clear()
  })
  function paint(element: Element, node: ReactNode) {
    if (closed) return
    let root = roots.get(element)
    if (!root) {
      root = createRoot(element)
      roots.set(element, root)
    }
    flushSync(() => root.render(node))
  }
  return { paint, release }
}
export type Problem = {
  type: string
  answerMode?: string
  statementLatex: string
  points?: number
  defaultPoints?: number
  options?: { id: string; textLatex: string }[]
}
export type Images = Record<string, string>
export function Formula({ text, images }: { text: string; images: Images }) {
  // The existing renderer escapes source and restricts image bindings.
  return <div className="math-content" dangerouslySetInnerHTML={{ __html: latexHTML(text, images) }} />
}
