import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { showPermissionAlert } from '@/lib/permission-alert';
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
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { CAMERA_VIDEO_BITRATE, CAMERA_VIDEO_QUALITY, formatClock, recordingLimits } from '@/lib/recording-limits';
import { useDraftGuard } from '@/lib/use-draft-guard';
import { setPendingVideo, useAppDispatch } from '@/store';
import type { DemoPolicy } from '@/types';

function RecordedPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} style={styles.preview} nativeControls contentFit="contain" />;
}

export default function CameraScreen() {
  const dispatch = useAppDispatch();
  const cameraRef = useRef<CameraView>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [microphonePermission, requestMicrophonePermission] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [guestPolicy, setGuestPolicy] = useState<DemoPolicy | null>(null);
  const { token } = useAuth();
  const limits = recordingLimits(Boolean(token), guestPolicy);
  const mounted = useRef(true);
  // Some phones never report "ready"; after a few seconds the button works anyway
  // (a failed take still shows a plain message).
  useEffect(() => {
    if (cameraReady || recordedUri) return;
    const fallback = setTimeout(() => setCameraReady(true), 5000);
    return () => clearTimeout(fallback);
  }, [cameraReady, recordedUri, facing]);

  useEffect(() => {
    mounted.current = true;
    void api.demoPolicy().then((policy) => { if (mounted.current) setGuestPolicy(policy); }).catch(() => { /* Çevrimdışıyken varsayılan sınırlar geçerlidir. */ });
    return () => { mounted.current = false; };
  }, []);

  useDraftGuard(recording || (Boolean(recordedUri) && !accepted), recording ? 'Çekim sürüyor. Çıkarsan video kaybolur.' : 'Çektiğin video henüz kullanılmadı. Çıkarsan kaybolur.');

  // Çıkış uyarısı kapandıktan sonra, kamerayı açan yükleme ekranına dönülür (ikinci bir kopyası açılmaz).
  useEffect(() => {
    if (accepted) router.dismissTo('/upload');
  }, [accepted]);

  const requestPermissions = async () => {
    const camera = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
    const microphone = microphonePermission?.granted ? microphonePermission : await requestMicrophonePermission();
    return camera.granted && microphone.granted;
  };

  const startRecording = async () => {
    if (!(await requestPermissions())) {
      showPermissionAlert('İzin gerekli', 'Video çekmek için kamera ve mikrofon izni gerekiyor.');
      return;
    }

    setElapsed(0);
    setRecording(true);
    try {
      const result = await cameraRef.current?.recordAsync({ ...limits, codec: 'avc1' });
      if (result?.uri && mounted.current) setRecordedUri(result.uri);
    } catch {
      if (mounted.current) Alert.alert('Video çekilemedi', 'Kamera şu an kayıt yapamadı. Biraz bekleyip tekrar dene.');
    } finally {
      if (mounted.current) setRecording(false);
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
    setAccepted(true);
  };

  if (!cameraPermission || !microphonePermission) {
    return <Screen><View style={styles.center}><Text style={styles.copy}>Kamera hazırlanıyor…</Text></View></Screen>;
  }

  if (!cameraPermission.granted || !microphonePermission.granted) {
    return <Screen><View style={styles.permissionCard}>
      <Text style={styles.title}>Kamera ve mikrofon izni</Text>
      <Text style={styles.copy}>Uygulama içinde sesli video çekebilmek için iki izin de gerekiyor.</Text>
      {/* After "Bir daha sorma" the system shows no question any more: only settings help. */}
      {cameraPermission.canAskAgain && microphonePermission.canAskAgain
        ? <Pressable style={[styles.primaryButton, styles.permissionButton]} onPress={() => void requestPermissions()}><Text style={styles.primaryText}>İzinleri ver</Text></Pressable>
        : <Pressable style={[styles.primaryButton, styles.permissionButton]} onPress={() => void Linking.openSettings()}><Text style={styles.primaryText}>Ayarları aç</Text></Pressable>}
      <Pressable style={[styles.secondaryButton, styles.permissionButton]} onPress={() => router.back()}><Text style={styles.secondaryText}>Geri dön</Text></Pressable>
    </View></Screen>;
  }

  return <Screen><View style={styles.container}>
    <View style={styles.topBar}>
      <Pressable style={styles.topButton} onPress={() => router.back()}><Text style={styles.topButtonText}>← Geri</Text></Pressable>
      {!recordedUri && !recording ? <Pressable style={styles.topButton} onPress={() => { setCameraReady(false); setFacing((current) => current === 'back' ? 'front' : 'back'); }}><Text style={styles.topButtonText}>Kamerayı çevir</Text></Pressable> : null}
    </View>

    {recordedUri ? <RecordedPreview uri={recordedUri} /> : <CameraView ref={cameraRef} style={styles.camera} mode="video" onCameraReady={() => setCameraReady(true)} onMountError={() => { setCameraReady(true); Alert.alert('Kamera açılamadı', 'Kamerayı başka bir uygulama kullanıyor olabilir. Kapatıp tekrar dene ya da galeriden video seç.'); }} facing={facing} videoQuality={CAMERA_VIDEO_QUALITY} videoBitrate={CAMERA_VIDEO_BITRATE} onRecordingProgress={({ duration }) => setElapsed(duration)} />}

    <View style={styles.controls}>
      {recordedUri ? <>
        <Pressable style={[styles.secondaryButton, styles.halfButton]} onPress={() => { setCameraReady(false); setRecordedUri(null); }}><Text style={styles.secondaryText}>Yeniden çek</Text></Pressable>
        <Pressable style={[styles.primaryButton, styles.halfButton]} onPress={useVideo}><Text style={styles.primaryText}>Videoyu kullan</Text></Pressable>
      </> : recording ? (
        <Pressable style={[styles.recordButton, styles.stopButton]} onPress={stopRecording}><Text style={styles.recordText}>Kaydı bitir · {formatClock(elapsed)} / {formatClock(limits.maxDuration)}</Text></Pressable>
      ) : (
        // Recording before the camera is ready fails silently on some phones.
        <Pressable style={[styles.recordButton, !cameraReady && { opacity: 0.5 }]} disabled={!cameraReady} onPress={() => void startRecording()}><Text style={styles.recordText}>{cameraReady ? 'Video çek' : 'Kamera açılıyor…'}</Text></Pressable>
      )}
    </View>
    <Text style={styles.note}>En fazla {limits.maxDuration} saniye · Ses videoya kaydedilir</Text>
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
  halfButton: { flex: 0, width: '48%' },
  permissionButton: { flex: 0, width: '100%', minHeight: 52 },
  title: { color: theme.text, fontSize: 22, fontWeight: '900' },
  copy: { color: theme.muted, lineHeight: 21 },
});
