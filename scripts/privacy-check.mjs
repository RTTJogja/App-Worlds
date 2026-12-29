#!/usr/bin/env node
// Automated privacy & open-source hygiene check.
// Fails if private domains, emails, personal hostnames, or local user paths appear anywhere in the repo.
import fs from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const IGNORE_DIRS = new Set(['.git', 'node_modules', 'runs', 'tmp'])
const SELF = 'scripts/privacy-check.mjs'

const FORBIDDEN = [
  { name: 'private domain / brand', pattern: /\b(hostos|bukitvista|bukivista|bvgo)\b/i },
  { name: 'private vercel host', pattern: /vercel\.app/i },
  { name: 'personal email', pattern: /[a-z0-9._%+-]+@gmail\.com/i },
  { name: 'local machine / user path', pattern: /\/Users\/[a-z0-9._-]+|\/home\/[a-z0-9._-]+/i },
  { name: 'private machine name', pattern: /\b(gamalama|m2s-mac-mini|maswiet)\b/i },
  { name: 'private home folder', pattern: /\.hostos-worlds/i },
  { name: 'private T3 device path', pattern: /\.t3\/userdata/i },
  { name: 'private QA alias', pattern: /\b(klientesting|testhost|qaklien|qahost|qaworld)\b/i },
  { name: 'private secret key', pattern: /\b(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/ }
]

const hits = []

function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      scan(full)
      continue
    }
    const rel = relative(ROOT, full)
    if (rel === SELF) continue
    const content = fs.readFileSync(full, 'utf8')
    const lines = content.split('\n')
    for (let i = 0; i < lines.length; i++) {
      for (const rule of FORBIDDEN) {
        if (rule.pattern.test(lines[i])) {
          hits.push(`${rel}:${i + 1} [${rule.name}] ${lines[i].trim().slice(0, 120)}`)
        }
      }
    }
  }
}

scan(ROOT)

if (hits.length) {
  console.error('Privacy check FAILED:\n' + hits.map(h => '  - ' + h).join('\n'))
  process.exit(1)
}
console.log('Privacy check passed: 0 leaks detected across repository.')
