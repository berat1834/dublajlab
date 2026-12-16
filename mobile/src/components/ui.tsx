import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { useCallback, type ComponentProps, type PropsWithChildren, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { theme } from '@/constants/app-theme';
import { useNetwork } from '@/context/NetworkContext';

const brandMark = require('../../assets/images/brand-mark.png');

export function Screen({ children }: PropsWithChildren) {
  return <SafeAreaView style={styles.screen}>{children}</SafeAreaView>;
}

/**
 * Ekranın üstünde sabit duran geri çubuğu. Kaydırılan içeriğin dışına (ScrollView/FlatList'ten
 * önce) yerleştirilir; sayfa aşağı kaysa da görünür kalır. Geride sayfa yoksa (bildirim ya da
 * doğrudan bağlantıyla açıldıysa) `fallback` ekranına gider.
 */
export function BackBar({ label = 'Geri', fallback = '/(tabs)', right }: { label?: string; fallback?: Href; right?: ReactNode }) {
  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(fallback);
  }, [fallback]);
  return (
    <View style={styles.backBar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} sayfasına dön`}
        onPress={goBack}
        hitSlop={8}
        style={({ pressed }) => [styles.backBarButton, pressed && styles.backBarPressed]}>
        <View style={styles.backBarIcon}>
          <Ionicons name="chevron-back" color={theme.green} size={18} />
        </View>
        <Text style={styles.backBarText}>{label}</Text>
      </Pressable>
      {right ? <View style={styles.backBarRight}>{right}</View> : null}
    </View>
  );
}

export function BrandHeader({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <View style={styles.header}>
      <View style={styles.logo}><Image source={brandMark} style={styles.logoImage} accessibilityLabel="DublajLab" /></View>
      <View style={styles.headerCopy}>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text style={styles.title}>{title}</Text>
      </View>
    </View>
  );
}

type IconName = ComponentProps<typeof Ionicons>['name'];

export function EmptyState({
  loading,
  message,
  title,
  icon = 'mic-outline',
  actionLabel,
  onAction,
}: {
  loading: boolean;
  message: string;
  title?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.empty}>
      {loading ? (
        <ActivityIndicator color={theme.green} />
      ) : (
        <>
          <View style={styles.emptyIcon}><Ionicons name={icon} color={theme.green} size={30} /></View>
          {title ? <Text style={styles.emptyTitle}>{title}</Text> : null}
          <Text style={styles.emptyText}>{message}</Text>
          {actionLabel && onAction ? (
            <View style={styles.emptyAction}>
              <ActionButton label={actionLabel} onPress={onAction} />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

export function ActionButton({ label, onPress, disabled, requiresOnline = false }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  requiresOnline?: boolean;
}) {
  const { isOnline } = useNetwork();
  const unavailable = Boolean(disabled || (requiresOnline && !isOnline));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: unavailable }}
      disabled={unavailable}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, unavailable && styles.buttonDisabled]}>
      <Text style={[styles.buttonText, unavailable && styles.buttonTextDisabled]}>{requiresOnline && !isOnline ? 'İnternet bağlantısı gerekli' : label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  backBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, backgroundColor: theme.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
  backBarButton: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, paddingLeft: 5, paddingRight: 15, borderRadius: 21, backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border },
  backBarIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.greenDark },
  backBarPressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
  backBarText: { color: theme.text, fontWeight: '800', fontSize: 14 },
  backBarRight: { flexShrink: 1, alignItems: 'flex-end' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 },
  logo: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border },
  logoImage: { width: 36, height: 36 },
  headerCopy: { flex: 1 },
  eyebrow: { color: theme.green, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' },
  title: { color: theme.text, fontSize: 27, fontWeight: '900', letterSpacing: -0.7 },
  empty: { minHeight: 260, alignItems: 'center', justifyContent: 'center', padding: 28 },
  emptyIcon: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.greenDark, borderWidth: 1, borderColor: '#426715', marginBottom: 15 },
  emptyTitle: { color: theme.text, fontSize: 20, fontWeight: '900', textAlign: 'center', marginBottom: 7 },
  emptyText: { maxWidth: 300, color: theme.muted, textAlign: 'center', lineHeight: 22 },
  emptyAction: { width: '100%', maxWidth: 260, marginTop: 18 },
  button: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.green, paddingHorizontal: 18 },
  buttonPressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  buttonDisabled: { backgroundColor: '#33451f', borderWidth: 1, borderColor: '#4b632d' },
  buttonText: { color: '#071000', fontSize: 16, fontWeight: '900' },
  buttonTextDisabled: { color: '#9bb979' },
});
