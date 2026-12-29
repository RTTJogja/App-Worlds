import test from 'node:test'
import assert from 'node:assert/strict'
import { parseAriaControls, parseMobileControls, extractTextFacts, findRef } from '../src/surfaces/index.mjs'

test('sandbox ARIA parser discovers visible controls, headings, and respects denylist/allowlist', () => {
  const tree = `- heading "Local Studio Market"
- link "Browse" [ref=e1]
- button "Inspect details" [ref=e2]
- button "Inspect details" [ref=e3]
- button "Delete account" [ref=e4]
- button "Submit" [disabled, ref=e5]
- status "Estimated total: $45"`

  const sandbox = parseAriaControls(tree, { denylist: /delete account/i })
  assert.deepEqual(sandbox.actions, {
    Browse: '@e1',
    'Inspect details': '@e2',
    'Inspect details (2)': '@e3'
  })
  assert.deepEqual(sandbox.facts, ['Local Studio Market', 'Estimated total: $45'])

  const guarded = parseAriaControls(tree, { allowlist: /^Browse$/ })
  assert.deepEqual(guarded.actions, { Browse: '@e1' })
})

test('mobile parser enforces target app package and allowlists', () => {
  const tree = 'App: com.example.demo\n@e1 [button] "Tasks"\n@e2 [button] "Settings"\n@e3 [button] "Delete"'
  assert.throws(() => parseMobileControls('App: com.other.app\n@e1 [button] "Tasks"', { appPackage: 'com.example.demo' }))
  const parsed = parseMobileControls(tree, { appPackage: 'com.example.demo', denylist: /Delete/ })
  assert.deepEqual(parsed.actions, { Tasks: '@e1', Settings: '@e2' })
})

test('fact extractor and ref finder handle bounded text safely', () => {
  assert.deepEqual(
    extractTextFacts('Plan: Standard · Total $45 · private note', { patterns: [/\$\d+/g, /Plan: Standard/g] }),
    ['$45', 'Plan: Standard']
  )
  assert.equal(findRef('- textbox "user@example.com" [ref=e7]', /textbox/), '@e7')
})
