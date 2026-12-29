import { run } from '../core/runtime.mjs'

export function agyQuota(result) {
  const buckets = result?.command?.data?.groups?.find(g => g.name === 'Gemini Models')?.buckets
  if (
    result?.status !== 'SUCCESS' ||
    !buckets?.length ||
    buckets.some(b => !Number.isFinite(b.remaining_fraction) || b.remaining_fraction <= 0)
  ) {
    throw Error('No verified Antigravity quota')
  }
  return buckets.map(b => ({ period: b.window, usedPercent: Math.round((1 - b.remaining_fraction) * 100) }))
}

export async function probeAgy(workDir) {
  const windows = agyQuota(JSON.parse(await run('agy', ['usage', '--json'], '', 18000, workDir)))
  const models = await run('agy', ['models'], '', 18000, workDir)
  const model = models.match(/^gemini-[a-z0-9-]+-medium(?=\s)/m)?.[0]
  if (!model) throw Error('Gemini subscription model unavailable')
  return { id: 'agy', plan: 'Antigravity', windows, model }
}

export async function inferAgy({ provider, prompt, schemaJson, timeout, workDir }) {
  if (!provider?.model?.startsWith('gemini-')) throw Error('Missing Gemini subscription model')
  const settings = {
    useG1Credits: false,
    permissions: {
      deny: ['command(*)', 'mcp(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)']
    }
  }
  const input = JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
  return run(
    'agy',
    [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--model',
      provider.model,
      '--mode',
      'plan',
      '--disable-slash-commands',
      '--settings',
      JSON.stringify(settings),
      '--json-schema',
      schemaJson
    ],
    input,
    timeout,
    workDir
  )
}
