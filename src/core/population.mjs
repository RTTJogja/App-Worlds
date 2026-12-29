import { randomBytes, randomInt } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { infer, providerIds } from '../providers/index.mjs'

const DEFAULT_GIVEN = [
  'Alex', 'Maya', 'Sam', 'Jordan', 'Nadia', 'Leo', 'Priya', 'Omar',
  'Hana', 'Theo', 'Sora', 'Devon', 'Amina', 'Milo', 'Tessa', 'Kiran',
  'Elena', 'Rafi', 'Clara', 'Bima', 'Nora', 'Yusuf', 'Iris', 'Dante'
]
const DEFAULT_FAMILY = [
  'Chen', 'Patel', 'Silva', 'Kim', 'Novak', 'Santos', 'Ali', 'Okafor',
  'Sato', 'Kowalski', 'Vargas', 'Bauer', 'Rahman', 'Nguyen', 'Lind'
]
const DEFAULT_CIRCUMSTANCES = {
  User: [
    'comparing options during a lunch break',
    'trying the app after a friend mentioned it',
    'juggling errands and wanting something quick and clear',
    'careful about sharing personal details before seeing value'
  ]
}

const pick = xs => xs[randomInt(xs.length)]

export function createPopulation({
  dataDir,
  starters = [],
  organic = {},
  appName = 'this app',
  timezoneLabel = 'UTC',
  workDir
} = {}) {
  const home = join(dataDir, 'people')
  const given = organic.givenNames || DEFAULT_GIVEN
  const family = organic.familyNames || DEFAULT_FAMILY
  const roles = organic.roles || ['User']
  const defaultSurface = organic.surface || 'Web'
  const circumstances = organic.circumstances || DEFAULT_CIRCUMSTANCES
  const aliasPrefix = organic.aliasPrefix || 'aw'

  function directory(id) {
    if (!/^r[1-9]\d*$/.test(id)) throw Error('Unknown resident')
    return join(home, id)
  }

  function resident(number) {
    const id = 'r' + number
    const folder = directory(id)
    mkdirSync(folder, { recursive: true })
    const path = join(folder, 'identity.json')
    if (!existsSync(path)) {
      const index = Math.max(0, number - starters.length - 1)
      const role = pick(roles)
      const roleCircumstances = circumstances[role] || Object.values(circumstances)[0] || DEFAULT_CIRCUMSTANCES.User
      const person = {
        id,
        name: `${given[index % given.length]} ${family[Math.floor(index / given.length) % family.length]}`,
        role,
        surface: defaultSurface,
        alias: `${aliasPrefix}${randomBytes(6).toString('hex')}${number.toString(36)}`,
        preference: providerIds[index % providerIds.length],
        rise: randomInt(5, 9),
        bed: randomInt(20, 24),
        breaks: [randomInt(8, 11), randomInt(11, 15), randomInt(17, 20)],
        circumstance: pick(roleCircumstances)
      }
      writeFileSync(path + '.part', JSON.stringify(person, null, 2), { flush: true, mode: 0o600 })
      renameSync(path + '.part', path)
    }
    const person = JSON.parse(readFileSync(path, 'utf8'))
    if (
      person.id !== id ||
      !roles.includes(person.role) ||
      !/^[A-Za-z ]{2,36}$/.test(person.name)
    ) {
      throw Error('Invalid saved resident')
    }
    return person
  }

  function populationFor(count) {
    const people = starters.slice(0, count).map(p => ({ ...p }))
    while (people.length < count) people.push(resident(people.length + 1))
    return people
  }

  async function personalize(person, provider, generate = infer) {
    if (!person.circumstance) return undefined
    const orig = person.original || person.id
    const path = join(directory(orig), 'SOUL.md')
    if (!existsSync(path)) {
      const prompt = organic.promptFor
        ? organic.promptFor(person)
        : `Write a first-person portrait of one fictional adult named ${person.name}, ${person.circumstance}. ` +
          `They are a prospective ${person.role} who has never used ${appName}. ` +
          `Write four short paragraphs in English, each 2–3 concrete sentences. ` +
          `Life includes a specific outside obligation. Tradeoffs describes a priority, a blind spot and what changes my mind. ` +
          `Include one practical preference when dealing with other people. ` +
          `Routine describes when I look at my phone or walk away, awake between ${person.rise} and ${person.bed} ${timezoneLabel} with breaks around ${person.breaks.join(', ')}. ` +
          `Voice includes a brief sample phrase. Give a human reason I might explore the app or decline. ` +
          `Do not script any decision, assume a signup, invent app history or include real contact details. Plain text only. No tools.`
      const result = await generate(provider, prompt, 60000, 'personality.json', workDir)
      const parts = ['life', 'tradeoffs', 'routine', 'voice'].map(k => result[k])
      if (parts.some(x => typeof x !== 'string' || x.length < 25 || x.length > 900 || /@|https?:|\d{6,}/i.test(x))) {
        throw Error('Invalid generated personality')
      }
      const [life, tradeoffs, routine, voice] = parts.map(x => x.replace(/\s+/g, ' ').trim())
      const text = [
        '# ' + person.name,
        life,
        '',
        '## What I notice',
        tradeoffs,
        '',
        '## A day outside the app',
        routine,
        '',
        '## How I sound',
        voice,
        ''
      ].join('\n')
      writeFileSync(path + '.part', text, { mode: 0o600, flush: true })
      renameSync(path + '.part', path)
    }
    return path
  }

  return { populationFor, resident, personalize }
}
