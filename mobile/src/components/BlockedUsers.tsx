import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { theme } from '@/constants/app-theme';
import { api } from '@/lib/api';
import { noteBlockChange } from '@/lib/block-changes';
import type { BlockedUser } from '@/types';

/** Hesabım sayfasındaki "Engellediğin kullanıcılar" bölümü. */
export function BlockedUsers({ token }: { token: string }) {
  const [users, setUsers] = useState<BlockedUser[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    api.blockedUsers(token)
      .then((result) => { if (active) { setUsers(result); setFailed(false); } })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [token]));

  const unblock = async (user: BlockedUser) => {
    setBusyId(user.user_id);
    try {
      await api.unblockUser(user.user_id, token);
      noteBlockChange();
      setUsers((current) => current?.filter((item) => item.user_id !== user.user_id) ?? null);
    } catch (reason) {
      Alert.alert('Engel kaldırılamadı', reason instanceof Error ? reason.message : 'Tekrar dene.');
    } finally {
      setBusyId(null);
    }
  };

  const message = users === null
    ? (failed ? 'Liste yüklenemedi. Bağlantını kontrol edip sayfayı yeniden aç.' : 'Yükleniyor…')
    : users.length ? 'Bu kişilerin dublajlarını ve yorumlarını görmüyorsun.' : 'Kimseyi engellemedin.';

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Engellediğin kullanıcılar</Text>
      <Text style={styles.copy}>{message}</Text>
      {users?.map((user) => (
        <View key={user.user_id} style={styles.row}>
          <Text style={styles.name}>{user.display_name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`${user.display_name} için engeli kaldır`} disabled={busyId === user.user_id} onPress={() => void unblock(user)} style={[styles.button, busyId === user.user_id && styles.disabled]}>
            <Text style={styles.buttonText}>Engeli kaldır</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { margin: 20, marginTop: 8, padding: 18, gap: 13, backgroundColor: theme.surface, borderRadius: 22, borderWidth: 1, borderColor: theme.border },
  title: { color: theme.text, fontSize: 18, fontWeight: '900' },
  copy: { color: theme.muted, lineHeight: 22 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flex: 1, color: theme.text, fontWeight: '800' },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 13, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surfaceRaised },
  buttonText: { color: theme.text, fontWeight: '800' },
  disabled: { opacity: 0.55 },
});
