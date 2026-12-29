// Zero-dependency local demo app for App Worlds (Neighborhood Studio & Gear Market).
// Run: node examples/demo-market/app.mjs
import http from 'node:http'

const PORT = Number(process.env.DEMO_PORT || 4190)

const listings = [
  { id: 'l1', title: 'Daylight Photo Studio (2 hrs)', price: '$45', host: 'Diego', slots: 'Tomorrow 10:00–12:00' },
  { id: 'l2', title: 'Podcast Booth + 2 Mics (1 hr)', price: '$30', host: 'Diego', slots: 'Tomorrow 14:00–15:00' },
  { id: 'l3', title: 'Cargo Bike Weekend Pass', price: '$25', host: 'Community Pool', slots: 'Saturday 09:00–17:00' }
]

function layout(title, navActive, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Demo Market</title>
<style>
body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#f7f8f6;color:#172b25}
main{max-width:460px;margin:0 auto;padding:18px}
nav{display:flex;gap:8px;margin-bottom:18px;border-bottom:1px solid #d7e0dc;padding-bottom:12px}
a.btn,button{display:inline-block;padding:8px 12px;border-radius:8px;border:1px solid #c5d4ce;background:#fff;color:#172b25;text-decoration:none;font:inherit;cursor:pointer}
a.btn.active,button.primary{background:#143e32;color:#fff;border-color:#143e32}
.card{background:#fff;border:1px solid #d7e0dc;border-radius:12px;padding:14px;margin-bottom:12px}
h1{font-size:20px;margin:0 0 8px}h2{font-size:16px;margin:0 0 4px}small{color:#536b63}
</style></head><body><main>
<nav>
  <a class="btn ${navActive === 'browse' ? 'active' : ''}" href="/">Browse</a>
  <a class="btn ${navActive === 'bookings' ? 'active' : ''}" href="/bookings">My Bookings</a>
  <a class="btn ${navActive === 'host' ? 'active' : ''}" href="/host">Provider Hub</a>
  <a class="btn ${navActive === 'ops' ? 'active' : ''}" href="/ops">Ops Desk</a>
</nav>
${body}
</main></body></html>`
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`)
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })

  if (u.pathname === '/') {
    const cards = listings
      .map(
        l => `<article class="card"><h2>${l.title}</h2><p><strong>${l.price}</strong> · ${l.slots}</p><a class="btn" href="/listing/${l.id}">Inspect details</a></article>`
      )
      .join('')
    return res.end(
      layout(
        'Browse',
        'browse',
        `<h1>Local Studio & Gear Market</h1><p><small>Compare prices and slots before requesting a booking.</small></p>${cards}`
      )
    )
  }

  if (u.pathname.startsWith('/listing/')) {
    const id = u.pathname.split('/')[2]
    const item = listings.find(l => l.id === id) || listings[0]
    return res.end(
      layout(
        item.title,
        'browse',
        `<h1>${item.title}</h1>
        <div class="card">
          <p><strong>Price:</strong> ${item.price} (no deposit until confirmed)</p>
          <p><strong>Next open slot:</strong> ${item.slots}</p>
          <p><strong>Cancellation:</strong> Free up to 12 hours before start.</p>
          <p><a class="btn primary" href="/draft/${item.id}">Review booking estimate</a> <a class="btn" href="/">Back to listings</a></p>
        </div>`
      )
    )
  }

  if (u.pathname.startsWith('/draft/')) {
    const id = u.pathname.split('/')[2]
    const item = listings.find(l => l.id === id) || listings[0]
    return res.end(
      layout(
        'Estimate',
        'bookings',
        `<h1>Booking Estimate</h1>
        <div class="card" role="status">
          <h2>${item.title}</h2>
          <p>Estimated total: ${item.price} · ${item.slots}</p>
          <p><small>Coordinate availability and handover through the World Desk before confirming.</small></p>
          <p><a class="btn" href="/">Compare other listings</a></p>
        </div>`
      )
    )
  }

  if (u.pathname === '/bookings') {
    return res.end(
      layout(
        'Bookings',
        'bookings',
        `<h1>My Bookings</h1><div class="card" role="status"><p>No live bookings submitted yet. Open a listing to compare prices or check your Desk messages.</p></div>`
      )
    )
  }

  if (u.pathname === '/host') {
    return res.end(
      layout(
        'Provider Hub',
        'host',
        `<h1>Provider Hub</h1>
        <div class="card"><h2>Onboarding Checklist</h2><p>Complete the short readiness exercise with Ops before accepting local shifts.</p><a class="btn" href="/host/guides">Read safety guide</a></div>`
      )
    )
  }

  if (u.pathname === '/host/guides') {
    return res.end(
      layout(
        'Safety Guide',
        'host',
        `<h1>Provider Safety & Handover Guide</h1>
        <div class="card"><p>1. Confirm access instructions before arrival.<br>2. Check equipment condition at start and finish.<br>3. Report any missing cable or damage immediately.</p><a class="btn" href="/host">Back to Provider Hub</a></div>`
      )
    )
  }

  if (u.pathname === '/ops') {
    return res.end(
      layout(
        'Ops Desk',
        'ops',
        `<h1>Operations Overview</h1>
        <div class="card" role="status"><p>Active providers: 0 verified · Pending requests appear in World Desk.</p></div>`
      )
    )
  }

  res.end(layout('Not found', '', '<h1>Page not found</h1><a class="btn" href="/">Back home</a>'))
})

if (import.meta.main) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Demo Market running at http://127.0.0.1:${PORT}/`)
  })
}

export { server }
