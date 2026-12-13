import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '../LanguageContext'
import { BetaAccessContext } from '../lib/betaAccess'
import type { User } from '../types'
import { BetaInfo } from './BetaInfo'
import { PlatformFooter } from './PlatformFooter'
import { PlatformNavbar } from './PlatformNavbar'
import { PublicProfile } from './PublicProfile'
import { UserFavorites } from './UserFavorites'

const noop = () => {}
const user = { id: 'u', email: 'a@b.co', display_name: 'Deneme', role: 'user', has_active_vip: false } as unknown as User

function render(node: ReactNode, beta: boolean) {
  return renderToStaticMarkup(
    <LanguageProvider>
      <BetaAccessContext.Provider value={beta}>{node}</BetaAccessContext.Provider>
    </LanguageProvider>,
  )
}

const screens: [string, ReactNode][] = [
  ['navbar', <PlatformNavbar activeTab="play" setActiveTab={noop} mobileMenuOpen setMobileMenuOpen={noop} currentUser={user} />],
  ['navbar (guest)', <PlatformNavbar activeTab="play" setActiveTab={noop} mobileMenuOpen setMobileMenuOpen={noop} currentUser={null} />],
  ['favorites', <UserFavorites setActiveTab={noop} />],
  ['profile', <PublicProfile currentUser={user} setActiveTab={noop} />],
]

describe('free beta', () => {
  it.each(screens)('hides VIP on %s and can bring it back', (_name, node) => {
    expect(render(node, true)).not.toMatch(/VIP|Free ·/)
    expect(render(node, false)).toMatch(/VIP|Free ·/)
  })

  it('removes the membership link from the footer', () => {
    const footer = <PlatformFooter setActiveTab={noop} handleLegalLink={noop} setShowHowTo={noop} currentUser={null} onToast={noop} />
    expect(render(footer, false).length).toBeGreaterThan(render(footer, true).length)
  })

  it('explains the beta with the daily limit instead of plans', () => {
    const html = render(<BetaInfo dailyAiLimit={3} setActiveTab={noop} />, true)
    expect(html).toContain('günde 3 videoyu AI sesle')
    expect(html).not.toMatch(/VIP|TL|₺/)
  })
})
