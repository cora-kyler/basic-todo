import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type EditorState, type Transaction, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { outline } from './document'

export const folds = new PluginKey<Set<string>>('folded')

export function commit(view: EditorView, tr: Transaction) {
  view.dispatch(closeHistory(tr))
  view.dispatch(closeHistory(view.state.tr))
}

export function toggleFold(view: EditorView, pos: number) {
  const { state } = view
  const section = outline(state.doc).sections.find((s) => s.from === pos)
  if (!section) return
  const folded = new Set(folds.getState(state))
  if (folded.has(section.id)) folded.delete(section.id)
  else folded.add(section.id)
  const tr = state.tr.setMeta(folds, folded)
  if (state.selection.from > pos && state.selection.from < section.to)
    tr.setSelection(TextSelection.create(state.doc, pos + 1))
  view.dispatch(tr)
}

function targets(state: EditorState, from: number) {
  const { sections, rows } = outline(state.doc)
  const section = sections.find((s) => s.from === from)
  const folded = folds.getState(state)!
  return section
    ? sections
    : rows.filter((r) => r.node.attrs.kind === 'header' || !r.owner || !folded.has(r.owner))
}

function move(view: EditorView, from: number, at: number, focusHandle = false) {
  const { state } = view
  const { rows, sections } = outline(state.doc)
  const section = sections.find((s) => s.from === from)
  const to = section?.to ?? rows.find((r) => r.from === from)!.to
  if (at >= from && at <= to) return
  const destination = at > to ? at - (to - from) : at
  const tr = state.tr.delete(from, to).insert(destination, state.doc.slice(from, to).content)
  const offset = state.selection.$from.before(1) === from ? state.selection.$from.parentOffset : 0
  tr.setSelection(TextSelection.create(tr.doc, destination + 1 + offset))
  if (!section) {
    const owner = outline(tr.doc).rows.find((r) => r.from === destination)?.owner
    const expanded = new Set(folds.getState(state))
    if (owner && expanded.delete(owner)) tr.setMeta(folds, expanded)
  }
  commit(view, tr.scrollIntoView())
  if (focusHandle)
    (view.nodeDOM(destination) as HTMLElement)?.querySelector<HTMLButtonElement>('.grip')?.focus()
  else view.focus()
  const region = document.getElementById('announce')
  if (region)
    region.textContent =
      (section ? 'Section' : 'Line') +
      ' moved to position ' +
      (targets(view.state, destination).findIndex((r) => r.from === destination) + 1)
}

export function moveByKey(view: EditorView, pos: number, direction: number, handle = false) {
  const all = targets(view.state, pos)
  const neighbor = all[all.findIndex((s) => s.from === pos) + direction]
  if (!neighbor) return
  const at = direction < 0 ? neighbor.from : neighbor.to
  move(view, pos, at, handle)
}

// Only a handle owns a pointer gesture. Text continues to use native selection.
export function startDrag(view: EditorView, from: number, e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary) return
  e.preventDefault()
  const handle = e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  const original = view.state.doc
  const all = targets(view.state, from)
  const selected = all.find((r) => r.from === from)!
  const marker = document.createElement('div')
  marker.className = 'drop-line'
  const ghost = document.createElement('div')
  ghost.className = 'moving'
  const node = original.nodeAt(from)!
  ghost.textContent =
    node.textContent || (node.attrs.kind === 'header' ? 'Untitled section' : 'Empty line')
  const elements = outline(original)
    .rows.filter((r) => r.from >= from && r.from < selected.to)
    .map((r) => view.nodeDOM(r.from) as HTMLElement)
  let at = from,
    y = e.clientY,
    x = e.clientX,
    frame = 0
  const controller = new AbortController()
  const options = { signal: controller.signal }

  function draw() {
    const rect = view.dom.getBoundingClientRect()
    const next = all.find((s) => {
      const bounds = (view.nodeDOM(s.from) as HTMLElement).getBoundingClientRect()
      return y < bounds.top + bounds.height / 2
    })
    at = next?.from ?? original.content.size
    const edge = next ? (view.nodeDOM(at) as HTMLElement).getBoundingClientRect().top : rect.bottom
    Object.assign(marker.style, {
      left: rect.left + 'px',
      top: edge + 'px',
      width: rect.width + 'px',
    })
    Object.assign(ghost.style, {
      left: Math.max(8, Math.min(x + 12, window.innerWidth - ghost.offsetWidth - 8)) + 'px',
      top: y + 10 + 'px',
    })
  }

  function tick() {
    if (view.isDestroyed || view.state.doc !== original) return cleanup()
    const delta = y < 64 ? y - 64 : Math.max(0, y - window.innerHeight + 64)
    if (delta) window.scrollBy(0, delta / 5)
    draw()
    frame = requestAnimationFrame(tick)
  }
  function cleanup() {
    controller.abort()
    cancelAnimationFrame(frame)
    marker.remove()
    ghost.remove()
    elements.forEach((el) => el.classList.remove('dragging'))
    if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId)
  }
  handle.addEventListener(
    'pointermove',
    (ev) => {
      if (ev.pointerId !== e.pointerId) return
      x = ev.clientX
      y = ev.clientY
      if (!frame && Math.hypot(x - e.clientX, y - e.clientY) > 4) {
        document.body.append(marker, ghost)
        elements.forEach((el) => el.classList.add('dragging'))
        tick()
      }
    },
    options,
  )
  handle.addEventListener(
    'pointerup',
    (ev) => {
      if (ev.pointerId !== e.pointerId) return
      const drop = frame && view.state.doc === original
      if (drop) {
        y = ev.clientY
        draw()
      }
      cleanup()
      if (drop) move(view, from, at)
      else handle.focus()
    },
    options,
  )
  handle.addEventListener('lostpointercapture', cleanup, options)
  window.addEventListener('blur', cleanup, options)
  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key === 'Escape') cleanup()
    },
    options,
  )
}
