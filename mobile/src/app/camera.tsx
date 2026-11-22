import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
  type CameraType,
} from 'expo-camera';
import { useVideoPlayer, VideoView } from 'expo-video';

import { Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';
import { setPendingVideo, useAppDispatch } from '@/store';

function RecordedPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} style={styles.preview} nativeControls contentFit="contain" />;
}

export default function CameraScreen() {
  const dispatch = useAppDispatch();
  const cameraRef = useRef<CameraView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [microphonePermission, requestMicrophonePermission] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [recording, setRecording] = useState(false);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);

  const requestPermissions = async () => {
    const camera = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
    const microphone = microphonePermission?.granted ? microphonePermission : await requestMicrophonePermission();
    return camera.granted && microphone.granted;
  };

  const startRecording = async () => {
    if (!(await requestPermissions())) {
      Alert.alert('İzin gerekli', 'Video çekmek için kamera ve mikrofon izinlerini vermelisin.');
      return;
    }

    setRecording(true);
    try {
      const result = await cameraRef.current?.recordAsync({ maxDuration: 60 });
      if (result?.uri) setRecordedUri(result.uri);
    } catch (reason) {
      Alert.alert('Video çekilemedi', reason instanceof Error ? reason.message : 'Tekrar deneyin.');
    } finally {
      setRecording(false);
    }
  };

  const stopRecording = () => {
    cameraRef.current?.stopRecording();
  };

  const useVideo = () => {
    if (!recordedUri) return;
    dispatch(setPendingVideo({
      uri: recordedUri,
      name: `dublajlab-kamera-${Date.now()}.mp4`,
      mimeType: 'video/mp4',
      source: 'camera',
    }));
    router.replace('/upload');
  };

  if (!cameraPermission || !microphonePermission) {
    return <Screen><View style={styles.center}><Text style={styles.copy}>Kamera hazırlanıyor…</Text></View></Screen>;
  }

  if (!cameraPermission.granted || !microphonePermission.granted) {
    return <Screen><View style={styles.permissionCard}>
      <Text style={styles.title}>Kamera ve mikrofon izni</Text>
      <Text style={styles.copy}>Uygulama içinde sesli video çekebilmek için iki izin de gereklidir.</Text>
      <Pressable style={[styles.primaryButton, styles.permissionButton]} onPress={() => void requestPermissions()}><Text style={styles.primaryText}>İzinleri ver</Text></Pressable>
      <Pressable style={[styles.secondaryButton, styles.permissionButton]} onPress={() => router.back()}><Text style={styles.secondaryText}>Geri dön</Text></Pressable>
    </View></Screen>;
  }

  return <Screen><View style={styles.container}>
    <View style={styles.topBar}>
      <Pressable style={styles.topButton} onPress={() => router.back()}><Text style={styles.topButtonText}>← Geri</Text></Pressable>
      {!recordedUri && !recording ? <Pressable style={styles.topButton} onPress={() => setFacing((current) => current === 'back' ? 'front' : 'back')}><Text style={styles.topButtonText}>Kamerayı çevir</Text></Pressable> : null}
    </View>

    {recordedUri ? <RecordedPreview uri={recordedUri} /> : <CameraView ref={cameraRef} style={styles.camera} mode="video" facing={facing} />}

    <View style={styles.controls}>
      {recordedUri ? <>
        <Pressable style={styles.secondaryButton} onPress={() => setRecordedUri(null)}><Text style={styles.secondaryText}>Yeniden çek</Text></Pressable>
        <Pressable style={styles.primaryButton} onPress={useVideo}><Text style={styles.primaryText}>Videoyu kullan</Text></Pressable>
      </> : recording ? (
        <Pressable style={[styles.recordButton, styles.stopButton]} onPress={stopRecording}><Text style={styles.recordText}>Kaydı bitir</Text></Pressable>
      ) : (
        <Pressable style={styles.recordButton} onPress={() => void startRecording()}><Text style={styles.recordText}>Video çek</Text></Pressable>
      )}
    </View>
    <Text style={styles.note}>En fazla 60 saniye · Ses videoya kaydedilir</Text>
  </View></Screen>;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  topButton: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 12, backgroundColor: theme.surfaceRaised },
  topButtonText: { color: theme.text, fontWeight: '900' },
  camera: { flex: 1, minHeight: 360, borderRadius: 22, overflow: 'hidden' },
  preview: { flex: 1, minHeight: 360, borderRadius: 22, backgroundColor: '#000' },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12 },
  recordButton: { minWidth: 150, alignItems: 'center', paddingHorizontal: 22, paddingVertical: 15, borderRadius: 999, backgroundColor: '#dc2626' },
  stopButton: { backgroundColor: '#7f1d1d' },
  recordText: { color: '#fff', fontWeight: '900' },
  primaryButton: { flex: 1, alignItems: 'center', padding: 14, borderRadius: 13, backgroundColor: theme.green },
  primaryText: { color: theme.background, fontWeight: '900' },
  secondaryButton: { flex: 1, alignItems: 'center', padding: 14, borderRadius: 13, backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border },
  secondaryText: { color: theme.text, fontWeight: '900' },
  note: { color: theme.muted, textAlign: 'center', fontSize: 12 },
  permissionCard: { margin: 20, padding: 20, gap: 14, borderRadius: 20, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  permissionButton: { flex: 0, width: '100%', minHeight: 52 },
  title: { color: theme.text, fontSize: 22, fontWeight: '900' },
  copy: { color: theme.muted, lineHeight: 21 },
});
