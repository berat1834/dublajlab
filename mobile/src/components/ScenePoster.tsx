import { useState } from 'react';
import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

import { theme } from '@/constants/app-theme';
import { templateMediaUrl } from '@/lib/api';
import { scenePosterPath } from '@/lib/scene-filter';

/** Sahne kapağı. Diskte saklanır, çevrimdışıyken de görünür; yüklenemezse yer kaplamaz. */
export function ScenePoster({ videoUrl }: { videoUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  const path = scenePosterPath(videoUrl);
  if (!path || failed) return null;
  return (
    <Image
      source={templateMediaUrl(path)}
      style={styles.poster}
      contentFit="cover"
      contentPosition={{ left: '50%', top: '25%' }}
      cachePolicy="disk"
      accessible={false}
      onError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  poster: { width: '100%', aspectRatio: 16 / 8, backgroundColor: theme.surfaceRaised },
});
