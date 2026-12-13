import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type NetworkContextValue = { isOnline: boolean };
const NetworkContext = createContext<NetworkContextValue>({ isOnline: true });

export function NetworkProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => NetInfo.addEventListener((state) => {
    setIsOnline(state.isConnected !== false && state.isInternetReachable !== false);
  }), []);

  const value = useMemo(() => ({ isOnline }), [isOnline]);
  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export function useNetwork() {
  return useContext(NetworkContext);
}

export function OfflineBanner() {
  const { isOnline } = useNetwork();
  const { top } = useSafeAreaInsets();
  if (isOnline) return null;
  // Yazı, saat ve pil simgelerinin altında kalmasın.
  return <View accessibilityRole="alert" style={[styles.banner, { paddingTop: top + 8 }]}>
    <Text style={styles.text}>Çevrimdışısın · Önceden açılan sahneler kullanılabilir; kütüphane ve diğer çevrimiçi işlemler bağlantı gelince yenilenir.</Text>
  </View>;
}

const styles = StyleSheet.create({
  banner: { backgroundColor: '#fcd34d', paddingHorizontal: 14, paddingVertical: 8 },
  text: { color: '#291800', textAlign: 'center', fontSize: 12, lineHeight: 17, fontWeight: '800' },
});
