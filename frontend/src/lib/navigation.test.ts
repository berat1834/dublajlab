import { describe, expect, it } from 'vitest'
import { pathForTab, routeFromPath } from './navigation'

describe('navigation mapping', () => {
  it('maps stable product paths to tabs', () => {
    expect(routeFromPath('/uyelik')).toEqual({ tab: 'membership', templateId: null })
    expect(routeFromPath('/sifremi-unuttum')).toEqual({ tab: 'forgot_password', templateId: null })
    expect(routeFromPath('/parola-sifirla')).toEqual({ tab: 'reset_password', templateId: null })
    expect(pathForTab('forgot_password')).toBe('/sifremi-unuttum')
    expect(pathForTab('reset_password')).toBe('/parola-sifirla')
    expect(pathForTab('admin_ops')).toBe('/admin/sistem')
    expect(routeFromPath('/kosullar').tab).toBe('terms')
    // Google Play'e verilen adres; değişmemeli.
    expect(routeFromPath('/hesap-silme').tab).toBe('account_deletion')
  })

  it('preserves a scene id in a shareable path', () => {
    expect(pathForTab('scene_detail', 'tos-itiraf-ani')).toBe('/sahneler/tos-itiraf-ani')
    expect(routeFromPath('/sahneler/tos-itiraf-ani')).toEqual({
      tab: 'scene_detail',
      templateId: 'tos-itiraf-ani',
    })
  })

  it('shows a not-found page for unknown paths instead of the home page', () => {
    expect(routeFromPath('/olmayan-sayfa')).toEqual({ tab: 'not_found', templateId: null })
    expect(routeFromPath('/sahneler/a/b')).toEqual({ tab: 'not_found', templateId: null })
  })

  it('keeps known non-tab paths working', () => {
    expect(routeFromPath('/gunun-dublaji')).toEqual({ tab: 'daily', templateId: null })
    expect(pathForTab('daily')).toBe('/haftanin-dublaji')
    expect(routeFromPath('/')).toEqual({ tab: 'home', templateId: null })
    expect(routeFromPath('/studyo')).toEqual({ tab: 'play', templateId: null })
    expect(routeFromPath('/oauth-callback')).toEqual({ tab: 'play', templateId: null })
    expect(routeFromPath('/membership/success')).toEqual({ tab: 'membership', templateId: null })
    expect(routeFromPath('/membership/')).toEqual({ tab: 'membership', templateId: null })
  })
})
