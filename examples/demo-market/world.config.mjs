export default {
  id: 'demo-market',
  name: 'Demo Market World',
  appName: 'Demo Market',
  subtitle: 'Local demo app · SOUL.md identities · reusable World Physics primitives',
  timezone: 'UTC',
  timezoneLabel: 'UTC',
  timezoneOffsetHours: 0,
  port: 4175,
  scope: 'Local sandbox app · simulated payments, onboarding and handovers',
  physics: './physics.mjs',
  physicsGuidance:
    'The World Desk connects buyers, providers, and ops directly for simulated onboarding, receipts, assignments, and handovers. Read unread notes before replying. For choices ending in · write, write one short in-character message (under 200 chars).',
  surfaces: {
    Web: {
      driver: 'browser',
      mode: 'sandbox',
      url: 'http://127.0.0.1:4190/',
      viewport: [420, 844]
    },
    Ops: {
      driver: 'browser',
      mode: 'sandbox',
      url: 'http://127.0.0.1:4190/ops',
      viewport: [900, 740]
    }
  },
  starters: [
    { id: 'buyer1', name: 'Claire', role: 'Buyer', surface: 'Web', preference: 'codex', rise: 7, bed: 22, breaks: [9, 13, 19] },
    { id: 'provider1', name: 'Diego', role: 'Provider', surface: 'Web', preference: 'claude', rise: 6, bed: 21, breaks: [8, 12, 18] },
    { id: 'ops', name: 'Nadia', role: 'Ops', surface: 'Ops', preference: 'agy', rise: 8, bed: 21, breaks: [9, 14, 17] }
  ],
  organic: {
    roles: ['Buyer', 'Provider'],
    surface: 'Web',
    circumstances: {
      Buyer: [
        'planning a quick product shoot before a weekend launch',
        'recording a short interview and looking for a quiet room'
      ],
      Provider: [
        'helping manage a shared community studio part time',
        'looking for flexible afternoon shifts near home'
      ]
    }
  }
}
