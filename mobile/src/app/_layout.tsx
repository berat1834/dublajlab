import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';

import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { AuthProvider } from '@/context/AuthContext';
import { NetworkProvider, OfflineBanner } from '@/context/NetworkContext';
import { store } from '@/store';

export default function RootLayout() {
  return (
    <AppErrorBoundary>
      <Provider store={store}>
        <SafeAreaProvider>
          <NetworkProvider>
            <AuthProvider>
              <StatusBar style="light" />
              <OfflineBanner />
              <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="scene/[id]" />
              <Stack.Screen name="dub/[id]" />
              <Stack.Screen name="upload" />
              <Stack.Screen name="camera" />
              <Stack.Screen name="recording-map" />
              <Stack.Screen name="coach-history" />
              <Stack.Screen name="oauth-callback" />
              <Stack.Screen name="profile" />
              <Stack.Screen name="membership" />
              <Stack.Screen name="help" />
              <Stack.Screen name="legal/[page]" />
              <Stack.Screen name="preview/[feature]" />
              </Stack>
            </AuthProvider>
          </NetworkProvider>
        </SafeAreaProvider>
      </Provider>
    </AppErrorBoundary>
  );
}
