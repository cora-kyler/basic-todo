import { test, expect, type Page, type APIRequestContext, type Locator } from '@playwright/test'

const example =
  '# Today\n- [ ] Review the draft\n- [x] Book the room\n\n# Later\n- [ ] Print the reading list'
const api = '/api/document'
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const line = (p: Page) => p.locator('.words')
const read = async (r: APIRequestContext) => (await r.get(api)).text()
async function seed(r: APIRequestContext, body: string) {
  const current = await r.get(api)
  const condition: Record<string, string> =
    current.status() === 204 ? { 'If-None-Match': '*' } : { 'If-Match': current.headers().etag }
  const headers = { 'Content-Type': 'text/markdown', ...condition }
  const saved = await r.put(api, { headers, data: body })
  expect(saved.status()).toBe(204)
  return headers
}
async function open(p: Page, text = '- [ ] ') {
  await seed(p.request, text)
  await p.goto('/')
  await expect(line(p).first()).toBeVisible()
  await expect(p.getByRole('textbox')).toBeFocused()
}
async function drag(p: Page, handle: Locator, to: Locator) {
  await handle.hover()
  const box = (await to.boundingBox())!
  await p.mouse.down()
  await p.mouse.move(box.x, box.y + box.height - 1, { steps: 10 })
  await expect(p.locator('.drop-line')).toBeVisible()
  await p.mouse.up()
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error
  })
})
test('the first visit initializes one empty task and then edits it', async ({ page: p }) => {
  await p.goto('/')
  await expect(p).toHaveTitle('todo.md — basic-todo')
  await expect(p.getByRole('img', { name: 'basic-todo' })).toBeVisible()
  await expect(p.getByRole('checkbox')).toHaveCount(1)
  await expect.poll(() => read(p.request)).toBe('- [ ] ')
  await expect(p.getByRole('textbox')).toBeFocused()
  await p.keyboard.type('Hello')
  await expect.poll(() => read(p.request)).toBe('- [ ] Hello')
})

test('conditional writes reject missing, duplicate-create and stale versions', async ({
  request,
}) => {
  const first = await seed(request, '- [ ] One')
  const headers = await seed(request, '- [ ] Two')
  for (const condition of [
    first,
    headers,
    { 'Content-Type': 'text/markdown', 'If-None-Match': '*' },
  ]) {
    const res = await request.put(api, { headers: condition, data: 'Lost update' })
    expect(res.status()).toBe(412)
  }
  expect(
    (
      await request.put(api, { headers: { 'Content-Type': 'text/markdown' }, data: 'No version' })
    ).status(),
  ).toBe(428)
  expect(await read(request)).toBe('- [ ] Two')
})
test('fold, drag below Later, expand, undo once and redo', async ({ page: p }) => {
  await open(p, example)
  await p.getByLabel('Collapse Today').click()
  await expect(p.getByText('Review the draft')).toBeHidden()
  await drag(p, p.getByLabel('Move section Today'), p.getByText('Print the reading list'))
  await expect(line(p).first()).toHaveText('Later')
  await expect(p.getByText('Review the draft')).toBeHidden()
  await p.getByLabel('Expand Today').click()
  await expect(line(p)).toHaveText([
    'Later',
    'Print the reading list',
    'Today',
    'Review the draft',
    'Book the room',
    '',
  ])
  await expect(p.getByRole('checkbox').nth(2)).toBeChecked()
  await p.keyboard.press(mod + '+z')
  await expect(line(p).first()).toHaveText('Today')
  await p.keyboard.press(mod + '+Shift+z')
  await expect(line(p).first()).toHaveText('Later')
})
test('move a row between headings, save, undo, reload, and check only the box', async ({
  page: p,
}) => {
  await open(p, example)
  await drag(p, p.getByLabel('Move line Review the draft'), p.getByText('Print the reading list'))
  await expect
    .poll(() => read(p.request))
    .toBe(example.replace('- [ ] Review the draft\n', '') + '\n- [ ] Review the draft')
  await p.getByLabel('Undo', { exact: true }).click()
  await expect.poll(() => read(p.request)).toBe(example)
  await p.reload()
  await p.getByLabel('Check Review the draft').click()
  await expect.poll(() => read(p.request)).toBe(example.replace('[ ]', '[x]'))
  await expect(p.getByText('Review the draft')).toHaveCSS('text-decoration-line', 'line-through')
  await p.getByLabel('Uncheck Review the draft').click()
  await expect.poll(() => read(p.request)).toBe(example)
})
test('all slash choices from keyboard and tap, escape, and literal slashes', async ({
  page: p,
}) => {
  await open(p)
  const menu = p.getByRole('listbox')
  for (const tap of [false, true]) {
    for (const [i, kind] of ['header', 'plain', 'task'].entries()) {
      await p.keyboard.type('/')
      await expect(p.getByRole('option')).toHaveCount(3)
      if (tap) await p.getByRole('option').nth(i).tap()
      else {
        await p.keyboard.type('hpc'[i])
        await expect(p.getByRole('option')).toHaveCount(1)
        await p.keyboard.press('Enter')
      }
      await expect(menu).toHaveCount(0)
      await expect(p.locator('.line').first()).toHaveAttribute('data-kind', kind)
      await expect(p.getByRole('textbox')).toBeFocused()
    }
  }
  await p.keyboard.type('/')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Enter')
  await p.keyboard.type('12/16 https://example.org/path')
  await expect(menu).toHaveCount(0)
  await p.keyboard.press('Enter')
  await p.keyboard.type('/c')
  await p.keyboard.press('Escape')
  await expect.poll(() => read(p.request)).toBe('12/16 https://example.org/path\n/c')
})
test('conversions preserve text, keyboard moves and undo keep rows together', async ({
  page: p,
}) => {
  await open(p, '# One\n- [ ] Read\n- [ ] Two\n- [x] Rest')
  await p.getByText('Two').click()
  await p.keyboard.press(mod + '+Alt+1')
  await expect(p.getByLabel('Collapse Two')).toBeVisible()
  await p.keyboard.press('Alt+ArrowUp')
  await expect(line(p)).toHaveText(['Two', 'Rest', 'One', 'Read'])
  await p.keyboard.press(mod + '+z')
  await p.keyboard.press(mod + '+Alt+0')
  await expect(p.locator('.line').nth(2)).toHaveAttribute('data-kind', 'plain')
  await p.keyboard.press(mod + '+Shift+9')
  await expect(p.getByLabel('Check Two')).toBeVisible()
  await p.keyboard.press(mod + '+Enter')
  await expect.poll(() => read(p.request)).toBe('# One\n- [ ] Read\n- [x] Two\n- [x] Rest')
})
test('typing defaults, formatting shortcuts and plain paste', async ({ page: p }) => {
  await open(p)
  const kb = p.keyboard
  await kb.type('# Today')
  await kb.press('Enter')
  await kb.press(mod + '+b')
  await kb.type('Review')
  await kb.press(mod + '+Enter')
  await kb.press('Enter')
  await kb.press('Enter')
  await kb.type('Notes')
  await kb.press('Enter')
  await kb.type('[] ')
  await p.getByRole('textbox').evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/html', '<b>Just text</b>')
    data.setData('text/plain', 'Just text')
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  })
  await expect.poll(() => read(p.request)).toBe('# Today\n- [x] Review\nNotes\n- [ ] Just text')
  await expect(p.locator('.words :is(b,i,strong,del,s,em)')).toHaveCount(0)
})
test('a stale tab retains its local draft after reload', async ({ page: p, context }) => {
  await open(p)
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('textbox')).toBeFocused()
  await p.keyboard.type('Newer')
  await expect.poll(() => read(p.request)).toBe('- [ ] Newer')
  await other.keyboard.type('Stale')
  await expect(other.getByRole('alert')).toContainText('newer version')
  await other.reload()
  await expect(other.getByRole('alert')).toContainText('newer version')
  await expect(line(other)).toHaveText('Stale')
  expect(await read(p.request)).toBe('- [ ] Newer')
})

test('failed save keeps a tab draft, then retries without losing edits', async ({ page: p }) => {
  await open(p)
  await p.route('**/api/document', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.continue(),
  )
  await p.keyboard.type('Keep me')
  await expect(p.getByRole('alert')).toContainText('Unable to save')
  await p.reload()
  await expect(line(p)).toHaveText('Keep me')
  await p.unroute('**/api/document')
  await p.getByText('Try again').click()
  await expect.poll(() => read(p.request)).toBe('- [ ] Keep me')
  await expect(p.getByRole('alert')).toHaveCount(0)
})

test('touch drag on a phone moves the folded section with hidden rows', async ({ page: p }) => {
  await p.setViewportSize({ width: 375, height: 812 })
  await open(p, example)
  await p.getByLabel('Collapse Today').tap()
  const handle = (await p.getByLabel('Move section Today').boundingBox())!
  const end = (await p.getByText('Print the reading list').boundingBox())!
  const session = await p.context().newCDPSession(p)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: handle.x + 10, y }],
    })
  await touch('touchStart', handle.y + 12)
  await touch('touchMove', end.y + end.height)
  await expect(p.locator('.drop-line')).toBeVisible()
  await touch('touchEnd', 0)
  await expect(line(p).first()).toHaveText('Later')
  await expect(p.getByText('Book the room')).toBeHidden()
  await p.getByLabel('Expand Today').tap()
  await expect(p.getByRole('checkbox').nth(2)).toBeChecked()
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})

test('dragging words selects text without moving their row', async ({ page: p }) => {
  await open(p, example)
  const words = (await p.getByText('Review the draft').boundingBox())!
  const y = words.y + 10
  await p.mouse.move(words.x + 1, y)
  await p.mouse.down()
  await p.mouse.move(words.x + 200, y, { steps: 12 })
  await p.mouse.up()
  await expect(p.locator('.drop-line')).toHaveCount(0)
  expect(await p.evaluate(() => window.getSelection()?.toString())).toContain('Review the draft')
  await expect(line(p).nth(1)).toHaveText('Review the draft')
})

test('the slash query cannot reach a save, then a single undo reverses conversion', async ({
  page: p,
}) => {
  await open(p)
  await p.keyboard.type('First')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/h')
  await expect.poll(() => read(p.request)).toBe('- [ ] First\n- [ ] ')
  await p.keyboard.press('Enter')
  await expect.poll(() => read(p.request)).toBe('- [ ] First\n# ')
  await p.keyboard.press(mod + '+z')
  await expect.poll(() => read(p.request)).toBe('- [ ] First\n- [ ] ')
})

test('keyboard moves work on a handle and a checked row remains editable', async ({ page: p }) => {
  await open(p, example)
  const handle = p.getByLabel('Move line Book the room')
  await handle.focus()
  await p.keyboard.press('ArrowUp')
  await expect(line(p).nth(1)).toHaveText('Book the room')
  await expect(handle).toBeFocused()
  await p.getByText('Book the room').click()
  await p.keyboard.press('End')
  await p.keyboard.type(' upstairs')
  await expect
    .poll(() => read(p.request))
    .toContain('# Today\n- [x] Book the room upstairs\n- [ ] Review the draft')
})
