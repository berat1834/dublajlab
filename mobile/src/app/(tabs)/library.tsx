import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, RefreshControl, Share, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as Sharing from 'expo-sharing';

import { BrandHeader, EmptyState, Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';
import { useAuth } from '@/context/AuthContext';
import { api, videoSource, WEB_BASE_URL } from '@/lib/api';
import type { DubbingExport, DubbingProject } from '@/types';
import { usePullRefresh } from '@/lib/use-pull-refresh';
import { useTermsGate } from '@/lib/use-terms-gate';

function ProjectVideo({ uri, token }: { uri: string; token: string }) {
  const player = useVideoPlayer(videoSource(uri, token));
  return <VideoView player={player} style={styles.video} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} />;
}

export default function LibraryScreen() {
  const { user, token } = useAuth();
  const ensureTerms = useTermsGate();
  const [projects, setProjects] = useState<DubbingProject[]>([]);
  const [exports, setExports] = useState<DubbingExport[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const exportsByProject = useMemo(() => new Map(exports.map((item) => [item.project_id, item])), [exports]);
  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true); setError('');
    try {
      const [nextProjects, nextExports] = await Promise.all([api.projects(token), api.exports(token)]);
      setProjects(nextProjects); setExports(nextExports);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Dublajların şu an yüklenemedi. Dublajların silinmedi; bağlantını kontrol edip tekrar dene.'); }
    finally { setLoading(false); }
  }, [token]);
  const pullRefresh = usePullRefresh(load);

  useEffect(() => {
    // Refresh account-owned projects after native session changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const toggleVisibility = useCallback(async (project: DubbingProject) => {
    if (!token) return;
    const visibility = project.visibility === 'public' ? 'private' : 'public';
    const publish = async () => {
      try {
        const updated = await api.updateProject(project.id, { visibility }, token);
        setProjects((current) => current.map((item) => item.id === updated.id ? updated : item));
      } catch (reason) { Alert.alert('Değişiklik kaydedilemedi', reason instanceof Error ? reason.message : 'Tekrar dene.'); }
    };
    if (visibility === 'public') {
      if (!(await ensureTerms())) return;
      Alert.alert(
        'Herkese açılsın mı?',
        'Dublajlar sayfasında herkes izleyebilir ve bağlantısını paylaşabilir. Yalnızca paylaşma hakkın olan videoları aç.',
        [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Herkese aç', onPress: () => void publish() },
        ],
      );
      return;
    }
    await publish();
  }, [ensureTerms, token]);

  const remove = useCallback((project: DubbingProject) => {
    if (!token) return;
    Alert.alert('Dublajı sil', 'Bu dublajı silmek istediğine emin misin? Bu işlem geri alınamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => {
        try { await api.deleteProject(project.id, token); setProjects((current) => current.filter((item) => item.id !== project.id)); }
        catch (reason) { Alert.alert('Dublaj silinemedi', reason instanceof Error ? reason.message : 'Tekrar dene.'); }
      } },
    ]);
  }, [token]);

  const downloadAndShare = useCallback(async (project: DubbingProject, output: DubbingExport) => {
    if (!token || !output.download_url) return;
    setDownloadingId(project.id);
    try {
      const file = await api.downloadExport(output.download_url, `dublajlab-${project.id}.mp4`, token);
      if (!await Sharing.isAvailableAsync()) throw new Error('Bu cihazda dosya paylaşımı kullanılamıyor.');
      await Sharing.shareAsync(file.uri, { dialogTitle: `${project.title} videosunu kaydet veya paylaş`, mimeType: 'video/mp4' });
    } catch (reason) {
      Alert.alert('Video indirilemedi', reason instanceof Error ? reason.message : 'Tekrar dene.');
    } finally {
      setDownloadingId(null);
    }
  }, [token]);

  if (!user) return <Screen><EmptyState loading={false} icon="lock-closed-outline" title="Kütüphanem için giriş yap" message="Dublajların hesabında saklanır. Görmek için giriş yap." actionLabel="Hesabıma git" onAction={() => router.navigate('/account')} /></Screen>;

  return (
    <Screen>
      <FlatList
        data={projects}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl {...pullRefresh} />}
        contentContainerStyle={styles.content}
        ListHeaderComponent={<><BrandHeader eyebrow="Dublajlarım" title="Kütüphanem" /><Text style={styles.retentionNotice}>Yaptığın dublajlar burada saklanır. Her dublajın silineceği tarih altında yazar.</Text></>}
        ListEmptyComponent={<EmptyState loading={loading} icon={error ? 'cloud-offline-outline' : 'film-outline'} title={error ? 'Dublajların yüklenemedi' : 'Henüz dublajın yok'} message={error || 'Bir sahne seçip ilk dublajını oluştur.'} actionLabel={error ? 'Tekrar dene' : 'Sahnelere git'} onAction={error ? () => void load() : () => router.navigate('/')} />}
        renderItem={({ item }) => {
          const output = exportsByProject.get(item.id);
          const playable = output?.download_url || null;
          const isExpanded = expanded === item.id;
          const retentionLabel = output?.retention_expires_at
            ? `${new Date(output.retention_expires_at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })} tarihine kadar saklanır.`
            : output ? 'Saklama sonu belirtilmemiş.' : 'Video dosyası mevcut değil veya saklama süresi dolmuş.';
          // A dub hidden after a report is not on the Dubs page, whatever its visibility says.
          const isListed = item.visibility === 'public' && item.moderation_status === 'visible';
          const visibilityLabel = item.moderation_status !== 'visible' ? 'İnceleme sonucu gizlendi' : isListed ? 'Herkese açık' : 'Sadece sen görürsün';
          const statusLabel = item.status === 'completed' ? 'Tamamlandı' : item.status === 'processing' || item.status === 'queued' ? 'Hazırlanıyor…' : item.status === 'failed' ? 'Başarısız' : item.status;
          return <View style={styles.card}>
            <View style={styles.row}><View style={styles.flex}><Text style={styles.title}>{item.title}</Text><Text style={styles.meta}>{statusLabel} · {item.source_type === 'template' ? 'Hazır sahne' : 'Yüklenen video'}</Text></View><Text style={isListed ? styles.public : styles.private}>{visibilityLabel}</Text></View>
            <Text style={styles.meta}>{new Date(item.created_at).toLocaleDateString('tr-TR', { dateStyle: 'medium' })}</Text>
            {item.moderation_status !== 'visible' ? (
              <Pressable onPress={() => void Linking.openURL(`mailto:destek@dublajlab.com.tr?subject=${encodeURIComponent(`İçerik incelemesi ${item.id}`)}`)}>
                <Text style={styles.moderationNotice}>Bu dublaj inceleme sırasında topluluktan gizlendi. Yeniden inceleme için destek ekibine yaz.</Text>
              </Pressable>
            ) : null}
            {playable && isExpanded && token ? <ProjectVideo uri={playable} token={token} /> : null}
            {item.status === 'completed' ? <Text style={styles.retention}>{retentionLabel}</Text> : null}
            {!playable && item.status === 'completed' ? <Text style={styles.warning}>Video saklama süresi dolmuş veya dosya artık mevcut değil.</Text> : null}
            <View style={styles.actions}>
              {playable ? <Pressable style={styles.smallButton} onPress={() => setExpanded(isExpanded ? null : item.id)}><Text style={styles.smallText}>{isExpanded ? 'Kapat' : 'Oynat'}</Text></Pressable> : null}
              {output?.download_url ? <Pressable disabled={downloadingId === item.id} style={styles.smallButton} onPress={() => void downloadAndShare(item, output)}><Text style={styles.smallText}>{downloadingId === item.id ? 'Hazırlanıyor…' : 'İndir'}</Text></Pressable> : null}
              {playable && item.moderation_status === 'visible' ? <Pressable style={styles.smallButton} onPress={() => void toggleVisibility(item)}><Text style={styles.smallText}>{item.visibility === 'public' ? 'Gizle' : 'Herkese aç'}</Text></Pressable> : null}
              {/* Like the web: a public dub is shared as its Dubs page, which anyone can open. */}
              {isListed ? <Pressable style={styles.smallButton} onPress={() => void Share.share({ message: `${WEB_BASE_URL}/dublajlar?dub=${encodeURIComponent(item.id)}` })}><Text style={styles.smallText}>Paylaş</Text></Pressable> : null}
              <Pressable style={[styles.smallButton, styles.delete]} onPress={() => remove(item)}><Text style={styles.deleteText}>Sil</Text></Pressable>
            </View>
          </View>;
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 34 }, card: { marginHorizontal: 20, marginBottom: 12, padding: 16, gap: 12, backgroundColor: theme.surface, borderRadius: 20, borderWidth: 1, borderColor: theme.border },
  retentionNotice: { color: theme.muted, lineHeight: 19, marginHorizontal: 20, marginBottom: 14, fontSize: 12 },
  moderationNotice: { color: '#fbbf24', lineHeight: 19, fontSize: 12, textDecorationLine: 'underline' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' }, flex: { flex: 1 }, title: { color: theme.text, fontWeight: '900', fontSize: 17 }, meta: { color: theme.muted, marginTop: 5, fontSize: 12 },
  public: { color: theme.green, fontSize: 11, fontWeight: '900' }, private: { color: theme.muted, fontSize: 11, fontWeight: '900' }, video: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: 14 }, retention: { color: theme.muted, fontSize: 12, lineHeight: 18 },
  warning: { color: '#fbbf24', lineHeight: 19 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, smallButton: { flexGrow: 1, flexBasis: '45%', minWidth: 120, alignItems: 'center', paddingVertical: 11, paddingHorizontal: 8, borderRadius: 12, backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border }, smallText: { color: theme.text, fontWeight: '800', textAlign: 'center', fontSize: 12 }, delete: { borderColor: '#7f1d1d' }, deleteText: { color: '#fda4af', fontWeight: '800' },
});
