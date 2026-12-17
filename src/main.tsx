import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { redo, redoDepth, undo, undoDepth } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import {
  CloudCheck,
  CloudUpload,
  CloudOff,
  Equal,
  Image,
  ImageOff,
  Undo2,
  Redo2,
  Keyboard,
  Heading,
  AlignLeft,
  SquareCheck,
  Download,
  X,
  Plus,
  ChevronsDownUp,
  ChevronsUpDown,
  type LucideIcon,
} from 'lucide-react'
import { attributes, outline, parse, serialize, type Kind } from './document'
import { choices, convert, dismiss, extensions, filtered, mac, slash } from './editor'
import { commit, folds } from './move'
import { Notebook } from './storage'
import { Clock, Cover, Wordmark } from './Masthead'
import './style.css'

const glyph: Record<Kind, LucideIcon> = { header: Heading, plain: AlignLeft, task: SquareCheck }
function SlashMenu({ editor }: { editor: Editor }) {
  const { view } = editor
  const menu = slash.getState(editor.state)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !menu) return
    const position = () => {
      const rect = view.coordsAtPos(view.state.selection.from)
      const below = rect.bottom + 8
      const height = window.visualViewport?.height ?? innerHeight
      const y = below + el.offsetHeight < height ? below : rect.top - 8 - el.offsetHeight
      el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, rect.left)) + 'px'
      el.style.top = Math.max(8, y) + 'px'
    }
    const away = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) dismiss(view)
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position)
    window.addEventListener('pointerdown', away, true)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position)
      window.removeEventListener('pointerdown', away, true)
    }
  }, [menu, view])
  if (!menu) return null
  return (
    <div role="listbox" aria-label="Block type" ref={ref} className="popover slash">
      {filtered(menu.query).map(({ kind, keys, label }, i) => {
        const Icon = glyph[kind]
        return (
          <button
            key={kind}
            role="option"
            aria-selected={menu.index === i}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => convert(view, kind)}
          >
            <Icon size={18} />
            {label}
            <kbd>{keys}</kbd>
          </button>
        )
      })}
    </div>
  )
}

function Shortcuts({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      aria-label="Keyboard shortcuts"
      ref={dialog}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close()
      }}
    >
      <div className="guide">
        <div className="between">
          <h2>Keyboard shortcuts</h2>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        {[
          ['Choose a block', '/'],
          ...choices.map((c) => [c.label, c.keys]),
          ['New header', '# Space'],
          ['New checkbox', '[] Space'],
          ['Check or uncheck', mac ? '⌘ Return' : 'Ctrl+Enter'],
          ['Move line or section', mac ? '⌥ ↑ ↓' : 'Alt+↑ ↓'],
          ['Undo', mac ? '⌘ Z' : 'Ctrl+Z'],
          ['Redo', mac ? '⌘ ⇧ Z' : 'Ctrl+Shift+Z'],
        ].map(([name, keys]) => (
          <div key={name} className="between shortcut">
            {name}
            <kbd>{keys}</kbd>
          </div>
        ))}
        <p>
          Type / on an empty line to choose a block. Drag a header’s handle to move the whole
          section, even when folded.
        </p>
      </div>
    </dialog>
  )
}

function App({ book }: { book: Notebook }) {
  const [, refresh] = useReducer((n) => n + 1, 0)
  const [art, setArt] = useState(() => {
    try {
      return localStorage.getItem('foldlist:art') !== 'off'
    } catch {
      return true
    }
  })
  const [more, setMore] = useState(false)
  const [help, setHelp] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  const editor = useEditor({
    extensions,
    content: parse(book.markdown),
    autofocus: 'start',
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        'aria-label': 'Checklist',
        role: 'textbox',
        'aria-multiline': 'true',
        spellcheck: 'true',
      },
    },
    onUpdate: ({ editor }) => book.edit(serialize(editor.state.doc)),
  })
  useEffect(() => {
    book.onStatus = refresh
    const away = (e: PointerEvent) => {
      if (!actions.current?.contains(e.target as Node)) setMore(false)
    }
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMore(false)
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault()
        setHelp((v) => !v)
      }
    }
    const flush = () => {
      if (document.hidden && book.status === 'Saving') void book.save()
    }
    const resume = () => {
      if (book.status === 'Offline') void book.save()
    }
    const unload = (e: BeforeUnloadEvent) => {
      if (book.status !== 'Saved' && !book.reloadSafe) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', unload)
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', keys)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', flush)
    return () => {
      window.removeEventListener('beforeunload', unload)
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', keys)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', flush)
    }
  }, [book])
  if (!editor) return null
  const { state, view } = editor
  const { total, done, sections } = outline(state.doc)
  const collapsed = folds.getState(state)!
  const allFolded = sections.every((s) => collapsed.has(s.id))
  const empty = state.doc.childCount === 1 && !state.doc.firstChild?.textContent
  const warning =
    book.status === 'Conflict' || book.status === 'Offline' || book.status === 'Too large'
  const StatusIcon = warning ? CloudOff : book.status === 'Saved' ? CloudCheck : CloudUpload
  const addTask = () => {
    const last = sections.at(-1)
    const end = state.doc.content.size
    const tr = state.tr.insert(end, state.schema.node('line', attributes('task')))
    if (last) {
      const open = new Set(collapsed)
      open.delete(last.id)
      tr.setMeta(folds, open)
    }
    tr.setSelection(TextSelection.create(tr.doc, end + 1))
    commit(view, tr.scrollIntoView())
    view.focus()
  }
  return (
    <>
      <header className="bar between">
        <Wordmark />
        <div className="controls">
          <Clock />
          <button
            disabled={!undoDepth(state)}
            title="Undo"
            aria-label="Undo"
            onClick={() => {
              undo(state, view.dispatch)
              view.focus()
            }}
          >
            <Undo2 />
          </button>
          <button
            disabled={!redoDepth(state)}
            title="Redo"
            aria-label="Redo"
            onClick={() => {
              redo(state, view.dispatch)
              view.focus()
            }}
          >
            <Redo2 />
          </button>
          <div ref={actions}>
            <button
              className="menu-button"
              title="More options"
              aria-label="More options"
              aria-expanded={more}
              onClick={() => setMore(!more)}
            >
              <Equal strokeWidth={3} />
            </button>
            {more && (
              <div className="popover more" onClick={() => setMore(false)}>
                {sections.length > 0 && (
                  <button
                    onClick={() => {
                      const tr = state.tr.setMeta(
                        folds,
                        new Set(allFolded ? [] : sections.map((s) => s.id)),
                      )
                      if (!allFolded) tr.setSelection(TextSelection.atStart(state.doc))
                      view.dispatch(tr)
                    }}
                  >
                    {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
                    {allFolded ? 'Expand sections' : 'Fold sections'}
                  </button>
                )}
                <button
                  onClick={() => {
                    setArt(!art)
                    try {
                      localStorage.setItem('foldlist:art', art ? 'off' : 'on')
                    } catch {
                      /* Use in-memory preference */
                    }
                  }}
                >
                  {art ? <ImageOff /> : <Image />}
                  {art ? 'Hide artwork' : 'Show artwork'}
                </button>
                <button onClick={() => book.download()}>
                  <Download />
                  Download Markdown
                </button>
                <button onClick={() => setHelp(true)}>
                  <Keyboard />
                  Keyboard shortcuts
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <main>
        {art && (
          <Cover badge={empty && done === 0 ? 'NEW' : total > 0 && done === total ? 'DONE' : ''} />
        )}
        <div className="title between">
          <h1>todo.md</h1>
          <span
            aria-label={done + ' of ' + total + ' complete'}
            title={done + ' of ' + total + ' complete'}
          >
            [{done}/{total}]
          </span>
        </div>
        {warning && (
          <aside role="alert">
            <strong>
              {book.status === 'Conflict'
                ? 'A newer version was saved elsewhere.'
                : book.status === 'Too large'
                  ? 'This file is over 1 MB.'
                  : 'Unable to save.'}
            </strong>
            <div>
              {book.reloadSafe
                ? 'Your draft is saved in this tab.'
                : 'Keep this tab open to protect your changes.'}
            </div>
            {book.status === 'Conflict' ? (
              <button onClick={() => book.loadLatest()}>Download draft and load latest</button>
            ) : (
              <>
                <button onClick={() => book.save()}>Try again</button>
                <button
                  onClick={() => {
                    setArt(!art)
                    try {
                      localStorage.setItem('foldlist:art', art ? 'off' : 'on')
                    } catch {
                      /* Use in-memory preference */
                    }
                  }}
                >
                  {art ? <ImageOff /> : <Image />}
                  {art ? 'Hide artwork' : 'Show artwork'}
                </button>
                <button onClick={() => book.download()}>Download draft</button>
              </>
            )}
          </aside>
        )}
        <EditorContent editor={editor} />
        <footer>
          <div className="between notes">
            <span>
              Type <kbd>/</kbd> for blocks
            </span>
            <span className="status" role="status">
              <StatusIcon size={16} />
              {book.status}
            </span>
          </div>
          <div className="actions">
            <button onClick={addTask}>
              <Plus />
              Add task
            </button>
            <button onClick={() => setHelp(true)}>
              <Keyboard />
              Shortcuts
            </button>
            <button onClick={() => book.download()}>
              <Download />
              Export <span>.md</span>
            </button>
          </div>
        </footer>
      </main>
      <SlashMenu editor={editor} />
      {help && <Shortcuts onClose={() => setHelp(false)} />}
      <div id="announce" role="status" className="visually-hidden" />
    </>
  )
}

const root = createRoot(document.getElementById('root')!)
root.render(<main className="message">Opening your checklist…</main>)
Notebook.open()
  .then((book) => root.render(<App book={book} />))
  .catch(() => {
    root.render(
      <main className="message">
        <h2>Couldn’t open your checklist</h2>
        <p>Check your connection or sign in again.</p>
        <button onClick={() => location.reload()}>Try again</button>
      </main>,
    )
  })
