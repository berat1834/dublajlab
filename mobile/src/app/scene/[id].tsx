import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, Vibration, View } from 'react-native';
import { showPermissionAlert } from '@/lib/permission-alert';
import type { ScrollViewInstance } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import {
  AudioModule,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';

import { ActionButton, BackBar, EmptyState, Screen } from '@/components/ui';
import { DubResultActions } from '@/components/DubResultActions';
import { CoachCountdown, CoachResultCard, DubbingCoachIntro, LiveCoachMeter } from '@/components/DubbingCoach';
import { ResultVideoPlayer } from '@/components/ResultVideoPlayer';
import { theme } from '@/constants/app-theme';
import { useAuth } from '@/context/AuthContext';
import { absoluteApiUrl, api, templateMediaUrl, voicePreviewUrl } from '@/lib/api';
import { analyzeTake, type LevelSample } from '@/lib/coach/analysis';
import { AUTO_STOP_TAIL_SECONDS, COACH_RECORDING_OPTIONS, COUNTDOWN_STEP_MS, METERING_INTERVAL_MS, VIBRATION_MS } from '@/lib/coach/recording';
import { releaseExclusivePreview, toggleExclusivePreview } from '@/lib/exclusive-preview';
import { notifyDubReady } from '@/lib/notifications';
import { readCachedScenes } from '@/lib/scene-cache';
import { uploadProgressLabel } from '@/lib/upload-progress';
import { useDraftGuard } from '@/lib/use-draft-guard';
import { useTermsGate } from '@/lib/use-terms-gate';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  coachLineKey,
  COUNTDOWN_FROM,
  countdownStarted,
  countdownTicked,
  loadCoachHistory,
  recordCoachAttempt,
  recordingStarted,
  selectCoachHistory,
  selectCoachResults,
  selectCoachSession,
  selectCoachSummary,
  sessionReset,
  takeAnalyzed,
} from '@/store/coachSlice';
import type { JobResponse, VideoTemplate, VoiceStyle } from '@/types';
import { useBeta } from '@/lib/use-beta';
import { checkJobWithRetry } from '@/lib/job-polling';

const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));


const voiceStyles: { id: VoiceStyle; label: string }[] = [
  { id: 'announcer', label: 'Sunucu' }, { id: 'robot', label: 'Robot' },
  { id: 'dramatic', label: 'Dramatik' }, { id: 'documentary', label: 'Belgesel' },
  { id: 'energetic', label: 'Enerjik' },
];

function VoiceChoice({ item, selected, onSelect }: { item: { id: VoiceStyle; label: string }; selected: boolean; onSelect: () => void }) {
  const player = useAudioPlayer(voicePreviewUrl(item.id));
  useEffect(() => () => releaseExclusivePreview(player), [player]);
  return <View style={[styles.voiceCard, selected && styles.voiceCardSelected]}>
    <Pressable style={styles.voiceSelect} onPress={onSelect}><Text style={styles.voiceName}>{selected ? '✓ ' : ''}{item.label}</Text></Pressable>
    <Pressable accessibilityLabel={`${item.label} sesini dinle`} onPress={() => toggleExclusivePreview(player)}><Text style={styles.listen}>▶ Dinle</Text></Pressable>
  </View>;
}

export default function SceneStudioScreen() {
  const { beta, dailyAiLimit } = useBeta();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token, user, refreshUser } = useAuth();
  const ensureTerms = useTermsGate();
  const recorder = useAudioRecorder(COACH_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, METERING_INTERVAL_MS);
  const takePlayer = useAudioPlayer(null);
  const takePlayerStatus = useAudioPlayerStatus(takePlayer);
  const dispatch = useAppDispatch();
  const coachSession = useAppSelector(selectCoachSession);
  const coachResults = useAppSelector(selectCoachResults);
  const coachHistoryStatus = useAppSelector(selectCoachHistory).status;
  const { bestByLine } = useAppSelector(selectCoachSummary);
  const mounted = useRef(true);
  // Yüksek frekanslı ölçümler render tetiklememesi için ref'te toplanır; Redux'a yalnızca analiz sonucu yazılır.
  const samplesRef = useRef<LevelSample[]>([]);
  const slotAlertedRef = useRef(false);
  const countdownCancelledRef = useRef(false);
  const stoppingRef = useRef(false);
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const [template, setTemplate] = useState<VideoTemplate | null>(null);
  const [loading, setLoading] = useState(true);
  const [recordings, setRecordings] = useState<Record<string, string>>({});
  const [playingLineId, setPlayingLineId] = useState<string | null>(null);
  const [job, setJob] = useState<JobResponse | null>(null);
  const [busyMessage, setBusyMessage] = useState('');
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'recording' | 'ai' | 'subtitles'>('recording');
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyle>('announcer');
  const [muteOriginalAudio, setMuteOriginalAudio] = useState(true);
  const [burnSubtitles, setBurnSubtitles] = useState(true);
  const [applyLipSync, setApplyLipSync] = useState(false);
  const [lipSyncEnabled, setLipSyncEnabled] = useState(false);

  const videoUrl = template?.video_url ? templateMediaUrl(template.video_url) : null;
  const previewPlayer = useVideoPlayer(videoUrl);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      countdownCancelledRef.current = true;
      dispatch(sessionReset());
    };
  }, [dispatch]);

  useEffect(() => {
    if (coachHistoryStatus === 'idle') void dispatch(loadCoachHistory());
  }, [coachHistoryStatus, dispatch]);

  const coachKeyPrefix = template ? `${template.id}:` : null;
  const activeLineId = coachKeyPrefix && coachSession.lineKey?.startsWith(coachKeyPrefix)
    ? coachSession.lineKey.slice(coachKeyPrefix.length)
    : null;
  const activeLine = useMemo(
    () => template?.lines.find((line) => line.id === activeLineId) ?? null,
    [activeLineId, template],
  );
  const activeSlotSeconds = activeLine ? Math.max(0.1, activeLine.end - activeLine.start) : 0;
  const isCapturing = coachSession.phase === 'recording' && recorderState.isRecording;
  const modeLocked = Boolean(busyMessage) || recorderState.isRecording || coachSession.phase !== 'idle';

  // Kayıt sürerken her ölçümü örnek dizisine ekler.
  useEffect(() => {
    if (!isCapturing || typeof recorderState.metering !== 'number') return;
    const samples = samplesRef.current;
    if (samples.length && samples[samples.length - 1].t === recorderState.durationMillis) return;
    samples.push({ t: recorderState.durationMillis, db: recorderState.metering });
  }, [isCapturing, recorderState.durationMillis, recorderState.metering]);

  // Replik aralığı dolduğunda bir kez titreşir: "toparla, fazlası kesilecek".
  useEffect(() => {
    if (!isCapturing || slotAlertedRef.current || !activeSlotSeconds) return;
    if (recorderState.durationMillis / 1000 >= activeSlotSeconds) {
      slotAlertedRef.current = true;
      Vibration.vibrate(VIBRATION_MS.slotEnd);
    }
  }, [activeSlotSeconds, isCapturing, recorderState.durationMillis]);

  useEffect(() => {
    let active = true;
    void api.demoPolicy().then((policy) => {
      if (!active) return;
      setLipSyncEnabled(policy.lipsync_enabled);
      if (!policy.lipsync_enabled) setApplyLipSync(false);
    }).catch(() => { if (active) setLipSyncEnabled(false); });
    return () => { active = false; };
  }, []);

  const loadTemplate = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      setTemplate(await api.template(id));
    } catch (reason) {
      const cachedTemplate = (await readCachedScenes().catch(() => [])).find((item) => item.id === id);
      if (cachedTemplate) {
        setTemplate(cachedTemplate);
        setError('Çevrimdışı sahne önizlemesi gösteriliyor. Dublaj oluşturmak için internete bağlan.');
      } else {
        setError(reason instanceof Error ? reason.message : 'Sahne yüklenemedi.');
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    // Fetch the route-specific scene when its id changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTemplate();
  }, [loadTemplate]);

  const recordedCount = useMemo(
    () => template?.lines.filter((line) => Boolean(recordings[line.id])).length ?? 0,
    [recordings, template],
  );
  const allRecorded = Boolean(template?.lines.length && recordedCount === template.lines.length);
  useDraftGuard(
    Boolean(busyMessage) || (job?.status !== 'completed' && Object.keys(recordings).length > 0),
    busyMessage ? 'Dublajın hâlâ hazırlanıyor. Çıkarsan sonucu burada göremezsin; hazır olunca Kütüphanem’de bulursun.' : 'Ses kayıtların silinir.',
  );
  const canUseAi = Boolean(token) && (Boolean(user?.has_active_vip) || beta);
  const canExport = mode === 'ai' ? canUseAi : mode === 'subtitles' ? true : allRecorded;

  const chooseAiMode = useCallback(async () => {
    if (!token) { Alert.alert('Giriş gerekli', beta ? `AI ses beta süresince ücretsiz. Günde ${dailyAiLimit} video için Hesabım sekmesinden giriş yap.` : 'AI ses modu hesabına bağlıdır.', [{ text: 'Tamam' }]); return; }
    if (beta) { setMode('ai'); return; }
    const refreshed = await refreshUser();
    if (!refreshed?.has_active_vip) { Alert.alert('VIP gerekli', 'AI ses ve dudak senkronu yalnızca VIP üyelere açık.'); return; }
    setMode('ai');
  }, [beta, dailyAiLimit, refreshUser, token]);

  const startRecording = useCallback(async (lineId: string) => {
    if (!template) return;
    setError('');
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      showPermissionAlert('Mikrofon izni gerekli', 'Replik kaydetmek için mikrofon izni gerekiyor.');
      return;
    }
    takePlayer.pause();
    setPlayingLineId(null);
    try {
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      // Kaydedici geri sayımdan önce hazırlanır; "Konuş!" anında başlatma gecikmesi olmaz.
      await recorder.prepareToRecordAsync();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Mikrofon hazırlanamadı.');
      return;
    }
    countdownCancelledRef.current = false;
    dispatch(countdownStarted(coachLineKey(template.id, lineId)));
    for (let step = 0; step < COUNTDOWN_FROM; step += 1) {
      Vibration.vibrate(VIBRATION_MS.tick);
      await delay(COUNTDOWN_STEP_MS);
      if (countdownCancelledRef.current || !mounted.current) return;
      dispatch(countdownTicked());
    }
    samplesRef.current = [];
    slotAlertedRef.current = false;
    stoppingRef.current = false;
    recorder.record();
    Vibration.vibrate(VIBRATION_MS.go);
    dispatch(recordingStarted());
  }, [dispatch, recorder, takePlayer, template]);

  const cancelCountdown = useCallback(async () => {
    countdownCancelledRef.current = true;
    dispatch(sessionReset());
    // Hazırlanmış ama başlamamış kaydediciyi serbest bırakır; bir sonraki hazırlık hata vermez.
    try { await recorder.stop(); } catch { /* Başlamamış kaydı durdurmak hata verebilir; önemsizdir. */ }
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  }, [dispatch, recorder]);

  const stopRecording = useCallback(async () => {
    if (!template || !activeLine || coachSession.phase !== 'recording' || stoppingRef.current) return;
    stoppingRef.current = true;
    const durationSeconds = Math.max(0.1, recorderState.durationMillis / 1000);
    await recorder.stop();
    const uri = recorder.uri;
    const result = analyzeTake({ samples: samplesRef.current, recordingSeconds: durationSeconds, slotSeconds: activeSlotSeconds, text: activeLine.text });
    dispatch(takeAnalyzed({ lineKey: coachLineKey(template.id, activeLine.id), result }));
    if (uri) {
      setRecordings((current) => ({ ...current, [activeLine.id]: uri }));
      // Geçmişe yazma hatası kaydı veya export'u engellemez.
      void dispatch(recordCoachAttempt({ templateId: template.id, templateTitle: template.title, lineId: activeLine.id, lineText: activeLine.text, result, sourceUri: uri }))
        .unwrap()
        .catch(() => undefined);
    }
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
  }, [activeLine, activeSlotSeconds, coachSession.phase, dispatch, recorder, recorderState.durationMillis, template]);

  // Aralık + kısa kuyruk dolunca kayıt kendiliğinden biter; fazlası zaten videoda kesilir.
  useEffect(() => {
    if (!isCapturing || !activeSlotSeconds) return;
    if (recorderState.durationMillis / 1000 < activeSlotSeconds + AUTO_STOP_TAIL_SECONDS) return;
    // Kaydedicinin (harici sistem) süresine tepki verilir; stoppingRef çift durdurmayı engeller.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void stopRecording();
  }, [activeSlotSeconds, isCapturing, recorderState.durationMillis, stopRecording]);

  const toggleTakePlayback = useCallback((lineId: string) => {
    const uri = recordings[lineId];
    if (!uri) return;
    if (playingLineId === lineId && takePlayerStatus.playing) {
      takePlayer.pause();
      return;
    }
    takePlayer.replace(uri);
    takePlayer.play();
    setPlayingLineId(lineId);
  }, [playingLineId, recordings, takePlayer, takePlayerStatus.playing]);

  const exportDub = useCallback(async () => {
    if (!template || !canExport || !(await ensureTerms())) return;
    setError('');
    setJob(null);
    try {
      setBusyMessage('Sahne hazırlanıyor…');
      const upload = await api.uploadTemplateVideo(template, token, (fraction) => {
        if (mounted.current) setBusyMessage(uploadProgressLabel(fraction));
      });
      setBusyMessage('Kayıtlar gönderiliyor…');
      let nextJob = mode === 'ai'
        ? await api.submitAi({ videoId: upload.video_id, templateId: template.id, timeline: template.lines, voiceStyle, token: token!, options: { muteOriginalAudio, burnSubtitles, applyLipSync } })
        : mode === 'subtitles'
          ? await api.submitSubtitles({ videoId: upload.video_id, templateId: template.id, timeline: template.lines, token, muteOriginalAudio })
          : await api.submitRecordings({ videoId: upload.video_id, templateId: template.id, timeline: template.lines, recordings, token, options: { muteOriginalAudio, burnSubtitles, applyLipSync } });
      setJob(nextJob);
      setBusyMessage(nextJob.message || 'Dublaj işleniyor…');

      for (let attempt = 0; attempt < 200; attempt += 1) {
        if (nextJob.status === 'completed') break;
        if (nextJob.status === 'failed') {
          throw new Error(nextJob.error || nextJob.message || 'Dublaj tamamlanamadı.');
        }
        await delay(1500);
        const jobId = nextJob.job_id;
        nextJob = await checkJobWithRetry(() => api.job(jobId), delay, undefined, () => !mounted.current);
        if (!mounted.current) return;
        setJob(nextJob);
        setBusyMessage(nextJob.message || 'Dublaj işleniyor…');
      }
      if (nextJob.status !== 'completed') throw new Error('Video beklenenden uzun sürüyor. Birkaç dakika sonra tekrar dene.');
      setBusyMessage('');
      await notifyDubReady(template.title);
      requestAnimationFrame(() => scrollViewRef.current?.scrollToEnd({ animated: true }));
    } catch (reason) {
      setBusyMessage('');
      setError(reason instanceof Error ? reason.message : 'Dublaj oluşturulamadı.');
    }
  }, [applyLipSync, burnSubtitles, canExport, ensureTerms, mode, muteOriginalAudio, recordings, template, token, voiceStyle]);

  if (loading || !template) {
    return (
      <Screen>
        <BackBar label="Sahneler" />
        <EmptyState loading={loading} icon={error ? 'cloud-offline-outline' : 'compass-outline'} message={error || 'Sahne bulunamadı.'} />
      </Screen>
    );
  }

  const resultPath = job?.status === 'completed' ? job.download_url : null;
  const resultUrl = resultPath ? absoluteApiUrl(resultPath) : null;

  return (
    <Screen>
      <BackBar label="Sahneler" right={<Text style={styles.counter}>{recordedCount}/{template.lines.length} kayıt</Text>} />
      <ScrollView ref={scrollViewRef} contentContainerStyle={styles.content}>

        {resultUrl && resultPath ? (
          <View style={styles.resultPanel}>
            <Text style={styles.resultTitle}>{mode === 'subtitles' ? 'Altyazılı videon hazır!' : 'Dublajın hazır!'}</Text>
            <ResultVideoPlayer uri={resultUrl} token={token} />
            <DubResultActions
              downloadUrl={resultPath}
              fileName={`dublajlab-${job?.output_video_id || template.id}.mp4`}
              token={token}
              hasVip={Boolean(user?.has_active_vip)}
              onRetrySame={() => { setJob(null); setError(''); requestAnimationFrame(() => scrollViewRef.current?.scrollTo({ y: 0, animated: true })); }}
              onNewVideo={() => router.navigate('/(tabs)')}
              newVideoLabel="Başka sahne seç"
              aiOutputId={mode === 'ai' ? job?.output_video_id : null}
            />
          </View>
        ) : <>
        <Text style={styles.eyebrow}>{template.category}</Text>
        <Text style={styles.heading}>{template.title}</Text>
        <Text style={styles.description}>{template.description}</Text>
        {/* CC BY lisanslı kliplerde atıf zorunludur. */}
        <Text style={styles.attribution}>{template.source} · {template.license}</Text>

        {videoUrl && !resultUrl ? (
          <VideoView
            player={previewPlayer}
            style={styles.video}
            nativeControls
            contentFit="contain"
            fullscreenOptions={{ enable: true }}
          />
        ) : null}

        <View style={styles.tip}>
          <Text style={styles.tipTitle}>Nasıl çalışır?</Text>
          <Text style={styles.tipText}>Videoyu izle, her repliği kendi zaman aralığına uygun uzunlukta oku ve kaydı bitir.</Text>
        </View>

        <Text style={styles.sectionTitle}>Ses yöntemi</Text>
        <View style={styles.modeRow}>
          {/* Locked while a take, its countdown or a dub is running: switching would hide a running recorder. */}
          <Pressable style={[styles.modeButton, mode === 'recording' && styles.modeActive]} disabled={modeLocked} onPress={() => setMode('recording')}><Text style={styles.modeText}>Kendi sesim</Text></Pressable>
          <Pressable style={[styles.modeButton, mode === 'subtitles' && styles.modeActive]} disabled={modeLocked} onPress={() => { setMode('subtitles'); setMuteOriginalAudio(false); setBurnSubtitles(true); setApplyLipSync(false); }}><Text style={styles.modeText}>Sadece altyazı</Text></Pressable>
          <Pressable style={[styles.modeButton, mode === 'ai' && styles.modeActive]} disabled={modeLocked} onPress={() => void chooseAiMode()}><Text style={styles.modeText}>{beta ? 'AI ses' : 'AI ses · VIP'}</Text></Pressable>
        </View>
        {mode === 'ai' ? <View style={styles.voiceGrid}>{voiceStyles.map((item) => <VoiceChoice key={item.id} item={item} selected={voiceStyle === item.id} onSelect={() => setVoiceStyle(item.id)} />)}</View> : null}
        {mode === 'ai' && beta && !user?.has_active_vip ? <Text style={styles.settingHint}>{`Beta süresince günde ${dailyAiLimit} AI dublaj ücretsiz. Replikler, seslendirme için ElevenLabs, Microsoft veya Google ses servisine gönderilir.`}</Text> : null}

        {mode === 'recording' ? <><Text style={styles.sectionTitle}>Replikleri seslendir</Text><DubbingCoachIntro onOpenHistory={() => router.push('/coach-history' as Href)} /></> : null}
        {mode === 'recording' ? template.lines.map((line, index) => {
          const isActive = activeLineId === line.id;
          const isCountingDown = isActive && coachSession.phase === 'countdown';
          const isRecording = isActive && coachSession.phase === 'recording';
          const isRecorded = Boolean(recordings[line.id]);
          const slotDuration = Math.max(0, line.end - line.start);
          const lineKey = coachLineKey(template.id, line.id);
          const coachResult = isRecorded && !isActive ? coachResults[lineKey] : undefined;
          return (
            <View key={line.id} style={[styles.lineCard, isActive && styles.lineCardActive]}>
              <View style={styles.lineHeader}>
                <Text style={styles.lineNumber}>REPLİK {index + 1}</Text>
                <Text style={styles.lineTime}>{line.start.toFixed(1)}–{line.end.toFixed(1)} sn · hedef {slotDuration.toFixed(1)} sn</Text>
              </View>
              <Text style={styles.lineText}>{line.text}</Text>
              {isCountingDown ? <CoachCountdown value={coachSession.countdown} /> : null}
              {isRecording ? (
                <LiveCoachMeter
                  elapsedSeconds={recorderState.durationMillis / 1000}
                  slotSeconds={slotDuration}
                  levelDb={typeof recorderState.metering === 'number' ? recorderState.metering : null}
                />
              ) : null}
              {coachResult ? (
                <CoachResultCard
                  result={coachResult}
                  bestScore={bestByLine[lineKey]}
                  isPlaying={playingLineId === line.id && takePlayerStatus.playing}
                  onListen={() => toggleTakePlayback(line.id)}
                />
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={Boolean(activeLineId && !isActive) || Boolean(busyMessage)}
                onPress={() => void (isCountingDown ? cancelCountdown() : isRecording ? stopRecording() : startRecording(line.id))}
                style={({ pressed }) => [styles.recordButton, isActive && styles.stopButton, pressed && styles.pressed]}>
                <Text style={[styles.recordButtonText, isActive && styles.stopButtonText]}>
                  {isCountingDown ? 'İptal' : isRecording ? 'Kaydı bitir' : isRecorded ? 'Tekrar dene' : 'Kayda başla'}
                </Text>
              </Pressable>
            </View>
          );
        }) : null}

        <Text style={styles.sectionTitle}>Video ayarları</Text>
        <View style={styles.settingsPanel}>
          <View style={styles.setting}><View style={styles.settingCopy}><Text style={styles.settingTitle}>Orijinal sesi kapat</Text><Text style={styles.settingHint}>Dublajın net duyulmasını sağlar.</Text></View><Switch value={muteOriginalAudio} onValueChange={setMuteOriginalAudio} trackColor={{ true: theme.greenDark }} thumbColor={muteOriginalAudio ? theme.green : theme.muted} /></View>
          {mode !== 'subtitles' ? <View style={styles.setting}><View style={styles.settingCopy}><Text style={styles.settingTitle}>Altyazı ekle</Text><Text style={styles.settingHint}>Replikler yalnızca kendi zaman aralığında görünür.</Text></View><Switch value={burnSubtitles} onValueChange={setBurnSubtitles} trackColor={{ true: theme.greenDark }} thumbColor={burnSubtitles ? theme.green : theme.muted} /></View> : null}
          {mode !== 'subtitles' && lipSyncEnabled && (user?.has_active_vip || !beta) ? <View style={styles.setting}><View style={styles.settingCopy}><Text style={styles.settingTitle}>{beta ? 'Dudak senkronu' : 'Dudak senkronu · VIP'}</Text>{beta ? null : <Text style={styles.settingHint}>Aktif VIP üyelik gerektirir.</Text>}</View><Switch value={applyLipSync} onValueChange={(value) => { if (value && !user?.has_active_vip) { Alert.alert('VIP gerekli', 'Dudak senkronu yalnızca VIP üyelikte kullanılabilir.'); return; } setApplyLipSync(value); }} trackColor={{ true: theme.greenDark }} thumbColor={applyLipSync ? theme.green : theme.muted} /></View> : null}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {busyMessage ? (
          <View style={styles.progressPanel}>
            <Text style={styles.progressText}>{busyMessage}</Text>
            <Text style={styles.progressValue}>%{job?.progress ?? 0}</Text>
          </View>
        ) : null}
        <ActionButton
          label={busyMessage || (canExport ? mode === 'subtitles' ? 'Altyazılı videoyu oluştur' : 'Dublajı oluştur' : mode === 'ai' ? beta ? 'AI ses için giriş yap' : 'VIP ve giriş gerekli' : `${template.lines.length - recordedCount} kayıt kaldı`)}
          disabled={!canExport || Boolean(busyMessage) || Boolean(activeLineId)}
          requiresOnline
          onPress={() => void exportDub()}
        />
        </>}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 45 },
  counter: { color: theme.muted, fontWeight: '700' },
  eyebrow: { color: theme.green, fontSize: 11, fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 10 },
  heading: { color: theme.text, fontSize: 30, fontWeight: '900', letterSpacing: -0.8, marginTop: 5 },
  description: { color: theme.muted, fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 6 },
  attribution: { color: theme.muted, fontSize: 11, lineHeight: 16, opacity: 0.8, marginBottom: 16 },
  video: { width: '100%', aspectRatio: 16 / 9, borderRadius: 20, backgroundColor: '#000', overflow: 'hidden' },
  tip: { padding: 16, borderRadius: 17, backgroundColor: theme.greenDark, borderWidth: 1, borderColor: '#426715', marginTop: 16 },
  tipTitle: { color: theme.green, fontWeight: '900', marginBottom: 5 },
  tipText: { color: '#d9f99d', lineHeight: 20 },
  sectionTitle: { color: theme.text, fontSize: 20, fontWeight: '900', marginTop: 25, marginBottom: 12 },
  lineCard: { padding: 17, borderRadius: 19, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, marginBottom: 11 },
  lineCardActive: { borderColor: theme.danger },
  lineHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  lineNumber: { color: theme.purple, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  lineTime: { color: theme.muted, fontSize: 12, fontWeight: '700' },
  lineText: { color: theme.text, fontSize: 17, lineHeight: 24, fontWeight: '700', marginVertical: 13 },
  recordingTime: { color: theme.danger, fontWeight: '800', marginBottom: 10 },
  saved: { color: theme.green, fontWeight: '800', marginBottom: 10 },
  recordButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border },
  stopButton: { backgroundColor: '#4c101d', borderColor: theme.danger },
  recordButtonText: { color: theme.text, fontWeight: '900' },
  stopButtonText: { color: '#fecdd3' },
  pressed: { opacity: 0.7 },
  error: { color: '#fecdd3', backgroundColor: '#3f1019', borderRadius: 14, padding: 13, lineHeight: 20, marginBottom: 12 },
  progressPanel: { flexDirection: 'row', justifyContent: 'space-between', padding: 16, backgroundColor: theme.surfaceRaised, borderRadius: 16, marginBottom: 12 },
  progressText: { color: theme.text, flex: 1, fontWeight: '700' },
  progressValue: { color: theme.green, fontWeight: '900' },
  resultPanel: { gap: 13, padding: 16, backgroundColor: theme.greenDark, borderRadius: 20 },
  resultTitle: { color: theme.green, fontSize: 22, fontWeight: '900' },
  modeRow: { flexDirection: 'row', gap: 9, marginBottom: 12 },
  modeButton: { flex: 1, padding: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  modeActive: { backgroundColor: theme.greenDark, borderColor: theme.green }, modeText: { color: theme.text, fontWeight: '900', textAlign: 'center' },
  voiceGrid: { gap: 8, marginBottom: 8 }, voiceCard: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }, voiceCardSelected: { borderColor: theme.green }, voiceSelect: { flex: 1, padding: 14 }, voiceName: { color: theme.text, fontWeight: '800' }, listen: { color: theme.purple, padding: 14, fontWeight: '900' },
  settingsPanel: { backgroundColor: theme.surface, borderRadius: 18, borderWidth: 1, borderColor: theme.border, paddingHorizontal: 15, marginBottom: 14 }, setting: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border }, settingCopy: { flex: 1, paddingRight: 12 }, settingTitle: { color: theme.text, fontWeight: '800' }, settingHint: { color: theme.muted, fontSize: 12, marginTop: 3 },
});
