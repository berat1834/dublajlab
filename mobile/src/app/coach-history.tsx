import { memo, useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View, type ListRenderItem } from 'react-native';
import { router } from 'expo-router';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';

import { CoachScoreBars, CoachWaveform, scoreColor } from '@/components/DubbingCoach';
import { EmptyState, Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';
import { MAX_STORED_ATTEMPTS, type CoachAttempt } from '@/lib/coach/history';
import { useAppDispatch, useAppSelector } from '@/store';
import { clearCoachHistory, loadCoachHistory, removeCoachAttempt, selectCoachHistory, selectCoachSummary, type CoachSummary } from '@/store/coachSlice';

const CHART_HEIGHT = 84;

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
}

function SummaryPanel({ summary }: { summary: CoachSummary }) {
  return (
    <View style={styles.summary}>
      <View style={styles.statRow}>
        <SummaryStat label="DENEME" value={String(summary.attempts)} />
        <SummaryStat label="ORTALAMA" value={String(summary.average)} color={scoreColor(summary.average)} />
        <SummaryStat label="EN İYİ" value={String(summary.best)} color={scoreColor(summary.best)} />
        <SummaryStat
          label="GELİŞİM"
          value={summary.improvement === null ? '—' : `${summary.improvement > 0 ? '+' : ''}${summary.improvement}`}
          color={summary.improvement === null ? theme.muted : summary.improvement >= 0 ? theme.green : theme.danger}
        />
      </View>
      {summary.improvement === null ? <Text style={styles.hint}>Gelişim, en az 6 denemeden sonra ilk 5 ve son 5 denemenin ortalaması karşılaştırılarak hesaplanır.</Text> : null}
      <Text style={styles.chartTitle}>Son {summary.trend.length} deneme</Text>
      <View style={styles.chart} accessibilityLabel={`Son denemelerin skorları: ${summary.trend.map((point) => point.total).join(', ')}`}>
        {summary.trend.map((point) => (
          <View key={point.id} style={styles.chartColumn}>
            <Text style={styles.chartValue}>{point.total}</Text>
            <View style={[styles.chartBar, { height: Math.max(3, (point.total / 100) * CHART_HEIGHT), backgroundColor: scoreColor(point.total) }]} />
          </View>
        ))}
      </View>
    </View>
  );
}

function SummaryStat({ label, value, color = theme.text }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </View>
  );
}

type AttemptRowProps = {
  attempt: CoachAttempt;
  isPlaying: boolean;
  onPlay: (attempt: CoachAttempt) => void;
  onDelete: (attempt: CoachAttempt) => void;
};

const AttemptRow = memo(function AttemptRow({ attempt, isPlaying, onPlay, onDelete }: AttemptRowProps) {
  const color = scoreColor(attempt.total);
  return (
    <View style={styles.row}>
      <View style={styles.rowHeader}>
        <View style={styles.rowCopy}>
          <Text style={styles.rowTitle} numberOfLines={1}>{attempt.templateTitle}</Text>
          <Text style={styles.rowDate}>{formatDate(attempt.createdAt)}</Text>
        </View>
        <View style={[styles.badge, { borderColor: color }]}><Text style={[styles.badgeText, { color }]}>{attempt.total}</Text></View>
      </View>
      <Text style={styles.rowLine} numberOfLines={2}>“{attempt.lineText}”</Text>
      <CoachWaveform result={attempt.result} height={30} />
      <CoachScoreBars scores={attempt.result.scores} compact />
      <Text style={styles.rowTip} numberOfLines={2}>{attempt.result.tips[0]}</Text>
      <View style={styles.rowActions}>
        {attempt.audioUri ? (
          <Pressable accessibilityRole="button" onPress={() => onPlay(attempt)} style={styles.action}>
            <Text style={styles.actionText}>{isPlaying ? '■ Durdur' : '▶ Dinle'}</Text>
          </Pressable>
        ) : <Text style={styles.noAudio}>Ses dosyası yok</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel="Denemeyi sil" onPress={() => onDelete(attempt)} style={styles.action}>
          <Text style={styles.deleteText}>Sil</Text>
        </Pressable>
      </View>
    </View>
  );
});

export default function CoachHistoryScreen() {
  const dispatch = useAppDispatch();
  const history = useAppSelector(selectCoachHistory);
  const summary = useAppSelector(selectCoachSummary);
  const player = useAudioPlayer(null);
  const playerStatus = useAudioPlayerStatus(player);
  const [playingId, setPlayingId] = useState<number | null>(null);
  const activeId = playerStatus.playing ? playingId : null;

  const reload = useCallback(() => { void dispatch(loadCoachHistory()); }, [dispatch]);
  // Ekran her açıldığında veritabanından taze okunur.
  useEffect(reload, [reload]);

  const play = useCallback((attempt: CoachAttempt) => {
    if (!attempt.audioUri) return;
    if (activeId === attempt.id) { player.pause(); return; }
    player.replace(attempt.audioUri);
    player.play();
    setPlayingId(attempt.id);
  }, [activeId, player]);

  const confirmDelete = useCallback((attempt: CoachAttempt) => {
    Alert.alert('Denemeyi sil', 'Bu deneme ve ses kaydı cihazdan silinecek.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: () => {
        if (activeId === attempt.id) player.pause();
        void dispatch(removeCoachAttempt(attempt.id));
      } },
    ]);
  }, [activeId, dispatch, player]);

  const confirmClear = useCallback(() => {
    Alert.alert('Geçmişi temizle', 'Bütün denemeler ve ses kayıtları bu cihazdan silinecek.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Hepsini sil', style: 'destructive', onPress: () => { player.pause(); void dispatch(clearCoachHistory()); } },
    ]);
  }, [dispatch, player]);

  const renderItem = useCallback<ListRenderItem<CoachAttempt>>(
    ({ item }) => <AttemptRow attempt={item} isPlaying={activeId === item.id} onPlay={play} onDelete={confirmDelete} />,
    [activeId, confirmDelete, play],
  );

  const header = (
    <View>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}><Text style={styles.back}>← Geri</Text></Pressable>
        {history.items.length ? <Pressable onPress={confirmClear} hitSlop={8}><Text style={styles.clear}>Temizle</Text></Pressable> : null}
      </View>
      <Text style={styles.eyebrow}>DUBLAJ KOÇU</Text>
      <Text style={styles.heading}>Koç geçmişim</Text>
      <Text style={styles.description}>
        Her deneme puanlarıyla birlikte telefonundaki SQLite veritabanına, ses kaydı da uygulama klasörüne yazılır.
        Sunucuya gönderilmez. En yeni {MAX_STORED_ATTEMPTS} deneme saklanır.
      </Text>
      {history.status === 'error' ? <Text style={styles.error}>{history.error}</Text> : null}
      {summary.attempts ? <SummaryPanel summary={summary} /> : null}
    </View>
  );

  return (
    <Screen>
      <FlatList
        data={history.items}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        extraData={activeId}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <EmptyState
            loading={history.status === 'loading' || history.status === 'idle'}
            icon="🎙"
            title="Henüz deneme yok"
            message="Bir sahnede replik kaydettiğinde koçun analizi burada birikir."
            actionLabel={history.status === 'error' ? 'Tekrar dene' : 'Sahnelere git'}
            onAction={history.status === 'error' ? reload : () => router.navigate('/(tabs)')}
          />
        }
        contentContainerStyle={styles.content}
        initialNumToRender={6}
        windowSize={7}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 45, gap: 11 },
  topBar: { minHeight: 42, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  back: { color: theme.green, fontWeight: '900', paddingVertical: 8 },
  clear: { color: theme.danger, fontWeight: '900', paddingVertical: 8 },
  eyebrow: { color: theme.purple, fontSize: 11, fontWeight: '900', letterSpacing: 1.4, marginTop: 10 },
  heading: { color: theme.text, fontSize: 30, fontWeight: '900', letterSpacing: -0.8, marginTop: 5 },
  description: { color: theme.muted, fontSize: 13, lineHeight: 19, marginTop: 8, marginBottom: 14 },
  error: { color: '#fecdd3', backgroundColor: '#3f1019', borderRadius: 14, padding: 13, marginBottom: 12 },
  summary: { padding: 14, gap: 10, borderRadius: 18, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, marginBottom: 6 },
  statRow: { flexDirection: 'row', gap: 6 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 11, backgroundColor: theme.surfaceRaised },
  statLabel: { color: theme.muted, fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  statValue: { marginTop: 3, fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
  hint: { color: theme.muted, fontSize: 11, lineHeight: 16 },
  chartTitle: { color: theme.text, fontSize: 12, fontWeight: '900' },
  chart: { height: CHART_HEIGHT + 18, flexDirection: 'row', alignItems: 'flex-end', gap: 5 },
  chartColumn: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 3 },
  chartValue: { color: theme.muted, fontSize: 9, fontWeight: '800', fontVariant: ['tabular-nums'] },
  chartBar: { width: '100%', borderRadius: 4 },
  row: { padding: 13, gap: 8, borderRadius: 16, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowCopy: { flex: 1 },
  rowTitle: { color: theme.text, fontSize: 15, fontWeight: '900' },
  rowDate: { color: theme.muted, fontSize: 11, marginTop: 2 },
  badge: { minWidth: 46, alignItems: 'center', paddingVertical: 6, borderRadius: 12, borderWidth: 1 },
  badgeText: { fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] },
  rowLine: { color: theme.text, fontSize: 13, lineHeight: 19, fontStyle: 'italic' },
  rowTip: { color: theme.muted, fontSize: 12, lineHeight: 17 },
  rowActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  action: { paddingVertical: 6, paddingHorizontal: 4 },
  actionText: { color: theme.purple, fontWeight: '900' },
  deleteText: { color: theme.danger, fontWeight: '900' },
  noAudio: { color: theme.muted, fontSize: 12 },
});
