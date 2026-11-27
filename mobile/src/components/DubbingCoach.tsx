import { Pressable, StyleSheet, Text, View } from 'react-native';

import { theme } from '@/constants/app-theme';

type DubbingCoachProps = {
  recordingDuration: number;
  slotDuration: number;
  onFit?: () => void;
};

export function DubbingCoach({ recordingDuration, slotDuration, onFit }: DubbingCoachProps) {
  if (recordingDuration <= 0 || slotDuration <= 0) return null;

  const difference = recordingDuration - slotDuration;
  const score = Math.max(0, Math.round(100 - (Math.abs(difference) / slotDuration) * 100));
  const isClose = Math.abs(difference) <= Math.max(0.2, slotDuration * 0.1);
  const message = isClose
    ? 'Zamanlama çok iyi. Replik ayrılan aralığa uyuyor.'
    : difference > 0
      ? `Kayıt ${difference.toFixed(1)} sn uzun. Biraz daha hızlı oku veya aralığı uzat.`
      : `Kayıt ${Math.abs(difference).toFixed(1)} sn kısa. Daha doğal bir tempo için biraz yavaşlat.`;

  return (
    <View style={[styles.card, isClose && styles.cardSuccess]}>
      <View style={styles.header}>
        <Text style={styles.title}>Dublaj Koçu</Text>
        <Text style={[styles.score, isClose && styles.scoreSuccess]}>%{score} uyum</Text>
      </View>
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
  card: { marginTop: 9, padding: 11, gap: 8, borderRadius: 12, borderWidth: 1, borderColor: '#92400e', backgroundColor: '#2d1b08' },
  cardSuccess: { borderColor: '#3f6212', backgroundColor: theme.greenDark },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { color: theme.text, fontSize: 12, fontWeight: '900' },
  score: { color: '#fcd34d', fontSize: 12, fontWeight: '900', fontVariant: ['tabular-nums'] },
  scoreSuccess: { color: theme.green },
  track: { height: 5, overflow: 'hidden', borderRadius: 3, backgroundColor: theme.border },
  fill: { height: '100%', borderRadius: 3, backgroundColor: theme.green },
  message: { color: theme.muted, fontSize: 12, lineHeight: 17 },
  button: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 9, backgroundColor: theme.green },
  buttonText: { color: theme.background, fontSize: 12, fontWeight: '900' },
});
