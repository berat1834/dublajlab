import { useCallback, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';

import { theme } from '@/constants/app-theme';
import { api } from '@/lib/api';
import type { WeeklyDub } from '@/types';

/** Günlük sekmesinin başındaki "Haftanın Dublajı"; yüklenemezse sekmenin kalanını bozmadan gizlenir. */
export function WeeklyDubCard({ token }: { token?: string | null }) {
  const [weekly, setWeekly] = useState<WeeklyDub | null>(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    api.weeklyDub(token).then((result) => { if (active) setWeekly(result); }).catch(() => { /* Çevrimdışıyken son bilinen kart kalır. */ });
    return () => { active = false; };
  }, [token]));

  if (!weekly) return null;
  const dub = weekly.dub;
  if (!dub) {
    return (
      <View style={styles.card}>
        <Text style={styles.eyebrow}>♛ Haftanın Dublajı</Text>
        <Text style={styles.title}>{weekly.hidden_by_block ? 'Bu haftanın dublajını yapan kişiyi engelledin' : 'Bu hafta henüz seçilmedi'}</Text>
        <Text style={styles.copy}>Dublajını herkese açık yap, beğeni ve yorum topla; gelecek haftanın dublajı seninki olabilir.</Text>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Haftanın Dublajı: ${dub.title}, izle`}
      style={({ pressed }) => [styles.card, styles.winner, pressed && styles.pressed]}
      onPress={() => router.push({ pathname: '/dub/[id]', params: { id: dub.project_id } } as unknown as Href)}>
      <Text style={styles.eyebrow}>♛ Haftanın Dublajı · {weekly.source === 'admin' ? 'Editörün seçimi' : 'Topluluğun seçimi'}</Text>
      <Text style={styles.title}>{dub.title}</Text>
      <Text style={styles.author}>@{dub.display_name}</Text>
      <Text style={styles.copy}>▶ {dub.view_count}   <Ionicons name="heart-outline" size={14} color={theme.muted} /> {dub.like_count}   <Ionicons name="chatbubble-outline" size={14} color={theme.muted} /> {dub.comment_count ?? 0}</Text>
      <Text style={styles.watch}>İzle →</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 20, marginBottom: 14, padding: 18, borderRadius: 20, gap: 7, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  winner: { borderColor: '#426715' },
  pressed: { opacity: 0.75 },
  eyebrow: { color: theme.green, fontSize: 12, fontWeight: '900' },
  title: { color: theme.text, fontSize: 19, fontWeight: '900' },
  author: { color: theme.purple, fontWeight: '700' },
  copy: { color: theme.muted, lineHeight: 21 },
  watch: { color: theme.green, fontWeight: '900', marginTop: 2 },
});
