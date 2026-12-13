import { useEffect, useState } from 'react';

import { api } from './api';

export type BetaState = {
  /** Beta açıkken VIP, fiyat ve üyelik sayfası gizlenir. Sunucu yanıtlayana kadar da gizlidir. */
  beta: boolean;
  dailyAiLimit: number;
};

const unknown: BetaState = { beta: true, dailyAiLimit: 3 };
let latest = unknown;

/** Ücretsiz beta ayarı (sunucuda BETA_ACCESS). Her ekran açılışında tazelenir. */
export function useBeta(): BetaState {
  const [state, setState] = useState(latest);
  useEffect(() => {
    let active = true;
    void api.demoPolicy().then((policy) => {
      latest = { beta: policy.beta_access === true, dailyAiLimit: policy.beta_daily_ai_limit ?? unknown.dailyAiLimit };
      if (active) setState(latest);
    }).catch(() => { /* Çevrimdışıyken son bilinen ayar kullanılır. */ });
    return () => { active = false; };
  }, []);
  return state;
}
