import type { Tab } from '../types'

const TAB_PATHS: Partial<Record<Tab, string>> = {
  home: '/',
  play: '/studyo',
  privacy: '/gizlilik',
  terms: '/kosullar',
  account_deletion: '/hesap-silme',
  scenes: '/sahneler',
  dubs: '/dublajlar',
  daily: '/haftanin-dublaji',
  login: '/giris',
  register: '/kayit',
  forgot_password: '/sifremi-unuttum',
  reset_password: '/parola-sifirla',
  library: '/kutuphanem',
  admin: '/admin/moderasyon',
  admin_ops: '/admin/sistem',
  account: '/hesap',
  membership: '/uyelik',
}

export function pathForTab(tab: Tab, templateId?: string | null): string {
  if (tab === 'scene_detail' && templateId) return `/sahneler/${encodeURIComponent(templateId)}`
  return TAB_PATHS[tab] || '/'
}

// Sekmesi olmayan ama tanınan adresler: OAuth dönüşü ve Shopier'in ödeme dönüş adresleri.
const PATH_ALIASES: Record<string, Tab> = {
  '/oauth-callback': 'play',
  // Sayfanın eski adresi; paylaşılmış bağlantılar çalışmaya devam eder.
  '/gunun-dublaji': 'daily',
  // The unfinished public profile was removed; old links open the account page.
  '/profil': 'account',
  '/membership': 'membership',
  '/membership/success': 'membership',
}

export function routeFromPath(pathname: string): { tab: Tab; templateId: string | null } {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  const alias = PATH_ALIASES[normalized]
  if (alias) return { tab: alias, templateId: null }
  const sceneMatch = normalized.match(/^\/sahneler\/([^/]+)$/)
  if (sceneMatch) {
    return { tab: 'scene_detail', templateId: decodeURIComponent(sceneMatch[1]) }
  }
  const entry = Object.entries(TAB_PATHS).find(([, path]) => path === normalized)
  return { tab: (entry?.[0] as Tab | undefined) || 'not_found', templateId: null }
}
