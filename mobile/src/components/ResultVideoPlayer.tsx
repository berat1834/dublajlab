import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

import { theme } from '@/constants/app-theme';
import { videoSource } from '@/lib/api';

function formatTime(seconds: number) {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safe / 60);
  const remainder = Math.floor(safe % 60);
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

export function ResultVideoPlayer({ uri, token }: { uri: string; token?: string | null }) {
  const player = useVideoPlayer(videoSource(uri, token), (instance) => {
    instance.timeUpdateEventInterval = 0.25;
  });
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekBarWidth, setSeekBarWidth] = useState(0);
  const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  useEffect(() => {
    const updateDuration = () => setDuration(player.duration);
    const timeSubscription = player.addListener('timeUpdate', ({ currentTime: nextTime }) => {
      setCurrentTime(nextTime);
      updateDuration();
    });
    const statusSubscription = player.addListener('statusChange', updateDuration);
    updateDuration();
    return () => {
      timeSubscription.remove();
      statusSubscription.remove();
    };
  }, [player]);

  const seekToX = (x: number) => {
    if (duration <= 0 || seekBarWidth <= 0) return;
    const nextTime = Math.min(1, Math.max(0, x / seekBarWidth)) * duration;
    player.seekBy(nextTime - player.currentTime);
    setCurrentTime(nextTime);
  };

  const seekBy = (seconds: number) => {
    const nextTime = Math.min(duration, Math.max(0, player.currentTime + seconds));
    player.seekBy(nextTime - player.currentTime);
    setCurrentTime(nextTime);
  };

  return <View>
    <VideoView player={player} style={styles.video} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} />
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Videonun konumu"
      accessibilityValue={{ min: 0, max: duration, now: currentTime, text: `${formatTime(currentTime)} / ${formatTime(duration)}` }}
      accessibilityActions={[{ name: 'increment', label: '5 saniye ileri' }, { name: 'decrement', label: '5 saniye geri' }]}
      onAccessibilityAction={(event) => seekBy(event.nativeEvent.actionName === 'increment' ? 5 : -5)}
      onLayout={(event) => setSeekBarWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => duration > 0}
      onMoveShouldSetResponder={() => duration > 0}
      onResponderGrant={(event) => seekToX(event.nativeEvent.locationX)}
      onResponderMove={(event) => seekToX(event.nativeEvent.locationX)}
      style={styles.seekBarTouch}
    >
      <View style={styles.seekBarTrack}>
        <View style={[styles.seekBarFill, { width: `${progress * 100}%` }]} />
        <View style={[styles.seekBarThumb, { left: `${progress * 100}%` }]} />
      </View>
    </View>
    <View style={styles.seekRow}>
      <Pressable style={styles.seekButton} onPress={() => seekBy(-10)}><Text style={styles.seekText}>-10 sn</Text></Pressable>
      <View style={styles.seekStatus}><Text style={styles.seekStatusText}>{formatTime(currentTime)} / {formatTime(duration)}</Text></View>
      <Pressable style={styles.seekButton} onPress={() => seekBy(10)}><Text style={styles.seekText}>+10 sn</Text></Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  video: { width: '100%', aspectRatio: 16 / 9, borderRadius: 18, backgroundColor: '#000', overflow: 'hidden' },
  seekBarTouch: { height: 32, justifyContent: 'center', marginTop: 4 },
  seekBarTrack: { height: 5, borderRadius: 3, backgroundColor: theme.border },
  seekBarFill: { height: 5, borderRadius: 3, backgroundColor: theme.green },
  seekBarThumb: { position: 'absolute', top: -5, width: 15, height: 15, marginLeft: -7, borderRadius: 8, backgroundColor: theme.green, borderWidth: 2, borderColor: theme.text },
  seekRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  seekButton: { paddingHorizontal: 10, paddingVertical: 9, borderRadius: 10, backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border },
  seekText: { color: theme.text, fontWeight: '900', fontSize: 12 },
  seekStatus: { flex: 1, alignItems: 'center' },
  seekStatusText: { color: theme.muted, fontVariant: ['tabular-nums'], fontSize: 12 },
});
