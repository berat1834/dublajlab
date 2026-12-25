import { useEffect, useState } from 'react'
import { UserX } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import { getBlockedUsers, unblockUser, type BlockedUser } from '../lib/api'
import type { ToastKind } from './AppToast'

export function BlockedUsers({ onToast }: { onToast: (message: string, kind?: ToastKind) => void }) {
  const { t } = useLanguage()
  const [users, setUsers] = useState<BlockedUser[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    getBlockedUsers().then(setUsers).catch(() => setFailed(true))
  }, [])

  const unblock = async (user: BlockedUser) => {
    setBusyId(user.user_id)
    try {
      await unblockUser(user.user_id)
      setUsers((items) => items?.filter((item) => item.user_id !== user.user_id) ?? null)
      onToast(t('block.removed').replace('{name}', user.display_name), 'success')
    } catch {
      onToast(t('dubs.action_failed'), 'error')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0f0f0f] p-6">
      <h3 className="mb-2 flex items-center gap-2 text-lg font-bold text-white"><UserX className="h-5 w-5 text-lime-400" /> {t('block.list_title')}</h3>
      <p className="text-sm text-zinc-400">
        {t(failed ? 'block.list_error' : users?.length === 0 ? 'block.list_empty' : 'block.list_desc')}
      </p>
      {Boolean(users?.length) && (
        <ul className="mt-4 divide-y divide-white/5">
          {users?.map((user) => (
            <li key={user.user_id} className="flex items-center justify-between gap-4 py-3">
              <span className="min-w-0 break-words text-sm font-bold text-white">{user.display_name}</span>
              <button type="button" disabled={busyId === user.user_id} onClick={() => void unblock(user)} className="shrink-0 rounded-xl border border-white/15 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/5 disabled:opacity-50">
                {t('block.remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
