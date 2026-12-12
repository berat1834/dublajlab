# DublajLab web sitesi — hata ve risk taraması (11 Aralık 2026)

**Kapsam:** www.dublajlab.com.tr ve api.dublajlab.com.tr.

**Yöntem:**

1. Canlı sitede ve API'de 60'tan fazla salt-okuma isteği atıldı. Hesap açılmadı, ödeme denenmedi, veri değiştirilmedi.
2. Bir kontrol bilerek yapıldı: var olmayan bir e-posta adresiyle giriş denemesi sınırı test edildi. Bu test hiçbir hesabı etkilemez.
3. Backend ve frontend kodu okundu.
4. Testler çalıştırıldı: backend testlerinin tamamı geçti. Frontend'de 43/43 test geçti, lint ve typecheck temiz.

Testlerin hepsi geçtiği için aşağıdaki hatalar, testlerin kapsamadığı senaryolardan geliyor.

**Doğrulama sütunu:**

- **Canlı:** canlı sitede denenip görüldü.
- **Kod:** kod okunarak kesinleşti, canlıda tetiklenmedi. Tetiklemek gerçek e-posta gönderir ya da veri değiştirirdi.

## Yüksek öncelik

> **Durum:** 1, 2 ve 3 numaralı bulgular düzeltildi ve canlıya çıktı (commit 9c76b08).

| # | Sorun | Senaryo | Doğrulama |
|---|---|---|---|
| 1 | **Doğrulama e-postası tekrar gönderme sınırsız.** `POST /api/auth/resend-verification` için hız sınırı yok. `POST /api/auth/register` için de yok. | Kötü niyetli biri birinin e-posta adresiyle kayıt olur, sonra tekrar gönder isteğini döngüye sokar. Kurbanın gelen kutusu dolar, Resend kotası biter ve gerçek kullanıcılara doğrulama e-postası gitmez. Parola sıfırlamada bu sınır zaten var. | Kod: `backend/routers/auth_router.py` `resend_verification`, `register` |
| 2 | **Projeler sonsuza kadar "İşleniyor" kalıyor.** Sunucu yeniden başlarken süren export'lar Redis'te "başarısız" işaretleniyor. Veritabanındaki proje kaydı ise `processing` olarak kalıyor. | Her Railway deploy'unda o sırada export yapan kullanıcının projesi kütüphanesinde hep "İşleniyor" görünür, silinene kadar düzelmez. | Kod: `job_service.recover_interrupted_jobs`, `jobs.run_*_with_db` |
| 3 | **Başkasının hesabına oturum açtırma (login CSRF).** Site, adres çubuğundaki `?token=` değerini oturum olarak kabul ediyor. | Saldırgan kendi hesabının bağlantısını `https://www.dublajlab.com.tr/?token=...` biçiminde gönderir. Giriş yapmamış kurban saldırganın hesabında oturum açmış olur. Kurbanın kaydettiği ses ve videolar saldırganın kütüphanesine düşer. OAuth artık cookie ile çalıştığı için bu kabul gereksiz. | Kod: `frontend/src/App.tsx` (yaklaşık satır 364-372) |

## Orta öncelik

> **Durum:** 4-8 numaralı bulgular düzeltildi ve canlıya çıktı (commit f030ff8).
>
> **Durum (9-14):** Düzeltildi ve canlıya çıktı (commit edd4772). 13. maddede yalnızca export sahipliği zorunlu hale getirildi. Önizleme (`/api/video/preview/{id}`) bilerek açık bırakıldı: web bu adresi `<video>` etiketiyle açıyor, oturum kontrolü bazı tarayıcılarda önizlemeyi bozabilir. Kimlik UUID olduğu için risk düşük. Herkese açık dublaj listesi artık 24'erli sayfalanıyor. 12 Aralık 2026'dan itibaren web ve mobil akışta "Daha fazla yükle" düğmesi de var.

| # | Sorun | Senaryo | Doğrulama |
|---|---|---|---|
| 4 | **Kullanıcıya geliştirici mesajları gösteriliyor.** | Sunucuya ulaşılamazsa ziyaretçi "Backend'i http://localhost:8000 adresinde başlatıp tekrar deneyin" uyarısını görür. 5xx hatalarında "Sunucu terminalindeki hata mesajını kontrol edin" yazar. Bu iki mesaj İngilizce arayüzde de Türkçe çıkıyor. | Canlı: localhost mesajı yayındaki JS dosyasında var. `frontend/src/lib/api.ts:69-79` |
| 5 | **Ekranda ham çeviri anahtarı görünüyor.** `action.failed` anahtarı çeviri listesinde tanımlı değil. | Video bağlantısını kopyalama ya da paylaşma başarısız olunca kullanıcı "action.failed" yazısını görür. | Kod: `App.tsx:492`, `UserLibrary.tsx:89` |
| 6 | **Web'de replik kaydı repliğin sonunda değil, videonun sonunda duruyor.** | Kullanıcı 2 sn'lik bir replik için konuşmaya devam ederse kayıt video bitene kadar sürer. Aralığı aşan kısım final videoda sessizce kesilir. Mobil koçta bu sorun çözüldü. | Kod: `TimelineRecorder.tsx:243-246` |
| 7 | **Bazı kullanıcılar hesabını silemiyor.** Kayıt sırasında ad kırpılmıyor, ama silme onayı kırpılıyor. | Adını "Ali " (sonunda boşlukla) yazan kullanıcı onaya ne yazarsa yazsın "Kullanıcı adı eşleşmiyor" hatası alır. | Kod: `AuthPage.tsx:90`, `auth_router.register`, `user_router.delete_account` |
| 8 | **Devre dışı bırakılmış hesaplar bazı yerlerde hâlâ tanınıyor.** `get_current_user_optional` fonksiyonu `is_active` alanını kontrol etmiyor. | Yasaklanan bir kullanıcının eski oturumu export, yükleme ve indirme uç noktalarında hesabın haklarıyla çalışmaya devam eder. | Kod: `auth_router.py` `get_current_user_optional` |
| 9 | **Görüntülenme sayısı sınırsız şişirilebilir.** `POST /api/public/dubs/{id}/view` uç noktası oturum, tekilleştirme ya da hız sınırı istemiyor. | Basit bir döngüyle bir dublaj milyonlarca görüntülenmiş gösterilebilir ve sıralama bozulur. | Kod: `public_router.view_public_dub` |
| 10 | **Yorum gönderme için hız sınırı yok.** | Tek bir hesap saniyede onlarca yorum atabilir ve moderasyon yükü patlar. | Kod: `public_router.add_public_dub_comment` |
| 11 | **Herkese açık dublaj listesinde sayfalama yok** ve her dublaj için ayrı sorgular atılıyor (N+1). | Liste şu an boşken bile yanıt yaklaşık 1 sn sürüyor. Yüzlerce dublaj olduğunda sayfa çok yavaşlar. | Canlı: 0,8-1,1 sn ölçüldü. Kod: `public_router.get_public_dubs` |
| 12 | **Kullanılmayan eski export uç noktaları açık:** `/api/video/process` ve `/api/video/process-recordings`. Web ve mobil artık `/api/jobs/*` kullanıyor. | İş kuyruğunu ve proje kaydını atlayan ikinci bir yol. İstek, video bitene kadar açık kalıyor ve sunucunun 1 GB RAM'ini zorlayabilir. | Canlı: openapi.json'da görünüyor. İstemcilerde kullanılmıyor. |
| 13 | **Yüklenen videoda sahiplik kontrolü yok.** Önizleme ve export uç noktaları `video_id`'nin kime ait olduğuna bakmıyor. | Kimlikler UUID olduğu için tahmin edilemez, risk düşük. Ama bağlantı sızarsa (log, ekran görüntüsü) başkasının yüklediği video izlenebilir ve kullanılabilir. | Kod: `video.preview_video`, `jobs.create_*` |
| 14 | **Şikayet formu alanlarında uzunluk sınırı yok.** `reason` ve `details` serbest metin. | Megabaytlarca metin veritabanına yazılabilir. `reason` alanının sabit seçeneklerle sınırlanması gerekir. | Kod: `schemas.ContentReportCreate` |

## Düşük öncelik / iyileştirme

> **Durum (15-25):** Düzeltildi ve canlıya çıktı (commit e893ca4). İstisna: 24. madde yalnızca `dublajlab-sigma.vercel.app` için çalışıyor. `dublajlab.vercel.app` bu depodan deploy edilmeyen ayrı ve eski bir Vercel projesi (eski "çok oyunculu" sürümü gösteriyor). Vercel panelinden silinmesi ya da www adresine yönlendirilmesi gerekiyor. Hazır sahne videoları artık renkli test desenleri değil. 11 Aralık 2026'da Tears of Steel filminden (Blender Foundation, CC BY 3.0) beş gerçek diyalog sahnesiyle değiştirildi (commit df351cd).

| # | Sorun | Doğrulama |
|---|---|---|
| 15 | Hash'li JS/CSS dosyaları `Cache-Control: max-age=0` ile sunuluyor. Her ziyarette yeniden doğrulama yapılıyor. `/assets/*` için `immutable, max-age=31536000` verilmeli. | Canlı |
| 16 | `/favicon.ico` gerçek bir ikon değil, HTML sayfası döndürüyor. Bazı tarayıcılar ve paylaşım önizlemeleri ikonsuz kalıyor. | Canlı |
| 17 | Olmayan bir adres (`/olmayan-sayfa`) sessizce ana sayfaya düşüyor ve adres `/` oluyor. "Sayfa bulunamadı" mesajı yok. | Canlı + kod: `lib/navigation.ts` |
| 18 | Shopier dönüş adresi `/membership/success` arayüzde tanımlı değil, ana sayfaya düşer. Ödeme şu an kapalı, açılmadan önce düzeltilmeli. | Kod: `config.py:308`, `lib/navigation.ts` |
| 19 | API dokümantasyonu (`/docs`, `/openapi.json`) herkese açık ve tüm admin uç noktalarını listeliyor. `/api/system/ffmpeg` sunucunun FFmpeg sürümünü ve dosya yolunu veriyor. | Canlı |
| 20 | `/api/health` HEAD isteğine 405 dönüyor; bazı uptime izleyicileri siteyi kapalı sanır. Her çağrıda yeni bir Redis bağlantısı açılıyor, yanıt 2,8 sn ölçüldü. | Canlı |
| 21 | Beğeniye çift tıklamada yarış durumu oluşabiliyor. Veritabanındaki tekillik kısıtı ikinci isteği 500 hatasıyla reddediyor. | Kod |
| 22 | 401 hata mesajı "Bölgeye giriş yapılamadı, kimlik doğrulama başarısız." Kullanıcıya garip görünüyor. | Kod: `auth_router.get_current_user` |
| 23 | Giriş deneme sınırı yalnızca "IP + e-posta" çiftine göre çalışıyor. Tek IP'den çok sayıda farklı e-posta denenebilir (credential stuffing). | Kod |
| 24 | `dublajlab.vercel.app` sitenin tam kopyası olarak açık. Canonical etiketi var, yine de www adresine yönlendirilmesi daha temiz olur. | Canlı |
| 25 | Hazır sahnelerde bazı repliklere ayrılan süre fazla dar. Örneğin "Bir dakika, gerçekten bunu mu yaptın?" için 1,9 sn var, bu saniyede 15,8 harf demek. | Kod: `backend/data/templates/templates.json` |

## Denenip sorunsuz bulunanlar

- Sahte `X-Forwarded-For` başlığıyla giriş deneme sınırı aşılamıyor; Railway gerçek IP'yi kullanıyor (canlı test). Yine de `--forwarded-allow-ips='*'` ayarını Railway'in IP aralığıyla daraltmak iyi bir güçlendirme olur.
- Dizin atlatma denemeleri (`../`) ve geçersiz UUID'ler 404 dönüyor.
- Video yerine metin dosyası ya da `.exe` yükleme 415 hatasıyla reddediliyor.
- Bozuk JSON gönderildiğinde düzgün bir Türkçe 422 mesajı dönüyor.
- Yabancı bir origin'e CORS izni verilmiyor.
- HSTS, CSP, X-Frame-Options ve nosniff başlıkları hem sitede hem API'de mevcut.
- PWA ikonları, manifest, sosyal paylaşım görseli ve 5 sahne videosu yerinde.
- `robots.txt` ve `sitemap.xml` çalışıyor.
- Parola sıfırlama bağlantısı token'ı `#` (hash) içinde taşıyor; sunucu loglarına düşmüyor.

## Önerilen düzeltme sırası

1. 1, 2 ve 3 numaralı bulgular. Küçük değişiklikler; her birine test eklenir.
2. 4-8 numaralı bulgular: kullanıcının doğrudan gördüğü hatalar. Türkçe ve İngilizce metinler birlikte güncellenmeli.
3. 9-14 numaralı bulgular: kötüye kullanım ve performans.
4. 15-25 numaralı bulgular: iyileştirmeler.
