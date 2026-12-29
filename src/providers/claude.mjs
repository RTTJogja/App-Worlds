import { run } from '../core/runtime.mjs'

export const claudeLogin = d =>
  d?.loggedIn === true &&
  d.authMethod === 'claude.ai' &&
  d.apiProvider === 'firstParty' &&
  !!d.subscriptionType

export async function probeClaude(workDir) {
  const d = JSON.parse(await run('claude', ['auth', 'status', '--json'], '', 10000, workDir))
  if (!claudeLogin(d)) throw Error('Claude subscription required')
  return { id: 'claude', plan: 'Claude ' + String(d.subscriptionType).replace(/[^a-z]/gi, '').slice(0, 16) }
}

export async function inferClaude({ prompt, schemaJson, timeout, workDir }) {
  return run(
    'claude',
    [
      '-p',
      '--restricted',
      '--strict-mcp-config',
      '--tools',
      '',
      '--no-session-persistence',
      '--disable-slash-commands',
      '--settings',
      '{"forceLoginMethod":"claudeai"}',
      '--effort',
      'low',
      '--output-format',
      'json',
      '--json-schema',
      schemaJson
    ],
    prompt,
    timeout,
    workDir
  )
}
