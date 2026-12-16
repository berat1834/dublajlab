import Ionicons from '@expo/vector-icons/Ionicons';
import * as Device from 'expo-device';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { theme } from '@/constants/app-theme';

const BROKEN_TOUCH_TEST_MODELS = new Set(['SM-A320F']);

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const needsRaisedNavigation = BROKEN_TOUCH_TEST_MODELS.has((Device.modelName || '').toUpperCase());
  const bottomTouchOffset = needsRaisedNavigation ? Math.max(insets.bottom, 56) : Math.max(insets.bottom, 8);
  const contentBottomOffset = bottomTouchOffset + 88;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.green,
        tabBarInactiveTintColor: theme.muted,
        tabBarStyle: {
          backgroundColor: theme.surface,
          bottom: bottomTouchOffset,
          borderColor: theme.border,
          borderRadius: 20,
          borderTopColor: theme.border,
          borderWidth: 1,
          height: 72,
          left: 0,
          marginHorizontal: 12,
          overflow: 'hidden',
          position: 'absolute',
          right: 0,
        },
        tabBarItemStyle: { paddingVertical: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700', paddingBottom: 3 },
        sceneStyle: { backgroundColor: theme.background, paddingBottom: contentBottomOffset },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Sahneler', tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? 'film' : 'film-outline'} color={String(color)} size={21} /> }} />
      <Tabs.Screen name="community" options={{ title: 'Dublajlar', tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? 'mic-circle' : 'mic-circle-outline'} color={String(color)} size={23} /> }} />
      <Tabs.Screen name="daily" options={{ title: 'Görevler', tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? 'calendar' : 'calendar-outline'} color={String(color)} size={21} /> }} />
      <Tabs.Screen name="library" options={{ title: 'K\u00fct\u00fcphanem', tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? 'folder-open' : 'folder-open-outline'} color={String(color)} size={22} /> }} />
      <Tabs.Screen name="account" options={{ title: 'Hesab\u0131m', tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? 'person-circle' : 'person-circle-outline'} color={String(color)} size={23} /> }} />
    </Tabs>
  );
}
