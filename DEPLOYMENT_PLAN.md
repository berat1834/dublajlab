# DublajLab Deployment Planı

> Tarih: 26 Eylül 2026
> Kapsam: Canlı production deployment mimarisi, kimlik doğrulama, yorumlar ve veritabanı kararları

## 1. Karar özeti

Meme Dublaj Studio MVP, artık bir kullanıcı kimlik doğrulama sistemine (Auth), kalıcı kullanıcılara, public projelere, beğeni ve yorumlara sahip olduğu için "Tam Platform" özelliklerine kavuşmuştur. Bu nedenle mimaride PostgreSQL kullanımı **şarttır**.

```text
Kullanıcı
   │
   ├── HTTPS → dublajlab.example
   │              └── Vercel: React/Vite statik frontend
   │
   └── HTTPS → api.dublajlab.example
                  └── Railway: FastAPI Docker servisi
                                ├── PostgreSQL Veritabanı
                                ├── FFmpeg / FFprobe
                                ├── memory job registry
                                └── /app/media Railway volume
```

- **Frontend:** Vercel, statik Vite deployment
- **Backend:** Railway, mevcut `backend/Dockerfile` ile
- **Veritabanı:** Railway PostgreSQL eklentisi
- **Medya:** Railway volume, `/app/media` mount noktası
- **Ölçek sınırı:** Bu mimari MVP için yeterlidir ancak uzun vadede medya depolama (S3/R2) ve kalıcı job kuyruğu (Redis/Celery) gerekecektir.
- **Lip-Sync Uyarısı:** Production Wav2Lip local open-source weights are not allowed for commercial VIP usage. Bu yüzden LIPSYNC_ENABLED env değişkeni canlı ortamda varsayılan olarak "false" bırakılmalıdır. İleride ayrı bir ticari API veya GPU worker yapılandırıldığında VIP için aktif edilebilir.

## 2. Ortam Değişkenleri ve Sırlar (Secrets)

Uygulamanın prodüksiyona çıkabilmesi için aşağıdaki güçlü sırlar tanımlanmalıdır:

```bash
# Ortam Tipi
APP_ENV=production

# Frontend Adresi (CORS)
ALLOWED_ORIGINS=https://www.dublajlab.com.tr

# Railway PostgreSQL referansı; gerçek URL dashboard dışında paylaşılmaz
DATABASE_URL=${{Postgres.DATABASE_URL}}

# JWT ve maintenance secret'ları yalnızca provider dashboard'a girilir
JWT_SECRET=<provider-dashboard-only-long-random-secret>
JWT_ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=4320
MAINTENANCE_TOKEN=<provider-dashboard-only-long-random-token>

# Yeni parola hesapları için e-posta sahipliği doğrulaması
FRONTEND_URL=https://www.dublajlab.com.tr
EMAIL_VERIFICATION_REQUIRED=true
EMAIL_VERIFICATION_TTL_MINUTES=60
EMAIL_DELIVERY_PROVIDER=resend
RESEND_API_KEY=<provider-dashboard-only-resend-api-key>
RESEND_FROM_EMAIL=DublajLab <noreply@send.dublajlab.com.tr>
RESEND_REPLY_TO=hesap@dublajlab.com.tr
SMTP_HOST=<smtp-provider-host>
SMTP_PORT=587
SMTP_USERNAME=<provider-dashboard-only-username>
SMTP_PASSWORD=<provider-dashboard-only-password>
SMTP_FROM_EMAIL=<verified-sender@dublajlab.com.tr>
SMTP_USE_TLS=true
SMTP_USE_SSL=false

# Railway runtime ve medya
RAILWAY_DOCKERFILE_PATH=backend/Dockerfile
MEDIA_ROOT=/app/media

# FFmpeg Yolları
FFMPEG_BINARY=ffmpeg
FFPROBE_BINARY=ffprobe

# Public demo
PUBLIC_DEMO_MODE=true
DEMO_MAX_FILE_SIZE_MB=20
DEMO_MAX_VIDEO_DURATION_SECONDS=30
DEMO_MAX_RECORDING_SIZE_MB=5
DEMO_MAX_EXPORTS_PER_IP_PER_DAY=5
DEMO_MEDIA_TTL_HOURS=6

# Export kapasitesi (opsiyonel; değerler varsayılandır)
# Aynı anda çalışan FFmpeg export sayısı; fazlası FIFO sırada bekler.
MAX_CONCURRENT_EXPORTS=1
# Çalışan + bekleyen export üst sınırı; dolunca yeni istek 503 + Retry-After alır.
# İstemciler ~5 dk bekler, bu yüzden sıra kısa tutulmalıdır.
MAX_PENDING_EXPORTS=10
# Giriş yapmış, VIP olmayan hesapların UTC günü başına export hakkı (VIP/admin muaf).
USER_DAILY_EXPORT_LIMIT=15
TRUST_PROXY_HEADERS=false

# Lip-sync release güvenliği
LIPSYNC_ENABLED=false
LIPSYNC_PROVIDER=disabled

# Shopier Webhook
SHOPIER_ENABLED=true
SHOPIER_API_KEY=<provider-dashboard-only-shopier-key>
SHOPIER_API_SECRET=<provider-dashboard-only-shopier-secret>
SHOPIER_CALLBACK_SECRET=<provider-dashboard-only-callback-secret>
SHOPIER_RETURN_URL=https://www.dublajlab.com.tr/membership/success
SHOPIER_CANCEL_URL=https://www.dublajlab.com.tr/membership
```

**Güvenlik Uyarısı:** `APP_ENV=production` iken `JWT_SECRET` varsayılan kalırsa uygulama `ValueError` fırlatacak ve güvenlik sebebiyle başlatılamayacaktır.

`APP_ENV=production` e-posta doğrulamasını varsayılan olarak zorunlu yapar. SMTP
bilgileri eksikse yeni parola kaydı fail-closed davranıp `503` döner. Deploy öncesinde
gönderici domain SPF/DKIM kayıtları SMTP sağlayıcısında doğrulanmalı; gerçek adresle
kayıt, bağlantı açma, süresi dolmuş bağlantı ve yeniden gönderme smoke testleri
tamamlanmalıdır. Mevcut hesaplar migration sırasında doğrulanmış kabul edilir.
SMTP sağlayıcısı port 465/implicit SSL istiyorsa `SMTP_PORT=465`,
`SMTP_USE_TLS=false` ve `SMTP_USE_SSL=true` kullanılır. Port 587/STARTTLS
için `SMTP_USE_TLS=true`, `SMTP_USE_SSL=false` kalır. TLS ve SSL bayrakları
aynı anda açılmamalıdır.

Railway Trial, Free ve Hobby planları outbound SMTP'yi engellediği için production
public beta varsayımı `EMAIL_DELIVERY_PROVIDER=resend` olmalıdır. Resend tarafında
`send.dublajlab.com.tr` gibi e-posta alım DNS kayıtlarından ayrı bir gönderim alt
domaini doğrulanır; provider'ın verdiği DNS kayıtları aynen eklenir. API anahtarı
yalnız Railway Variables içinde tutulur. SMTP ancak Railway Pro veya SMTP egress
izni bulunan başka bir runtime'da seçilmelidir.

`APP_ENV=production` ile `LIPSYNC_PROVIDER=local` kombinasyonu, flag yanlışlıkla
açılsa dahi backend tarafından reddedilir. Production Wav2Lip local open-source
weights are not allowed for commercial VIP usage. `modal` ve `api` değerleri
yalnız gelecek adaptörleri için ayrılmıştır; gerçek çıktı sözleşmesi uygulanıp
onaylanana kadar fail-closed davranır.

## 3. Veritabanı Migration (Alembic)

Railway backend servisinde **Pre-deploy Command** alanı aşağıdaki değer olmalıdır:

```bash
python -m alembic -c /app/backend/alembic.ini upgrade head
```

Komut build tamamlandıktan sonra, yeni container trafiğe alınmadan önce çalışır. Migration başarısız olursa deployment yayına alınmamalıdır. Bu komut sayesinde `users`, `dubbing_projects`, `dubbing_exports`, `dubbing_likes`, `dubbing_comments` ve `content_reports` tabloları PostgreSQL'de kurulur. SQLite production'da kullanılmamalıdır.

İlk deployment ayarları:

- Dockerfile path: `backend/Dockerfile`
- Pre-deploy command: yukarıdaki Alembic komutu
- Healthcheck path: `/api/health`
- Volume mount path: `/app/media`
- Replica sayısı: `1` (memory job registry ve rate limiter nedeniyle)
- `PORT`: Railway tarafından sağlanır; repoya veya dashboard'a sabit secret olarak yazılmaz.

## 4. Vercel Frontend Ayarları

| Alan | Değer |
| --- | --- |
| Root Directory | `frontend` |
| Framework | Vite |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Environment | `VITE_API_BASE_URL=https://<railway-api-domain>` |
| Environment | `VITE_CANONICAL_URL=https://www.dublajlab.com.tr` |
| Environment | `VITE_SHOPIER_VIP_URL=https://www.shopier.com/<vip-product>` |
| Environment | `VITE_VIP_PRICE_LABEL=₺199` |

`VITE_API_BASE_URL` ve `VITE_CANONICAL_URL` secret değildir ve Vite build sırasında
kullanılan public yapılandırma değerleridir. Railway backend veya canonical frontend
domain'i değişirse ilgili değer güncellenip frontend yeniden deploy edilmelidir.
`frontend/index.html`, `robots.txt` ve `sitemap.xml` içindeki canonical adresler de
aynı origin ile eşleşmelidir.

`VITE_SHOPIER_VIP_URL` ve `VITE_VIP_PRICE_LABEL` da build-time değerleridir.
Gerçek ödeme doğrulama işlemi `/api/payments/webhook` rotasına düşen Shopier bildirimindeki HMAC-SHA256 imza onayı ile backend'de otomatik yapılır ve kullanıcı anında VIP erişimine kavuşur. Frontend doğrudan yönlendirmeyi veya manuel onayı kullanmaz.

### Oturum çerezi aktivasyonu

JWT'yi tarayıcı JavaScript alanından çıkarmak için aşağıdaki sıra tek bakım
penceresinde uygulanır. Sıra değiştirilmez; aksi halde Google/Discord girişi
bozulabilir.

1. Railway backend servisine `api.dublajlab.com.tr` custom domain'i eklenir ve
   Railway'in verdiği CNAME hedefi not edilir.
2. Hosting.com.tr DNS'te `api` adlı CNAME kaydı bu hedefe yönlendirilir. HTTPS
   sertifikası Railway'de hazır olmadan sonraki adıma geçilmez.
3. OAuth sağlayıcı callback allowlist'lerine şunlar eklenir:
   - `https://api.dublajlab.com.tr/api/auth/google/callback`
   - `https://api.dublajlab.com.tr/api/auth/discord/callback`
   Discord için Railway backend servisinde ayrıca
   `DISCORD_OAUTH_ENABLED=true`, `DISCORD_CLIENT_ID` ve
   `DISCORD_CLIENT_SECRET` tanımlanır. Client secret yalnızca Discord ile
   Railway panelleri arasında taşınır; repoya veya ekran görüntüsüne eklenmez.
4. Vercel production `VITE_API_BASE_URL` değeri
   `https://api.dublajlab.com.tr` yapılır ve frontend yeniden dağıtılır.
5. Parola, Google ve Discord girişleri Bearer uyumluluğu açıkken denenir. Ardından
   Railway'de `AUTH_SESSION_COOKIE_ENABLED=true` yapılır.
6. Giriş, sayfa yenileme, profil güncelleme, ödeme başlatma ve logout smoke
   testleri geçerse `AUTH_COOKIE_ONLY=true` yapılır. Bu aşamada yeni oturumlarda
   API yanıtı veya OAuth URL'si üzerinden JWT verilmez.
7. Tarayıcı Application/Storage görünümünde çerezin `HttpOnly`, `Secure` ve
   `SameSite=Lax` olduğu; URL ve `localStorage` içinde JWT kalmadığı doğrulanır.

Rollback için önce `AUTH_COOKIE_ONLY=false`, gerekirse
`AUTH_SESSION_COOKIE_ENABLED=false` yapılır; Vercel API adresi eski Railway
domainine döndürülür. Eski OAuth callback'leri başarılı smoke tamamlanana kadar
allowlist'ten silinmez.

## 5. Upload Güvenliği ve Medya Doğrulaması (Production Upload Validation)

Kullanıcıların canlı ortama (Railway) dosya yüklediği `POST /api/video/upload` rotası, backend'i zararlı içeriklerden ve bozuk dosyalardan korumak için sıkı denetimlerden geçer:
- **Uzunluk ve Boyut Limitleri**: Hem dosya boyutu (MB) hem de medya süresi (sn) aktif profile göre doğrulanır. Limit aşıldığında dosya diskten silinir ve anında 413 hatası döner.
- **Magic-Byte ve Mime-Type**: `.ext` veya `Content-Type` kontrolüne ek olarak dosyanın ilk byte'ları okunur ve `ftyp` / `webm` mkv imza doğrulaması yapılır.
- **FFprobe Video Stream Kontrolü**: Dosya FFprobe tarafından derinlemesine okunur. İçinde gerçek bir `video` kanalı yoksa, sıfır saniyelik veya bozuksa dosya kabul edilmez.
- Geçersiz bir işlemde bırakılan geçici dosya `path.unlink(missing_ok=True)` ile derhal yok edilir.

## 6. Medya Temizliği (Cleanup) & Disk Tüketimi Riskleri

Platform, giriş yapmış (authenticated) kullanıcılar için "Kataloğum" altında oluşturulan export'ları saklar.
- MVP'deki `cleanup_service.py` genellikle demo videolarını (TTL bazlı) siler.
- **Risk**: Kullanıcı arşivleri silinmezse, disk (Railway Volume) çok hızlı dolabilir. Production'da disk dolması (Disk Full) API'nin tamamen durmasına neden olur.
- **Geçici Çözüm**: Cleanup politikasına kullanıcı export'ları için de bir yaşam süresi (ör. 30 gün) eklemek veya manuel kota kontrolü yapmak.
- **Kalıcı Çözüm**: AWS S3 veya Cloudflare R2'ye geçiş.

## Cloudflare R2 staging ve production ayarları

R2 geçişi önce ayrı ve silinebilir bir **staging bucket** üzerinde doğrulanmalıdır.
`STORAGE_PROVIDER` varsayılanı `local` kalır; production değişkeni ancak staging
smoke başarılı olduktan sonra `s3` yapılmalıdır.

| Railway değişkeni | Zorunlu | Açıklama |
| --- | --- | --- |
| `STORAGE_PROVIDER=s3` | Evet | S3-compatible adapter'ı etkinleştirir. Geri dönüş için `local` yapılır. |
| `S3_ENDPOINT_URL` | Evet | R2 S3 endpoint'i: `https://<account-id>.r2.cloudflarestorage.com` |
| `S3_ACCESS_KEY_ID` | Evet | Yalnız staging bucket Object Read/Write yetkili token kimliği |
| `S3_SECRET_ACCESS_KEY` | Evet | Yalnız Railway secret alanında tutulacak token secret'ı |
| `S3_BUCKET_NAME` | Evet | Önce staging bucket adı, ör. `dublajlab-media-staging` |
| `S3_PUBLIC_BASE_URL` | Hayır | Public custom domain. Boşsa bir saatlik presigned URL üretilir. |

Önerilen ilk strateji private bucket + presigned URL'dir. Public custom domain
kullanılırsa bucket CORS ayarında yalnız production frontend origin'ine `GET` ve
`HEAD` izni verilmeli; bucket listeleme açılmamalıdır. Secret değerleri GitHub,
log, `/api/health` veya admin ops cevabına yazılmaz. Admin ops yalnız
`storage_provider`, `storage_configured` ve `storage_accessible` boolean alanlarını
döndürür.

Canonical production frontend origin'i `https://www.dublajlab.com.tr` adresidir.
R2 bucket CORS veya public custom-domain politikası tanımlanırken bu origin esas
alınmalı; Vercel preview originleri yalnız kontrollü staging testleri için ayrıca
eklenmelidir.

Staging token'ı ve değişkenler provider dashboard'a girildikten sonra opt-in smoke:

```powershell
$env:RUN_R2_SMOKE = "1"
.\.venv\Scripts\python.exe -m pytest backend/tests/test_r2_staging_smoke.py -q
```

Test `smoke-tests/` altında küçük ve benzersiz bir nesne yükler; erişim URL'sini,
`head_object` sonucunu ve silmeyi doğrular. Büyük toplu migration yapmaz. Ardından
uygulama üzerinden küçük, telifsiz bir video export edilerek kütüphane, public feed,
proje silme ve retention cleanup akışları manuel olarak kontrol edilir.

Rollback için Railway'de `STORAGE_PROVIDER=local` yapılıp servis yeniden deploy
edilir. Bu durumda mevcut `/app/media` volume akışı devam eder; R2 objeleri ayrıca
silinmez veya topluca taşınmaz.

## 6. Dudak Senkronizasyonu Deployment Kararı

Railway mevcut FastAPI, FFmpeg ve normal export işleri için kullanılmaya devam
edebilir; ancak açık Wav2Lip modeli Railway backend içinde canlı VIP özelliği
olarak etkinleştirilmemelidir:

- Resmî açık kod ve ağırlıklar ticari kullanıma izin vermez.
- Mevcut image CPU-only'dir; gerçek inference süre ve bellek sınırlarını aşabilir.
- Model ağırlıkları Git/image içine alınmaz ve şu an Railway volume'a kurulmamıştır.
- Serverless webhook taslağı gerçek ticari inference sonucu dönene kadar production
  özelliği sayılmaz.

Production için ticari kullanım hakkı veren bir model/API seçilmeli; ağır işlem
ayrı GPU worker servisinde yürütülmeli ve FastAPI yalnız job orkestrasyonu ile
son FFmpeg export'unu yönetmelidir. Sağlayıcı anahtarı yalnız provider dashboard
secret'ı olarak tutulmalıdır.

## 7. Redis Cache ve Rate Limiting

Uygulamanın memory (RAM) üzerindeki bağımlılığını azaltmak ve IP bazlı günlük kotaları (Rate limit) ve Job durumlarını asenkron olarak saklamak için Redis kullanılır:
- **Redis Yoksa (Development)**: Sistem memory-fallback modunda çalışır, sunucu yeniden başlatılınca sayaclar ve yarım kalan işler silinir. Backend `redis_configured: false` döner ve sessizce çalışmaya devam eder.
- **Production (Railway)**: Railway projenizde "New -> Database -> Redis" diyerek bir Redis servisi oluşturun. Üretilen `REDIS_URL` (veya `REDIS_PRIVATE_URL`) env değişkenini backend servisinizin Variables sayfasına ekleyin ve deploy edin. `GET /api/health` adresinde `redis_connected: true` gördüğünüzde işlem tamamdır.

## 8. Deployment Adımları ve Checklist

Canlıya çıkış (Go-live) süreçleri için şu dökümanlara başvurun:
- `docs/LAUNCH_CHECKLIST.md` (Deployment öncesi ve sırası kontroller)
- `docs/PRODUCTION_SMOKE_TEST.md` (Sistemin canlıda çalıştığının onayı)

## 9. Observability ve Admin Operasyon Metrikleri

Production ortamında sistem sağlığını, aktif VIP kullanıcı sayısını, veritabanı, Redis ve FFmpeg durumlarını izlemek kritik bir operasyondur.
- Sistemin sağlıklı çalıştığından emin olmak için düzenli olarak **Admin** yetkisine sahip bir hesap ile Frontend üzerinden **Sistem Durumu (Ops)** sekmesine girin.
- Bu sekmede Shopier durumu, Medya izinleri, Aktif kayıtlı kullanıcılar, failed/başarısız projelerin logları (en son 10 proje) listelenmektedir.
- Sistem sağlığı doğrudan `GET /api/admin/ops/metrics` (Sadece adminlere açık) üzerinden okunur, `getAdminOpsMetrics` isteğinde herhangi bir hassas API Secret ifşa edilmez.

## 10. İlk Deneme Durumu — 26 Eylül 2026

Faz 22 ilk denemesi **partial deployment** olarak kaydedilmiştir. Sonraki
çalışmalarda Vercel frontend `https://dublajlab-sigma.vercel.app` adresinde
yayına alınmıştır. Tarihsel ilk deneme ayrıntıları için
[`docs/reports/sprint-22-first-deployment.md`](docs/reports/sprint-22-first-deployment.md)
belgesine bakın.

## 11. Custom Domain Readiness

DublajLab projesi (örn: `dublaj.io`, `memedublaj.com` vb.) custom bir domain'e geçmeye hazırdır. Geçiş işlemleri aşağıdaki adımlarla yapılacaktır:

1. **Vercel Üzerinde Domain Ekleme:**
   - Vercel dashboard'unda `Settings > Domains` kısmından yeni domain eklenir.
   - DNS ayarları (A record / CNAME) domain sağlayıcı üzerinden Vercel'e yönlendirilir.

2. **Frontend Config ve SEO Güncellemesi:**
   - Yeni domain aktif olduğunda `frontend/.env.production` (veya Vercel Environment Variables) içindeki `VITE_CANONICAL_URL` yeni domain ile güncellenir.
   - `frontend/public/robots.txt` ve `sitemap.xml` içerisindeki `dublajlab-sigma.vercel.app` bağlantıları yeni domaine göre güncellenir.
   - `index.html` içerisindeki `canonical`, `og:url` ve `JSON-LD` alanları güncellenmelidir.

3. **Backend CORS / ALLOWED_ORIGINS Güncellemesi:**
   - Railway tarafında backend'in `ALLOWED_ORIGINS` değişkenine yeni domain virgülle eklenir. Örn: `https://dublaj.io,https://dublajlab-sigma.vercel.app`
   - Shopier webhook geri dönüş URL'leri (`SHOPIER_RETURN_URL` ve `SHOPIER_CANCEL_URL`) yeni domain ile güncellenir.
