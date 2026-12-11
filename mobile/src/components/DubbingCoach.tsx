import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { theme } from '@/constants/app-theme';
import type { CoachResult, CoachScores } from '@/lib/coach/analysis';

const warning = '#fcd34d';

export function scoreColor(score: number) {
  if (score >= 85) return theme.green;
  if (score >= 60) return warning;
  return theme.danger;
}

export function DubbingCoachIntro({ onOpenHistory }: { onOpenHistory?: () => void }) {
  return (
    <View style={styles.intro}>
      <View style={styles.introHeader}>
        <Text style={styles.introTitle}>Dublaj Koçu</Text>
        {onOpenHistory ? (
          <Pressable accessibilityRole="button" onPress={onOpenHistory} hitSlop={8}>
            <Text style={styles.introLink}>Geçmişim ›</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.introText}>
        3-2-1 geri sayımından sonra konuş. Koç, mikrofon seviyesinden sesinin ne zaman başlayıp bittiğini
        ölçer ve videoya nasıl oturacağını puanlar: aralığa sığma, giriş zamanı, tempo ve ses seviyesi.
        Analiz tamamen telefonunda yapılır; denemeler yalnızca bu cihazda saklanır.
      </Text>
    </View>
  );
}

export function CoachCountdown({ value }: { value: number }) {
  return (
    <View style={styles.countdown} accessibilityLiveRegion="assertive">
      <Text style={styles.countdownValue}>{value > 0 ? value : 'Konuş!'}</Text>
      <Text style={styles.countdownHint}>Hazırlan, geri sayım bitince kayıt başlar</Text>
    </View>
  );
}

type LiveMeterProps = { elapsedSeconds: number; slotSeconds: number; levelDb: number | null };

/** Kayıt sırasında ~10 kez/sn güncellenir; memo ile yalnızca kendi prop'ları değişince çizilir. */
export const LiveCoachMeter = memo(function LiveCoachMeter({ elapsedSeconds, slotSeconds, levelDb }: LiveMeterProps) {
  const level = levelDb === null ? 0 : Math.min(1, Math.max(0, (levelDb + 60) / 60));
  const overrun = elapsedSeconds > slotSeconds;
  const progress = Math.min(1, elapsedSeconds / Math.max(0.1, slotSeconds));
  return (
    <View style={styles.live}>
      <View style={styles.liveRow}>
        <Text style={styles.liveLabel}>SES</Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(level * 100)}%`, backgroundColor: level > 0.95 ? theme.danger : theme.green }]} />
        </View>
      </View>
      <View style={styles.liveRow}>
        <Text style={styles.liveLabel}>SÜRE</Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(progress * 100)}%`, backgroundColor: overrun ? theme.danger : theme.purple }]} />
        </View>
      </View>
      <Text style={[styles.liveText, overrun && styles.liveTextDanger]}>
        {overrun
          ? `Süre doldu · fazlası videoda kesilecek (+${(elapsedSeconds - slotSeconds).toFixed(1)} sn)`
          : `● Kaydediliyor · ${elapsedSeconds.toFixed(1)} / ${slotSeconds.toFixed(1)} sn`}
      </Text>
    </View>
  );
});

/** Dalga formu: konuşma yeşil, aralık dışına taşıp kesilecek kısım kırmızı, sessizlik gri. */
export const CoachWaveform = memo(function CoachWaveform({ result, height = 44 }: { result: CoachResult; height?: number }) {
  const bars = useMemo(() => {
    const count = result.waveform.length;
    return result.waveform.map((value, index) => {
      const time = ((index + 0.5) / count) * result.recordingSeconds;
      const inSpeech = result.speechDetected && time >= result.speechStart && time <= result.speechEnd;
      const color = inSpeech ? (time > result.slotSeconds ? theme.danger : theme.green) : theme.border;
      return { key: index, height: Math.max(2, value * height), color };
    });
  }, [height, result]);
  const slotMarker = result.slotSeconds < result.recordingSeconds ? result.slotSeconds / result.recordingSeconds : null;

  return (
    <View style={[styles.wave, { height }]} accessibilityLabel="Kaydın dalga formu">
      {bars.map((bar) => <View key={bar.key} style={[styles.waveBar, { height: bar.height, backgroundColor: bar.color }]} />)}
      {slotMarker !== null ? <View style={[styles.slotMarker, { left: `${slotMarker * 100}%` }]} /> : null}
    </View>
  );
});

const SCORE_LABELS: { key: keyof CoachScores; label: string }[] = [
  { key: 'fit', label: 'Sığma' },
  { key: 'start', label: 'Giriş' },
  { key: 'tempo', label: 'Tempo' },
  { key: 'level', label: 'Ses' },
];

export function CoachScoreBars({ scores, compact = false }: { scores: CoachScores; compact?: boolean }) {
  return (
    <View style={compact ? styles.barsCompact : styles.bars}>
      {SCORE_LABELS.map(({ key, label }) => {
        const score = scores[key];
        if (score === null) return null;
        return (
          <View key={key} style={compact ? styles.barCompact : styles.barRow}>
            <Text style={styles.barLabel}>{label}</Text>
            <View style={styles.track}><View style={[styles.fill, { width: `${score}%`, backgroundColor: scoreColor(score) }]} /></View>
            {compact ? null : <Text style={styles.barValue}>{score}</Text>}
          </View>
        );
      })}
    </View>
  );
}

type ResultCardProps = {
  result: CoachResult;
  bestScore?: number;
  isPlaying?: boolean;
  onListen?: () => void;
};

export const CoachResultCard = memo(function CoachResultCard({ result, bestScore, isPlaying, onListen }: ResultCardProps) {
  const color = scoreColor(result.total);
  const isNewBest = bestScore !== undefined && result.total >= bestScore && result.total > 0;
  return (
    <View style={[styles.card, { borderColor: color }]}>
      <View style={styles.header}>
        <View style={styles.titleGroup}>
          <Text style={styles.title}>Dublaj Koçu</Text>
          <Text style={[styles.verdict, { color }]}>{result.verdict}</Text>
        </View>
        <View style={styles.scoreGroup}>
          <Text style={[styles.score, { color }]}>{result.total}</Text>
          <Text style={styles.scoreMax}>/100</Text>
        </View>
      </View>
      {isNewBest ? <Text style={styles.best}>★ Bu replikteki en iyi skorun</Text> : bestScore ? <Text style={styles.bestMuted}>En iyi skorun: {bestScore}</Text> : null}

      <CoachWaveform result={result} />
      <View style={styles.stats}>
        <Stat label="GİRİŞ" value={result.meteringAvailable ? `${result.speechStart.toFixed(1)} sn` : '—'} />
        <Stat label="KONUŞMA" value={`${result.speechSeconds.toFixed(1)} sn`} />
        <Stat label="HEDEF" value={`${result.slotSeconds.toFixed(1)} sn`} />
        <Stat label="KESİLEN" value={`${result.cutSeconds.toFixed(1)} sn`} danger={result.cutSeconds >= 0.15} />
      </View>

      <CoachScoreBars scores={result.scores} />

      <View style={styles.tips}>
        {result.tips.map((tip) => <Text key={tip} style={styles.tip}>• {tip}</Text>)}
      </View>
      {!result.meteringAvailable ? <Text style={styles.note}>Bu cihazda ses seviyesi ölçülemedi; yalnızca süre puanlandı.</Text> : null}
      {onListen ? (
        <Pressable accessibilityRole="button" style={styles.listen} onPress={onListen}>
          <Text style={styles.listenText}>{isPlaying ? '■ Durdur' : '▶ Kaydımı dinle'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

function Stat({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, danger && { color: theme.danger }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { marginBottom: 10, padding: 12, gap: 6, borderRadius: 12, borderWidth: 1, borderColor: theme.purple, backgroundColor: theme.surface },
  introHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  introTitle: { color: theme.purple, fontSize: 13, fontWeight: '900' },
  introLink: { color: theme.green, fontSize: 13, fontWeight: '900' },
  introText: { color: theme.muted, fontSize: 12, lineHeight: 18 },
  countdown: { alignItems: 'center', paddingVertical: 14, marginBottom: 10, borderRadius: 14, backgroundColor: '#1e1033', borderWidth: 1, borderColor: theme.purple },
  countdownValue: { color: theme.text, fontSize: 44, fontWeight: '900', fontVariant: ['tabular-nums'] },
  countdownHint: { color: theme.muted, fontSize: 12, marginTop: 2 },
  live: { gap: 7, marginBottom: 10, padding: 11, borderRadius: 12, backgroundColor: '#2a0e16', borderWidth: 1, borderColor: theme.danger },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveLabel: { width: 34, color: theme.muted, fontSize: 9, fontWeight: '900', letterSpacing: 0.7 },
  liveText: { color: '#fecdd3', fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  liveTextDanger: { color: theme.danger },
  card: { marginTop: 4, marginBottom: 10, padding: 12, gap: 9, borderRadius: 14, borderWidth: 1, backgroundColor: theme.surfaceRaised },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  titleGroup: { flex: 1, gap: 2 },
  title: { color: theme.text, fontSize: 12, fontWeight: '900' },
  verdict: { fontSize: 13, fontWeight: '800' },
  scoreGroup: { flexDirection: 'row', alignItems: 'baseline' },
  score: { fontSize: 30, fontWeight: '900', fontVariant: ['tabular-nums'] },
  scoreMax: { color: theme.muted, fontSize: 12, fontWeight: '800' },
  best: { color: theme.green, fontSize: 12, fontWeight: '900' },
  bestMuted: { color: theme.muted, fontSize: 12, fontWeight: '700' },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 2, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.25)' },
  waveBar: { flex: 1, borderRadius: 1 },
  slotMarker: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: theme.danger },
  stats: { flexDirection: 'row', gap: 6 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.2)' },
  statLabel: { color: theme.muted, fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  statValue: { color: theme.text, marginTop: 3, fontSize: 12, fontWeight: '900', fontVariant: ['tabular-nums'] },
  bars: { gap: 6 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barsCompact: { flexDirection: 'row', gap: 8 },
  barCompact: { flex: 1, gap: 3 },
  barLabel: { width: 42, color: theme.muted, fontSize: 10, fontWeight: '800' },
  barValue: { width: 26, textAlign: 'right', color: theme.text, fontSize: 11, fontWeight: '900', fontVariant: ['tabular-nums'] },
  track: { flex: 1, height: 6, overflow: 'hidden', borderRadius: 3, backgroundColor: theme.border },
  fill: { height: '100%', borderRadius: 3 },
  tips: { gap: 4 },
  tip: { color: theme.text, fontSize: 12, lineHeight: 18 },
  note: { color: theme.muted, fontSize: 11, fontStyle: 'italic' },
  listen: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: theme.purple },
  listenText: { color: theme.purple, fontSize: 12, fontWeight: '900' },
});
