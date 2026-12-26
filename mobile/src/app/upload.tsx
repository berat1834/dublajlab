import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, Vibration, View } from 'react-native';
import { showPermissionAlert } from '@/lib/permission-alert';
import type { ScrollViewInstance } from 'react-native';
import { router, type Href } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { AudioModule, setAudioModeAsync, useAudioPlayer, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';

import { ActionButton, BackBar, BrandHeader, Screen } from '@/components/ui';
import { DubResultActions } from '@/components/DubResultActions';
import { CoachCountdown, CoachResultCard, DubbingCoachIntro, LiveCoachMeter } from '@/components/DubbingCoach';
import { analyzeTake, type CoachResult, type LevelSample } from '@/lib/coach/analysis';
import { COACH_RECORDING_OPTIONS, COUNTDOWN_STEP_MS, METERING_INTERVAL_MS, VIBRATION_MS } from '@/lib/coach/recording';
import { ResultVideoPlayer } from '@/components/ResultVideoPlayer';
import { theme } from '@/constants/app-theme';
import { useAuth } from '@/context/AuthContext';
import { useNetwork } from '@/context/NetworkContext';
import { api, voicePreviewUrl } from '@/lib/api';
import { releaseExclusivePreview, toggleExclusivePreview } from '@/lib/exclusive-preview';
import { findTimingProblems, formatRange, formatSecond, MAX_LINE_CHARS, MAX_LINES, parseSeconds } from '@/lib/line-rules';
import { applySlots, findFreeSlot, fitLineTo, moveLineTo, shrinkLineTo } from '@/lib/line-timing';
import { notifyDubReady } from '@/lib/notifications';
import { uploadProgressLabel } from '@/lib/upload-progress';
import { useDraftGuard } from '@/lib/use-draft-guard';
import { useTermsGate } from '@/lib/use-terms-gate';
import { clearPendingVideo, useAppDispatch, useAppSelector, type PendingVideo } from '@/store';
import { COUNTDOWN_FROM } from '@/store/coachSlice';
import type { JobResponse, TimelineLine, UploadResponse, VoiceStyle } from '@/types';
import { useBeta } from '@/lib/use-beta';
import { checkJobWithRetry } from '@/lib/job-polling';

const DEFAULT_OPTIONS = { muteOriginalAudio: true, burnSubtitles: true, applyLipSync: false };
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const NEW_LINE_SECONDS = 2;
const firstLine = (duration: number): TimelineLine => ({ id: `line-${Date.now()}`, start: 0, end: Math.min(duration, NEW_LINE_SECONDS), text: '' });

function VoiceChoice({ styleId, label, selected, onSelect }: { styleId: VoiceStyle; label: string; selected: boolean; onSelect: () => void }) {
  const preview = useAudioPlayer(voicePreviewUrl(styleId));
  useEffect(() => () => releaseExclusivePreview(preview), [preview]);
  return <View style={[styles.voiceCard, selected && styles.voiceCardSelected]}>
    <Pressable style={styles.voiceSelect} onPress={onSelect}><Text style={styles.voiceChoiceText}>{selected ? '✓ ' : ''}{label}</Text></Pressable>
    <Pressable style={styles.voicePreview} onPress={() => toggleExclusivePreview(preview)}><Text style={styles.voicePreviewText}>▶ Dinle</Text></Pressable>
  </View>;
}

/** Kayıttaki konuşmanın bittiği an (+0,1 sn pay); ses seviyesi ölçülemediyse kaydın tamamı. */
function spokenSeconds(line: TimelineLine, take: { samples: LevelSample[]; seconds: number }) {
  const result = analyzeTake({ samples: take.samples, recordingSeconds: take.seconds, slotSeconds: Math.max(0.1, line.end - line.start), text: line.text });
  return result.speechDetected ? result.speechEnd + 0.1 : take.seconds;
}

/** "Şu anki an" butonu: video yukarıda kaldığı için alınacak saniyeyi butonun üstünde gösterir. */
function CurrentTimeButton({ player, label, onPress }: { player: VideoPlayer; label: string; onPress: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.round(player.currentTime * 10) / 10), 250);
    return () => clearInterval(timer);
  }, [player]);
  return <Pressable style={styles.startHere} accessibilityLabel={label} onPress={onPress}><Text style={styles.startHereText}>⌖ Şu anki an ({formatSecond(seconds)})</Text></Pressable>;
}

function DecimalTimeInput({ label, value, onCommit }: { label: string; value: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value));

  const commit = () => {
    const parsed = parseSeconds(draft);
    if (parsed !== null) {
      onCommit(parsed);
      setDraft(String(parsed));
    } else {
      setDraft(String(value));
    }
  };

  return <TextInput accessibilityLabel={label} keyboardType="decimal-pad" value={draft} onFocus={() => setDraft(String(value))} onChangeText={setDraft} onBlur={commit} style={styles.time} />;
}

function PendingVideoPreview({ uri }: { uri: string }) {
  const previewPlayer = useVideoPlayer(uri);
  return <VideoView player={previewPlayer} style={styles.draftVideo} nativeControls contentFit="contain" />;
}

export default function UploadStudioScreen() {
  const { beta, dailyAiLimit } = useBeta();
  const { token, user } = useAuth();
  const ensureTerms = useTermsGate();
  const { isOnline } = useNetwork();
  const dispatch = useAppDispatch();
  const pendingVideo = useAppSelector((state) => state.mediaDraft.pendingVideo);
  const recorder = useAudioRecorder(COACH_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, METERING_INTERVAL_MS);
  const samplesRef = useRef<LevelSample[]>([]);
  const alive = useRef(true);
  const countdownCancelledRef = useRef(false);
  const slotAlertedRef = useRef(false);
  const startingRef = useRef(false);
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const [localUri, setLocalUri] = useState<string | null>(null);
  const [upload, setUpload] = useState<UploadResponse | null>(null);
  const [lines, setLines] = useState<TimelineLine[]>([]);
  const [recordings, setRecordings] = useState<Record<string, string>>({});
  // Ham ölçümler saklanır; kullanıcı aralığı düzenledikçe koç puanı yeniden hesaplanır.
  const [takes, setTakes] = useState<Record<string, { samples: LevelSample[]; seconds: number }>>({});
  const [activeLine, setActiveLine] = useState<string | null>(null);
  // Geri sayım sürerken hangi replik için sayıldığı ve kalan değer.
  const [countdown, setCountdown] = useState<{ lineId: string; value: number } | null>(null);
  const [mode, setMode] = useState<'recording' | 'ai' | 'subtitles'>('recording');
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyle>('announcer');
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const [lipSyncEnabled, setLipSyncEnabled] = useState(false);
  const [job, setJob] = useState<JobResponse | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [lastCompletedSignature, setLastCompletedSignature] = useState<string | null>(null);
  const player = useVideoPlayer(localUri);
  const videoDuration = upload?.duration_seconds ?? 0;

  useEffect(() => {
    let active = true;
    void api.demoPolicy().then((policy) => {
      if (!active) return;
      setLipSyncEnabled(policy.lipsync_enabled);
      if (!policy.lipsync_enabled) setOptions((current) => current.applyLipSync ? { ...current, applyLipSync: false } : current);
    }).catch(() => { if (active) setLipSyncEnabled(false); });
    return () => { active = false; };
  }, []);

  const timingProblems = useMemo(() => findTimingProblems(lines, videoDuration), [lines, videoDuration]);
  const validLines = useMemo(() => lines.length > 0 && timingProblems.size === 0 && lines.every((line) =>
    (mode === 'recording' && !options.burnSubtitles) || Boolean(line.text.trim())
  ), [lines, mode, options.burnSubtitles, timingProblems]);
  const allRecorded = useMemo(() => validLines && lines.every((line) => recordings[line.id]), [lines, recordings, validLines]);
  const currentSignature = useMemo(() => JSON.stringify({
    mode,
    voiceStyle,
    lines,
    recordingUris: mode === 'recording' ? lines.map((line) => recordings[line.id] || null) : null,
    aiText: mode === 'ai' ? lines.map((line) => line.text).join('\n') : null,
    options,
  }), [lines, mode, options, recordings, voiceStyle]);
  const hasVip = Boolean(user?.has_active_vip);
  const canUseAi = Boolean(token) && (hasVip || beta);
  const ready = (mode === 'ai' ? Boolean(validLines && canUseAi) : mode === 'subtitles' ? Boolean(validLines) : allRecorded) && (job?.status !== 'completed' || currentSignature !== lastCompletedSignature);

  const uploadSelectedVideo = useCallback(async (asset: Pick<PendingVideo, 'uri' | 'name' | 'mimeType'>) => {
    if (!isOnline) {
      Alert.alert('İnternet bağlantısı gerekli', 'Video yüklemek için bağlantını kontrol et.');
      return;
    }
    if (!(await ensureTerms())) return;
    setBusy('Video güvenli biçimde yükleniyor…'); setError('');
    try {
      const next = await api.uploadFile(asset.uri, asset.name, asset.mimeType || 'video/mp4', token, (fraction) => setBusy(uploadProgressLabel(fraction)));
      setLocalUri(asset.uri); setUpload(next); setLines([firstLine(next.duration_seconds)]); setRecordings({}); setTakes({}); setJob(null); setLastCompletedSignature(null);
      dispatch(clearPendingVideo());
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Video yüklenemedi.'); }
    finally { setBusy(''); }
  }, [dispatch, ensureTerms, isOnline, token]);

  const pickVideo = useCallback(async () => {
    if (!rightsConfirmed) return;
    const picked = await DocumentPicker.getDocumentAsync({ type: ['video/mp4', 'video/quicktime', 'video/webm'], copyToCacheDirectory: true });
    if (picked.canceled) return;
    const asset = picked.assets[0];
    await uploadSelectedVideo({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType || 'video/mp4' });
  }, [rightsConfirmed, uploadSelectedVideo]);

  const updateLine = useCallback((id: string, update: Partial<TimelineLine>) => setLines((current) => current.map((line) => line.id === id ? { ...line, ...update } : line)), []);
  const addLine = useCallback(() => {
    if (!upload) return;
    if (lines.length >= MAX_LINES) { Alert.alert('Replik sınırı', `Bir videoya en fazla ${MAX_LINES} replik ekleyebilirsin.`); return; }
    const slot = findFreeSlot(lines, upload.duration_seconds, NEW_LINE_SECONDS);
    if (!slot) { Alert.alert('Videoda boş yer kalmadı', 'Yeni replik için önce bir repliğin süresini kısalt ya da repliği sil.'); return; }
    setLines([...lines, { id: `line-${Date.now()}-${lines.length}`, text: '', ...slot }]);
  }, [lines, upload]);
  // Videoyu istenen yerde durdurup repliği o saniyeye taşır; süresi (varsa kaydın süresi) korunur.
  const startAtVideoTime = useCallback((line: TimelineLine, spokenSeconds: number) => {
    if (!upload) return;
    updateLine(line.id, moveLineTo(line, player.currentTime, upload.duration_seconds, spokenSeconds));
  }, [player, updateLine, upload]);
  const [placing, setPlacing] = useState(false);
  const placementRef = useRef<AbortController | null>(null);
  useEffect(() => () => placementRef.current?.abort(), []);
  const autoPlace = useCallback(async () => {
    if (!upload) return;
    if (lines.some((line) => !line.text.trim())) {
      Alert.alert('Metin gerekli', 'Otomatik yerleştirmeden önce her repliğe metin yaz.');
      return;
    }
    setPlacing(true);
    const controller = new AbortController();
    placementRef.current = controller;
    try {
      const ordered = [...lines].sort((a, b) => a.start - b.start);
      const result = await api.suggestTimeline(upload.video_id, ordered.map((line) => line.text.trim()), token, controller.signal);
      const byId = new Map(ordered.map((line, index) => [line.id, result.slots[index]]));
      // Kayıtlar korunur: kayıt repliğe aittir, zamana değil. Aralık kayda yetmiyorsa genişletilir.
      const spoken = new Map(lines.flatMap((line) => takes[line.id] ? [[line.id, spokenSeconds(line, takes[line.id])] as const] : []));
      setLines((current) => applySlots(current, byId, spoken, upload.duration_seconds));
      Alert.alert('Replikler yerleştirildi', result.method === 'speech' ? 'Replikler videodaki konuşmalara yerleştirildi.' : result.method === 'vision' ? 'Replikler yapay zekânın video analizine göre yerleştirildi. İstersen zamanlara ince ayar yapabilirsin.' : 'Replikler uzunluklarına göre videoya yayıldı. İstersen zamanlara ince ayar yapabilirsin.');
    } catch (reason) {
      // Kullanıcı vazgeçtiyse ya da ekrandan çıktıysa bu bir hata değildir.
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Replikler otomatik yerleştirilemedi.');
    } finally {
      setPlacing(false);
    }
  }, [lines, takes, token, upload]);

  // Videoyu, replikleri, kayıtları ve ayarları temizleyip video seçme adımına döner.
  const clearProject = useCallback(() => {
    dispatch(clearPendingVideo());
    setJob(null); setLastCompletedSignature(null); setLocalUri(null); setUpload(null);
    setLines([]); setRecordings({}); setTakes({}); setError('');
    setMode('recording'); setOptions(DEFAULT_OPTIONS); setRightsConfirmed(false);
    requestAnimationFrame(() => scrollViewRef.current?.scrollTo({ y: 0, animated: true }));
  }, [dispatch]);

  const confirmReset = useCallback(() => {
    if (!upload) return;
    Alert.alert('Sıfırlansın mı?', 'Yazdığın metinler ve ses kayıtların silinir. Bu işlem geri alınamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Video dahil hepsi', style: 'destructive', onPress: clearProject },
      { text: 'Yalnızca replikler', style: 'destructive', onPress: () => { setLines([firstLine(upload.duration_seconds)]); setRecordings({}); setTakes({}); setError(''); } },
    ], { cancelable: true });
  }, [clearProject, upload]);
  const hasDraft = job?.status !== 'completed' && lines.some((line) => line.text.trim() || recordings[line.id]);
  useDraftGuard(hasDraft || Boolean(busy), busy ? 'İşlem sürüyor. Çıkarsan sonucunu burada göremezsin.' : 'Yazdığın metinler ve ses kayıtların silinir.');
  const pickAnotherVideo = useCallback(() => {
    if (!hasDraft) { void pickVideo(); return; }
    Alert.alert('Başka video seçilsin mi?', 'Yeni video yüklenince bu videonun metinleri ve ses kayıtları silinir.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Video seç', onPress: () => void pickVideo() },
    ], { cancelable: true });
  }, [hasDraft, pickVideo]);
  const editingLocked = placing || Boolean(busy) || Boolean(activeLine) || Boolean(countdown);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      countdownCancelledRef.current = true;
    };
  }, []);

  const stopRecording = useCallback(async (id: string) => {
    const durationSeconds = Math.max(0.1, recorderState.durationMillis / 1000);
    await recorder.stop();
    if (recorder.uri) {
      setRecordings((current) => ({ ...current, [id]: recorder.uri! }));
      const samples = samplesRef.current;
      setTakes((current) => ({ ...current, [id]: { samples, seconds: durationSeconds } }));
    }
    setActiveLine(null);
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  }, [recorder, recorderState.durationMillis]);

  const cancelCountdown = useCallback(async () => {
    countdownCancelledRef.current = true;
    setCountdown(null);
    // Hazırlanmış ama başlamamış kaydediciyi serbest bırakır.
    try { await recorder.stop(); } catch { /* Başlamamış kaydı durdurmak hata verebilir; önemsizdir. */ }
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  }, [recorder]);

  const startRecording = useCallback(async (id: string) => {
    // İzin ya da hazırlık sürerken ikinci dokunuş ikinci bir geri sayım başlatmasın.
    if (startingRef.current) return;
    startingRef.current = true;
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) { showPermissionAlert('Mikrofon izni gerekli', 'Kendi sesini kaydetmek için mikrofon izni gerekiyor.'); return; }
      try {
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
        // Kaydedici sayımdan önce hazırlanır; "Konuş!" anında başlatma gecikmesi olmaz.
        await recorder.prepareToRecordAsync();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Mikrofon hazırlanamadı.');
        return;
      }
      countdownCancelledRef.current = false;
      for (let value = COUNTDOWN_FROM; value > 0; value -= 1) {
        setCountdown({ lineId: id, value });
        Vibration.vibrate(VIBRATION_MS.tick);
        await wait(COUNTDOWN_STEP_MS);
        if (countdownCancelledRef.current || !alive.current) return;
      }
      setCountdown(null);
      samplesRef.current = [];
      slotAlertedRef.current = false;
      recorder.record();
      Vibration.vibrate(VIBRATION_MS.go);
      setActiveLine(id);
    } finally {
      startingRef.current = false;
    }
  }, [recorder]);

  const onRecordPress = useCallback((id: string) => {
    if (countdown?.lineId === id) void cancelCountdown();
    else if (activeLine === id) void stopRecording(id);
    else void startRecording(id);
  }, [activeLine, cancelCountdown, countdown, startRecording, stopRecording]);

  // Replik aralığı dolduğunda bir kez titreşir: "toparla, fazlası kesilecek".
  const activeSlotSeconds = useMemo(() => {
    const line = lines.find((item) => item.id === activeLine);
    return line ? Math.max(0.1, line.end - line.start) : 0;
  }, [activeLine, lines]);
  useEffect(() => {
    if (!activeLine || !recorderState.isRecording || slotAlertedRef.current || !activeSlotSeconds) return;
    if (recorderState.durationMillis / 1000 >= activeSlotSeconds) {
      slotAlertedRef.current = true;
      Vibration.vibrate(VIBRATION_MS.slotEnd);
    }
  }, [activeLine, activeSlotSeconds, recorderState.durationMillis, recorderState.isRecording]);

  useEffect(() => {
    if (!activeLine || !recorderState.isRecording || typeof recorderState.metering !== 'number') return;
    const samples = samplesRef.current;
    if (samples.length && samples[samples.length - 1].t === recorderState.durationMillis) return;
    samples.push({ t: recorderState.durationMillis, db: recorderState.metering });
  }, [activeLine, recorderState.durationMillis, recorderState.isRecording, recorderState.metering]);

  const coachResults = useMemo(() => {
    const results: Record<string, CoachResult> = {};
    for (const line of lines) {
      const take = takes[line.id];
      if (take) results[line.id] = analyzeTake({ samples: take.samples, recordingSeconds: take.seconds, slotSeconds: Math.max(0.1, line.end - line.start), text: line.text });
    }
    return results;
  }, [lines, takes]);

  const create = useCallback(async () => {
    if (!upload || !ready) return;
    if (!isOnline) {
      Alert.alert('İnternet bağlantısı gerekli', 'Dublaj oluşturmak için bağlantını kontrol et.');
      return;
    }
    if (!(await ensureTerms())) return;
    setBusy('Dublaj sıraya alınıyor…'); setError(''); setJob(null);
    try {
      let next = mode === 'ai'
        ? await api.submitAi({ videoId: upload.video_id, timeline: lines, voiceStyle, token: token!, options })
        : mode === 'subtitles'
          ? await api.submitSubtitles({ videoId: upload.video_id, timeline: lines, token, muteOriginalAudio: options.muteOriginalAudio })
          : await api.submitRecordings({ videoId: upload.video_id, timeline: lines, recordings, token, options });
      setJob(next);
      for (let attempt = 0; attempt < 200 && !['completed', 'failed'].includes(next.status); attempt += 1) { await wait(1500); const jobId = next.job_id; next = await checkJobWithRetry(() => api.job(jobId), wait, undefined, () => !alive.current); if (!alive.current) return; setJob(next); setBusy(next.message); }
      if (next.status === 'failed') throw new Error(next.error || next.message);
      if (next.status !== 'completed') throw new Error('Video beklenenden uzun sürüyor. Birkaç dakika sonra tekrar dene.');
      setLastCompletedSignature(currentSignature);
      setBusy(''); await notifyDubReady('Kendi videon');
      requestAnimationFrame(() => scrollViewRef.current?.scrollToEnd({ animated: true }));
    } catch (reason) { setBusy(''); setError(reason instanceof Error ? reason.message : 'Dublaj oluşturulamadı.'); }
  }, [currentSignature, ensureTerms, isOnline, lines, mode, options, ready, recordings, token, upload, voiceStyle]);

  return <Screen><BackBar label="Sahneler" /><ScrollView ref={scrollViewRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <BrandHeader eyebrow="Stüdyo" title="Kendi videonu dublajla" />
    {!localUri ? <View style={styles.picker}>
      <Text style={styles.pickerCopy}>MP4, MOV veya WebM videonu seç ya da uygulama içinde çek.</Text>
      <View style={styles.ethics}>
        <Text style={styles.pickerCopy}>Yalnızca kullanma hakkın olan videoları yükle. Yasa dışı, mahrem, yanıltıcı ya da başkasının kişisel verisini içeren içerikler yasaktır.</Text>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: rightsConfirmed }} onPress={() => setRightsConfirmed((current) => !current)} style={styles.confirmRow}>
          <View style={[styles.checkbox, rightsConfirmed && styles.checkboxChecked]}><Text style={styles.checkboxText}>{rightsConfirmed ? '✓' : ''}</Text></View>
          <Text style={styles.confirmText}>Bu içerik için gerekli haklara sahibim ve kurallara uyacağım.</Text>
        </Pressable>
      </View>
      {pendingVideo ? <View style={styles.cameraDraft}>
        <Text style={styles.cameraDraftTitle}>Kamerayla çekilen video hazır</Text>
        <PendingVideoPreview uri={pendingVideo.uri} />
        <View style={styles.row}>
          <Pressable style={styles.discardButton} onPress={() => dispatch(clearPendingVideo())}><Text style={styles.discardText}>Vazgeç</Text></Pressable>
          <Pressable style={[styles.cameraButton, (!rightsConfirmed || Boolean(busy) || !isOnline) && styles.buttonDisabled]} disabled={!rightsConfirmed || Boolean(busy) || !isOnline} onPress={() => void uploadSelectedVideo(pendingVideo)}><Text style={styles.cameraButtonText}>{!isOnline ? 'İnternet bağlantısı gerekli' : busy || 'Çekilen videoyu yükle'}</Text></Pressable>
        </View>
      </View> : <View style={styles.sourceActions}>
        <View style={styles.sourceButton}><ActionButton label={busy || 'Galeriden video seç'} disabled={Boolean(busy) || !rightsConfirmed} requiresOnline onPress={() => void pickVideo()} /></View>
        <Pressable style={[styles.cameraButton, (!rightsConfirmed || Boolean(busy)) && styles.buttonDisabled]} disabled={!rightsConfirmed || Boolean(busy)} onPress={() => router.push('/camera' as Href)}><Text style={styles.cameraButtonText}>Uygulama içinde video çek</Text></Pressable>
      </View>}
      <Pressable onPress={() => router.push({ pathname: '/legal/[page]', params: { page: 'copyright' } })}><Text style={styles.legalLink}>Telif ve içerik kurallarını oku</Text></Pressable>
    </View> : job?.status === 'completed' && job.download_url ? <View style={styles.resultBlock}>
      <Text style={styles.resultTitle}>{mode === 'subtitles' ? 'Altyazılı videon hazır' : 'Dublajın hazır'}</Text>
      <ResultVideoPlayer uri={job.download_url} token={token} />
      <DubResultActions
        downloadUrl={job.download_url}
        fileName={`dublajlab-${job.output_video_id || 'video'}.mp4`}
        token={token}
        hasVip={Boolean(user?.has_active_vip)}
        onRetrySame={() => { setJob(null); setLastCompletedSignature(null); requestAnimationFrame(() => scrollViewRef.current?.scrollTo({ y: 0, animated: true })); }}
        onNewVideo={clearProject}
        aiOutputId={mode === 'ai' ? job.output_video_id : null}
      />
    </View> : <>
      <VideoView player={player} style={styles.video} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} />
      <View style={styles.projectActions}>
        <Pressable accessibilityRole="button" style={[styles.projectButton, editingLocked && styles.buttonDisabled]} disabled={editingLocked} onPress={pickAnotherVideo}>
          <Ionicons name="film-outline" size={17} color={theme.purple} /><Text style={styles.projectButtonText}>Başka video seç</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Replikleri ve kayıtları sıfırla" style={[styles.projectButton, editingLocked && styles.buttonDisabled]} disabled={editingLocked} onPress={confirmReset}>
          <Ionicons name="refresh" size={17} color={theme.danger} /><Text style={[styles.projectButtonText, { color: theme.danger }]}>Sıfırla</Text>
        </Pressable>
      </View>
      <Text style={styles.heading}>Ses yöntemi</Text><View style={styles.row}><Pressable style={[styles.choice, mode === 'recording' && styles.active]} disabled={editingLocked} onPress={() => setMode('recording')}><Text style={styles.choiceText}>Kendi sesim</Text></Pressable><Pressable style={[styles.choice, mode === 'subtitles' && styles.active]} disabled={editingLocked} onPress={() => { setMode('subtitles'); setOptions((current) => ({ ...current, muteOriginalAudio: false, burnSubtitles: true, applyLipSync: false })); }}><Text style={styles.choiceText}>Sadece altyazı</Text></Pressable><Pressable style={[styles.choice, mode === 'ai' && styles.active]} disabled={editingLocked} onPress={() => { if (!canUseAi) { if (beta) Alert.alert('Giriş gerekli', `AI ses beta süresince ücretsiz. Günde ${dailyAiLimit} video için Hesabım sekmesinden giriş yap.`); else Alert.alert('VIP gerekli', 'AI sesle dublaj VIP üyelere özel.'); return; } setMode('ai'); }}><Text style={styles.choiceText}>{beta ? 'AI ses' : 'AI ses · VIP'}</Text></Pressable></View>
      {mode === 'ai' ? <><View style={styles.voiceGrid}>{([
        ['announcer', 'Spiker'],
        ['robot', 'Robot'],
        ['dramatic', 'Dramatik'],
        ['documentary', 'Belgesel'],
        ['energetic', 'Enerjik'],
      ] as [VoiceStyle, string][]).map(([styleId, label]) => <VoiceChoice key={styleId} styleId={styleId} label={label} selected={voiceStyle === styleId} onSelect={() => setVoiceStyle(styleId)} />)}</View>
        <Text style={styles.aiHint}>İpucu: Repliği <Text style={styles.aiHintStrong}>Sincap: Bugün bu kelebek benim!</Text> gibi yazarsan her karakter ayrı bir sesle konuşur. <Text style={styles.aiHintStrong}>!</Text> ile biten replik coşkulu, <Text style={styles.aiHintStrong}>?!</Text> ile biten bağırarak okunur. Başa <Text style={styles.aiHintStrong}>[fısıldayarak]</Text>, <Text style={styles.aiHintStrong}>[gülerek]</Text>, <Text style={styles.aiHintStrong}>[öfkeyle]</Text> da ekleyebilirsin.</Text>{beta && !hasVip ? <Text style={styles.aiHint}>{`Beta süresince günde ${dailyAiLimit} AI dublaj ücretsiz. Yazdığın metin, seslendirme için ElevenLabs, Microsoft veya Google ses servisine gönderilir.`}</Text> : null}</> : null}
      <Text style={styles.heading}>Replikler</Text>
      {mode === 'recording' ? <DubbingCoachIntro /> : null}
      {lines.map((line, index) => {
        const recordingDuration = takes[line.id]?.seconds ?? 0;
        const slotDuration = Math.max(0, line.end - line.start);
        const coachResult = activeLine === line.id ? undefined : coachResults[line.id];
        const recordingOverflows = coachResult ? coachResult.cutSeconds >= 0.15 : recordingDuration > slotDuration + 0.1;
        // Aralık kayıt süresine değil, konuşmanın gerçekten bittiği ana (+0,1 sn pay) göre genişletilir.
        const speechEnd = coachResult?.speechDetected ? coachResult.speechEnd + 0.1 : recordingDuration;
        // Video sonunda ya da sonraki replikten önce yer yoksa başlangıç da öne çekilir.
        const fittedSlot = recordingOverflows ? fitLineTo(lines, line.id, speechEnd, videoDuration) : null;
        // Ses erken bitiyorsa yazı boşuna ekranda kalmasın.
        const shorterSlot = recordings[line.id] && !recordingOverflows && activeLine !== line.id ? shrinkLineTo(line, speechEnd) : null;
        return <View key={line.id} style={styles.line}>
        <View style={styles.lineHead}><Text style={styles.lineLabel}>REPLİK {index + 1}</Text>{lines.length > 1 ? <Pressable hitSlop={8} disabled={editingLocked} style={editingLocked && styles.buttonDisabled} onPress={() => { setLines((current) => current.filter((item) => item.id !== line.id)); setRecordings((current) => { const next = { ...current }; delete next[line.id]; return next; }); setTakes((current) => { const next = { ...current }; delete next[line.id]; return next; }); }}><Text style={styles.remove}>Sil</Text></Pressable> : null}</View>
        <TextInput value={line.text} onChangeText={(text) => updateLine(line.id, { text })} maxLength={MAX_LINE_CHARS} multiline placeholder={mode === 'recording' && !options.burnSubtitles ? 'Altyazı kapalı; metin isteğe bağlı' : 'Repliği yaz'} placeholderTextColor={theme.muted} style={styles.input} />
        <Text style={styles.timingLabel}>{mode === 'subtitles' ? 'Altyazının videoda görüneceği aralık' : 'Kaydedilen sesin videoda çalacağı aralık'}</Text>
        <View style={styles.row}>
          <View style={styles.timeField}><Text style={styles.timeLabel}>Başlangıç (sn)</Text><DecimalTimeInput key={`start-${line.start}`} label={`Replik ${index + 1} başlangıç saniyesi`} value={line.start} onCommit={(start) => updateLine(line.id, { start })} /></View>
          <Text style={styles.to}>–</Text>
          <View style={styles.timeField}><Text style={styles.timeLabel}>Bitiş (sn)</Text><DecimalTimeInput key={`end-${line.end}`} label={`Replik ${index + 1} bitiş saniyesi`} value={line.end} onCommit={(end) => updateLine(line.id, { end })} /></View>
        </View>
        <CurrentTimeButton player={player} label={`Replik ${index + 1} videonun şu anki saniyesinden başlasın`} onPress={() => startAtVideoTime(line, speechEnd)} />
        <Text style={styles.rangeText}>{mode === 'subtitles' ? 'Bu altyazı' : 'Bu repliğin sesi'} videoda {formatRange(line.start, line.end)} arasında {mode === 'subtitles' ? 'görünür' : 'çalar'}.</Text>
        {timingProblems.has(line.id) ? <Text style={styles.problemText}>⚠ {timingProblems.get(line.id)}</Text> : null}
        {mode === 'recording' ? <>
          {countdown?.lineId === line.id ? <CoachCountdown value={countdown.value} /> : null}
          <Pressable
            accessibilityRole="button"
            disabled={Boolean((activeLine && activeLine !== line.id) || (countdown && countdown.lineId !== line.id))}
            style={[styles.record, (activeLine === line.id || countdown?.lineId === line.id) && styles.recording]}
            onPress={() => onRecordPress(line.id)}>
            <Text style={styles.recordText}>{countdown?.lineId === line.id ? 'İptal' : activeLine === line.id ? `Kaydı bitir · ${(recorderState.durationMillis / 1000).toFixed(1)} sn` : recordings[line.id] ? '✓ Tekrar kaydet' : 'Kayda başla'}</Text>
          </Pressable>
          {recordings[line.id] ? <Text style={[styles.durationText, recordingOverflows && styles.durationWarning]}>Kayıt: {recordingDuration.toFixed(1)} sn · Ayrılan aralık: {slotDuration.toFixed(1)} sn</Text> : null}
          {activeLine === line.id ? <LiveCoachMeter elapsedSeconds={recorderState.durationMillis / 1000} slotSeconds={slotDuration} levelDb={typeof recorderState.metering === 'number' ? recorderState.metering : null} /> : null}
          {coachResult ? <CoachResultCard result={coachResult} /> : null}
          {fittedSlot ? <Pressable accessibilityRole="button" style={styles.fitButton} onPress={() => updateLine(line.id, fittedSlot)}><Text style={styles.fitButtonText}>Aralığı konuşmama göre ayarla ({formatRange(fittedSlot.start, fittedSlot.end)})</Text></Pressable> : null}
          {shorterSlot ? <View style={styles.warningBox}>
            <Text style={styles.warningText}>Sesin aralıktan önce bitiyor, yazı ekranda kalır.</Text>
            <Pressable accessibilityRole="button" style={[styles.fitButton, editingLocked && styles.buttonDisabled]} disabled={editingLocked} onPress={() => updateLine(line.id, shorterSlot)}><Text style={styles.fitButtonText}>Aralığı sesime eşitle ({formatRange(shorterSlot.start, shorterSlot.end)})</Text></Pressable>
          </View> : null}
        </> : null}
      </View>;})}
      <Pressable accessibilityRole="button" style={[styles.add, editingLocked && styles.buttonDisabled]} disabled={editingLocked} onPress={addLine}>
        <Ionicons name="add" size={19} color={theme.green} /><Text style={styles.addText}>Replik ekle</Text>
      </Pressable>
      <Pressable accessibilityRole="button" style={[styles.autoPlace, editingLocked && styles.buttonDisabled]} disabled={editingLocked} onPress={() => void autoPlace()}>
        <Ionicons name="color-wand-outline" size={22} color={theme.purple} />
        <View style={styles.autoPlaceBody}>
          <Text style={styles.autoPlaceTitle}>{placing ? 'Yerleştiriliyor…' : hasVip ? 'Otomatik yerleştir' : 'Uzunluğa göre yerleştir'}</Text>
          <Text style={styles.autoPlaceHint}>{hasVip ? 'Yapay zekâ videoyu inceler, replikleri uygun anlara koyar. Analiz için ElevenLabs ve Google Gemini kullanılır.' : 'Replikleri uzunluklarına göre videoya yayar. Sonra ince ayar yapabilirsin.'}</Text>
        </View>
      </Pressable>
      {placing ? <Pressable accessibilityRole="button" style={styles.cancelPlace} onPress={() => placementRef.current?.abort()}>
        <Ionicons name="close" size={18} color="#fda4af" /><Text style={styles.remove}>Yerleştirmeyi iptal et</Text>
      </Pressable> : null}
      <Text style={styles.heading}>Video ayarları</Text>
      {[{ key: 'muteOriginalAudio', label: 'Orijinal sesi kapat' }, ...(mode === 'subtitles' ? [] : [{ key: 'burnSubtitles', label: 'Altyazı ekle' }]), ...(mode !== 'subtitles' && lipSyncEnabled && (hasVip || !beta) ? [{ key: 'applyLipSync', label: beta ? 'Dudak senkronu' : 'Dudak senkronu · VIP' }] : [])].map((item) => <View key={item.key} style={styles.setting}><Text style={styles.settingText}>{item.label}</Text><Switch value={options[item.key as keyof typeof options]} onValueChange={(value) => { if (item.key === 'applyLipSync' && value && !user?.has_active_vip) { Alert.alert('VIP gerekli', 'Dudak senkronu yalnızca VIP üyelikte kullanılabilir.'); return; } setOptions((current) => ({ ...current, [item.key]: value })); }} thumbColor={options[item.key as keyof typeof options] ? theme.green : theme.muted} /></View>)}
      <ActionButton label={busy || (job?.status === 'completed' && currentSignature === lastCompletedSignature ? 'Bu video oluşturuldu · Bir şeyi değiştir' : ready ? mode === 'subtitles' ? 'Altyazılı videoyu oluştur' : 'Dublajı oluştur' : timingProblems.size ? 'Önce replik uyarılarını düzelt' : mode === 'ai' ? canUseAi ? 'Replik metnini yaz' : beta ? 'AI ses için giriş yap' : 'Metin, giriş ve VIP gerekli' : mode === 'subtitles' ? 'Altyazı metinlerini ve zamanlarını tamamla' : options.burnSubtitles ? 'Metinleri yaz ve kayıtları tamamla' : 'Kayıtları tamamla')} disabled={!ready || Boolean(busy)} requiresOnline onPress={() => void create()} />
    </>}
    {error ? <Text style={styles.error}>{error}</Text> : null}
  </ScrollView></Screen>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 45 }, picker: { padding: 20, gap: 16, backgroundColor: theme.surface, borderRadius: 20, borderWidth: 1, borderColor: theme.border }, pickerCopy: { color: theme.muted, lineHeight: 22 }, video: { width: '100%', aspectRatio: 16 / 9, borderRadius: 18, backgroundColor: '#000' },
  heading: { color: theme.text, fontSize: 19, fontWeight: '900', marginTop: 20, marginBottom: 10 }, row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }, choice: { flex: 1, minHeight: 64, justifyContent: 'center', padding: 13, borderRadius: 13, alignItems: 'center', backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }, active: { borderColor: theme.green, backgroundColor: theme.greenDark }, choiceText: { color: theme.text, fontWeight: '900', textAlign: 'center' },
  ethics: { padding: 15, gap: 10, borderRadius: 16, backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border }, confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 5 }, checkbox: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 7, borderWidth: 1, borderColor: theme.muted }, checkboxChecked: { backgroundColor: theme.green, borderColor: theme.green }, checkboxText: { color: theme.background, fontWeight: '900' }, confirmText: { flex: 1, color: theme.text, lineHeight: 19, fontSize: 13 }, legalLink: { color: theme.green, textAlign: 'center', fontWeight: '800', padding: 10 },
  line: { padding: 15, borderRadius: 17, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, marginBottom: 10 }, lineHead: { flexDirection: 'row', justifyContent: 'space-between' }, lineLabel: { color: theme.purple, fontSize: 11, fontWeight: '900' }, remove: { color: '#fda4af', fontWeight: '800' }, input: { minHeight: 65, color: theme.text, textAlignVertical: 'top', marginVertical: 10, padding: 11, borderRadius: 12, backgroundColor: theme.background }, timingLabel: { color: theme.text, fontSize: 13, fontWeight: '800', marginTop: 4, marginBottom: 8 }, timeField: { gap: 5 }, timeLabel: { color: theme.muted, fontSize: 11, fontWeight: '700' }, time: { width: 100, color: theme.text, textAlign: 'center', padding: 10, borderRadius: 10, backgroundColor: theme.background }, to: { color: theme.muted, marginTop: 17 }, record: { alignItems: 'center', marginTop: 11, padding: 12, borderRadius: 12, backgroundColor: theme.surfaceRaised }, recording: { backgroundColor: '#4c101d' }, recordText: { color: theme.text, fontWeight: '900' }, add: { flexDirection: 'row', justifyContent: 'center', gap: 6, alignItems: 'center', padding: 13, borderRadius: 13, borderStyle: 'dashed', borderWidth: 1, borderColor: theme.green }, addText: { color: theme.green, fontWeight: '900' }, autoPlace: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, padding: 14, borderRadius: 13, borderWidth: 1, borderColor: theme.purple, backgroundColor: theme.surface }, cancelPlace: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 8, padding: 12, borderRadius: 13, borderWidth: 1, borderColor: '#7f1d1d' }, autoPlaceBody: { flex: 1, gap: 3 }, autoPlaceTitle: { color: theme.purple, fontWeight: '900', fontSize: 15 }, autoPlaceHint: { color: theme.muted, fontSize: 12, lineHeight: 17 }, projectActions: { flexDirection: 'row', gap: 10, marginTop: 12 }, projectButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 12, borderRadius: 13, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface }, projectButtonText: { color: theme.purple, fontWeight: '800', fontSize: 14 }, problemText: { color: '#fcd34d', fontSize: 13, lineHeight: 18, marginTop: 10, fontWeight: '700' }, startHere: { alignSelf: 'flex-start', marginTop: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surfaceRaised }, startHereText: { color: theme.text, fontSize: 12, fontWeight: '800' },
  setting: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 13, borderRadius: 13, backgroundColor: theme.surface, marginBottom: 8 }, settingText: { color: theme.text, fontWeight: '800' }, error: { color: '#fecdd3', backgroundColor: '#3f1019', borderRadius: 14, padding: 13, lineHeight: 20, marginTop: 12 },
  voiceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, voiceCard: { width: '48%', borderRadius: 13, overflow: 'hidden', backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }, voiceCardSelected: { borderColor: theme.green, backgroundColor: theme.greenDark }, voiceSelect: { padding: 12 }, voiceChoiceText: { color: theme.text, fontWeight: '900', fontSize: 13 }, voicePreview: { alignItems: 'center', paddingVertical: 9, borderTopWidth: 1, borderTopColor: theme.border, backgroundColor: theme.surfaceRaised }, voicePreviewText: { color: theme.green, fontWeight: '900', fontSize: 12 }, aiHint: { color: theme.muted, fontSize: 12, lineHeight: 18, marginTop: 8 }, aiHintStrong: { color: theme.text, fontWeight: '800' },
  rangeText: { color: theme.green, fontSize: 12, lineHeight: 18, marginTop: 10 }, seekBarTouch: { height: 32, justifyContent: 'center', marginTop: 4 }, seekBarTrack: { height: 5, borderRadius: 3, backgroundColor: theme.border }, seekBarFill: { height: 5, borderRadius: 3, backgroundColor: theme.green }, seekBarThumb: { position: 'absolute', top: -5, width: 15, height: 15, marginLeft: -7, borderRadius: 8, backgroundColor: theme.green, borderWidth: 2, borderColor: theme.text }, seekRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }, seekButton: { paddingHorizontal: 10, paddingVertical: 9, borderRadius: 10, backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border }, seekText: { color: theme.text, fontWeight: '900', fontSize: 12 }, seekStatus: { flex: 1, alignItems: 'center' }, seekStatusText: { color: theme.muted, fontVariant: ['tabular-nums'], fontSize: 12 },
  durationText: { color: theme.muted, fontSize: 12, marginTop: 9 }, durationWarning: { color: '#fcd34d' }, warningBox: { marginTop: 8, padding: 10, gap: 8, borderRadius: 11, borderWidth: 1, borderColor: '#92400e', backgroundColor: '#2d1b08' }, warningText: { color: '#fde68a', fontSize: 12, lineHeight: 18 }, fitButton: { alignSelf: 'flex-start', borderRadius: 9, backgroundColor: '#fcd34d', paddingHorizontal: 10, paddingVertical: 8 }, fitButtonText: { color: '#451a03', fontWeight: '900', fontSize: 12 },
  resultBlock: { marginTop: 16, padding: 14, gap: 12, borderRadius: 18, borderWidth: 1, borderColor: theme.green, backgroundColor: theme.surface }, resultTitle: { color: theme.text, fontSize: 18, fontWeight: '900' },
  sourceActions: { gap: 10 }, sourceButton: { width: '100%' }, cameraButton: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingHorizontal: 14, borderRadius: 13, backgroundColor: theme.purple }, cameraButtonText: { color: '#fff', textAlign: 'center', fontWeight: '900' }, buttonDisabled: { opacity: 0.45 },
  cameraDraft: { gap: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: theme.purple, backgroundColor: theme.surfaceRaised }, cameraDraftTitle: { color: theme.text, fontWeight: '900' }, draftVideo: { width: '100%', aspectRatio: 16 / 9, borderRadius: 13, backgroundColor: '#000' }, discardButton: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingHorizontal: 14, borderRadius: 13, borderWidth: 1, borderColor: theme.border }, discardText: { color: theme.muted, fontWeight: '900' },
});
