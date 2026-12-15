# DublajLab Genel Denetim Raporu (15 Aralık 2026)

Projenin tamamı 6 ayrı alanda baştan sona okundu:

1. güvenlik
2. dublaj altyapısı
3. web sitesinin kodu
4. yazılar ve kullanım kolaylığı
5. mobil uygulama
6. altyapı, paketler ve belgeler

Bu denetim sırasında hiçbir dosya değiştirilmedi.

**Testler:** Sunucu tarafında 371 test geçti (1'i atlandı). Web sitesinde 113 test geçti. Web ve mobilde kod denetimi (lint) ve tip kontrolü temiz. Web sitesi sorunsuz derleniyor.

**Genel durum:** Kritik bir güvenlik açığı yok. Giriş, şifre sıfırlama, yönetici sayfaları, oturumlar ve başkasının verisine erişim sağlam. Kodda ve git geçmişinde gizli anahtar yok. En önemli sorunlar şunlar:
- sunucunun diskinin dolabilmesi,
- bazı hata mesajlarının yanlış ya da teknik olması,
- internet bir an koptuğunda dublajın "başarısız" görünmesi,
- Play Store'a çıkmadan önce yapılması gereken yasal ve izin işleri.

Önem dereceleri:
- 🔴 Yüksek: kısa sürede düzeltilmeli.
- 🟠 Orta: yakında düzeltilmeli.
- 🟡 Düşük: fırsat bulunca yapılabilir.
- ℹ️ Bilgi: şimdilik bir şey yapmak gerekmiyor.

Her maddede kimin yapacağı yazıyor: **Ben** (kodda düzeltirim, yayınlamadan önce sana sorarım) ya da **Sen** (senin panellerinde yapılır).

---

## Durum (15 Aralık, akşam)

**Kodda yapıldı (yayın bekliyor):** A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11, A12, A13, A14, A15, A19.

Kısmen yapılanlar:
- **A16:** İngilizce başlık düzeldi. Sahne adlarının İngilizcesi henüz yok.
- **A17:** Bildir/Dublaj ve üç nokta düzeldi. Oyna/Stüdyo henüz düzelmedi.
- **A20:** Kayıt sırasında sessiz kalan video düzeldi.

Ayrıca güvenlik bulgusu yapıldı: doğrulama ve şifre e-postalarında artık kullanıcının yazdığı ad geçmiyor (kimlik avı riski).

**Kalanlar:** A18, A20'nin geri kalanı, A21; B, C ve D grupları.

---

## A. Önce yapılacaklar (sunumdan önce yapılabilir, risk düşük)

| # | Önem | Sorun | Ne olur? | Çözüm | Kim |
|---|---|---|---|---|---|
| A1 | 🔴 | Video yüklemede günlük sayı sınırı yok. | Biri bir programla sürekli video yüklerse sunucunun diski dakikalar içinde dolar. Disk dolunca 24 saat boyunca kimse dublaj yapamaz. | Kişi başına günlük yükleme sınırı koymak. Disk azalınca yeni yüklemeyi nazikçe reddetmek. | Ben |
| A2 | 🔴 | Biten videolar hem R2'de hem sunucunun diskinde tutuluyor. | Yayınlanan dublajlar 30 gün diskte kalıyor ve haftalar içinde diski dolduruyor. | Video R2'ye yüklenince diskteki kopyasını silmek. İndirme zaten R2'den çalışıyor. | Ben |
| A3 | 🟠 | Çok uzun ya da çok büyük video yükleyince ekranda "Mikrofon erişimi gerekli" yazıyor. | Kullanıcı sorunun videonun uzunluğu olduğunu anlamıyor. | Hata eşleşmesini düzeltmek. Mesajı "Video en fazla 30 saniye olabilir, daha kısa bir video seç" gibi yapmak. | Ben |
| A4 | 🟠 | Video hazırlanırken bir hata olursa kullanıcıya teknik, bazen İngilizce bir hata metni gösteriliyor. Örneğin "FFmpeg'i kurun…". | Kullanıcı korkuyor ve ne yapacağını bilmiyor. | Teknik metni sadece kayıtlara (log) yazmak. Kullanıcıya "Video hazırlanamadı. Kayıtların duruyor; birkaç dakika sonra tekrar dene." demek. | Ben |
| A5 | 🟠 | Dublaj hazırlanırken internet bir an koparsa site "başarısız" diyor. Telefonda Wi-Fi'den mobil veriye geçmek de buna yetiyor. | Dublaj aslında sunucuda bitiyor. Kullanıcı tekrar basınca bir AI hakkı daha harcanıyor. | Kopmada birkaç kez tekrar sormak. Sadece dublaj gerçekten başarısız olursa hata göstermek. | Ben |
| A6 | 🟠 | Bir dublaj başarısız olunca AI hakkı geri veriliyor, ama ElevenLabs sesleri o noktada zaten üretilmiş oluyor. | Bozuk bir videoyla tekrar tekrar denenirse aylık ElevenLabs kredisi boşa gider. Kredi bitince herkes yedek sese düşer. | ElevenLabs kullanıldıysa hakkı geri vermemek ya da bozuk videoyu sesler üretilmeden önce yakalamak. | Ben |
| A7 | 🟠 | Her yeni sürüm yayınlandığında o an hazırlanan dublajlar "başarısız" görünüyor. Bazı dublajlar "hazırlanıyor" durumunda takılı kalıyor. | Yayın sırasında dublaj yapan kullanıcı hata görüyor ve hakkı geri verilmiyor. | Sadece gerçekten yarım kalan işleri kapatmak. 30 dakikadan uzun süren işleri otomatik kapatıp hakkı geri vermek. | Ben |
| A8 | 🟠 | Kayıt düğmesine tarayıcı mikrofon izni sorarken iki kez basılırsa mikrofon açık kalıyor. | Mikrofon simgesi sayfadan çıkana kadar yanık kalıyor ve ikinci kayıt erken kesiliyor. | İzin beklenirken düğmeyi kilitlemek. | Ben |
| A9 | 🟠 | 4 günden eski bir oturumu olan biri, arkadaşının paylaştığı dublaj bağlantısını açınca giriş sayfasına atılıyor. | Paylaşılan dublaj kayboluyor ve ekranda "oturum sona erdi" uyarısı çıkıyor. | Açılışta eski oturum bilgisini sessizce temizleyip istenen sayfada kalmak. | Ben |
| A10 | 🟠 | Kütüphanem yüklenemezse "Henüz dublajın yok" yazıyor. | Kullanıcı dublajlarının silindiğini sanıyor. | "Dublajların yüklenemedi, tekrar dene" kutusu ve "Tekrar dene" düğmesi göstermek. | Ben |
| A11 | 🟠 | Yorum ve şikâyet hatalarında gerçek sebep gösterilmiyor. | "Günlük yorum sınırına ulaştın" yerine hep "Yorum eklenemedi (1-500 karakter olmalı)" yazıyor. | Sunucunun gönderdiği açıklamayı göstermek. | Ben |
| A12 | 🟠 | Yedek ses servisinde (gTTS) bekleme süresi sınırı yok. | Servis takılırsa sunucu yeniden başlayana kadar tüm dublaj sırası kilitlenir. | Servise 15 saniyelik bir bekleme sınırı koymak. | Ben |
| A13 | 🟠 | Hâlâ bitmemiş özellik izlenimi veren yerler var: "Profilim" sayfasında "Yakında" yazıyor, hesap sayfasında sahte "Acemi Denek / Seviye 1" rozeti var. Altbilgideki "Sahne Öner" ve adres girilmemiş Discord düğmesi "yakında" diyor. | Site yarım görünüyor. | Bunları gizlemek. | Ben |
| A14 | 🟡 | "Kütüphaneye kaydetmek için giriş yap" yazısı, misafirin yaptığı dublajın giriş yapınca kaydedileceğini ima ediyor. Kaydedilmiyor. | Kullanıcı kandırılmış hissediyor. | Yazıyı "Giriş yap; sonraki dublajların Kütüphanem'de saklansın" yapmak. | Ben |
| A15 | 🟡 | Sunucudan gelen 60'a yakın mesaj hâlâ "siz" diliyle yazılmış, "parola" ya da "export" gibi kelimeler içeriyor. Örnekler: şifre sıfırlama ve şifre kuralları ("Parola en az 10 karakter olmalıdır"), "Export tamamlanamadı", "Lütfen yeniden deneyin". | Sitenin geri kalanıyla uyumsuz. | Hepsini sade "sen" diline çevirmek. Tam liste denetçi notlarında var. | Ben |
| A16 | 🟡 | İngilizce ana sayfada "Create funny dubbed dubbed videos" yazıyor (bir kelime iki kez). Sahne adları İngilizce modda Türkçe kalıyor. İngilizce kullanıcı bazı hata mesajlarını göremiyor. | İngilizce görünüm özensiz duruyor. | Düzeltmek. | Ben |
| A17 | 🟡 | Aynı şey için farklı kelimeler kullanılıyor: "Rapor / Bildir", "Proje / Dublaj", "yayımla / yayınla", "Oyna / Stüdyo". Bazı "…işleniyor" yazılarında üç nokta eksik. | Küçük tutarsızlıklar. | Tek bir kelimede birleştirmek. | Ben |
| A18 | 🟡 | Biri rastgele e-postalarla sürekli giriş denerse, deneme sayacı sunucunun belleğinde sürekli büyüyor. | Uzun bir saldırıda sunucunun belleği dolar ve sunucu yeniden başlar. | Sayacı temizlemek, önce ağ adresi (IP) sınırına bakmak. | Ben |
| A19 | 🟡 | Kayıtla yapılan dublaj sunucu tarafında başarısız olursa günlük video hakkı geri verilmiyor. | Kullanıcı hakkını boşuna kaybediyor. | AI dublajda olduğu gibi hakkı geri vermek. | Ben |
| A20 | 🟡 | Küçük web hataları: AI önizlemesinde video kendi kendine duruyor; kayıt sırasında AI moduna geçince video sessiz kalıyor; sahne sayfasında eski hata ekranda kalıyor; internet yokken çıkış yapınca çıkış gerçekte olmuyor. | Ara sıra kafa karıştırıyor. | Her birini düzeltmek. | Ben |
| A21 | 🟡 | Dublajlar sayfası açılınca 24 videonun hepsinden bir parça indiriliyor. | Mobil veri boşa gidiyor. iPhone'da kapak resimleri siyah görünebilir. | Videoları ekrana gelince yüklemek ya da kapak resmi kullanmak. | Ben |

## B. Play Store'a çıkmadan önce (sunum için gerekli değil)

| # | Önem | Sorun | Çözüm | Kim |
|---|---|---|---|---|
| B1 | 🔴 | Gizlilik politikası ve diğer yasal metinler "(Taslak)" olarak duruyor. Türk yasasının (KVKK) istediği aydınlatma metni yok: veri sorumlusu, işleme amaçları, kullanıcı hakları, verilerin yurt dışındaki servislere gönderilmesi. Otomatik yerleştirmede videonun Google Gemini'ye, sesin ElevenLabs'e gönderildiği yazılmamış. Ayrıca bu metinlerin ayrı bir web adresi yok; Play Store bir gizlilik politikası adresi istiyor. | Gerçek metni birlikte hazırlamak ve `/gizlilik` gibi bir adreste yayınlamak. Bir avukata ya da danışmana göstermeni öneririm. | Ben + Sen |
| B2 | 🟠 | Mobil uygulama kullanmadığı izinleri istiyor: arka planda ses çalma, diğer uygulamaların üstünde gösterme, dosya erişimi, hassas konum. Play bunlar için ek belge ister ya da uygulamayı reddeder. | Gereksiz izinleri kaldırmak, sadece yaklaşık konum kalsın. | Ben |
| B3 | 🟠 | İzin açıklamaları "siz" diliyle yazılmış. Konum açıklaması yanlış: "stüdyo konumunu ve yol tarifini göstermek" yazıyor, gerçek kullanımı bu değil. | Doğru ve sade yazmak. | Ben |
| B4 | 🟠 | Mobilde giriş yapmış kullanıcının paylaştığı bağlantı arkadaşında açılmıyor ("Video bulunamadı"). Webde de aynı sorun var. | Paylaşmadan önce dublajı herkese açmayı önermek ve dublaj sayfasının bağlantısını paylaşmak. | Ben |
| B5 | 🟠 | Mobilde dublaj hazırlanırken internet bir an koparsa sonuç kayboluyor (A5'in mobildeki karşılığı). | Tekrar denemek. | Ben |
| B6 | 🟠 | Kamera ya da mikrofon iznine "bir daha sorma" denirse kullanıcı takılı kalıyor. | "Ayarları aç" düğmesi eklemek. | Ben |
| B7 | 🟠 | Bilgisayarda yapılan Android sürümleri deneme anahtarıyla imzalanıyor. Play bunu kabul etmez. | Mağaza sürümü sadece EAS ile yapılmalı. Telefonundaki deneme sürümü mağaza sürümüne güncellenemez, bir kez silip yeniden kurman gerekecek. | Ben + Sen |
| B8 | 🟡 | Başka bir uygulama ya da web sayfası, mobil uygulamayı kullanıcıdan habersiz kendi hesabına giriş yaptırabilir. | Girişe tek kullanımlık bir doğrulama kodu eklemek. | Ben |
| B9 | 🟡 | Mobildeki yazılar eski: yaklaşık 15 yerde "Tekrar deneyin", "Parola", "Export ayarları", "Lip-sync", "OAuth", "XP" geçiyor. Kapalı Discord düğmesi ve "yakında" yazıları duruyor. Kayıt formu 6 karakterlik şifreye izin veriyor, sunucu ise 10 karakter istiyor. | Webdeki gibi sadeleştirmek. | Ben |
| B10 | 🟡 | İndirilen videolar telefonda birikiyor. Sahne indirme hatası İngilizce çıkıyor. Kayıt sırasında ses yöntemi değiştirilebiliyor. Kayıt haritası mağaza sürümünde açılmayabilir. | Küçük düzeltmeler. | Ben |
| B11 | ℹ️ | Mobil uygulamanın kullandığı paketlerde 7 bilinen açık var. Hepsi uygulamayı derleyen araçlarda; telefondaki uygulamaya girmiyor. | Bir sonraki Expo güncellemesinde düzelir. | Ben |

## C. Senin panellerde yapacakların

| # | Önem | Ne | Neden |
|---|---|---|---|
| C1 | 🔴 | **Railway → Usage → Usage Limit** (harcama sınırı) | Bir saldırı ya da hata faturanı şişiremesin. |
| C2 | 🟠 | **ElevenLabs:** aşım ödemesi (usage-based billing) kapalı | Kredi bitince ek ücret çıkmasın. |
| C3 | 🟠 | **Google Cloud:** bütçe uyarısı (örneğin aylık 5 $) | Gemini harcamasından haberin olsun. |
| C4 | 🟠 | GitHub, Railway, Vercel, ElevenLabs ve Google hesaplarında **iki adımlı doğrulama** | Biri şifreni ele geçirse bile hesabına giremesin. |
| C5 | 🟠 | **Yedekten geri yükleme denemesi** (birlikte yapalım) | Her gece alınan yedek hiç geri yüklenip denenmedi. Gerçek bir sorunda çalıştığından emin olmalıyız. Yedek bozulursa sana haber gelmiyor. |
| C6 | 🟡 | **R2 yaşam döngüsü kuralı** (lifecycle rule: eski dosyaları otomatik silme) | Silinemeyen eski videolar R2'de sonsuza kadar kalmasın. Kuralı birlikte ayarlayabiliriz. |
| C7 | 🟡 | **Sahne lisans kanıtları:** her hazır sahnenin kaynak sayfasının ekran görüntüsünü ve tarihini saklamak | Sahneler CC BY lisanslı. Lisans ileride değişirse bunu kanıtlayabilmelisin. Ayrıca dublaj sayfalarına küçük bir kaynak satırı eklemeyi öneririm (bu kısmı ben yaparım). |
| C8 | 🟡 | Railway'de "CI'yı bekle" ayarı (Wait for CI) | Testler geçmeden sunucuya yeni sürüm çıkmasın. |

## D. Sonraya bırakılabilir (sunumdan sonra)

| # | Önem | Sorun | Çözüm |
|---|---|---|---|
| D1 | 🟠 | Sunucuda kullanılmayan büyük paketler kurulu: torch, opencv, librosa (1 GB'dan fazla). Sürüm yayınları yavaşlıyor, torch'un eski sürümünde bilinen bir açık var. | Bunları sadece ağız eşleme (lip-sync) için ayrı bir dosyaya taşımak. |
| D2 | 🟠 | Sunucuda iki önemli ayar eksik olursa güvensiz varsayılanlara düşülüyor: çalışma ortamı ayarı (APP_ENV) ve veritabanı adresi. Örneğin veritabanı adresi eksikse sunucu boş, geçici bir veritabanıyla açılır. Şu an Railway'de ikisi de doğru ayarlı görünüyor. | Ayar eksikse sunucu hiç açılmasın. |
| D3 | 🟡 | Sunucu yönetici (root) yetkisiyle çalışıyor. İşletim sistemi sürümü eskiyor. | Sunucuyu yetkisiz bir kullanıcıyla çalıştırmak ve işletim sistemini yeni sürüme geçirmek. |
| D4 | 🟡 | Şifre ve oturum kütüphaneleri artık bakım görmüyor (passlib, python-jose). | Güncel kütüphanelere geçmek. |
| D5 | 🟡 | Çıkış yapınca oturum anahtarı 3 gün daha geçerli kalıyor. "Her yerden çıkış yap" seçeneği yok. | Oturum sürümü eklemek. |
| D6 | 🟡 | Otomatik testler veritabanı güncellemelerini gerçek PostgreSQL'de denemiyor. | Testlere Postgres eklemek. |
| D7 | 🟡 | Belgeler eski: kurulum ve yayın belgeleri hâlâ eski Railway diskinden, elle yönetici yapmaktan söz ediyor. Örnek ayar dosyasındaki ayar adları kodla uyuşmuyor. Yerel çalıştırma, anahtar değiştirme ve sorun anında yapılacaklar anlatılmamış. | Belgeleri güncellemek. |
| D8 | 🟡 | Git'te gereksiz dosyalar duruyor: test çıktıları, scratch klasörü, eski raporlar. `.gitattributes` dosyası yanlış kodlamayla kaydedildiği için çalışmıyor. | Temizlemek. |
| D9 | 🟡 | Web sitesi tek parça 551 KB olarak yükleniyor. Yazı tipi yükleme sırası yavaş. | Yönetici sayfalarını ayrı yüklemek. |
| D10 | 🟡 | Erişilebilirlik eksikleri: pencerelerde Esc tuşu ve klavye odağı yok, bazı düğmelerde ekran okuyucu etiketi yok. | Eklemek. |
| D11 | 🟡 | Cloudflare kalkanı (büyük çaplı saldırılara karşı). | DNS değişikliği gerektiriyor. Sunumdan sonra birlikte yapalım. |
| D12 | ℹ️ | Yedek ses servisleri (Edge ve gTTS) resmî değil. Bir gün habersiz kapanabilirler. | Ana ses ElevenLabs olduğu için şimdilik sorun değil. |
| D13 | ℹ️ | Ödeme sistemi (Shopier) açılmadan önce ödeme doğrulaması sıkılaştırılmalı. Şu an ödeme kapalı olduğu için risk yok. | Ödemeyi açmadan önce yapılacak. |
| D14 | ℹ️ | Kullanılmayan yaklaşık 230 yazı ve 4 kullanılmayan sayfa kodu var. | Temizlemek. |

## E. Kontrol edildi, sorun yok

- **Giriş ve şifre:** Deneme sınırı var. Şifre sıfırlama bağlantıları tek kullanımlık ve 30 dakikada geçersiz oluyor. Şifre değişince eski oturumlar kapanıyor.
- **Yönetici sayfaları:** İki adımlı doğrulama zorunlu ve her işlem kayıt altına alınıyor.
- **Başkasının verisi:** Kimse başkasının dublajını, kütüphanesini ya da hesabını göremiyor veya değiştiremiyor.
- **Google ile giriş:** Bugün kapatılan hesap ele geçirme açığı dahil sağlam.
- **Gizli anahtarlar:** Kodda ve git geçmişinde yok.
- **Siteye kötü kod sokma:** Video işlemeye komut sokulamıyor, veritabanına zararlı sorgu gönderilemiyor, sayfaya zararlı kod eklenemiyor. Güvenlik başlıkları tam.
- **Hak sayaçları:** Aynı anda basılsa bile sınırın üstüne çıkılamıyor.
- **Beğeni ve izlenme sayıları:** Çift tıklamaya ve tekrarlanan isteklere dayanıklı.
- **Web sitesi:** Sayfa yenileme ve doğrudan bağlantılar çalışıyor. Kayıt Chrome, Firefox ve Safari'de destekleniyor. Eski site sürümü önbellekte takılı kalmıyor.
- **Mobil:** Oturum güvenli bölmede saklanıyor. Uygulamanın kullandığı sunucu adresleri ve veri biçimleri sunucuyla uyumlu.
- **Ağ adresi (IP) taklidi:** Bir denetçi, sahte IP başlığıyla misafir sınırının aşılabileceğini düşündü. Bu durum 11 Aralık'ta canlı sitede denendi ve aşılamadığı görüldü (`docs/QA_BULGULARI_2026-12-11.md`). Railway ayarları değişirse tekrar denenmeli.

## Önerilen sıra

1. **Şimdi (ben):** A1 ve A2 (disk dolması), A3–A12 (hatalar), ardından A13–A21 (yazılar ve küçük hatalar). Gruplar halinde yayınlanacak, her yayından önce sana sorulacak.
2. **Sen, gelince:** C1–C4 (panel ayarları). Ardından C5'i birlikte yapalım.
3. **Sunumdan sonra:** D grubu ve Cloudflare.
4. **Play Store'dan önce:** B grubunun tamamı. En önemlisi gerçek bir gizlilik metni.
