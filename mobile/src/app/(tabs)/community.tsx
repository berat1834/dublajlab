import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';

import { ActionButton, BrandHeader, EmptyState, Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { blockChangeVersion } from '@/lib/block-changes';
import { appendUniqueDubs, PUBLIC_DUBS_PAGE_SIZE, refreshDubs } from '@/lib/public-dubs';
import type { DubSort, PublicDub } from '@/types';
import { usePullRefresh } from '@/lib/use-pull-refresh';

const SORTS: { key: DubSort; label: string }[] = [{ key: 'new', label: 'En yeni' }, { key: 'top', label: 'En beğenilen' }];

export default function CommunityScreen() {
  const { token } = useAuth();
  const [dubs, setDubs] = useState<PublicDub[]>([]);
  const [sort, setSort] = useState<DubSort>('new');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Server rows fetched so far; differs from dubs.length when a page repeats a dub.
  const nextOffset = useRef(0);
  const seenBlocks = useRef(blockChangeVersion());

  const loadDubs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const page = await api.publicDubs(token, 0, sort);
      setDubs(page);
      nextOffset.current = page.length;
      setHasMore(page.length === PUBLIC_DUBS_PAGE_SIZE);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Dublajlar alınamadı.');
    } finally {
      setLoading(false);
    }
  }, [sort, token]);
  const pullRefresh = usePullRefresh(loadDubs);

  const loadMore = useCallback(async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.publicDubs(token, nextOffset.current, sort);
      nextOffset.current += page.length;
      setDubs((current) => appendUniqueDubs(current, page));
      setHasMore(page.length === PUBLIC_DUBS_PAGE_SIZE);
    } catch (reason) {
      Alert.alert('Daha fazla dublaj yüklenemedi', reason instanceof Error ? reason.message : 'Tekrar dene.');
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, sort, token]);

  useEffect(() => {
    // Initial remote-data hydration is intentionally performed on dependency change.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDubs();
  }, [loadDubs]);

  // Dublaj ekranında beğeni ya da yorum değişmiş olabilir; dönünce sayılar sessizce yenilenir.
  useFocusEffect(useCallback(() => {
    // Biri engellendiyse ya da engeli kalktıysa liste baştan yüklenir; sayıları yenilemek yetmez.
    if (seenBlocks.current !== blockChangeVersion()) {
      seenBlocks.current = blockChangeVersion();
      void loadDubs();
      return;
    }
    let active = true;
    api.publicDubs(token, 0, sort).then((fresh) => { if (active) setDubs((current) => refreshDubs(current, fresh)); }).catch(() => { /* Liste eldeki haliyle kalır. */ });
    return () => { active = false; };
  }, [loadDubs, sort, token]));

  const totalReactions = useMemo(
    () => dubs.reduce((sum, dub) => sum + dub.like_count, 0),
    [dubs],
  );

  return (
    <Screen>
      <FlatList
        data={dubs}
        keyExtractor={(item) => item.project_id}
        refreshControl={<RefreshControl {...pullRefresh} />}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <>
            <BrandHeader eyebrow="Topluluk" title="Dublajlar" />
            {dubs.length ? (
              <View style={styles.summary}>
                <Text style={styles.summaryNumber}>{dubs.length}{hasMore ? '+' : ''}</Text>
                <Text style={styles.summaryLabel}>yayınlanan dublaj</Text>
                <Text style={styles.summaryNumber}>{totalReactions}</Text>
                <Text style={styles.summaryLabel}>toplam beğeni</Text>
              </View>
            ) : null}
            <View style={styles.sorts}>
              {SORTS.map(({ key, label }) => (
                <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: sort === key }} onPress={() => setSort(key)} style={[styles.sort, sort === key && styles.sortActive]}>
                  <Text style={[styles.sortText, sort === key && styles.sortTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </>
        }
        ListFooterComponent={
          hasMore && dubs.length ? (
            <View style={styles.footer}>
              {loadingMore
                ? <ActivityIndicator color={theme.green} />
                : <ActionButton label="Daha fazla yükle" onPress={() => void loadMore()} />}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <EmptyState
            loading={loading}
            icon="musical-notes-outline"
            title={error ? 'Dublajlar yüklenemedi' : 'İlk dublajı sen paylaş'}
            message={error || 'Dublajlar sayfasında henüz yayınlanmış bir video yok. Bir dublaj yapıp Kütüphanem’den herkese açık yapabilirsin.'}
            actionLabel={error ? 'Tekrar dene' : 'Sahnelere git'}
            onAction={error ? () => void loadDubs() : () => router.navigate('/')}
          />
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.author}>@{item.display_name}</Text>
            <View style={styles.reactionRow}>
              <Text style={styles.stats}>▶ {item.view_count}</Text>
              <Pressable
                accessibilityLabel={item.liked_by_me ? 'Beğeniyi kaldır' : 'Beğen'}
                onPress={async () => {
                  if (!token) {
                    router.navigate('/account');
                    return;
                  }
                  const liking = !item.liked_by_me;
                  setDubs((current) => current.map((dub) => dub.project_id === item.project_id ? { ...dub, liked_by_me: liking, like_count: Math.max(0, dub.like_count + (liking ? 1 : -1)) } : dub));
                  try { await api.likeDub(item.project_id, liking, token); } catch (reason) { Alert.alert('Beğeni güncellenemedi', reason instanceof Error ? reason.message : 'Tekrar dene.'); void loadDubs(); }
                }}>
                <Text style={[styles.like, item.liked_by_me && styles.liked]}><Ionicons name={item.liked_by_me ? 'heart' : 'heart-outline'} size={15} color={item.liked_by_me ? '#fb7185' : theme.muted} /> {item.like_count}</Text>
              </Pressable>
              <Text style={styles.stats} accessibilityLabel={`${item.comment_count ?? 0} yorum`}><Ionicons name="chatbubble-outline" size={14} color={theme.muted} /> {item.comment_count ?? 0}</Text>
            </View>
            {item.top_comment ? (
              <View style={styles.topComment}>
                <Text style={styles.topCommentText} numberOfLines={2}><Text style={styles.topCommentAuthor}>{item.top_comment.display_name}</Text> {item.top_comment.body}</Text>
                {item.top_comment.like_count > 0 ? <Text style={styles.topCommentLikes}><Ionicons name="heart-outline" size={12} color={theme.muted} /> {item.top_comment.like_count}</Text> : null}
              </View>
            ) : null}
            <ActionButton label="İzle, yorumla ve paylaş" onPress={() => router.push({ pathname: '/dub/[id]', params: { id: item.project_id } } as unknown as Href)} />
          </View>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 30 },
  footer: { marginHorizontal: 20, marginTop: 4, minHeight: 48, justifyContent: 'center' },
  summary: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 7, marginHorizontal: 20, marginBottom: 18, padding: 16, borderRadius: 18, backgroundColor: theme.greenDark },
  summaryNumber: { color: theme.green, fontSize: 21, fontWeight: '900' },
  summaryLabel: { color: '#d9f99d', marginRight: 10 },
  card: { marginHorizontal: 20, marginBottom: 12, gap: 10, padding: 18, borderRadius: 20, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  title: { color: theme.text, fontSize: 19, fontWeight: '900' },
  author: { color: theme.purple, fontWeight: '700' },
  stats: { color: theme.muted, marginBottom: 4 },
  reactionRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  sorts: { flexDirection: 'row', gap: 8, marginHorizontal: 20, marginBottom: 16 },
  sort: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
  sortActive: { borderColor: theme.green, backgroundColor: theme.greenDark },
  sortText: { color: theme.muted, fontWeight: '800', fontSize: 13 },
  sortTextActive: { color: theme.green },
  topComment: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 13, backgroundColor: theme.surfaceRaised },
  topCommentText: { flex: 1, color: theme.muted, lineHeight: 19 },
  topCommentAuthor: { color: theme.text, fontWeight: '800' },
  topCommentLikes: { color: theme.muted, fontSize: 12, fontWeight: '800' },
  like: { color: theme.muted, fontWeight: '900', paddingVertical: 7 },
  liked: { color: '#fb7185' },
});
