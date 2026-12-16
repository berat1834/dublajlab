import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router, type Href } from 'expo-router';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ScenePoster } from '@/components/ScenePoster';
import { ActionButton, BrandHeader, EmptyState, Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';
import { useNetwork } from '@/context/NetworkContext';
import { api } from '@/lib/api';
import { cacheScenes, readCachedScenes } from '@/lib/scene-cache';
import { filterScenes, sceneCategories, type SceneSort } from '@/lib/scene-filter';
import type { VideoTemplate } from '@/types';
import { usePullRefresh } from '@/lib/use-pull-refresh';

export default function ScenesScreen() {
  const { isOnline } = useNetwork();
  const wasOnline = useRef(isOnline);
  const [templates, setTemplates] = useState<VideoTemplate[]>([]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SceneSort>('popular');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // useCallback prevents a new request callback on every render.
  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const remoteTemplates = await api.templates();
      setTemplates(remoteTemplates);
      // Cache writes are an optimization; a device-storage error must not hide fresh API data.
      await cacheScenes(remoteTemplates).catch(() => undefined);
    } catch (reason) {
      const cachedTemplates = await readCachedScenes().catch(() => []);
      if (cachedTemplates.length) {
        setTemplates(cachedTemplates);
        setNotice('Çevrimdışısın: son kaydedilen sahneler gösteriliyor.');
      } else {
        setError(reason instanceof Error ? reason.message : 'Sahneler alınamadı.');
      }
    } finally {
      setLoading(false);
    }
  }, []);
  const pullRefresh = usePullRefresh(loadTemplates);

  useEffect(() => {
    // Initial remote-data hydration is intentionally performed once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    if (isOnline && !wasOnline.current) void loadTemplates();
    wasOnline.current = isOnline;
  }, [isOnline, loadTemplates]);

  // useMemo recalculates the filtered order only when its inputs change.
  const categories = useMemo(() => sceneCategories(templates), [templates]);
  // Yenilenen katalogda artık olmayan bir kategori listeyi boş bırakmasın.
  const category = selectedCategory && categories.includes(selectedCategory) ? selectedCategory : null;
  const visibleTemplates = useMemo(() => filterScenes(templates, { query, category, sort }), [category, query, sort, templates]);
  const clearFilters = () => { setQuery(''); setSelectedCategory(null); };

  return (
    <Screen>
      <FlatList
        data={visibleTemplates}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl {...pullRefresh} />}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <>
            <BrandHeader eyebrow="DublajLab Mobile" title="Sahneni seç" />
            <View style={styles.uploadAction}><ActionButton label="Kendi videonu yükle" onPress={() => router.push('/upload' as Href)} /></View>
            <Text style={styles.lead}>Hazır bir sahne seç, repliklerini kaydet ve kendi dublajını oluştur.</Text>
            {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            <TextInput
              accessibilityLabel="Sahne ara"
              value={query}
              onChangeText={setQuery}
              placeholder="Sahne ara…"
              placeholderTextColor={theme.muted}
              style={styles.search}
            />
            {categories.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.categoryRow}>
                {[null, ...categories].map((item) => (
                  <Pressable
                    key={item ?? 'all'}
                    accessibilityRole="button"
                    accessibilityState={{ selected: category === item }}
                    onPress={() => setSelectedCategory(item)}
                    style={[styles.pill, category === item && styles.pillActive]}>
                    <Text style={[styles.pillText, category === item && styles.pillTextActive]}>{item ?? 'Tümü'}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <View style={styles.sortRow}>
              <Text style={styles.sortLabel}>Sırala</Text>
              {(['popular', 'short'] as const).map((mode) => (
                <Pressable key={mode} accessibilityRole="button" accessibilityState={{ selected: sort === mode }} hitSlop={8} onPress={() => setSort(mode)}>
                  <Text style={[styles.sortText, sort === mode && styles.pillTextActive]}>
                    {mode === 'popular' ? 'Önerilen' : 'En kısa'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        }
        ListEmptyComponent={
          <EmptyState
            loading={loading}
            icon="search-outline"
            title={error ? 'Sahneler yüklenemedi' : 'Sonuç bulunamadı'}
            message={error || 'Aramana uygun sahne bulunamadı. Farklı bir kelime deneyebilirsin.'}
            actionLabel={error ? 'Tekrar dene' : query || category ? 'Filtreleri temizle' : undefined}
            onAction={error ? () => void loadTemplates() : query || category ? clearFilters : undefined}
          />
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/scene/[id]', params: { id: item.id } })}
            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
            <ScenePoster videoUrl={item.video_url} />
            <View style={styles.cardBody}>
            <View style={styles.cardTop}>
              <Text style={styles.category}>{item.category}</Text>
              <Text style={styles.duration}>{item.duration_seconds.toFixed(0)} sn</Text>
            </View>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <Text style={styles.description} numberOfLines={2}>{item.description}</Text>
            <View style={styles.metaRow}>
              <Text style={styles.meta}>{item.lines.length} replik</Text>
              <Text style={styles.meta}>{item.play_count ?? 0} oynatma</Text>
            </View>
            <Text style={styles.open}>Sahneyi aç  →</Text>
            </View>
          </Pressable>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 30 },
  uploadAction: { marginHorizontal: 20, marginBottom: 14 },
  lead: { color: theme.muted, fontSize: 15, lineHeight: 22, paddingHorizontal: 20, marginBottom: 16 },
  notice: { color: '#fde68a', backgroundColor: '#3a2c08', borderColor: '#6b5310', borderWidth: 1, borderRadius: 14, marginHorizontal: 20, marginBottom: 14, padding: 12, lineHeight: 19 },
  search: { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, minHeight: 52, marginHorizontal: 20, paddingHorizontal: 16, fontSize: 15 },
  categoryRow: { gap: 9, paddingTop: 14, paddingHorizontal: 20 },
  sortRow: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingVertical: 14, paddingHorizontal: 20 },
  sortLabel: { color: theme.muted, fontSize: 13 },
  sortText: { color: theme.muted, fontWeight: '800' },
  pill: { paddingVertical: 9, paddingHorizontal: 16, borderRadius: 999, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  pillActive: { backgroundColor: theme.greenDark, borderColor: theme.green },
  pillText: { color: theme.muted, fontWeight: '700' },
  pillTextActive: { color: theme.green },
  card: { marginHorizontal: 20, marginBottom: 14, borderRadius: 20, overflow: 'hidden', backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  cardBody: { padding: 18 },
  cardPressed: { opacity: 0.75, transform: [{ scale: 0.99 }] },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 9 },
  category: { color: theme.green, fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 1 },
  duration: { color: theme.muted, fontWeight: '700' },
  cardTitle: { color: theme.text, fontSize: 20, fontWeight: '900', marginBottom: 7 },
  description: { color: theme.muted, lineHeight: 21 },
  metaRow: { flexDirection: 'row', gap: 16, marginTop: 15 },
  meta: { color: '#cbd5e1', fontSize: 12, fontWeight: '700' },
  open: { color: theme.green, fontWeight: '900', marginTop: 16 },
});
