import { BrowserDriver, parseAriaControls, extractTextFacts, findRef } from './browser.mjs'
import { MobileDriver, parseMobileControls, resolveDeviceBin } from './mobile.mjs'

export { BrowserDriver, MobileDriver, parseAriaControls, parseMobileControls, extractTextFacts, findRef, resolveDeviceBin }

export function createSurfaceDriver(person, { root, config }) {
  const surfaceKey = person.surface || 'Web'
  const surfaceConfig =
    config.surfaces?.[surfaceKey] ||
    config.surfaces?.[surfaceKey.toLowerCase()] ||
    config.surfaces?.default ||
    {}
  const kind = surfaceConfig.driver || (['Android', 'iOS', 'Mobile'].includes(surfaceKey) ? 'mobile' : 'browser')
  if (kind === 'mobile') return new MobileDriver(person, { root, surfaceConfig })
  return new BrowserDriver(person, { root, surfaceConfig, worldId: config.id })
}
