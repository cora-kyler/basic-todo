import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from '@tiptap/pm/model'
import { outline, parse, serialize } from '../src/document.ts'
import worker from '../worker/index.ts'

const schema = new Schema({
  nodes: {
    doc: { content: 'line+' },
    line: {
      content: 'text*',
      attrs: { kind: { default: 'task' }, checked: { default: false }, id: { default: null } },
    },
    text: {},
  },
})
const example =
  '# Today\n- [ ] Review the draft\n- [x] Book the room\n\n# Later\n- [ ] Print the reading list'

test('Round trips Markdown and includes blank lines in their section', () => {
  const doc = schema.nodeFromJSON(parse(example))
  assert.equal(serialize(doc), example)
  const { rows, sections, total, done } = outline(doc)
  assert.equal(total, 3)
  assert.equal(done, 1)
  assert.equal(sections[0].to, rows[3].to)
  assert.equal(sections[1].from, rows[4].from)
  assert.equal(rows[3].owner, sections[0].id)
})
test('Escapes literal block prefixes on plain lines', () => {
  for (const text of [
    '# Header',
    '- [x] task',
    '\\# text',
    'plain',
    '**word**',
    'https://test.com/',
    '12/16',
  ]) {
    const line = schema.node('line', { kind: 'plain', checked: false, id: null }, schema.text(text))
    const doc = schema.node('doc', null, line)
    assert.ok(doc.eq(schema.nodeFromJSON(parse(serialize(doc)))))
  }
})
test('Unauthenticated requests cannot reach the page, an asset or the API', async () => {
  for (const path of ['/', '/api/document', '/mark.svg']) {
    for (const env of [
      {},
      { LOCAL_DEVELOPMENT: '1' },
      { ACCESS_TEAM: 'example', ACCESS_AUD: 'aud', OWNER_EMAIL: 'owner@example.org' },
    ]) {
      const req = new Request('https://test.example' + path, {
        headers: {
          'Cf-Access-Authenticated-User-Email': 'owner@example.org',
          'Cf-Access-Jwt-Assertion': 'invalid',
        },
      })
      assert.equal((await worker.fetch(req, env)).status, 403)
    }
  }
})
