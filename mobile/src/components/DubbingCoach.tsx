import { Pressable, StyleSheet, Text, View } from 'react-native';

import { theme } from '@/constants/app-theme';

type DubbingCoachProps = {
  recordingDuration: number;
  slotDuration: number;
  onFit?: () => void;
};

export function DubbingCoachIntro() {
  return (
    <View style={styles.intro}>
      <Text style={styles.introTitle}>Dublaj Koçu nasıl çalışır?</Text>
      <Text style={styles.introText}>Kaydı bitirdiğinde kayıt süresini repliğe ayrılan hedef süreyle karşılaştırır. Puan yalnızca zamanlama uyumunu gösterir; ses kalitesini veya telaffuzu değerlendirmez.</Text>
    </View>
  );
}

export function DubbingCoach({ recordingDuration, slotDuration, onFit }: DubbingCoachProps) {
  if (recordingDuration <= 0 || slotDuration <= 0) return null;

  const difference = recordingDuration - slotDuration;
  const score = Math.max(0, Math.round(100 - (Math.abs(difference) / slotDuration) * 100));
  const isClose = Math.abs(difference) <= Math.max(0.2, slotDuration * 0.1);
  const verdict = isClose ? 'Süre hedefe uyuyor' : difference > 0 ? 'Kayıt hedefi aşıyor' : 'Kayıt hedeften kısa';
  const message = isClose
    ? 'Zamanlama çok iyi. Replik ayrılan aralığa uyuyor.'
    : difference > 0
      ? `Kayıt ${difference.toFixed(1)} sn uzun. Biraz daha hızlı oku veya aralığı uzat.`
      : `Kayıt ${Math.abs(difference).toFixed(1)} sn kısa. Daha doğal bir tempo için biraz yavaşlat.`;

  return (
    <View style={[styles.card, isClose && styles.cardSuccess]}>
      <View style={styles.header}>
        <View style={styles.titleGroup}>
          <Text style={styles.title}>Dublaj Koçu · Zamanlama</Text>
          <Text style={[styles.verdict, isClose && styles.scoreSuccess]}>{verdict}</Text>
        </View>
        <Text style={[styles.score, isClose && styles.scoreSuccess]}>{score}/100</Text>
      </View>
      <View style={styles.stats}>
        <View style={styles.stat}><Text style={styles.statLabel}>KAYDIN</Text><Text style={styles.statValue}>{recordingDuration.toFixed(1)} sn</Text></View>
        <View style={styles.stat}><Text style={styles.statLabel}>HEDEF</Text><Text style={styles.statValue}>{slotDuration.toFixed(1)} sn</Text></View>
        <View style={styles.stat}><Text style={styles.statLabel}>FARK</Text><Text style={styles.statValue}>{Math.abs(difference).toFixed(1)} sn</Text></View>
      </View>
      <Text style={styles.barLabel}>Zamanlama uyumu</Text>
      <View style={styles.track}><View style={[styles.fill, { width: `${score}%` }]} /></View>
      <Text style={styles.message}>{message}</Text>
      {difference > 0 && onFit ? (
        <Pressable accessibilityRole="button" style={styles.button} onPress={onFit}>
          <Text style={styles.buttonText}>Aralığı kayda göre ayarla</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { marginBottom: 10, padding: 12, gap: 5, borderRadius: 12, borderWidth: 1, borderColor: theme.purple, backgroundColor: theme.surface },
  introTitle: { color: theme.purple, fontSize: 13, fontWeight: '900' },
  introText: { color: theme.muted, fontSize: 12, lineHeight: 18 },
  card: { marginTop: 9, padding: 11, gap: 8, borderRadius: 12, borderWidth: 1, borderColor: '#92400e', backgroundColor: '#2d1b08' },
  cardSuccess: { borderColor: '#3f6212', backgroundColor: theme.greenDark },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  titleGroup: { flex: 1, gap: 2 },
  title: { color: theme.text, fontSize: 12, fontWeight: '900' },
  verdict: { color: '#fcd34d', fontSize: 12, fontWeight: '800' },
  score: { color: '#fcd34d', fontSize: 17, fontWeight: '900', fontVariant: ['tabular-nums'] },
  scoreSuccess: { color: theme.green },
  stats: { flexDirection: 'row', gap: 6 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.2)' },
  statLabel: { color: theme.muted, fontSize: 9, fontWeight: '900', letterSpacing: 0.7 },
  statValue: { color: theme.text, marginTop: 3, fontSize: 13, fontWeight: '900', fontVariant: ['tabular-nums'] },
  barLabel: { color: theme.muted, fontSize: 10, fontWeight: '800' },
  track: { height: 5, overflow: 'hidden', borderRadius: 3, backgroundColor: theme.border },
  fill: { height: '100%', borderRadius: 3, backgroundColor: theme.green },
  message: { color: theme.muted, fontSize: 12, lineHeight: 17 },
  button: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 9, backgroundColor: theme.green },
  buttonText: { color: theme.background, fontSize: 12, fontWeight: '900' },
});
