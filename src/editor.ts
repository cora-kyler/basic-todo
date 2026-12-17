import { Extension, Node } from '@tiptap/core'
import Text from '@tiptap/extension-text'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { history, undo, redo } from '@tiptap/pm/history'
import { Fragment, Slice } from '@tiptap/pm/model'
import { attributes, outline, parse, type Kind } from './document'
import { commit, folds, moveByKey, startDrag, toggleFold } from './move'

export const mac = /Mac|iPhone|iPad/.test(navigator.platform)
export const choices = [
  { label: 'Header', kind: 'header', keys: mac ? '⌘⌥1' : 'Ctrl+Alt+1' },
  { label: 'Plain text', kind: 'plain', keys: mac ? '⌘⌥0' : 'Ctrl+Alt+0' },
  { label: 'Checkbox', kind: 'task', keys: mac ? '⌘⇧9' : 'Ctrl+Shift+9' },
] as const

type Menu = { query: string; index: number }
export const slash = new PluginKey<Menu | null>('slash')
export const filtered = (query: string) =>
  choices.filter((c) => c.label.toLowerCase().startsWith(query.slice(1).toLowerCase()))

export function convert(view: EditorView, kind: Kind, clear = false) {
  const { state } = view
  const { $from } = state.selection
  const pos = $from.before()
  const tr = state.tr.setMeta(slash, null)
  if (clear) tr.delete($from.start(), $from.end())
  if ($from.parent.attrs.kind !== kind || clear) tr.setNodeMarkup(pos, undefined, attributes(kind))
  commit(view, tr.scrollIntoView())
  view.focus()
}

function check(view: EditorView, pos: number) {
  const attrs = view.state.doc.nodeAt(pos)!.attrs
  commit(view, view.state.tr.setNodeMarkup(pos, undefined, { ...attrs, checked: !attrs.checked }))
}

function enter(view: EditorView) {
  const tr = view.state.tr.deleteSelection()
  const { $from } = tr.selection
  const { kind, id } = $from.parent.attrs
  if (kind === 'task' && !$from.parent.content.size) {
    tr.setNodeMarkup($from.before(), undefined, attributes('plain'))
  } else {
    tr.split($from.pos, 1, [
      { type: $from.parent.type, attrs: attributes(kind === 'plain' ? 'plain' : 'task') },
    ])
    tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2))
    if (id) {
      const next = new Set(folds.getState(view.state))
      next.delete(id)
      tr.setMeta(folds, next)
    }
  }
  commit(view, tr.scrollIntoView())
  return true
}

function button(name: string, title: string) {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = name
  el.title = title
  el.setAttribute('aria-label', title)
  el.contentEditable = 'false'
  el.addEventListener('mousedown', (e) => e.preventDefault())
  return el
}

const Line = Node.create({
  name: 'line',
  group: 'block',
  content: 'text*',
  marks: '',
  selectable: false,
  addAttributes() {
    return {
      kind: { default: 'task' },
      checked: { default: false },
      id: { default: null, rendered: false },
    }
  },
  parseHTML() {
    return [{ tag: 'p' }]
  },
  renderHTML({ node }) {
    return [node.attrs.kind === 'header' ? 'h2' : 'p', 0]
  },
  addNodeView() {
    return ({ node, view, getPos, decorations }) => {
      const dom = document.createElement('div')
      dom.className = 'line'
      const grip = button('grip', 'Move line')
      grip.onpointerdown = (e) => startDrag(view, getPos()!, e)
      grip.onkeydown = (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          moveByKey(view, getPos()!, e.key === 'ArrowUp' ? -1 : 1, true)
        }
      }
      const toggle = button('toggle', 'Check task')
      const contentDOM = document.createElement('div')
      contentDOM.className = 'words'
      const count = document.createElement('span')
      count.className = 'count'
      count.contentEditable = 'false'
      dom.append(grip, toggle, contentDOM, count)
      function paint(n: typeof node, decos: typeof decorations) {
        const { kind, checked } = n.attrs
        const header = kind === 'header'
        const section = decos.find((d) => d.spec.section)?.spec
        const label = n.textContent || (header ? 'Untitled section' : 'Empty line')
        if (header) {
          contentDOM.setAttribute('role', 'heading')
          contentDOM.setAttribute('aria-level', '2')
        } else {
          contentDOM.removeAttribute('role')
          contentDOM.removeAttribute('aria-level')
        }
        dom.dataset.kind = kind
        dom.dataset.checked = String(checked)
        contentDOM.dataset.placeholder = header
          ? 'Section title'
          : kind === 'task'
            ? 'Type a task…'
            : 'Type something…'
        contentDOM.classList.toggle('empty', !n.content.size)
        grip.title = 'Drag to move ' + (header ? 'section' : 'line') + ' or use ↑ ↓'
        grip.setAttribute('aria-label', 'Move ' + (header ? 'section ' : 'line ') + label)
        count.textContent = section?.count ? '[' + section.done + '/' + section.count + ']' : ''
        toggle.hidden = kind === 'plain'
        toggle.removeAttribute('aria-expanded')
        toggle.removeAttribute('aria-checked')
        toggle.removeAttribute('role')
        if (header) {
          const collapsed = !!section?.folded
          toggle.title = (collapsed ? 'Expand ' : 'Collapse ') + label
          toggle.setAttribute('aria-expanded', String(!collapsed))
          toggle.onclick = () => toggleFold(view, getPos()!)
        } else if (kind === 'task') {
          toggle.title = (checked ? 'Uncheck ' : 'Check ') + label
          toggle.setAttribute('role', 'checkbox')
          toggle.setAttribute('aria-checked', String(checked))
          toggle.onclick = () => check(view, getPos()!)
        }
        toggle.setAttribute('aria-label', toggle.title)
      }
      paint(node, decorations)
      return {
        dom,
        contentDOM,
        update(n, decos) {
          if (n.type !== node.type) return false
          paint(n, decos)
          return true
        },
        stopEvent: (e) => e.target instanceof HTMLElement && !!e.target.closest('button'),
        ignoreMutation: (m) =>
          m.type !== 'selection' && (m.type === 'attributes' || !contentDOM.contains(m.target)),
      }
    }
  },
})

function foldPlugin() {
  return new Plugin<Set<string>>({
    key: folds,
    state: { init: () => new Set<string>(), apply: (tr, old) => tr.getMeta(folds) ?? old },
    props: {
      decorations(state) {
        const hidden = folds.getState(state)!
        const { sections, rows } = outline(state.doc)
        const decos: Decoration[] = []
        for (const s of sections) {
          const folded = hidden.has(s.id)
          decos.push(
            Decoration.node(
              s.from,
              s.from + state.doc.nodeAt(s.from)!.nodeSize,
              { 'data-folded': String(folded), 'data-progress': s.done + '/' + s.count },
              { section: true, folded, count: s.count, done: s.done },
            ),
          )
        }
        for (const r of rows) {
          if (r.owner && hidden.has(r.owner) && r.node.attrs.kind !== 'header')
            decos.push(Decoration.node(r.from, r.to, { class: 'folded-row' }))
        }
        return DecorationSet.create(state.doc, decos)
      },
    },
  })
}

// A slash query lives in a decoration. It never enters history or an autosave
// unless the user dismisses it, in which case the exact characters become text.
export function dismiss(view: EditorView) {
  const menu = slash.getState(view.state)
  if (menu) view.dispatch(view.state.tr.insertText(menu.query).setMeta(slash, null))
}

function input(view: EditorView, from: number, to: number, text: string) {
  const { state } = view
  const { $from } = state.selection
  const menu = slash.getState(state)
  if (menu || (text.startsWith('/') && !$from.parent.content.size && from === to)) {
    const query = (menu?.query ?? '') + text
    if (filtered(query).length) view.dispatch(state.tr.setMeta(slash, { query, index: 0 }))
    else view.dispatch(state.tr.insertText(query, from, to).setMeta(slash, null))
    return true
  }
  const prefix = $from.parent.textContent + text
  if (from === to && from === $from.end() && (prefix === '# ' || prefix === '[] ')) {
    convert(view, prefix === '# ' ? 'header' : 'task', true)
    return true
  }
  return false
}

function keys(view: EditorView, e: KeyboardEvent) {
  if (e.isComposing) return false
  const { state } = view
  const { key, code, shiftKey, altKey } = e
  const mod = e.metaKey || e.ctrlKey
  const menu = slash.getState(state)
  const { $from } = state.selection
  if (mod && altKey && (code === 'Digit1' || code === 'Digit0')) {
    convert(view, code === 'Digit1' ? 'header' : 'plain')
    return true
  }
  if (mod && shiftKey && code === 'Digit9') {
    convert(view, 'task')
    return true
  }
  if (menu) {
    const items = filtered(menu.query)
    if (key === 'Escape') {
      dismiss(view)
      return true
    }
    if (key === 'Enter') {
      convert(view, items[menu.index].kind)
      return true
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const index = (menu.index + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      view.dispatch(state.tr.setMeta(slash, { ...menu, index }))
      return true
    }
    if (key === 'Backspace') {
      const query = menu.query.slice(0, -1)
      view.dispatch(state.tr.setMeta(slash, query ? { query, index: 0 } : null))
      return true
    }
    if (key.startsWith('Arrow') || key === 'Tab' || mod) dismiss(view)
  }
  if (mod && (['KeyB', 'KeyI', 'KeyU'].includes(code) || (shiftKey && code === 'KeyX'))) return true
  if (mod && (code === 'KeyZ' || code === 'KeyY')) {
    const action = shiftKey || code === 'KeyY' ? redo : undo
    action(view.state, view.dispatch)
    return true
  }
  if (altKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
    moveByKey(view, $from.before(), key === 'ArrowUp' ? -1 : 1)
    return true
  }
  if (key === 'Enter') {
    if (mod && $from.parent.attrs.kind === 'task') {
      check(view, $from.before())
      return true
    }
    return enter(view)
  }
  if ((key === 'Backspace' || key === 'Delete') && state.selection.empty) {
    const backwards = key === 'Backspace'
    if (backwards ? !$from.parentOffset : $from.pos === $from.end()) {
      const { rows } = outline(state.doc)
      const neighbor = rows[$from.index(0) + (backwards ? -1 : 1)]
      if (
        neighbor?.owner &&
        neighbor.node.attrs.kind !== 'header' &&
        folds.getState(state)!.has(neighbor.owner)
      ) {
        const next = new Set(folds.getState(state))
        next.delete(neighbor.owner)
        view.dispatch(state.tr.setMeta(folds, next))
        return true
      }
      if (backwards && $from.parent.attrs.kind !== 'plain') {
        convert(view, 'plain')
        return true
      }
    }
  }
  return false
}

function paste(view: EditorView, event: ClipboardEvent) {
  const value = event.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n')
  if (!value) return true
  dismiss(view)
  const { state } = view
  const { $from, $to } = state.selection
  const tr = state.tr
  const empty = !$from.parent.content.size && state.selection.empty
  if (empty && (value.includes('\n') || /^(# |- \[[ xX]\] )/.test(value))) {
    const doc = state.schema.nodeFromJSON(parse(value))
    tr.replaceWith($from.before(), $to.after(), doc.content)
    tr.setSelection(TextSelection.create(tr.doc, $from.before() + doc.content.size - 1))
  } else if (value.includes('\n')) {
    const nodes = value
      .split('\n')
      .map((line) =>
        state.schema.node(
          'line',
          attributes($from.parent.attrs.kind === 'task' ? 'task' : 'plain'),
          line ? state.schema.text(line) : undefined,
        ),
      )
    tr.replaceSelection(new Slice(Fragment.from(nodes), 1, 1))
  } else tr.insertText(value)
  commit(view, tr.scrollIntoView())
  return true
}

const Editing = Extension.create({
  name: 'editing',
  priority: 1000,
  addProseMirrorPlugins() {
    return [
      history(),
      foldPlugin(),
      new Plugin<Menu | null>({
        key: slash,
        state: {
          init: () => null,
          apply(tr, prev) {
            const next = tr.getMeta(slash)
            if (next !== undefined) return next
            return tr.docChanged || tr.selectionSet ? null : prev
          },
        },
        props: {
          handleTextInput: input,
          handleKeyDown: keys,
          handlePaste: paste,
          handleDrop: () => true,
          handleDOMEvents: {
            beforeinput(view, e) {
              if (
                e.inputType === 'formatBold' ||
                e.inputType === 'formatItalic' ||
                e.inputType === 'formatStrikeThrough'
              ) {
                e.preventDefault()
                return true
              }
              if (!e.isComposing && e.inputType === 'insertParagraph') {
                e.preventDefault()
                const menu = slash.getState(view.state)
                if (menu) convert(view, filtered(menu.query)[menu.index].kind)
                else enter(view)
                return true
              }
              return false
            },
          },
          decorations(state) {
            const menu = slash.getState(state)
            if (!menu) return DecorationSet.empty
            return DecorationSet.create(state.doc, [
              Decoration.widget(
                state.selection.from,
                () => {
                  const span = document.createElement('span')
                  span.className = 'query'
                  span.textContent = menu.query
                  return span
                },
                { side: -1, key: menu.query },
              ),
            ])
          },
        },
      }),
    ]
  },
})

export const extensions = [
  Node.create({ name: 'doc', topNode: true, content: 'line+' }),
  Line,
  Text,
  Editing,
]
