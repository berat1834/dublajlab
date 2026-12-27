import { useCallback, useRef } from 'react';
import { Alert, Platform } from 'react-native';
import { router } from 'expo-router';

import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { needsTerms, TERMS_VERSION } from '@/lib/terms';
import { getGuestTerms, setGuestTerms } from '@/lib/token-storage';

const MESSAGE = 'Devam etmek için Kullanım Koşulları’nı kabul etmen gerekiyor. Kısaca:\n\n• Kullanmak için en az 18 yaşında olmalısın.\n• Yalnızca kullanma hakkın olan videoları ve sesleri yükle.\n• Hakaret, taciz, nefret, cinsel içerik ve insanları kandıran taklitler yasak.\n• Kurallara uymayan içerik kaldırılır, hesap kapatılabilir.';

function ask(): Promise<boolean> {
  // Alert, tarayıcıda hiçbir şey göstermez.
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(MESSAGE));
  return new Promise((resolve) => {
    Alert.alert(
      'Önce koşulları kabul et',
      MESSAGE,
      [
        { text: 'Koşulları oku', onPress: () => { resolve(false); router.push({ pathname: '/legal/[page]', params: { page: 'terms' } }); } },
        { text: 'Vazgeç', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Kabul ediyorum', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Video yükleme, dublaj oluşturma, yayınlama ve yorumdan önce çağrılır; onay varsa hemen true döner. */
export function useTermsGate(): () => Promise<boolean> {
  const { user, token, refreshUser } = useAuth();
  // İkinci bir dokunuş aynı işi iki kez başlatmasın.
  const busy = useRef(false);

  return useCallback(async () => {
    if (busy.current) return false;
    busy.current = true;
    try {
      const signedIn = token ? user : null;
      const guestVersion = signedIn ? null : await getGuestTerms().catch(() => null);
      if (!needsTerms(signedIn, guestVersion)) return true;
      if (!(await ask())) return false;
      if (!signedIn || !token) {
        await setGuestTerms(TERMS_VERSION).catch(() => undefined);
        return true;
      }
      try {
        await api.acceptTerms(token);
      } catch (reason) {
        Alert.alert('Onayın kaydedilemedi', reason instanceof Error ? reason.message : 'Tekrar dene.');
        return false;
      }
      await refreshUser().catch(() => undefined);
      return true;
    } finally {
      busy.current = false;
    }
  }, [refreshUser, token, user]);
}
