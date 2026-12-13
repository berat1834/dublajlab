# 🧪 DublajLab — Kendi Sesinle Dublaj Yap

[![CI](https://github.com/berat1834/dublajlab/actions/workflows/ci.yml/badge.svg)](https://github.com/berat1834/dublajlab/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-B8FF4D.svg)](LICENSE)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB.svg)](https://www.python.org/)
[![React 18](https://img.shields.io/badge/React-18-61DAFB.svg)](https://react.dev/)

**Kendi sesinle yeniden dublajla.**

DublajLab, kısa sahneleri veya kendi videolarınızı kendi mikrofonunuzla seslendirmenizi sağlayan yaratıcı bir web platformudur. Tarayıcıda ses kaydedin, zaman çizelgesinde (timeline) düzenleyin ve saniyeler içinde altyazılı, mixlenmiş MP4 dosyanızı indirin.

> 🌐 **Live Demo (Public Beta):** [www.dublajlab.com.tr](https://www.dublajlab.com.tr/)

![DublajLab Studio Arayüzü](docs/assets/hero.jpg)

![DublajLab Topluluk Akışı](docs/assets/feed.jpg)

> Durum: Public Beta. Ürün temel özellikleriyle test edilebilir ve stabil durumdadır.
 Production aşamasında HTTPS kullanımı **zorunludur**. Mümkünse HttpOnly çerezlere (cookies) geçilmesi tavsiye edilir.

## E-posta doğrulaması

Parola ile açılan yeni hesaplar production ortamında tek kullanımlık ve süreli bir
e-posta bağlantısıyla doğrulanır. Yalnız e-posta biçiminin veya `gmail.com` gibi
alan adının geçerli olması posta kutusunun kullanıcıya ait olduğunu kanıtlamaz.
Doğrulanmamış hesaplar parola ile giriş yapamaz. Google ve Discord kayıtlarında
ise yalnız sağlayıcının doğruladığı e-posta kabul edilir.

Canlı production ortamında `EMAIL_VERIFICATION_REQUIRED=true`, `FRONTEND_URL`,
`EMAIL_DELIVERY_PROVIDER=resend`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL` ve isteğe
bağlı `RESEND_REPLY_TO` Railway dashboard üzerinden tanımlanır. Teslimat
görünürlüğü için Resend'de
`https://api.dublajlab.com.tr/api/webhooks/resend` endpoint'i oluşturulur ve
endpoint signing secret değeri Railway'de `RESEND_WEBHOOK_SECRET` olarak saklanır.
Yeni içerik bildirimlerinde e-posta almak için alıcı adresi
`MODERATION_ALERT_EMAIL` olarak eklenir (aynı video için günde en fazla bir e-posta).
Resend gönderici domaini doğrulanmadan
production kayıt akışı açılmamalıdır. Gönderim yapılandırması hazır değilse kayıt
endpoint'i güvenli biçimde `503` döner; kullanıcıya yanıltıcı bir “kayıt başarılı”
mesajı gösterilmez. Secret değerleri repoya yazılmaz.

SMTP provider yalnız geriye uyumluluk ve SMTP erişimi olan geliştirme/özel
ortamlar için korunur. Bu durumda `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`,
`SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_USE_TLS` ve `SMTP_USE_SSL` kullanılır;
bu değişkenler mevcut production Resend yolunun gereksinimi değildir.

## Yönetim ve moderasyon

`ADMIN_EMAILS` içinde tanımlanan yöneticiler için kullanıcı/VIP yönetimi, içerik raporları,
yorum gizleme, sistem sağlık metrikleri ve admin işlem kayıtları bulunur. Yetki kontrolleri
yalnız arayüzde değil backend endpoint'lerinde de uygulanır. Yeni migration'lar container
başlarken `alembic upgrade head` ile uygulanır. Admin ekranları normal kullanıcılara açık değildir.

Admin hesapları Hesap Ayarları'ndan authenticator tabanlı MFA kurmalıdır. MFA kurulmadan
admin API'leri kapalıdır; başarılı TOTP veya tek kullanımlık kurtarma kodu 10 dakikalık
admin erişim token'ı verir. Kurtarma kodlarını çevrimdışı saklayın. TOTP seed'i veritabanında
`JWT_SECRET`'ten türetilen Fernet anahtarıyla şifrelenir; `JWT_SECRET` döndürülürse admin
MFA'yı yeniden kurmalıdır. Public demo IP başına günlük export sınırı normal ziyaretçilerde
devam eder; yalnız MFA doğrulaması yapılmış admin oturumu bu sınırdan muaftır.

### Sonraki teknik geliştirmeler

- [ ] Dalga formu ve sürüklenebilir timeline
- [ ] Hazır, açık lisanslı demo video paketi
- [ ] Kayıt ses seviyesi ve gürültü azaltma kontrolleri
- [ ] Video trim ve dikey/yatay export presetleri
- [ ] Kalıcı job queue

### Sonraki ürün — Müzik Pratik + Cover Studio

- [ ] Audio upload
- [ ] Tempo ve pitch değiştirme
- [ ] Vokal azaltma / instrumental denemesi
- [ ] Karaoke/cover export

Gelecekteki ürün özeti: “Şarkı dosyanı yükle; tempo/ton değiştir, vokal azalt, karaoke/pratik çıktısı al.”

### Sonraki ürün — Kısa Video Altyazı + Dublaj

- [ ] Speech-to-text
- [ ] Otomatik Türkçe altyazı
- [ ] Kısa AI dublaj
- [ ] Creator export presetleri

## LinkedIn / CV açıklaması

> Built a browser-based Turkish dubbing studio using FastAPI, React, TypeScript and FFmpeg. Implemented timeline-based microphone recording, per-line audio placement, subtitle burn-in, original-audio mixing and H.264 MP4 export, with an optional AI text-to-speech mode.

Önceki proje serisi için istenen CV maddesi de referans amacıyla korunmuştur:

> Built an AI-powered Turkish meme dubbing studio using FastAPI, React/Next.js, FFmpeg and text-to-speech APIs. Implemented video upload, Turkish voiceover generation, subtitle burn-in and MP4 export.

## Bilinen sınırlar

- Export istekleri arka plan job'ına alınır. Redis yapılandırılırsa job durumu Redis'te tutulur;
  Redis yoksa process belleği fallback'i kullanıldığı için restart sırasında durum kaybolabilir.
- BackgroundTasks tabanlı worker aynı uygulama sürecinde çalışır. Süreç içinde aynı anda en
  fazla `MAX_CONCURRENT_EXPORTS` (varsayılan 1) export çalışır, fazlası sırada bekler; sıra
  `MAX_PENDING_EXPORTS` (varsayılan 10) değerine ulaşınca yeni export'lar `503` alır. Giriş
  yapmış VIP olmayan hesaplar günde `USER_DAILY_EXPORT_LIMIT` (varsayılan 15) export yapabilir.
  Yoğun production kullanımı için ayrı worker'lı Celery/RQ ve retry politikası hâlâ gerekir.
- Kaynak ve çıktı videoları `APP_ENV=production` iken saatte bir otomatik temizlenir (TTL
  policy'sine göre); cleanup endpoint'i elle tetiklemek için durur. Aktif veya kalıcı export'lar silinmez;
  retention sorgusu başarısız olursa cleanup güvenli biçimde durur.
- Hesap silme, kullanıcıya bağlı projeleri, proje çıktılarını ve ilişkili sosyal içerikleri
  temizler. Giriş yapmış kullanıcıların yeni video yüklemeleri kullanıcı kimliğiyle
  işaretlenir ve hesap silme sırasında kaldırılır. Bu sahiplik alanı eklenmeden önce
  yüklenmiş, kullanıcıyla ilişkilendirilmemiş geçici videolar hesap silme sırasında
  güvenle eşleştirilemez; genel cleanup politikasına tabidir.
- Public demo export limiter Redis yapılandırılmadığında process belleğine düşer; bu fallback
  restart durumunda sıfırlanır ve çoklu worker/container arasında paylaşılmaz.
- Mikrofon formatı tarayıcıya göre WebM/Opus veya MP4/AAC olabilir; FFmpeg’in ilgili decoder ile derlenmiş olması gerekir.
- Bu geliştirme ortamında FFmpeg kurulu değilse gerçek medya smoke testi yapılamaz.
- Replik zamanları form alanlarıyla düzenlenir; görsel sürükle-bırak timeline henüz yoktur.
- Platform arayüzündeki Discord bağlantısı ve bazı kurumsal metinler beta/taslak durumundadır.
  VIP yetkisi backend tarafından uygulanır. Shopier checkout ancak hem
  `SHOPIER_ENABLED=true` hem de `COMMERCIAL_READINESS_CONFIRMED=true` iken açılır;
  bu ikinci ayar varsayılan olarak kapalıdır. Canlı ticari kullanımdan önce gerçek yasal
  metinler ve Shopier sandbox/callback doğrulaması tamamlanmalıdır.
- Gizlilik dostu günlük ürün metrikleri varsayılan olarak kapalıdır. Açılmaları için hem
  backend `PRODUCT_METRICS_ENABLED=true` hem de frontend `VITE_PRODUCT_METRICS_ENABLED=true`
  ayarı gerekir. Metrikler yalnızca günlük olay toplamlarını saklar; kullanıcı, içerik,
  e-posta veya medya kimliği tutmaz. Production'da açılmadan önce gizlilik metni ve
  operasyonel onay tamamlanmalıdır.
