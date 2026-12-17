import type { JSONContent } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'

export type Kind = 'header' | 'plain' | 'task'

export function attributes(kind: Kind, checked = false) {
  return { kind, checked, id: kind === 'header' ? crypto.randomUUID() : null }
}

const task = /^- \[([ xX])\](?: |$)/
const reserved = /^(?:\\|# |- \[[ xX]\](?: |$))/

export function parseLine(line: string): JSONContent {
  const match = line.match(task)
  const kind = match ? 'task' : line.startsWith('# ') ? 'header' : 'plain'
  let text = line
  if (match) text = line.slice(match[0].length)
  else if (kind === 'header') text = line.slice(2)
  else if (line.startsWith('\\') && reserved.test(line.slice(1))) text = line.slice(1)
  return {
    type: 'line',
    attrs: attributes(kind, !!match && match[1] !== ' '),
    content: text ? [{ type: 'text', text }] : [],
  }
}

export const initial = '- [ ] '

export function parse(markdown: string) {
  return { type: 'doc', content: markdown.replace(/\r\n?/g, '\n').split('\n').map(parseLine) }
}

export function serialize(doc: Node, commandAt?: number) {
  const lines: string[] = []
  doc.forEach((node, pos) => {
    const text = pos === commandAt ? '' : node.textContent
    const { kind, checked } = node.attrs
    if (kind === 'header') lines.push('# ' + text)
    else if (kind === 'task') lines.push((checked ? '- [x] ' : '- [ ] ') + text)
    else lines.push((reserved.test(text) ? '\\' : '') + text)
  })
  return lines.join('\n')
}

// The file is flat. These ranges are the single source of truth for both folding and moves.
export function outline(doc: Node) {
  const rows: { node: Node; from: number; to: number; owner: string | null }[] = []
  const sections: { id: string; from: number; to: number; count: number; done: number }[] = []
  let section: (typeof sections)[number] | undefined
  let total = 0,
    done = 0
  doc.forEach((node, from) => {
    const to = from + node.nodeSize
    if (node.attrs.kind === 'header') {
      section = { id: node.attrs.id, from, to, count: 0, done: 0 }
      sections.push(section)
    }
    if (section) section.to = to
    if (node.attrs.kind === 'task') {
      total++
      if (section) section.count++
      if (node.attrs.checked) {
        done++
        if (section) section.done++
      }
    }
    rows.push({ node, from, to, owner: section?.id ?? null })
  })
  return { rows, sections, total, done }
}
