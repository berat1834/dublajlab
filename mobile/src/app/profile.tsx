import { router } from 'expo-router';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ActionButton, BackBar, BrandHeader, EmptyState, Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';
import { useAuth } from '@/context/AuthContext';
import { useBeta } from '@/lib/use-beta';

export default function ProfileScreen() {
  const { beta } = useBeta();
  const { user, loading } = useAuth();

  if (!user) {
    return (
      <Screen>
        <BackBar label="Hesabım" fallback="/(tabs)/account" />
        <EmptyState
          loading={loading}
          icon="person-circle-outline"
          title="Profilin için giriş yap"
          message="Herkese açık profil görünümünü görmek için hesabına giriş yap."
          actionLabel="Hesabıma git"
          onAction={() => router.navigate('/account')}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <BackBar label="Hesabım" fallback="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content}>
        <BrandHeader eyebrow="Profilim" title="Herkese açık görünüm" />
        <View style={styles.profile}>
          {user.avatar_url ? (
            <Image source={{ uri: user.avatar_url }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.initial}>{user.display_name.charAt(0).toLocaleUpperCase('tr-TR')}</Text>
            </View>
          )}
          <Text style={styles.name}>{user.display_name}</Text>
          <Text style={styles.tier}>{beta ? 'Beta' : user.has_active_vip ? 'VIP' : 'Ücretsiz'} · DublajLab</Text>
        </View>
        <View style={styles.preview}>
          <Text style={styles.previewTitle}>Dublajların</Text>
          <Text style={styles.previewCopy}>
            Yaptığın dublajlar Kütüphanem’de saklanır. Oradan izleyebilir, indirebilir ve herkese açabilirsin.
          </Text>
          <ActionButton label="Kütüphanem" onPress={() => router.navigate('/library')} />
        </View>
        <View style={styles.edit}><ActionButton label="Profili düzenle" onPress={() => router.dismissTo({ pathname: '/account', params: { edit: String(Date.now()) } })} /></View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Küçük ekranda son buton da ekranın altından rahatça yukarı kayabilsin.
  content: { paddingBottom: 96 },
  profile: { alignItems: 'center', paddingHorizontal: 20, paddingVertical: 28, borderBottomWidth: 1, borderBottomColor: theme.border },
  avatar: { width: 80, height: 80, borderRadius: 22 },
  avatarFallback: { width: 80, height: 80, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: theme.greenDark },
  initial: { color: theme.green, fontSize: 30, fontWeight: '900' },
  name: { color: theme.text, fontSize: 26, fontWeight: '900', marginTop: 15 },
  tier: { color: theme.muted, marginTop: 4 },
  preview: { margin: 20, padding: 22, alignItems: 'center', gap: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.border, borderRadius: 20 },
  edit: { marginHorizontal: 20 },
  badge: { color: '#fcd34d', fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  previewTitle: { color: theme.text, fontSize: 19, fontWeight: '900', textAlign: 'center' },
  previewCopy: { color: theme.muted, lineHeight: 21, textAlign: 'center', marginBottom: 6 },
});
