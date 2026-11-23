import { WifiOff } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import { useOnlineStatus } from '../hooks/useOnlineStatus'

export function OfflineBanner() {
  const { t } = useLanguage()
  const online = useOnlineStatus()

  if (online) return null
  return (
    <div role="status" className="sticky top-0 z-[70] flex items-center justify-center gap-2 border-b border-amber-300/25 bg-amber-300 px-4 py-2 text-center text-xs font-bold text-black sm:text-sm">
      <WifiOff className="h-4 w-4 shrink-0" /> {t('network.offline')}
    </div>
  )
}
