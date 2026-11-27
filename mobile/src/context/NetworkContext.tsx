import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { StyleSheet, Text, View } from 'react-native';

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
  if (isOnline) return null;
  return <View accessibilityRole="alert" style={styles.banner}>
    <Text style={styles.text}>Çevrimdışısın · Önceden açılan sahneler kullanılabilir; kütüphane ve diğer çevrimiçi işlemler bağlantı gelince yenilenir.</Text>
  </View>;
}

const styles = StyleSheet.create({
  banner: { backgroundColor: '#fcd34d', paddingHorizontal: 14, paddingVertical: 8 },
  text: { color: '#291800', textAlign: 'center', fontSize: 12, lineHeight: 17, fontWeight: '800' },
});
