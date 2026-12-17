import { initial } from './document'

const endpoint = '/api/document'
const key = 'basic-todo:draft'
export type Status = 'Saved' | 'Saving' | 'Conflict' | 'Offline' | 'Too large'
type Copy = { markdown: string; etag: string | null }

// Keep each tab's pending text with the version it came from, including on reload.
function readDraft(): Copy | undefined {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (
      typeof draft?.markdown === 'string' &&
      (typeof draft.etag === 'string' || draft.etag === null)
    )
      return draft
  } catch {
    /* Storage may be disabled in private browsing. */
  }
}

async function fetchCopy(): Promise<Copy> {
  const response = await fetch(endpoint, { cache: 'no-store', redirect: 'error' })
  if (response.status === 204) return { etag: null, markdown: initial }
  const etag = response.headers.get('ETag')
  if (!response.ok || !etag || !response.headers.get('Content-Type')?.startsWith('text/markdown'))
    throw new Error('Could not open the checklist.')
  return { etag, markdown: await response.text() }
}

export class Notebook {
  markdown: string
  base: Copy
  confirmed = true
  status: Status = 'Saved'
  onStatus = () => {}
  pending = false
  timer?: number
  reloadSafe = true

  constructor(copy: Copy) {
    this.base = copy
    this.markdown = copy.markdown
  }

  static async open() {
    const draft = readDraft()
    let remote: Copy
    try {
      remote = await fetchCopy()
    } catch (error) {
      if (!draft) throw error
      const notebook = new Notebook(draft)
      notebook.confirmed = false
      notebook.status = 'Offline'
      return notebook
    }
    const notebook = new Notebook(remote)
    if (draft && draft.markdown !== remote.markdown) {
      notebook.markdown = draft.markdown
      notebook.status = draft.etag === remote.etag ? 'Offline' : 'Conflict'
    } else if (remote.etag === null) {
      // Create the first empty todo.md through the same conditional endpoint as edits.
      notebook.confirmed = false
      notebook.status = 'Saving'
      void notebook.save()
    } else notebook.cache()
    return notebook
  }

  private cache() {
    try {
      if (!this.pending && this.markdown === this.base.markdown && this.status === 'Saved')
        sessionStorage.removeItem(key)
      else
        sessionStorage.setItem(
          key,
          JSON.stringify({ markdown: this.markdown, etag: this.base.etag }),
        )
      this.reloadSafe = true
    } catch {
      this.reloadSafe = false
    }
    this.onStatus()
  }

  edit(markdown: string) {
    if (this.markdown === markdown) return
    this.markdown = markdown
    clearTimeout(this.timer)
    if (this.status !== 'Conflict') {
      this.status =
        !this.pending && this.confirmed && markdown === this.base.markdown ? 'Saved' : 'Saving'
      if (this.status === 'Saving') this.timer = window.setTimeout(() => this.save(), 420)
    }
    this.cache()
  }

  async save() {
    if (this.pending || this.status === 'Conflict' || this.status === 'Saved') return
    clearTimeout(this.timer)
    this.pending = true
    const { markdown, base } = this
    this.status = 'Saving'
    this.cache()
    try {
      const response = await fetch(endpoint, {
        method: 'PUT',
        redirect: 'error',
        body: markdown,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          ...(base.etag ? { 'If-Match': base.etag } : { 'If-None-Match': '*' }),
        },
        signal: AbortSignal.timeout(15000),
        keepalive: new Blob([markdown]).size < 60000,
      })
      const etag = response.headers.get('ETag')
      if (response.status === 412) {
        // An earlier response may have been lost even though the write succeeded.
        const latest = await fetchCopy()
        if (latest.markdown === markdown || latest.markdown === this.markdown) this.base = latest
        else this.status = 'Conflict'
      } else if (response.status === 413) this.status = 'Too large'
      else if (!response.ok || !etag) throw new Error('Save failed')
      else this.base = { etag, markdown }
      if (this.status === 'Saving') {
        this.confirmed = true
        if (this.markdown === this.base.markdown) this.status = 'Saved'
      }
    } catch {
      this.status = 'Offline'
    } finally {
      this.pending = false
      this.cache()
      if (this.status === 'Saving') void this.save()
    }
  }

  download() {
    const url = URL.createObjectURL(new Blob([this.markdown], { type: 'text/markdown' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'todo.md'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  loadLatest() {
    if (!confirm('Download this draft and open the latest saved checklist?')) return
    this.download()
    try {
      sessionStorage.removeItem(key)
    } catch {
      /* No cached draft. */
    }
    location.reload()
  }
}
