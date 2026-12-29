import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Clock3,
  Crown,
  Download,
  Film,
  FolderOpen,
  Layers,
  LockKeyhole,
  LoaderCircle,
  Mic2,
  Play,
  RefreshCw,
  RotateCcw,
  ServerCrash,
  ShieldCheck,
  Share2,
  Sparkles,
  Subtitles,
  Video,
  WandSparkles,
  Link
} from 'lucide-react'
import { AppToast, type ToastKind } from './components/AppToast'
import { OfflineBanner } from './components/OfflineBanner'
import { useOnlineStatus } from './hooks/useOnlineStatus'
import { useTermsGate } from './hooks/useTermsGate'
import { DemoTeaser } from './components/DemoTeaser'
import { TimelineRecorder, type RecorderDraft } from './components/TimelineRecorder'
import { AiTimelineEditor, type AiDraft } from './components/AiTimelineEditor'
import { JobFailurePanel } from './components/JobFailurePanel'
import { TemplateGallery } from './components/TemplateGallery'
import { Toggle } from './components/Toggle'
import { UploadZone } from './components/UploadZone'
import { VoiceCards } from './components/VoiceCards'
import { ResultVideoPlayer } from './components/ResultVideoPlayer'
import { PlatformNavbar } from './components/PlatformNavbar'
import { PlatformFooter } from './components/PlatformFooter'
import { HowToModal } from './components/HowToModal'
import { ShowcaseDubs } from './components/ShowcaseDubs'
import { DailyDub } from './components/DailyDub'
import { DailyProgress } from './components/DailyProgress'
import { LoginRequired } from './components/LoginRequired'
import { EthicsNotice } from './components/EthicsNotice'
import { SceneDetail } from './components/SceneDetail'
import { AuthPage } from './components/AuthPage'
import { LegalCorporateModal } from './components/LegalCorporateModal'
import { PrivacyNotice } from './components/PrivacyNotice'
import { TermsOfUse } from './components/TermsOfUse'
import { AccountDeletionInfo } from './components/AccountDeletionInfo'
import { AiResultReport } from './components/AiResultReport'
import { UserLibrary } from './components/UserLibrary'
import { AdminModerationPanel } from './components/AdminModerationPanel'
import { AdminOpsPanel } from './components/AdminOpsPanel'
import { AdminMfaGate } from './components/AdminMfaGate'
import { AccountSettings } from './components/AccountSettings'
import { BetaInfo } from './components/BetaInfo'
import { Membership } from './components/Membership'
import {
  absoluteApiUrl,
  downloadFileUrl,
  fetchDemoPolicy,
  fetchTemplate,
  processRecordings,
  processVideo,
  startSceneVideo,
  uploadVideo,
  waitForJobCompletion,
  getMe,
  getMeFromSessionCookie,
  clearAdminMfaSession,
  trackProductEvent,
} from './lib/api'
import { shouldShowLipSync } from './lib/lipSync'
import { BetaAccessContext } from './lib/betaAccess'
import { TermsContext } from './lib/terms'
import { refreshMembershipUser } from './lib/membershipAccess'
import {
  AUTH_UNAUTHORIZED_EVENT,
  cacheSessionUser,
  clearCachedSessionUser,
  clearSessionExpiry,
  consumeOAuthRedirectToken,
  getSessionExpiry,
  isOAuthCallbackPath,
  readCachedSessionUser,
  setSessionExpiry,
  setSessionExpiryFromToken,
} from './lib/session'
import { NotFound } from './components/NotFound'
import { pathForTab, routeFromPath } from './lib/navigation'
import { aiSceneLines, localizeTemplate } from './lib/templateUtils'
import { useLanguage } from './LanguageContext'
import type {
  DemoPolicy,
  Tab,
  JobResponse,
  TimelineLine,
  UploadResponse,
  VideoTemplate,
  VoiceStyle,
  User,
} from './types'

type Stage = 'idle' | 'uploading' | 'ready' | 'processing' | 'completed'
type DubbingMode = 'my-voice' | 'ai-voice'
type SourceMode = 'upload' | 'templates'

type ShareCapableNavigator = {
  share?: (data?: ShareData) => Promise<void>
}

interface ToastState {
  id: number
  message: string
  kind: ToastKind
}

interface ErrorDetails {
  title: string
  message: string
  hint: string
  icon: typeof AlertCircle
}

function formatBytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function templateAssetUrl(path: string) {
  return path.startsWith('http://') || path.startsWith('https://')
    ? path
    : path.startsWith('/')
      ? path
      : `/${path}`
}

function templateFilename(template: VideoTemplate) {
  const extension = template.video_url?.split(/[?#]/)[0].match(/\.(mp4|mov|webm)$/i)?.[0]
  return `${template.id}${extension ?? '.mp4'}`
}

function explainError(message: string, t: (key: string) => string): ErrorDetails {
  const normalized = message.toLocaleLowerCase('tr-TR')
  if (normalized.includes('sunucu şu anda çok yoğun') || message === t('error.busy_message')) {
    return {
      title: t('error.busy_title'),
      message,
      hint: t('error.busy_hint'),
      icon: ServerCrash,
    }
  }
  if (normalized.includes('export hakkınızı doldurdunuz') || normalized.includes('video oluşturma hakkını doldurdun') || message === t('error.account_daily_message')) {
    return {
      title: t('error.account_daily_title'),
      message,
      hint: t('error.account_daily_hint'),
      icon: ShieldCheck,
    }
  }
  if (normalized.includes('günlük export sınırı') || normalized.includes('bugünlük video sınırı') || normalized.includes('çok fazla istek') || normalized.includes('çok fazla video yükledin')) {
    return {
      title: t('error.daily_title'),
      message,
      hint: t('error.daily_hint'),
      icon: ShieldCheck,
    }
  }
  if (
    (normalized.includes('en fazla')
    && (normalized.includes('mb') || normalized.includes('saniye')))
    || normalized.includes('izin verilen sınır')
  ) {
    return {
      title: t('error.limit_title'),
      message,
      hint: t('error.limit_hint'),
      icon: AlertCircle,
    }
  }
  if (normalized.includes('sunucuya ulaşılamadı') || normalized.includes('could not reach the server')) {
    return {
      title: t('error.backend_title'),
      message,
      hint: t('error.backend_hint'),
      icon: ServerCrash,
    }
  }
  if (normalized.includes('ffmpeg') || normalized.includes('medya işlemi') || normalized.includes('video işlenemedi') || normalized.includes('video şu an hazırlanamıyor')) {
    return {
      title: t('error.ffmpeg_title'),
      message,
      hint: t('error.ffmpeg_hint'),
      icon: Film,
    }
  }
  // Only microphone texts: "izin verilen sınır" (upload limits) also contains "izin".
  if (normalized.includes('mikrofon') || normalized.includes('microphone')) {
    return {
      title: t('error.microphone_title'),
      message,
      hint: t('error.microphone_hint'),
      icon: Mic2,
    }
  }
  return {
    title: t('error.generic_title'),
    message,
    hint: t('error.generic_hint'),
    icon: AlertCircle,
  }
}

function localizeJobMessage(
  message: string,
  progress: number,
  language: 'TR' | 'EN',
  t: (key: string) => string,
) {
  if (language === 'TR') return message || t('studio.job.queued')

  const normalized = message.toLocaleLowerCase('tr-TR')
  const knownStages: Array<[string, string]> = [
    ['ai ses hazırlanıyor', 'studio.job.ai_audio'],
    ['ses kayıtları doğrulandı', 'studio.job.recordings_validated'],
    ['ses kayıtları kontrol edildi', 'studio.job.recordings_validated'],
    ['altyazılar kontrol edildi', 'studio.job.subtitles'],
    ['yüz analiz ediliyor', 'studio.job.face_analysis'],
    ['dudak senkronizasyonu uygulanıyor', 'studio.job.lipsync'],
    ['altyazı hazırlanıyor', 'studio.job.subtitles'],
    ['altyazılar hazırlandı', 'studio.job.subtitles'],
    ['video, ses ve altyazı birleştiriliyor', 'studio.job.mixing'],
    ['kayıtlar zaman çizelgesine yerleştiriliyor', 'studio.job.timeline'],
    ['kayıtlar videoya yerleştiriliyor', 'studio.job.timeline'],
    ['mp4 çıktısı kaydediliyor', 'studio.job.saving'],
    ['video kaydediliyor', 'studio.job.saving'],
    ['sırada bekliyor', 'studio.job.waiting'],
    ['sıraya alındı', 'studio.job.queued'],
  ]
  const matched = knownStages.find(([needle]) => normalized.includes(needle))
  if (matched) return t(matched[1])
  if (progress >= 90) return t('studio.job.saving')
  if (progress >= 55) return t('studio.job.mixing')
  if (progress >= 20) return t('studio.job.processing')
  return t('studio.job.queued')
}

function localizeServerMessage(
  message: string,
  language: 'TR' | 'EN',
  t: (key: string) => string,
) {
  if (language === 'TR') return message
  const normalized = message.toLocaleLowerCase('tr-TR')
  if (normalized.includes('sunucu şu anda çok yoğun')) {
    return t('error.busy_message')
  }
  if (normalized.includes('ai dublaj hakkını doldurdun')) {
    return t('error.ai_daily_message')
  }
  if (normalized.includes('export hakkınızı doldurdunuz') || normalized.includes('video oluşturma hakkını doldurdun')) {
    return t('error.account_daily_message')
  }
  if (normalized.includes('replik bitiş zamanı') || normalized.includes('video süresini aşıyor') || normalized.includes('videonun bitişinden sonra') || normalized.includes('videodan sonra bitiyor')) {
    return t('timeline.duration_error')
  }
  if (normalized.includes('sadece vip') || normalized.includes('vip kullanıc') || normalized.includes('vip üyelere')) {
    return t('error.vip_message')
  }
  if (normalized.includes('bugünlük video sınırı') || normalized.includes('günlük export sınırı')) {
    return t('error.guest_daily_message')
  }
  if (normalized.includes('çok fazla video yükledin')) {
    return t('error.upload_daily_message')
  }
  if (normalized.includes('sunucu şu an çok dolu')) {
    return t('error.busy_message')
  }
  if (normalized.includes('video şu an hazırlanamıyor')) {
    return t('error.ffmpeg_message')
  }
  if (normalized.includes('dudak senkronizasyonu')) {
    return t('error.lipsync_message')
  }
  if (normalized.includes('video hazırlanamadı') || normalized.includes('video oluşturulamadı') || normalized.includes('video yarıda kaldı')) {
    return t('error.job_failed')
  }
  if (normalized.includes('ffmpeg') || normalized.includes('medya işlemi')) {
    return t('error.ffmpeg_message')
  }
  if (normalized.includes('sunucuya ulaşılamadı') || normalized.includes('could not reach the server')) {
    return t('error.backend_message')
  }
  if (normalized.includes('en fazla') || normalized.includes('izin verilen sınırı')) {
    return t('error.limit_message')
  }
  return t('error.server_message')
}

/* ── Mock preview lines used in the hero & empty editor state ── */
// "Köprüde Ayrılık" sahnesinin gerçek replik aralıkları.
const MOCK_LINES = [
  { textKey: 'studio.preview.line1', time: '0:00 – 0:02' },
  { textKey: 'studio.preview.line2', time: '0:02 – 0:06' },
  { textKey: 'studio.preview.line3', time: '0:06 – 0:09' },
]

/* ── Feature strip items ── */
const FEATURES = [
  { icon: Mic2, labelKey: 'studio.feature.voice' },
  { icon: Layers, labelKey: 'studio.feature.timeline' },
  { icon: Video, labelKey: 'studio.feature.export' },
  { icon: Subtitles, labelKey: 'studio.feature.subtitles' },
  { icon: ShieldCheck, labelKey: 'studio.feature.copyright' },
] as const

const PRIVATE_TABS = new Set<Tab>(['library', 'account', 'admin', 'admin_ops'])

const TAB_TITLES: Partial<Record<Tab, string>> = {
  play: 'nav.play',
  privacy: 'footer.links.privacy',
  terms: 'footer.links.terms',
  scenes: 'nav.scenes',
  scene_detail: 'nav.scenes',
  dubs: 'nav.dubs',
  daily: 'nav.daily',
  login: 'nav.login',
  register: 'nav.register',
  forgot_password: 'auth.forgot.title',
  reset_password: 'auth.reset.title',
  library: 'nav.library',
  account: 'drop.account',
  membership: 'drop.membership',
  admin: 'nav.moderation_panel',
  admin_ops: 'nav.system_status',
  not_found: 'not_found.title',
}

function App() {
  const { t, language } = useLanguage()
  const isOnline = useOnlineStatus()
  const videoRef = useRef<HTMLVideoElement>(null)
  const outputSectionRef = useRef<HTMLElement>(null)
  const retryActionRef = useRef<null | (() => Promise<void>)>(null)
  const activeJobControllerRef = useRef<AbortController | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const [activeLegalPage, setActiveLegalPage] = useState<
    'about' | 'contact' | 'privacy' | 'copyright' | 'refund' | 'distance_selling' | null
  >(null)
  const [stage, setStage] = useState<Stage>('idle')
  // Fraction of the source video sent to the API; null when no byte count is known.
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [mode, setMode] = useState<DubbingMode>('my-voice')
  const [sourceMode, setSourceMode] = useState<SourceMode>('upload')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploadRightsConfirmed, setUploadRightsConfirmed] = useState(false)
  const [upload, setUpload] = useState<UploadResponse | null>(null)
  const [selectedTemplate, setSelectedTemplate] = useState<VideoTemplate | null>(null)
  const [selectingTemplateId, setSelectingTemplateId] = useState('')
  // AI mode script: one line per card, each voiced at its own start time.
  const [aiLines, setAiLines] = useState<TimelineLine[]>([])
  const [aiLinesValid, setAiLinesValid] = useState(false)
  const handleAiLinesChange = useCallback((lines: TimelineLine[], valid: boolean) => {
    setAiLines(lines)
    setAiLinesValid(valid)
  }, [])
  const aiText = aiLines.map((line) => line.text.trim()).filter(Boolean).join('\n').slice(0, 500)
  const jobStatusRef = useRef<HTMLDivElement | null>(null)
  // Kayıtlar ve AI metni, kullanıcı ses türünü ya da sayfayı değiştirdiğinde kaybolmasın.
  const recorderDraftRef = useRef<RecorderDraft | null>(null)
  const aiDraftRef = useRef<AiDraft | null>(null)
  const editorKey = upload?.video_id ?? selectedTemplate?.id ?? ''
  /** Her yeni kaynakta artar; eski yükleme ya da dublajın sonucu yeni projeye yazılmaz. */
  const projectRef = useRef(0)
  const [voiceStyle, setVoiceStyle] = useState<VoiceStyle>('dramatic')
  const [lastAiProcessSignature, setLastAiProcessSignature] = useState<string | null>(null)
  const [muteOriginal, setMuteOriginal] = useState(true)
  const [burnSubtitles, setBurnSubtitles] = useState(true)
  const [applyLipSync, setApplyLipSync] = useState(false)
  const [outputUrl, setOutputUrl] = useState('')
  const [error, setError] = useState('')
  const [retryLabel, setRetryLabel] = useState('')
  const [jobProgress, setJobProgress] = useState(0)
  const [jobMessage, setJobMessage] = useState('')
  const [jobError, setJobError] = useState('')
  const [usedBackupVoice, setUsedBackupVoice] = useState(false)
  // Set only when the finished video has an AI voice.
  const [aiOutputId, setAiOutputId] = useState<string | null>(null)
  const [demoPolicy, setDemoPolicy] = useState<DemoPolicy | null>(null)
  const initialRoute = routeFromPath(window.location.pathname)
  const [activeTab, setActiveTab] = useState<Tab>(initialRoute.tab)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [showHowTo, setShowHowTo] = useState(false)
  const [detailTemplateId, setDetailTemplateId] = useState<string | null>(initialRoute.templateId)
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [sessionChecked, setSessionChecked] = useState(false)
  const hasVip = Boolean(currentUser?.has_active_vip)
  const beta = demoPolicy?.beta_access ?? true
  const dailyAiLimit = demoPolicy?.beta_daily_ai_limit ?? 3
  const canUseAi = hasVip || (beta && Boolean(currentUser))
  const aiDraftSignature = JSON.stringify([
    upload?.video_id ?? '',
    aiLines.map(({ start, end, text: lineText }) => [start, end, lineText.trim()]),
    voiceStyle,
    muteOriginal,
    burnSubtitles,
    applyLipSync,
  ])

  // After "Oluştur" the status card appears below the fold; bring it into view.
  useEffect(() => {
    if (stage !== 'processing') return
    const frame = window.requestAnimationFrame(() => {
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      jobStatusRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [stage])

  const refreshCurrentMembership = useCallback(async () => {
    const refreshedUser = await refreshMembershipUser(currentUser, getMeFromSessionCookie)
    if (refreshedUser) setCurrentUser(refreshedUser)
    return refreshedUser
  }, [currentUser])

  useEffect(() => {
    if (!hasVip || !shouldShowLipSync(demoPolicy)) setApplyLipSync(false)
  }, [demoPolicy, hasVip])

  useEffect(() => {
    if (activeTab === 'scenes') trackProductEvent('catalog_view')
  }, [activeTab])

  useEffect(() => {
    if (!currentUser) return

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshCurrentMembership()
    }
    window.addEventListener('focus', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      window.removeEventListener('focus', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [currentUser, refreshCurrentMembership])

  useEffect(() => {
    // Token yalnızca bu sekmenin başlattığı OAuth dönüşünden alınır; dış bağlantılar oturum açtıramaz.
    const urlToken = consumeOAuthRedirectToken(window.location)
    if (isOAuthCallbackPath(window.location.pathname)) {
      window.history.replaceState({}, document.title, '/')
    }
    if (urlToken) {
      clearAdminMfaSession()
      localStorage.setItem('token', urlToken)
      setSessionExpiryFromToken(urlToken)
    }

    if (!navigator.onLine) {
      const cachedUser = readCachedSessionUser<User>()
      if (cachedUser && getSessionExpiry() > Date.now()) setCurrentUser(cachedUser)
      setSessionChecked(true)
      return
    }

    getMeFromSessionCookie()
      .then(user => {
        localStorage.removeItem('token')
        cacheSessionUser(user)
        if (!getSessionExpiry()) setSessionExpiry(4320 * 60)
        setCurrentUser(user)
      })
      .catch(() => {
        if (!localStorage.getItem('token')) return
        return getMe()
          .then(user => {
            cacheSessionUser(user)
            setCurrentUser(user)
          })
          .catch(() => {
            if (navigator.onLine) localStorage.removeItem('token')
          })
      })
      .finally(() => setSessionChecked(true))
  }, [])

  useEffect(() => {
    // Tarayıcı sekmesi ve geçmişi hangi sayfada olunduğunu göstersin.
    const key = TAB_TITLES[activeTab]
    document.title = key ? `${t(key)} — DublajLab` : t('app.title')
  }, [activeTab, t])

  useEffect(() => {
    // Bulunamayan adres olduğu gibi kalır; ziyaretçi hangi bağlantının bozuk olduğunu görebilir.
    if (activeTab === 'not_found') return
    const path = pathForTab(activeTab, detailTemplateId)
    if (window.location.pathname !== path) {
      window.history.pushState({}, document.title, path)
    }
  }, [activeTab, detailTemplateId])

  const routeKey = `${activeTab}:${activeTab === 'scene_detail' ? detailTemplateId : ''}`
  const shownRouteRef = useRef(routeKey)
  const keepScrollRef = useRef(false)
  const openStudioRef = useRef(false)

  useLayoutEffect(() => {
    // Yeni sayfa baştan açılsın; yoksa uzun listeden seçilen sahne sayfanın altında kalıyor.
    if (shownRouteRef.current === routeKey) return
    shownRouteRef.current = routeKey
    const keepScroll = keepScrollRef.current
    // Yarım kalan bir sahne varken (örneğin giriş yapıp dönünce) stüdyodan devam edilir.
    const openStudio = openStudioRef.current || (activeTab === 'play' && Boolean(selectedTemplate || upload))
    keepScrollRef.current = false
    openStudioRef.current = false
    // Geri/ileri tuşunda konumu tarayıcı geri yükler.
    if (keepScroll) return
    const studio = openStudio ? document.getElementById('studio-source-panel') : null
    if (studio) studio.scrollIntoView({ behavior: 'instant', block: 'start' })
    else window.scrollTo({ top: 0, behavior: 'instant' })
  }, [activeTab, routeKey, selectedTemplate, upload])

  useEffect(() => {
    const handlePopState = () => {
      keepScrollRef.current = true
      const route = routeFromPath(window.location.pathname)
      setDetailTemplateId(route.templateId)
      setActiveTab(route.tab)
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])


  const handleTabTemplateSelect = (templateId: string) => {
    setDetailTemplateId(templateId);
    setActiveTab('scene_detail');
  }

  const handlePlayScene = (templateId: string, sceneMode: DubbingMode = 'my-voice') => {
    const draft = recorderDraftRef.current
    const unfinished = stage !== 'completed' && stage !== 'processing'
    const hasUnusedRecordings = unfinished && draft?.key === editorKey && draft.clips.size > 0
    const aiDraft = aiDraftRef.current
    const sceneLines = aiSceneLines(selectedTemplate) ?? []
    const hasEditedScript = unfinished && aiDraft?.key === editorKey && aiDraft.lines.some((line, index) => (
      line.text.trim() !== '' && (aiDraft.lines.length !== sceneLines.length || line.text !== sceneLines[index]?.text)
    ))
    if (hasUnusedRecordings && !window.confirm(t('action.discard_recordings'))) return
    if (!hasUnusedRecordings && hasEditedScript && !window.confirm(t('action.discard_script'))) return
    // A running dub keeps running on the server (and uses a daily dub) even if the user moves on.
    if (stage === 'processing' && !window.confirm(t(currentUser ? 'action.leave_processing_member' : 'action.leave_processing_guest'))) return
    // Stüdyo zaten açıksa adres değişmez; panel burada görünür yapılır.
    if (activeTab === 'play') requestAnimationFrame(scrollToSourcePanel)
    else openStudioRef.current = true
    setActiveTab('play');
    void handleTemplateSelect(templateId, sceneMode);
  }

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = null
    setToast(null)
  }, [])

  const showToast = useCallback((message: string, kind: ToastKind = 'info') => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    setToast({ id: Date.now(), message, kind })
    // Long messages and errors stay longer, so there is time to read them.
    const readingTime = Math.min(10000, Math.max(4000, message.length * 60))
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, kind === 'error' || kind === 'warning' ? Math.max(readingTime, 7000) : readingTime)
  }, [])
  const { ensureTerms, termsDialog } = useTermsGate(currentUser, setCurrentUser, showToast)

  const expireSession = useCallback(() => {
    // Only a session that ended while in use sends the visitor to the login page;
    // leftovers from an old visit are cleared quietly, so a shared link still opens.
    const hadSession = Boolean(currentUser)
    localStorage.removeItem('token')
    clearSessionExpiry()
    clearCachedSessionUser()
    clearAdminMfaSession()
    setCurrentUser(null)
    if (hadSession) {
      setActiveTab('login')
      showToast(t('auth.session_expired'), 'warning')
    }
  }, [currentUser, showToast, t])

  useEffect(() => {
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, expireSession)
    return () => window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, expireSession)
  }, [expireSession])

  useEffect(() => {
    if (!currentUser) return
    cacheSessionUser(currentUser)
    const expiresAt = getSessionExpiry()
    if (!expiresAt) return
    const remaining = expiresAt - Date.now()
    if (remaining <= 0) {
      expireSession()
      return
    }
    const timeout = window.setTimeout(expireSession, remaining)
    return () => window.clearTimeout(timeout)
  }, [currentUser, expireSession])

  useEffect(() => {
    const refreshAfterReconnect = () => {
      void fetchDemoPolicy().then(setDemoPolicy).catch(() => undefined)
      if (currentUser) void refreshCurrentMembership().then((user) => {
        if (user) cacheSessionUser(user)
      })
    }
    window.addEventListener('online', refreshAfterReconnect)
    return () => window.removeEventListener('online', refreshAfterReconnect)
  }, [currentUser, refreshCurrentMembership])

  const copyOutput = useCallback(async () => {
    if (!outputUrl) return
    try {
      await navigator.clipboard.writeText(outputUrl)
      showToast(t('studio.export.copied'), 'success')
    } catch {
      showToast(t('action.failed'), 'error')
    }
  }, [outputUrl, showToast, t])

  const shareOutput = useCallback(async () => {
    if (!outputUrl) return
    const nativeShare = (navigator as unknown as ShareCapableNavigator).share
    if (nativeShare) {
      try {
        await nativeShare.call(navigator, {
          title: 'DublajLab',
          text: t('studio.export.share_text'),
          url: outputUrl,
        })
        return
      } catch (shareError) {
        if (shareError instanceof DOMException && shareError.name === 'AbortError') return
      }
    }
    await copyOutput()
  }, [copyOutput, outputUrl, t])

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
  }, [])

  useEffect(() => {
    if (!outputUrl || stage !== 'completed') return
    const frame = window.requestAnimationFrame(() => {
      outputSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [outputUrl, stage])

  const localPreviewUrl = useMemo(
    () => (selectedFile ? URL.createObjectURL(selectedFile) : ''),
    [selectedFile],
  )
  const errorDetails = useMemo(() => (error ? explainError(error, t) : null), [error, t])

  useEffect(() => {
    return () => {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl)
    }
  }, [localPreviewUrl])

  useEffect(() => {
    return () => activeJobControllerRef.current?.abort()
  }, [])

  useEffect(() => {
    if ((!selectedFile && !selectedTemplate) || stage === 'idle') return

    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [selectedFile, selectedTemplate, stage])

  useEffect(() => {
    let active = true
    void fetchDemoPolicy()
      .then((policy) => {
        if (active) setDemoPolicy(policy)
      })
      .catch(() => {
        // Upload/process requests already surface backend connectivity errors.
      })
    return () => {
      active = false
    }
  }, [])

  const clearFeedback = () => {
    setError('')
    setRetryLabel('')
    retryActionRef.current = null
  }

  const startProject = () => {
    activeJobControllerRef.current?.abort()
    projectRef.current += 1
    return projectRef.current
  }

  const handleFile = async (file: File) => {
    if (!uploadRightsConfirmed) return
    if (!isOnline) {
      showToast(t('network.online_required'), 'warning')
      return
    }
    if (!(await ensureTerms())) return
    trackProductEvent('source_upload_selected')
    const project = startProject()
    setSourceMode('upload')
    setSelectedTemplate(null)
    setSelectedFile(file)
    setUpload(null)
    setLastAiProcessSignature(null)
    setOutputUrl('')
    clearFeedback()
    setUploadProgress(null)
    setStage('uploading')
    try {
      const result = await uploadVideo(file, setUploadProgress)
      if (projectRef.current !== project) return
      trackProductEvent('upload_succeeded')
      setUpload(result)
      setStage('ready')
    } catch (uploadError) {
      if (projectRef.current !== project) return
      trackProductEvent('upload_failed')
      setStage('idle')
      setError(
        uploadError instanceof Error
          ? localizeServerMessage(uploadError.message, language, t)
          : t('action.upload_error'),
      )
      retryActionRef.current = () => handleFile(file)
      setRetryLabel(t('action.retry_upload'))
    }
  }

  const handleTemplateSelect = async (templateId: string, sceneMode: DubbingMode = 'my-voice') => {
    if (!isOnline) {
      showToast(t('network.online_required'), 'warning')
      return
    }
    if (!(await ensureTerms())) return
    trackProductEvent('source_template_selected')
    const project = startProject()
    const replaced = () => projectRef.current !== project
    setSourceMode('templates')
    clearFeedback()
    setSelectingTemplateId(templateId)
    setOutputUrl('')
    setLastAiProcessSignature(null)
    let loadedTemplate: VideoTemplate | null = null
    try {
      const template = localizeTemplate(await fetchTemplate(templateId), language)
      if (replaced()) return
      loadedTemplate = template
      setSelectedTemplate(template)
      setSelectedFile(null)
      setUpload(null)
      setMode(sceneMode)
      if (template.video_url) {
        setStage('uploading')
        setUploadProgress(null)
        const sceneVideo = await startSceneVideo(template.id)
        if (replaced()) return
        if (sceneVideo) {
          setUpload(sceneVideo)
          setStage('ready')
          return
        }
        // The server has no copy of this scene: send it from here.
        const mediaResponse = await fetch(templateAssetUrl(template.video_url))
        if (!mediaResponse.ok) {
          throw new Error(t('action.template_file_error'))
        }
        const mediaBlob = await mediaResponse.blob()
        if (replaced()) return
        const mediaFile = new File([mediaBlob], templateFilename(template), {
          type: mediaBlob.type || 'video/mp4',
        })
        setSelectedFile(mediaFile)
        const result = await uploadVideo(mediaFile, setUploadProgress)
        if (replaced()) return
        setUpload(result)
      }
      setStage('ready')
    } catch (templateError) {
      if (replaced()) return
      setStage(loadedTemplate ? 'ready' : 'idle')
      setError(
        templateError instanceof Error
          ? localizeServerMessage(templateError.message, language, t)
          : t('action.template_error'),
      )
    } finally {
      if (!replaced()) setSelectingTemplateId('')
    }
  }

  const beginProcessing = () => {
    activeJobControllerRef.current?.abort()
    activeJobControllerRef.current = null
    setError('')
    setRetryLabel('')
    retryActionRef.current = null
    setOutputUrl('')
    setJobProgress(0)
    setJobMessage(t('action.export_preparing'))
    setJobError('')
    setStage('processing')
  }

  const completeProcessing = (downloadUrl: string, backupVoice = false, aiResultId: string | null = null) => {
    trackProductEvent('export_succeeded')
    setJobProgress(100)
    setJobMessage(t('action.export_ready'))
    setOutputUrl(absoluteApiUrl(downloadUrl))
    setStage('completed')
    setUsedBackupVoice(backupVoice)
    setAiOutputId(aiResultId)
    if (currentUser) {
      showToast(t('action.saved'), 'success')
    }
  }

  const failProcessing = (
    processError: unknown,
    retryAction: () => Promise<void>,
  ) => {
    trackProductEvent('export_failed')
    const rawMessage =
      processError instanceof Error
        ? processError.message
        : t('action.processing_error')
    const message = localizeServerMessage(rawMessage, language, t)
    setStage('ready')
    setError(message)
    setJobError(message)
    retryActionRef.current = retryAction
    setRetryLabel(t('action.retry_export'))
  }

  const monitorJob = async (createdJob: JobResponse): Promise<JobResponse> => {
    const controller = new AbortController()
    activeJobControllerRef.current = controller
    setJobProgress(createdJob.progress)
    setJobMessage(localizeJobMessage(createdJob.message, createdJob.progress, language, t))
    try {
      return await waitForJobCompletion(
        createdJob.job_id,
        (job) => {
          setJobProgress(job.progress)
          setJobMessage(localizeJobMessage(job.message, job.progress, language, t))
        },
        controller.signal,
      )
    } finally {
      if (activeJobControllerRef.current === controller) {
        activeJobControllerRef.current = null
      }
    }
  }

  const isPollingAbort = (value: unknown) =>
    value instanceof DOMException && value.name === 'AbortError'

  const handleRecordingProcess = async (
    lines: TimelineLine[],
    recordings: Map<string, Blob>,
    muteOriginalAudio: boolean,
    shouldBurnSubtitles: boolean,
  ) => {
    if (!upload) return
    if (!isOnline) {
      showToast(t('network.online_required'), 'warning')
      return
    }
    if (!(await ensureTerms())) return
    const project = projectRef.current
    const retry = () =>
      handleRecordingProcess(
        lines,
        recordings,
        muteOriginalAudio,
        shouldBurnSubtitles,
      )
    beginProcessing()
    try {
      const createdJob = await processRecordings({
        videoId: upload.video_id,
        timeline: lines,
        recordings,
        muteOriginalAudio,
        burnSubtitles: shouldBurnSubtitles,
        applyLipSync,
        templateId: selectedTemplate?.id,
      })
      if (projectRef.current !== project) return
      const completedJob = await monitorJob(createdJob)
      if (!completedJob.download_url) {
        throw new Error(t('action.no_output'))
      }
      completeProcessing(completedJob.download_url)
    } catch (processError) {
      if (isPollingAbort(processError) || projectRef.current !== project) return
      failProcessing(processError, retry)
    }
  }

  const handleAiProcess = async () => {
    if (!isOnline) {
      showToast(t('network.online_required'), 'warning')
      return
    }
    if (!canUseAi) {
      setError(t(beta ? 'studio.ai.beta_login_title' : 'action.ai_vip'))
      setActiveTab(beta ? 'login' : 'membership')
      return
    }
    if (!upload) {
      setError(t('action.upload_first'))
      return
    }
    if (!aiLinesValid) {
      setError(t('studio.ai.fix_lines'))
      return
    }
    if (!(await ensureTerms())) return
    const submittedSignature = aiDraftSignature
    const project = projectRef.current
    const retry = () => handleAiProcess()
    beginProcessing()
    try {
      const createdJob = await processVideo({
        video_id: upload.video_id,
        text: aiText,
        timeline: aiLines
          .filter((line) => line.text.trim())
          .map(({ id, start, end, text: lineText }) => ({ id, start, end, text: lineText.trim() })),
        voice_style: voiceStyle,
        mute_original_audio: muteOriginal,
        burn_subtitles: burnSubtitles,
        apply_lip_sync: applyLipSync,
        template_id: selectedTemplate?.id,
      })
      if (projectRef.current !== project) return
      const completedJob = await monitorJob(createdJob)
      if (!completedJob.download_url) {
        throw new Error(t('action.no_output'))
      }
      setLastAiProcessSignature(submittedSignature)
      completeProcessing(completedJob.download_url, completedJob.backup_voice, completedJob.output_video_id)
    } catch (processError) {
      if (isPollingAbort(processError) || projectRef.current !== project) return
      failProcessing(processError, retry)
    }
  }

  const selectAiVoiceMode = async () => {
    if (beta) {
      // Guests see a login card in the panel; their video and lines stay in place.
      setMode('ai-voice')
      clearFeedback()
      return
    }
    if (!currentUser) {
      showToast(t('studio.ai.login_vip'), 'warning')
      setActiveTab('membership')
      return
    }

    const refreshedUser = await refreshCurrentMembership()
    if (!refreshedUser?.has_active_vip) {
      showToast(
        t('studio.ai.vip_only_account').replace('{email}', refreshedUser?.email ?? currentUser.email),
      )
      setActiveTab('membership')
      return
    }

    setMode('ai-voice')
    clearFeedback()
  }

  const reset = () => {
    startProject()
    activeJobControllerRef.current?.abort()
    activeJobControllerRef.current = null
    setStage('idle')
    setSourceMode('upload')
    setSelectedFile(null)
    setUploadRightsConfirmed(false)
    setUpload(null)
    setSelectedTemplate(null)
    setSelectingTemplateId('')
    setAiLines([])
    setAiLinesValid(false)
    setLastAiProcessSignature(null)
    setApplyLipSync(false)
    setOutputUrl('')
    setJobProgress(0)
    setJobMessage('')
    setJobError('')
    clearFeedback()
  }

  const retrySameVideo = () => {
    setStage('ready')
    setOutputUrl('')
    clearFeedback()
    window.requestAnimationFrame(() => {
      videoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  const showEditorError = useCallback((message: string) => {
    setError(message)
    if (message) {
      setRetryLabel('')
      retryActionRef.current = null
    }
  }, [])

  const changeSourceMode = (nextMode: SourceMode) => {
    if (sourceMode === nextMode) return
    setSourceMode(nextMode)
  }

  const scrollToSourcePanel = () => {
    const panel = document.getElementById('studio-source-panel')
    if (panel) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
    window.scrollBy({ top: 420, behavior: 'smooth' })
  }

  const busy = stage === 'uploading' || stage === 'processing'
  const templatePreviewUrl = selectedTemplate?.video_url
    ? templateAssetUrl(selectedTemplate.video_url)
    : ''
  const inputPreview = upload
    ? absoluteApiUrl(upload.preview_url)
    : templatePreviewUrl || localPreviewUrl
  const projectReady = Boolean(upload || selectedTemplate)

  return (
    <BetaAccessContext.Provider value={beta}>
    <TermsContext.Provider value={ensureTerms}>
    <div className="flex min-h-screen flex-col">
      {/* NAVBAR */}
      <PlatformNavbar 
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        mobileMenuOpen={mobileMenuOpen} 
        setMobileMenuOpen={setMobileMenuOpen} 
        currentUser={currentUser}
        setCurrentUser={setCurrentUser}
        onToast={showToast}
      />
      <OfflineBanner />

      {/* TOAST */}
      {toast && (
        <AppToast
          key={toast.id}
          message={toast.message}
          kind={toast.kind}
          dismissLabel={t('toast.dismiss')}
          onDismiss={dismissToast}
        />
      )}

      {/* Alt bilgi içerik yüklenirken ekranda görünüp sonra aşağı kaymasın. */}
      <main className="min-h-screen flex-1 px-3 py-5 sm:px-6 sm:py-6 lg:py-10">
        <div className="mx-auto max-w-[1440px] 3xl:max-w-[1600px] 4xl:max-w-[1800px]">
          {activeTab === 'home' || activeTab === 'play' ? (
            <>
        {activeTab === 'home' && (<>
        {/* ═══════════════════════════ HERO SECTION ═══════════════════════════ */}
        <header className="mb-8 border-b border-white/10 pb-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="min-w-0">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-lime/20 bg-lime/5 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-lime">
                <Sparkles className="h-3.5 w-3.5" /> {t('studio.badge')}
              </div>
              <h1 className="break-words text-[1.85rem] font-black leading-[1.08] tracking-[-0.035em] text-white sm:text-5xl sm:tracking-[-0.04em] lg:text-[3.4rem]">
                {t('studio.hero.line1')}
                <br className="hidden sm:block" />{' '}
                <span className="bg-gradient-to-r from-lime via-lime to-emerald-300 bg-clip-text text-transparent">
                  {t('studio.hero.accent')}
                </span>{' '}
                {t('studio.hero.line2')}
              </h1>
              <p className="mt-4 max-w-xl text-base leading-7 text-zinc-400 sm:text-lg">
                {t('studio.hero.description')}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => { changeSourceMode('upload'); setActiveTab('play') }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-lime px-5 py-3 text-sm font-extrabold text-ink shadow-glow transition hover:bg-[#d5ff78] sm:w-auto"
                >
                  <Play className="h-4 w-4" /> {t('studio.cta.start')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('scenes')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-bold text-zinc-200 transition hover:bg-white/10 sm:w-auto"
                >
                  {t('studio.cta.templates')} <ArrowRight className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-xs font-semibold text-zinc-500">
                <div className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-lime/70" /> {t('studio.trust.own_video')}</div>
                <div className="flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-lime/70" /> {t('studio.trust.no_copyright')}</div>
                <div className="flex items-center gap-1.5"><AlertCircle className="h-3.5 w-3.5 text-lime/70" /> {t('studio.trust.no_impersonation')}</div>
              </div>
            </div>

            {/* ── Steps indicator + mock preview ── */}
            <div className="flex w-full flex-col items-stretch gap-4 lg:w-auto lg:items-end">
              <ol className="flex flex-col sm:grid w-full sm:grid-cols-3 overflow-hidden rounded-2xl border border-white/10 bg-panel/80 text-xs lg:w-auto">
                {[
                  ['1', t('studio.step.source'), projectReady],
                  ['2', t('studio.step.record'), stage === 'processing' || stage === 'completed'],
                  ['3', t('studio.step.download'), stage === 'completed'],
                ].map(([number, label, complete], index) => (
                  <li
                    key={String(number)}
                    className={`flex min-w-0 flex-col items-center justify-center gap-1.5 overflow-hidden px-1.5 py-3 text-center sm:flex-row sm:gap-2 sm:px-4 ${index ? 'border-l border-white/10' : ''}`}
                  >
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full font-bold ${complete ? 'bg-lime text-ink' : 'bg-white/5 text-zinc-500'}`}>
                      {complete ? <Check className="h-3.5 w-3.5" /> : number}
                    </span>
                    <span className="w-full break-words text-[10px] leading-3 text-zinc-400 sm:w-auto sm:whitespace-nowrap sm:text-xs sm:leading-normal">{label as string}</span>
                  </li>
                ))}
              </ol>

              {/* Mock preview card — visible only before source is chosen */}
              {!projectReady && stage === 'idle' && (
                <button
                  type="button"
                  // The play icon promises something: it opens this scene in the studio.
                  onClick={() => handlePlayScene('tos-kopruda-ayrilik')}
                  aria-label={t('studio.preview.open')}
                  className="block w-full max-w-sm self-center overflow-hidden rounded-2xl border border-white/10 bg-surface/80 text-left shadow-card transition hover:border-lime/30 lg:w-72 lg:self-auto"
                >
                  <div className="relative flex aspect-video items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-900">
                    <img src="/templates/tos-kopruda-ayrilik.jpg" alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover opacity-70" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="h-12 w-12 rounded-full border-2 border-lime/30 bg-lime/10 grid place-items-center">
                        <Play className="h-5 w-5 text-lime" />
                      </div>
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-3">
                      <p className="text-[10px] font-bold text-lime">{t('studio.preview.title')}</p>
                      <p className="text-[10px] text-zinc-400">{t('studio.preview.subtitle')}</p>
                    </div>
                  </div>
                  <div className="space-y-1.5 p-3">
                    {MOCK_LINES.map((line, i) => (
                      <div key={i} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                        <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-violet/15 text-[9px] font-bold text-violet">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[10px] text-zinc-400">{t(line.textKey)}</span>
                        <span className="shrink-0 text-[9px] tabular-nums text-zinc-500">{line.time}</span>
                      </div>
                    ))}
                  </div>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* ═══════════════════════════ DEMO TEASER ═══════════════════════════ */}
        {!projectReady && stage === 'idle' && sourceMode === 'upload' && (
          <DemoTeaser 
            selectingId={selectingTemplateId} 
            onSelect={(id) => handlePlayScene(id)} 
          />
        )}

        {/* ═══════════════════════════ FEATURE STRIP ═══════════════════════════ */}
        <div className="mb-6 flex flex-wrap justify-center gap-2 sm:gap-3">
          {FEATURES.map(({ icon: Icon, labelKey }) => (
            <span
              key={labelKey}
              className="feature-strip-item inline-flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.025] px-3.5 py-2 text-xs font-semibold text-zinc-400"
            >
              <Icon className="h-3.5 w-3.5 text-lime" /> {t(labelKey)}
            </span>
          ))}
        </div>

        </>)}

        {activeTab === 'play' && (<>
        <header className="mb-6 border-b border-white/10 pb-5">
          <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">{t('nav.play')}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">{t('studio.page.subtitle')}</p>
        </header>

        {/* ═══════════════════════════ DEMO POLICY BANNER ═══════════════════════════ */}
        {demoPolicy?.enabled && !currentUser && (
          <aside className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-sm text-amber-50">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <p className="font-bold">{t('studio.demo.title')}</p>
              <p className="mt-1 leading-6 text-zinc-400">
                {t('studio.demo.limits')
                  .replace('{size}', String(demoPolicy.max_file_size_mb))
                  .replace('{duration}', String(demoPolicy.max_video_duration_seconds))
                  .replace('{recording}', String(demoPolicy.max_recording_size_mb))
                  .replace('{exports}', String(demoPolicy.max_exports_per_ip_per_day))}
              </p>
              <p className="mt-1 text-xs leading-5 text-amber-200/80">
                {t('studio.demo.retention').replace('{hours}', String(demoPolicy.media_ttl_hours))}
              </p>
            </div>
          </aside>
        )}

        {/* ═══════════════════════════ ERROR BANNER ═══════════════════════════ */}
        {errorDetails && (
          <div
            role="alert"
            className="mb-5 flex flex-col gap-4 rounded-2xl border border-red-400/20 bg-red-400/[0.08] p-4 sm:flex-row sm:items-center"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-400/10 text-red-300">
              <errorDetails.icon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-red-200">{errorDetails.title}</p>
              <p className="mt-1 break-words text-sm text-red-100/90">{errorDetails.message}</p>
              <p className="mt-1 break-words text-xs leading-5 text-zinc-400">{errorDetails.hint}</p>
            </div>
            {retryLabel && (
              <button
                type="button"
                onClick={() => void retryActionRef.current?.()}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-red-300/20 bg-red-300/10 px-4 py-2.5 text-xs font-bold text-red-100 transition hover:bg-red-300/15"
              >
                <RefreshCw className="h-3.5 w-3.5" /> {retryLabel}
              </button>
            )}
          </div>
        )}

        {/* ═══════════════════════════ MAIN TWO-COLUMN LAYOUT ═══════════════════════════ */}
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] 3xl:gap-8">
          {/* ── LEFT: Source panel ── */}
          <section id="studio-source-panel" className="glass-panel scroll-mt-20 xl:scroll-mt-24 h-fit rounded-2xl border border-white/10 p-4 shadow-card sm:p-5 lg:sticky lg:top-20 xl:top-24">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
                  {t('studio.source.eyebrow')}
                </p>
                <h2 className="mt-1 text-xl font-bold">{t('studio.source.title')}</h2>
              </div>
              {(selectedFile || selectedTemplate) && (
                <button
                  type="button"
                  onClick={reset}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-zinc-400 transition hover:bg-white/5 hover:text-white disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> {t('studio.source.change')}
                </button>
              )}
            </div>

            <div className="mb-4 grid grid-cols-2 rounded-xl border border-white/10 bg-black/20 p-1 text-xs font-bold">
              <button
                type="button"
                disabled={busy}
                onClick={() => changeSourceMode('upload')}
                className={`rounded-lg px-3 py-2.5 transition ${sourceMode === 'upload' ? 'bg-white text-ink' : 'text-zinc-500 hover:text-white'}`}
              >
                {t('studio.source.upload')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => changeSourceMode('templates')}
                className={`rounded-lg px-3 py-2.5 transition ${sourceMode === 'templates' ? 'bg-violet text-white' : 'text-zinc-500 hover:text-white'}`}
              >
                {t('studio.source.template')}
              </button>
            </div>

            {sourceMode === 'upload' ? (
              // A loaded scene keeps its video here too, so its recorder never loses the picture.
              !selectedFile && !selectedTemplate ? (
                <>
                  <div className="mb-3 rounded-xl border border-amber-400/15 bg-amber-400/[0.04] p-3">
                    <p className="text-xs leading-5 text-zinc-300">{t('studio.upload_rights.copy')}</p>
                    <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs leading-5 text-zinc-200">
                      <input
                        type="checkbox"
                        checked={uploadRightsConfirmed}
                        onChange={(event) => setUploadRightsConfirmed(event.target.checked)}
                        className="mt-1 accent-lime"
                      />
                      <span>{t('studio.upload_rights.confirm')}</span>
                    </label>
                  </div>
                  <UploadZone
                    onFile={handleFile}
                    disabled={busy || !uploadRightsConfirmed || !isOnline}
                    maxFileSizeMb={demoPolicy?.enabled && !currentUser ? demoPolicy.max_file_size_mb : 50}
                    maxDurationSeconds={demoPolicy?.enabled && !currentUser ? demoPolicy.max_video_duration_seconds : 60}
                  />
                </>
              ) : (
                <div>
                  <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black shadow-inner">
                    <video
                      ref={videoRef}
                      key={inputPreview}
                      className="aspect-video w-full object-contain"
                      src={inputPreview}
                      controls
                      playsInline
                    />
                    {stage === 'uploading' && (
                      <div className="absolute inset-0 grid place-items-center bg-black/70 backdrop-blur-sm">
                        <div className="text-center">
                          <LoaderCircle className="mx-auto h-7 w-7 animate-spin text-lime" />
                          {uploadProgress !== null && uploadProgress < 1 ? (
                            <>
                              <p className="mt-3 text-sm font-semibold text-white">
                                {t('studio.video.uploading')} %{Math.round(uploadProgress * 100)}
                              </p>
                              <div
                                className="mx-auto mt-3 h-1.5 w-48 overflow-hidden rounded-full bg-white/10"
                                role="progressbar"
                                aria-label={t('studio.video.uploading')}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(uploadProgress * 100)}
                              >
                                <div
                                  className="h-full rounded-full bg-lime transition-[width] duration-200"
                                  style={{ width: `${uploadProgress * 100}%` }}
                                />
                              </div>
                            </>
                          ) : (
                            <>
                              <p className="mt-3 text-sm font-semibold text-white">{t('studio.video.validating')}</p>
                              <p className="mt-1 text-xs text-zinc-500">{t('studio.video.checking')}</p>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex flex-col items-start gap-1.5 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <span className="min-w-0 truncate font-medium text-zinc-300">
                      {selectedFile?.name ?? selectedTemplate?.title}
                    </span>
                    <span className="shrink-0 text-zinc-500">
                      {upload
                        ? `${upload.duration_seconds.toFixed(1)} ${t('common.seconds_short')} · ${formatBytes(upload.size_bytes)}`
                        : selectedFile && formatBytes(selectedFile.size)}
                    </span>
                  </div>
                  {upload && stage !== 'uploading' && (
                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-400/10 bg-emerald-400/5 px-3 py-2.5 text-sm text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" /> {t('studio.video.ready')}
                    </div>
                  )}
                </div>
              )
            ) : !selectedTemplate ? (
              <TemplateGallery
                compact
                selectingId={selectingTemplateId}
                // Inside the studio every click loads the scene here, not the scene page.
                onSelect={(id) => handlePlayScene(id)}
                onPlay={(id) => handlePlayScene(id)}
              />
            ) : (
              <div>
                {inputPreview ? (
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-black">
                    <video
                      ref={videoRef}
                      key={inputPreview}
                      className="aspect-video w-full object-contain"
                      src={inputPreview}
                      controls
                      playsInline
                    />
                  </div>
                ) : (
                  <div className="grid aspect-video place-items-center rounded-xl border border-dashed border-violet/25 bg-violet/[0.04] p-6 text-center">
                    <div>
                      <Film className="mx-auto h-8 w-8 text-violet/60" />
                      <p className="mt-3 text-sm font-bold text-zinc-300">{t('studio.template.media_soon')}</p>
                      <p className="mt-1 text-xs leading-5 text-zinc-400">
                        {t('studio.template.media_hint')}
                      </p>
                    </div>
                  </div>
                )}
                <div className="mt-3 rounded-xl border border-white/8 bg-white/[0.025] p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-bold text-white">{selectedTemplate.title}</p>
                      <p className="mt-1 text-xs text-zinc-500">
                        {selectedTemplate.category} · {selectedTemplate.duration_seconds.toFixed(1)} {t('studio.template.seconds')} · {selectedTemplate.lines.length} {t('studio.template.lines')}
                      </p>
                    </div>
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-lime" />
                  </div>
                  <p className="mt-3 break-all text-[11px] leading-5 text-zinc-400">
                    {t('studio.template.license')}: {selectedTemplate.license}<br />
                    {t('studio.template.source')}: {selectedTemplate.source}
                  </p>
                </div>
              </div>
            )}
            {(selectedFile || selectedTemplate) && (
              <p role="status" className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs leading-5 text-zinc-400">
                {t('studio.draft.warning')}
              </p>
            )}
          </section>

          {/* ── RIGHT: Editor panel ── */}
          <section className="glass-panel rounded-2xl border border-white/10 p-4 shadow-card sm:p-5">
            <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
                  {t('studio.editor.eyebrow')}
                </p>
                <h2 className="mt-1 text-xl font-bold">{t('studio.editor.title')}</h2>
                <p className={`mt-1 text-xs font-bold ${hasVip ? 'text-amber-200' : 'text-zinc-500'}`}>
                  {beta
                    ? t(hasVip ? 'studio.plan.beta_full' : 'studio.plan.beta')
                    : t(hasVip ? 'studio.plan.vip' : 'studio.plan.free')}
                </p>
              </div>
              <div className="grid w-full grid-cols-2 rounded-xl border border-white/10 bg-black/20 p-1 text-xs font-semibold sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setMode('my-voice')
                    clearFeedback()
                  }}
                  disabled={busy}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 transition ${mode === 'my-voice' ? 'bg-lime text-ink' : 'text-zinc-500 hover:text-white'}`}
                >
                  <Mic2 className="h-3.5 w-3.5" /> {t('studio.mode.voice')}
                </button>
                <button
                  type="button"
                  onClick={() => void selectAiVoiceMode()}
                  disabled={busy || Boolean(selectedTemplate && !upload)}
                  title={selectedTemplate && !upload ? t('studio.ai.wait_scene_video') : undefined}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 transition ${mode === 'ai-voice' ? 'bg-violet text-white' : 'text-zinc-500 hover:text-white'}`}
                >
                  {hasVip || beta ? <Bot className="h-3.5 w-3.5" /> : <Crown className="h-3.5 w-3.5 text-amber-300" />} {t(beta ? 'studio.mode.ai_beta' : 'studio.mode.ai')}
                </button>
              </div>
            </div>

            {shouldShowLipSync(demoPolicy) && (hasVip || !beta) && (
              <div className="mb-5">
                <Toggle
                  checked={applyLipSync}
                  onChange={setApplyLipSync}
                  label={t('studio.lipsync.title')}
                  description={hasVip ? t('studio.lipsync.description') : t('studio.lipsync.vip_required')}
                  disabled={busy || !hasVip}
                />
                {!hasVip && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300/80">
                    <LockKeyhole className="h-3.5 w-3.5" /> {t('studio.lipsync.vip_only')}
                  </p>
                )}
              </div>
            )}

            {!projectReady ? (
              <div className="grid min-h-72 place-items-center rounded-2xl border border-dashed border-white/10 bg-black/10 px-4 py-6 text-center sm:min-h-80 sm:px-6">
                <div className="min-w-0 max-w-sm">
                  <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-white/10 bg-white/[0.03] text-zinc-500">
                    <Video className="h-7 w-7" />
                  </span>
                  <p className="mt-4 text-lg font-bold text-zinc-300">{t('studio.empty.title')}</p>
                  <p className="mt-2 text-sm leading-6 text-zinc-400">
                    {t('studio.empty.description')}
                  </p>
                  {/* Mini preview lines */}
                  <div className="mt-5 space-y-2">
                    {MOCK_LINES.map((line, i) => (
                      <div key={i} className="flex min-w-0 items-center gap-2 rounded-lg border border-white/[0.04] bg-white/[0.025] px-3 py-2 text-left">
                        <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-violet/10 text-[9px] font-bold text-violet">{i + 1}</span>
                        <span className="min-w-0 flex-1 break-words text-xs text-zinc-400">{t(line.textKey)}</span>
                        <Clock3 className="h-3 w-3 shrink-0 text-zinc-500" />
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => changeSourceMode('templates')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet/15 px-3 py-2 text-xs font-bold text-violet transition hover:bg-violet/25"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> {t('studio.source.template')}
                    </button>
                    <button
                      type="button"
                      onClick={() => changeSourceMode('upload')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-xs font-bold text-zinc-400 transition hover:bg-white/10"
                    >
                      {t('studio.empty.upload')}
                    </button>
                  </div>
                </div>
              </div>
            ) : mode === 'my-voice' ? (
              <TimelineRecorder
                key={editorKey}
                draftKey={editorKey}
                draftRef={recorderDraftRef}
                duration={upload?.duration_seconds ?? selectedTemplate?.duration_seconds ?? 0}
                videoRef={videoRef}
                initialLines={selectedTemplate?.lines}
                videoAvailable={Boolean(inputPreview)}
                exportUnavailableReason={!isOnline ? t('network.online_required') : upload ? '' : t('action.template_export_unavailable')}
                disabled={busy}
                completed={stage === 'completed'}
                onRecordingStart={() => trackProductEvent('recording_started')}
                onError={showEditorError}
                onProcess={handleRecordingProcess}
              />
            ) : !canUseAi && beta ? (
              <div className="grid min-h-72 place-items-center rounded-2xl border border-violet/20 bg-violet/5 p-6 text-center">
                <div className="max-w-sm">
                  <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-violet/10 text-violet"><Bot className="h-7 w-7" /></span>
                  <h3 className="mt-4 text-lg font-black text-white">{t('studio.ai.beta_login_title')}</h3>
                  <p className="mt-2 text-sm leading-6 text-zinc-400">{t('studio.ai.beta_login').replace('{limit}', String(dailyAiLimit))}</p>
                  <button type="button" onClick={() => setActiveTab('login')} className="mt-5 rounded-xl bg-violet px-5 py-3 text-sm font-black text-white hover:brightness-110">{t('nav.login')}</button>
                </div>
              </div>
            ) : !canUseAi ? (
              <div className="grid min-h-72 place-items-center rounded-2xl border border-amber-300/20 bg-amber-300/[0.05] p-6 text-center">
                <div className="max-w-sm">
                  <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-300/10 text-amber-200"><Crown className="h-7 w-7" /></span>
                  <h3 className="mt-4 text-lg font-black text-white">{t('studio.ai.vip_title')}</h3>
                  <p className="mt-2 text-sm leading-6 text-zinc-400">{t('studio.ai.vip_description')}</p>
                  <button type="button" onClick={() => setActiveTab('membership')} className="mt-5 rounded-xl bg-amber-300 px-5 py-3 text-sm font-black text-black hover:bg-amber-200">{t('studio.ai.vip_cta')}</button>
                </div>
              </div>
            ) : (
              <div>
                <div className="mb-4 rounded-xl border border-violet/20 bg-violet/5 p-3 text-xs leading-5 text-zinc-400">
                  {t('studio.ai.notice')}
                  <span className="mt-1.5 block text-zinc-300">{t('studio.ai.tips')}</span>
                  {beta && !hasVip && (
                    <span className="mt-1.5 block text-violet">{t('studio.ai.beta_quota').replace('{limit}', String(dailyAiLimit))}</span>
                  )}
                </div>
                <AiTimelineEditor
                  key={editorKey}
                  draftKey={editorKey}
                  draftRef={aiDraftRef}
                  duration={upload?.duration_seconds ?? selectedTemplate?.duration_seconds ?? 0}
                  videoRef={videoRef}
                  initialLines={aiSceneLines(selectedTemplate)}
                  videoAvailable={Boolean(inputPreview)}
                  disabled={busy}
                  videoId={upload?.video_id}
                  smartPlacement={hasVip}
                  onChange={handleAiLinesChange}
                  onError={showEditorError}
                  onNotice={(message) => showToast(message, 'success')}
                />
                <div className="mt-5">
                  <VoiceCards value={voiceStyle} onChange={setVoiceStyle} disabled={busy} />
                </div>
                <div className="mt-5 grid gap-2 sm:grid-cols-2">
                  <Toggle
                    checked={muteOriginal}
                    onChange={setMuteOriginal}
                    label={t('studio.ai.mute')}
                    description={t('studio.ai.mute_desc')}
                    disabled={busy}
                  />
                  <Toggle
                    checked={burnSubtitles}
                    onChange={setBurnSubtitles}
                    label={t('studio.ai.subtitles')}
                    description={t('studio.ai.subtitles_desc')}
                    disabled={busy}
                  />
                </div>
                <button
                  type="button"
                  disabled={!isOnline || !aiLinesValid || busy || (stage === 'completed' && aiDraftSignature === lastAiProcessSignature)}
                  onClick={() => void handleAiProcess()}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet px-5 py-3.5 text-sm font-extrabold text-white transition hover:bg-violet/90 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-600"
                >
                  <WandSparkles className="h-5 w-5" /> {t('studio.ai.create')}
                </button>
                {!aiLinesValid && (
                  <p className="mt-2 text-center text-xs text-zinc-600">
                    {t('studio.ai.write_first')}
                  </p>
                )}
              </div>
            )}

            {stage === 'processing' && (
              <div ref={jobStatusRef} className="mt-4 scroll-mt-28 rounded-xl border border-lime/20 bg-lime/5 p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-lime/60">
                    {t('studio.job.status')}
                  </p>
                  <span className="text-xs font-bold tabular-nums text-lime">%{jobProgress}</span>
                </div>
                <div className="flex items-center gap-3 text-sm font-semibold text-lime">
                  <LoaderCircle className="h-5 w-5 animate-spin" />
                  {jobMessage || t('studio.job.queued')}
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5">
                  <div
                    className="h-full rounded-full bg-lime transition-all duration-700"
                    style={{ width: `${jobProgress}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-zinc-500">
                  {t('studio.job.polling')}
                </p>
              </div>
            )}
            {jobError && stage !== 'processing' && (
              <JobFailurePanel message={jobError} />
            )}
          </section>
        </div>

        {/* ═══════════════════════════ OUTPUT SECTION ═══════════════════════════ */}
        {outputUrl && (
          <section ref={outputSectionRef} className="mx-auto mt-5 w-full max-w-[1400px] scroll-mt-24 overflow-hidden rounded-2xl border border-lime/25 bg-panel/95 shadow-glow-lg">
            <div className="flex flex-col justify-between gap-4 border-b border-white/10 p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime text-ink">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lime">
                    {t('studio.export.ready')}
                  </p>
                  <h2 className="mt-1 text-xl font-bold">{t('studio.export.title')}</h2>
                </div>
              </div>
              <a
                href={downloadFileUrl(outputUrl)}
                download
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-lime px-5 py-3 text-sm font-extrabold text-ink transition hover:bg-[#d5ff78] shadow-glow"
              >
                <Download className="h-4 w-4" /> {t('studio.export.download')}
              </a>
            </div>
            {usedBackupVoice && (
              <p className="border-b border-amber-300/20 bg-amber-300/10 px-4 py-3 text-xs leading-5 text-amber-200 sm:px-5">
                {t('action.backup_voice')}
              </p>
            )}
            <div className="grid lg:grid-cols-[minmax(0,1fr)_280px] 3xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="bg-black p-3 sm:p-5">
                <ResultVideoPlayer sourceUrl={outputUrl} />
              </div>
              <div className="flex flex-col justify-center gap-3 border-t border-white/10 p-4 lg:border-l lg:border-t-0 lg:p-5">
                <p className="text-sm font-bold text-white">{t('studio.export.next')}</p>
                <p className="text-xs leading-5 text-zinc-500">
                  {t('studio.export.description')}
                </p>
                <div className="grid grid-cols-2 gap-2 mt-1 mb-2">
                  {currentUser ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('library')}
                      className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-lime px-3 py-3 text-xs font-extrabold text-ink transition hover:bg-[#d5ff78]"
                    >
                      <FolderOpen className="h-4 w-4" /> {t('studio.export.open_library')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab('login')}
                      className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl border border-lime/25 bg-lime/10 px-3 py-3 text-xs font-bold text-lime transition hover:bg-lime/20"
                    >
                      <FolderOpen className="h-4 w-4" /> {t('studio.export.login_to_save')}
                    </button>
                  )}
                  {currentUser ? (
                    // A member's dub is private: its video link opens only for its owner.
                    // Publishing it in the library gives a page anyone can open.
                    <p className="col-span-2 flex items-center justify-center gap-1.5 text-center text-[11px] text-zinc-400">
                      <Share2 className="h-3.5 w-3.5 shrink-0 text-lime" /> {t('studio.export.share_from_library')}
                    </p>
                  ) : (
                    <>
                      <button onClick={() => void shareOutput()} className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl border border-lime/25 bg-lime/10 px-3 py-2.5 text-[11px] font-bold text-lime transition hover:bg-lime/20">
                        <Share2 className="h-3.5 w-3.5" /> {t('studio.export.share')}
                      </button>
                      <button onClick={() => void copyOutput()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2.5 text-[11px] font-bold text-white transition hover:bg-white/20">
                        <Link className="h-3.5 w-3.5" /> {t('studio.export.copy')}
                      </button>
                      <a href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(t('studio.export.share_text'))}&url=${encodeURIComponent(outputUrl)}`} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500/20 px-3 py-2.5 text-[11px] font-bold text-sky-400 transition hover:bg-sky-500/30">
                        {t('studio.export.share_x')}
                      </a>
                    </>
                  )}
                </div>
                {!hasVip && !beta && (
                  <div className="rounded-xl border border-amber-300/20 bg-amber-300/10 p-3 flex items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-bold text-amber-300">{t('studio.export.vip_title')}</h4>
                      <p className="text-[10px] text-amber-200/80 mt-0.5">{t('studio.export.vip_desc')}</p>
                    </div>
                    <button onClick={() => setActiveTab('membership')} className="shrink-0 rounded-lg bg-amber-300 px-3 py-2 text-[10px] font-black text-black hover:bg-amber-400 transition">
                      {t('studio.export.upgrade')}
                    </button>
                  </div>
                )}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={retrySameVideo}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-2 py-3 text-[10px] font-bold text-zinc-300 transition hover:bg-white/10"
                  >
                    <RefreshCw className="h-3 w-3" /> {t('studio.export.same_video')}
                  </button>
                  <button
                    type="button"
                    onClick={reset}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 px-2 py-3 text-[10px] font-bold text-zinc-400 transition hover:border-white/20 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" /> {t('studio.export.new_video')}
                  </button>
                </div>
                {aiOutputId && currentUser && <AiResultReport key={aiOutputId} outputId={aiOutputId} onToast={showToast} />}
              </div>
            </div>
          </section>
        )}

        </>)}

        <EthicsNotice />

            </>
          ) : activeTab === 'privacy' ? (
            <PrivacyNotice asPage />
          ) : activeTab === 'terms' ? (
            <TermsOfUse />
          ) : activeTab === 'account_deletion' ? (
            <AccountDeletionInfo />
          ) : activeTab === 'scene_detail' && detailTemplateId ? (
            <SceneDetail 
              templateId={detailTemplateId} 
              onBack={() => setActiveTab('scenes')}
              onPlay={handlePlayScene}
              onToast={showToast}
              setActiveTab={setActiveTab}
            />
          ) : activeTab === 'scenes' ? (
            <div className="py-4">
              <div className="mb-8 max-w-2xl">
                <h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">{t('studio.catalog.title')}</h1>
                <p className="mt-3 text-zinc-400">{t('studio.catalog.description')}</p>
              </div>
              <TemplateGallery onSelect={handleTabTemplateSelect} onPlay={(id) => handlePlayScene(id)} />
            </div>
          ) : activeTab === 'dubs' ? (
            <ShowcaseDubs currentUser={currentUser} onToast={showToast} setActiveTab={setActiveTab} />
          ) : !currentUser && PRIVATE_TABS.has(activeTab) ? (
            <LoginRequired checking={!sessionChecked} setActiveTab={setActiveTab} />
          ) : activeTab === 'library' ? (
            <>
              <UserLibrary onToast={showToast} setActiveTab={setActiveTab} />
              {/* Personal progress lives with the user's own dubs, not on the weekly pick page;
                  below them, so the dubs stay the first thing on the page. */}
              <DailyProgress />
            </>
          ) : activeTab === 'admin' ? (
            currentUser?.role === 'admin' ? (
              <AdminMfaGate mfaEnabled={currentUser.mfa_enabled} onSetup={() => setActiveTab('account')}>
                <AdminModerationPanel onToast={showToast} />
              </AdminMfaGate>
            ) : <div className="text-center text-white py-12">{t('studio.unauthorized')}</div>
          ) : activeTab === 'admin_ops' ? (
            currentUser?.role === 'admin' ? (
              <AdminMfaGate mfaEnabled={currentUser.mfa_enabled} onSetup={() => setActiveTab('account')}>
                <AdminOpsPanel onToast={showToast} />
              </AdminMfaGate>
            ) : <div className="text-center text-white py-12">{t('studio.unauthorized')}</div>
          ) : activeTab === 'account' && currentUser ? (
            <AccountSettings currentUser={currentUser} setCurrentUser={setCurrentUser} onToast={showToast} setActiveTab={setActiveTab} />
          ) : beta && activeTab === 'membership' ? (
            <BetaInfo dailyAiLimit={dailyAiLimit} setActiveTab={setActiveTab} />
          ) : activeTab === 'membership' ? (
            <Membership currentUser={currentUser} setCurrentUser={setCurrentUser} setActiveTab={setActiveTab} onToast={showToast} />
          ) : activeTab === 'not_found' ? (
            <NotFound setActiveTab={setActiveTab} />
          ) : activeTab === 'login' || activeTab === 'register' || activeTab === 'forgot_password' || activeTab === 'reset_password' ? (
            <AuthPage mode={activeTab} setActiveTab={setActiveTab} onToast={showToast} setCurrentUser={setCurrentUser} />
          ) : (
            <DailyDub setActiveTab={setActiveTab} currentUser={currentUser} onToast={showToast} />
          )}
        </div>
      </main>

      {termsDialog}

      {showHowTo && (
        <HowToModal setShowHowTo={setShowHowTo} setActiveTab={setActiveTab} />
      )}

      {activeLegalPage && (
        <LegalCorporateModal pageId={activeLegalPage} onClose={() => setActiveLegalPage(null)} />
      )}

      <PlatformFooter setActiveTab={setActiveTab} handleLegalLink={setActiveLegalPage} setShowHowTo={setShowHowTo} currentUser={currentUser} onToast={showToast} />
    </div>
    </TermsContext.Provider>
    </BetaAccessContext.Provider>
  )
}

export default App
