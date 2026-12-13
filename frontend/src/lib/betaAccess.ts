import { createContext, useContext } from 'react'

/**
 * Free beta (server setting BETA_ACCESS): AI voice is open to signed-in users
 * and VIP, prices and the membership page are hidden. `true` until the server
 * answers, so VIP offers never flash on screen and disappear.
 */
export const BetaAccessContext = createContext(true)

export function useBetaAccess(): boolean {
  return useContext(BetaAccessContext)
}
