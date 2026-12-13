import { usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

/**
 * Kaydedilmemiş iş varken ekrandan çıkmadan önce sorar (geri tuşu, geri kaydırma ve üstteki
 * geri düğmesi). Taslak yalnızca ekranda tutulur; çıkınca metinler ve ses kayıtları kaybolur.
 */
export function useDraftGuard(hasDraft: boolean, message: string) {
  const [leaving, setLeaving] = useState(false);
  usePreventRemove(hasDraft && !leaving, ({ repeat }) => {
    Alert.alert('Çıkılsın mı?', message, [
      { text: 'Kal', style: 'cancel' },
      { text: 'Çık', style: 'destructive', onPress: () => { setLeaving(true); repeat(); } },
    ], { cancelable: true });
  });
}
