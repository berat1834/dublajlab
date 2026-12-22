import type { ToastKind } from './AppToast'
import { useState, useRef, useEffect } from 'react'
import { Activity, Clapperboard, Crown, Diamond, Download, Film, Globe, Library, LogOut, Menu, MessageSquare, PlaySquare, Settings, Shield, Trophy, User as UserIcon, X } from 'lucide-react'
import type { Tab, User } from '../types'
import { useLanguage } from '../LanguageContext'
import { useBetaAccess } from '../lib/betaAccess'
import { clearAdminMfaSession, logout } from '../lib/api'
import { clearCachedSessionUser, clearSessionExpiry } from '../lib/session'

interface PlatformNavbarProps {
  activeTab: Tab
  setActiveTab: (tab: Tab) => void
  mobileMenuOpen: boolean
  setMobileMenuOpen: (open: boolean) => void
  currentUser?: User | null
  setCurrentUser?: (user: User | null) => void
  onToast?: (message: string, kind?: ToastKind) => void
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

// Her menü butonunun kendi rengi var. Sınıflar tam yazılır ki Tailwind onları üretsin.
const NAV_COLORS = {
  play: { idle: 'bg-lime-400/10 text-lime-300 hover:bg-lime-400/20', active: 'bg-lime-400 text-black', icon: 'text-lime-300' },
  scenes: { idle: 'bg-sky-400/10 text-sky-300 hover:bg-sky-400/20', active: 'bg-sky-400 text-black', icon: 'text-sky-300' },
  dubs: { idle: 'bg-violet-400/10 text-violet-300 hover:bg-violet-400/20', active: 'bg-violet-400 text-black', icon: 'text-violet-300' },
  daily: { idle: 'bg-amber-400/10 text-amber-300 hover:bg-amber-400/20', active: 'bg-amber-400 text-black', icon: 'text-amber-300' },
  library: { idle: 'bg-orange-400/10 text-orange-300 hover:bg-orange-400/20', active: 'bg-orange-400 text-black', icon: 'text-orange-300' },
  account: { idle: 'bg-white/5 text-zinc-200 hover:bg-white/10', active: 'bg-zinc-200 text-black', icon: 'text-zinc-300' },
} as const

type NavColorTab = keyof typeof NAV_COLORS
const navColor = (tab: NavColorTab, activeTab: Tab) => (activeTab === tab ? NAV_COLORS[tab].active : NAV_COLORS[tab].idle)

export function PlatformNavbar({ activeTab, setActiveTab, mobileMenuOpen, setMobileMenuOpen, currentUser, setCurrentUser, onToast }: PlatformNavbarProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [showIosInstall, setShowIosInstall] = useState(false)
  const { language, setLanguage, t } = useLanguage()
  const beta = useBetaAccess()
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
    if (standalone) return

    setShowIosInstall(/iphone|ipad|ipod/i.test(navigator.userAgent))
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    const handleInstalled = () => {
      setInstallPrompt(null)
      setShowIosInstall(false)
    }

    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false)
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropdownOpen(false)
    }

    if (dropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleEscape)
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [dropdownOpen])

  // The page behind the open menu must not scroll (iOS Safari moved the menu away).
  useEffect(() => {
    if (!mobileMenuOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [mobileMenuOpen])

  const handleLogout = async () => {
    try {
      await logout()
    } catch (error) {
      // The session cookie is still valid on the server: saying "logged out" here
      // would leave the account open on a shared computer.
      const offline = error instanceof Error && error.message === t('api.network_error')
      onToast?.(offline || !(error instanceof Error) || !error.message ? t('nav.logout_failed') : error.message, 'error')
      return
    }
    clearAdminMfaSession()
    clearSessionExpiry()
    clearCachedSessionUser()
    if (setCurrentUser) setCurrentUser(null)
    setActiveTab('play')
    setDropdownOpen(false)
  }

  const goTo = (tab: Tab) => {
    setActiveTab(tab)
    setMobileMenuOpen(false)
  }

  const handleDropdownNav = (tab: Tab) => {
    setActiveTab(tab)
    setDropdownOpen(false)
  }

  const handleInstall = async () => {
    if (installPrompt) {
      await installPrompt.prompt()
      const choice = await installPrompt.userChoice
      if (choice.outcome === 'accepted') setInstallPrompt(null)
      return
    }
    if (showIosInstall && onToast) onToast(t('pwa.ios_hint'))
  }

  const canInstall = Boolean(installPrompt) || showIosInstall

  // Menü tek satıra sığmadığında simgeye döner; yöneticide iki düğme daha vardır.
  const isAdmin = currentUser?.role === 'admin'
  const wideOnly = isAdmin ? 'min-[1400px]:flex' : 'min-[1100px]:flex'
  const narrowOnly = isAdmin ? 'min-[1400px]:hidden' : 'min-[1100px]:hidden'

  return (
    <>
      <nav className="sticky top-0 z-50 border-b border-white/10 glass-panel" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-3 sm:h-16 sm:px-6 3xl:max-w-[1600px] 4xl:max-w-[1800px]">
          <div className="flex items-center gap-6 lg:gap-10">
            <button onClick={() => setActiveTab('play')} className="block shrink-0" aria-label="DublajLab ana sayfa">
              <img src="/assets/dublajlab-logo.svg" alt="DublajLab" className="h-8 w-auto max-w-[150px] sm:h-9 sm:max-w-[170px]" />
            </button>
            <div className={`hidden items-center gap-2 ${wideOnly} whitespace-nowrap text-sm font-semibold text-zinc-400`}>
              <button onClick={() => setActiveTab('play')} className={`rounded-lg px-3 py-1.5 transition ${navColor('play', activeTab)}`}>{t('nav.play')}</button>
              <button onClick={() => setActiveTab('scenes')} className={`rounded-lg px-3 py-1.5 transition ${navColor('scenes', activeTab)}`}>{t('nav.scenes')}</button>
              <button onClick={() => setActiveTab('dubs')} className={`rounded-lg px-3 py-1.5 transition ${navColor('dubs', activeTab)}`}>{t('nav.dubs')}</button>
              <button onClick={() => setActiveTab('daily')} className={`rounded-lg px-3 py-1.5 transition ${navColor('daily', activeTab)}`}>{t('nav.daily')}</button>
            </div>
          </div>
          <div className={`hidden items-center gap-4 ${wideOnly} whitespace-nowrap text-sm font-medium`}>
            {canInstall && (
              <button onClick={() => void handleInstall()} className="hidden items-center gap-1.5 rounded-lg px-2 py-1.5 text-zinc-300 transition hover:bg-white/5 hover:text-white min-[1500px]:flex">
                <Download className="h-4 w-4" /> {t('pwa.install')}
              </button>
            )}
            <button onClick={() => setLanguage(language === 'TR' ? 'EN' : 'TR')} className="flex items-center gap-1.5 text-zinc-400 hover:text-white transition w-[50px] justify-center">
              <Globe className="h-4 w-4" /> {language}
            </button>
            {/* Shown only when the community server exists; a disabled button looked unfinished. */}
            {import.meta.env.VITE_SOCIAL_DISCORD_URL && (
              <a href={import.meta.env.VITE_SOCIAL_DISCORD_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-zinc-400 transition hover:text-white">
                <MessageSquare className="h-4 w-4" /> Discord
              </a>
            )}
            <div className="h-4 w-[1px] bg-white/10"></div>
            {currentUser ? (
              <div className="flex items-center gap-4 relative">
                {currentUser.role === 'admin' && (
                  <>
                    <button onClick={() => setActiveTab('admin')} className={`rounded-lg px-3 py-1.5 transition text-sm font-bold ${activeTab === 'admin' ? 'bg-violet-500 text-white' : 'text-zinc-400 hover:text-white hover:bg-white/10'}`}>
                      {t('nav.moderation')}
                    </button>
                    <button onClick={() => setActiveTab('admin_ops')} className={`rounded-lg px-3 py-1.5 transition text-sm font-bold ${activeTab === 'admin_ops' ? 'bg-violet-500 text-white' : 'text-zinc-400 hover:text-white hover:bg-white/10'}`}>
                      {t('nav.system')}
                    </button>
                  </>
                )}
                <button onClick={() => setActiveTab('library')} className={`rounded-lg px-3 py-1.5 transition text-sm font-bold ${navColor('library', activeTab)}`}>
                  {t('drop.library')}
                </button>
                
                <div className="relative" ref={dropdownRef}>
                  <button 
                    onClick={() => setDropdownOpen(!dropdownOpen)} 
                    className="flex items-center gap-2 hover:bg-white/5 p-1.5 rounded-lg transition"
                  >
                    <span className="max-w-[96px] truncate xl:max-w-[180px] text-sm font-bold text-white">{currentUser.display_name}</span>
                    <div className="grid h-8 w-8 place-items-center rounded-full bg-lime-400/20 text-lime-400">
                      <UserIcon className="h-4 w-4" />
                    </div>
                  </button>

                  {dropdownOpen && (
                    <div className="absolute right-0 mt-2 w-64 whitespace-normal rounded-xl border border-white/10 bg-[#0a0a0a] shadow-2xl overflow-hidden py-2 z-50">
                      <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
                        <div className="grid h-10 w-10 place-items-center rounded-full bg-lime-400/20 text-lime-400 shrink-0">
                          <UserIcon className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="text-sm font-black text-white">{currentUser.display_name}</div>
                          <div className="break-all text-[11px] text-zinc-500">{currentUser.email}</div>
                        </div>
                      </div>
                      
                      {!beta && (
                        <div className="px-4 py-3 border-b border-white/10">
                          <div className="flex items-center gap-2 mb-1">
                            <Diamond className="h-3 w-3 text-amber-500" />
                            <span className="text-xs font-black text-white">{currentUser.has_active_vip ? t('nav.vip_active') : t('nav.vip_join')}</span>
                          </div>
                          <p className="text-[10px] text-zinc-500">{currentUser.has_active_vip ? t('nav.vip_active_desc') : t('nav.vip_join_desc')}</p>
                        </div>
                      )}

                      <div className="py-2">
                        <div className="px-4 py-1.5 text-[10px] font-black text-zinc-600 uppercase tracking-widest">{t('nav.account_section')}</div>
                        {!beta && (
                          <button onClick={() => handleDropdownNav('membership')} className="w-full text-left px-4 py-2 text-sm text-zinc-300 hover:text-white hover:bg-white/5 transition">{t('drop.membership')}</button>
                        )}
                        <button onClick={() => handleDropdownNav('account')} className="w-full text-left px-4 py-2 text-sm text-zinc-300 hover:text-white hover:bg-white/5 transition">{t('drop.account')}</button>
                      </div>

                      <div className="border-t border-white/10 pt-2">
                        <button onClick={() => void handleLogout()} className="w-full text-left px-4 py-2 text-sm text-zinc-400 hover:text-white hover:bg-white/5 transition flex items-center justify-between">
                          {t('drop.logout')} <LogOut className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <>
                <button onClick={() => setActiveTab('login')} className="text-zinc-300 hover:text-white">{t('nav.login')}</button>
                <button onClick={() => setActiveTab('register')} className="rounded-lg bg-white/5 px-4 py-1.5 text-sm font-bold text-white transition hover:bg-white/10">{t('nav.register')}</button>
              </>
            )}
            {!beta && (
              <button onClick={() => setActiveTab('membership')} className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-bold transition ${currentUser?.has_active_vip ? 'border-amber-300/30 bg-amber-300/10 text-amber-200 hover:bg-amber-300/15' : 'border-lime/30 bg-lime/10 text-lime hover:bg-lime/20'}`}>
                <Crown className="h-4 w-4" /> {currentUser?.has_active_vip ? t('nav.vip_active') : t('vip.button')}
              </button>
            )}
          </div>
          <button aria-label={mobileMenuOpen ? t("nav.close_menu") : t("nav.open_menu")} className={`${narrowOnly} text-white`} onClick={() => setMobileMenuOpen(!mobileMenuOpen)}>
            {mobileMenuOpen ? <X /> : <Menu />}
          </button>
        </div>
        {mobileMenuOpen && (
          <div className={`absolute inset-x-0 top-full border-b border-white/10 bg-black px-4 pb-4 pt-3 ${narrowOnly} text-sm font-medium max-h-[calc(100dvh-4rem-env(safe-area-inset-top))] overflow-y-auto overscroll-contain`} style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
            {currentUser ? (
              <div className="mb-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-400/20 text-lime-400">
                    <UserIcon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-black text-white">{currentUser.display_name}</div>
                    <div className="break-all text-[11px] text-zinc-500">{currentUser.email}</div>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {([
                    ['library', t('drop.library'), Library],
                    ['account', t('drop.account'), Settings],
                  ] as const).map(([tab, label, Icon]) => (
                    <button
                      key={tab}
                      onClick={() => goTo(tab)}
                      className={`flex min-w-0 flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs font-bold transition ${navColor(tab, activeTab)}`}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="max-w-full truncate">{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mb-3 grid grid-cols-2 gap-2">
                <button onClick={() => goTo('login')} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 font-bold text-white">{t('nav.login')}</button>
                <button onClick={() => goTo('register')} className="rounded-xl bg-lime px-3 py-2.5 font-bold text-ink">{t('nav.register')}</button>
              </div>
            )}

            <div className="flex flex-col gap-1">
              {([
                ['play', t('nav.play'), Clapperboard],
                ['scenes', t('nav.scenes'), Film],
                ['dubs', t('nav.dubs'), PlaySquare],
                ['daily', t('nav.daily'), Trophy],
              ] as const).map(([tab, label, Icon]) => (
                <button
                  key={tab}
                  onClick={() => goTo(tab)}
                  aria-current={activeTab === tab ? 'page' : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left font-semibold transition ${navColor(tab, activeTab)}`}
                >
                  <Icon className={`h-4 w-4 ${activeTab === tab ? '' : NAV_COLORS[tab].icon}`} />
                  {label}
                </button>
              ))}
            </div>

            {isAdmin && (
              <div className="mt-3 border-t border-white/10 pt-3">
                <div className="px-3 pb-1 text-[10px] font-black uppercase tracking-widest text-zinc-600">{t('nav.admin_section')}</div>
                {([
                  ['admin', t('nav.moderation_panel'), Shield],
                  ['admin_ops', t('nav.system_status'), Activity],
                ] as const).map(([tab, label, Icon]) => (
                  <button
                    key={tab}
                    onClick={() => goTo(tab)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left font-semibold transition ${activeTab === tab ? 'bg-violet-500/20 text-violet-200' : 'text-violet-300 hover:bg-white/5'}`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
            )}

            {!beta && (
              <button onClick={() => goTo('membership')} className="mt-3 flex w-full items-center gap-2 rounded-xl border border-lime/25 bg-lime/10 px-3 py-2.5 font-bold text-lime"><Crown className="h-4 w-4" /> {currentUser?.has_active_vip ? t('nav.vip_active') : t('vip.button')}</button>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
              <button onClick={() => setLanguage(language === 'TR' ? 'EN' : 'TR')} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-zinc-300" aria-label={language === 'TR' ? 'Switch to English' : 'Türkçeye geç'}>
                <Globe className="h-4 w-4" /> {language === 'TR' ? 'TR · EN' : 'EN · TR'}
              </button>
              {canInstall && (
                <button onClick={() => { void handleInstall(); setMobileMenuOpen(false) }} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-zinc-300">
                  <Download className="h-4 w-4" /> {t('pwa.install')}
                </button>
              )}
              {import.meta.env.VITE_SOCIAL_DISCORD_URL && (
                <button onClick={() => window.open(import.meta.env.VITE_SOCIAL_DISCORD_URL, '_blank', 'noopener,noreferrer')} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-zinc-300">
                  <MessageSquare className="h-4 w-4" /> Discord
                </button>
              )}
              {currentUser && (
                <button onClick={() => { void handleLogout(); setMobileMenuOpen(false) }} className="ml-auto flex items-center gap-1.5 rounded-lg px-3 py-2 text-zinc-400 hover:text-white">
                  <LogOut className="h-4 w-4" /> {t('drop.logout')}
                </button>
              )}
            </div>
          </div>
        )}
      </nav>
      {mobileMenuOpen && (
        // Dims the page behind the menu; a tap outside closes it.
        <div className={`fixed inset-0 z-40 bg-black/60 ${narrowOnly}`} onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />
      )}
    </>
  )
}
