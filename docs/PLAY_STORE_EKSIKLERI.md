# Google Play'e çıkış: eksik listesi

Tarih: 25 Aralık 2026. Kurallar aynı gün Google'ın yardım sayfalarından okundu; başvurudan önce yeniden bakılmalı.
Uygulama: `tr.com.dublajlab.mobile`, sürüm 1.6.0 (16), hedef Android 16 (API 36).

## A. Uygulamada yapılacaklar

| No | Eksik | Google'ın kuralı | Yapılacak iş |
|---|---|---|---|
| A1 ✅ | Bir kullanıcı engellenemiyor. | Herkese açık içerik gösteren uygulamada kullanıcı engelleme şart. [1] | "Bu kullanıcıyı engelle": dublajları ve yorumları artık görünmez. Hesabım'da engeli kaldırma listesi. |
| A2 ✅ | Yorumlar ve kullanıcılar bildirilemiyor; yalnızca dublajlar bildirilebiliyor. | İçeriği ve kullanıcıyı uygulama içinden bildirme şart. [1] | Yoruma ve kullanıcıya "Bildir", moderasyon panelinde görünmesi. |
| A3 ✅ | Kullanıcı, içerik yüklemeden önce koşulları kabul etmiyor. | Yüklemeden önce kabul şart. [1] | Kayıtta ve Google ile ilk girişte onay; misafir için ilk dublajdan önce onay. |
| A4 ✅ | Kullanım Koşulları, Telif, Hakkımızda ve İletişim sayfalarında "(Taslak)" yazıyor; koşullar çok kısa. | Kabul edilen koşullar yasak içeriği tanımlamalı. [1] | Gerçek metinler. Yasak içerik, şikâyet ve kaldırma süreci açıkça yazılır. |
| A5 ✅ | Web'de hesap silmeyi anlatan, giriş istemeyen bir sayfa yok. | Uygulama içi silmeye ek olarak web bağlantısı şart. [2] | `dublajlab.com.tr/hesap-silme`: adımlar, ne silinir, ne saklanır, e-posta ile talep. |
| A6 ✅ | AI ile yapılan dublaj, sonuç ekranından bildirilemiyor. | AI ile içerik üreten uygulamada uygulama içi bildirim şart. [3] Hazır yapay seslerin kapsama girdiği kesin değil. | Sonuç ekranına "Sorunlu sonucu bildir". Küçük iş, reddedilme riskini azaltır. |
| A7 | Ödeme sayfası bağlantısı (Shopier) kodda duruyor; beta süresince görünmüyor. | Uygulama içi dijital satış Play Billing ile yapılır. | Mağaza sürümünden çıkarmak; İade ve Mesafeli Satış sayfalarını da gizlemek. |

## B. Karar gerektiren: kesin konum

Uygulama kesin konum istiyor (Kayıt haritası). Google, kesin konum isteyen **bütün** uygulamalardan Play Console'da gerekçe istiyor; uyum 27 Ocak 2027'de zorunlu. [4]
Gerekçede yaklaşık konumun neden yetmediği anlatılmalı. Formda bize uyan seçenek "Location tagging by user".

- **Kesin konumu tutmak:** harita bugünkü gibi kalır; gerekçe reddedilirse yayın gecikir.
- **Yalnızca mağaza sürümünde yaklaşık konum:** izin ve açıklama ekranı kalır, harita semt düzeyinde gösterir; gerekçe formu gerekmez.

## C. Play Console'da yapılacaklar (hesap sahibi)

1. Geliştirici hesabı: 25 $, bir kez. En az 18 yaş, kimlik ve telefon doğrulaması, Android telefonla cihaz doğrulaması. [5]
2. Mağazada herkese **yasal ad, ülke ve geliştirici e-postası** görünür. Para kazanılırsa **açık adres** de görünür. [5]
3. Kapalı test: en az **12 kişi, kesintisiz 14 gün** katılımcı kalmalı; ayrılıp dönen baştan başlar. Sonra başvuru incelenir, genelde 7 gün ya da daha kısa. [6]
4. Formlar: veri güvenliği, içerik derecelendirme, hedef yaş, reklam yok beyanı, satıcı (trader) durumu, konum gerekçesi. [7]
5. İnceleme ekibi için deneme hesabı. Yönetici hesabı **verilmemeli**. [7]

"Sosyal" kategorisi seçilirse çocuk güvenliği standartları sayfası da gerekir. [8] "Video Oynatıcılar ve Düzenleyiciler" kategorisi uygulamaya daha uygun.

## D. Mağaza sayfası

| Gereken | Durum |
|---|---|
| Simge, 512×512 PNG | 1024×1024 aslı var, küçültülecek |
| Öne çıkan görsel, 1024×500 | Yok |
| Telefon ekran görüntüsü, en az 2 (önerilen 4+, 1080×1920) | Yok |
| Kısa açıklama (en çok 80 harf) ve uzun açıklama | Yok |
| Gizlilik politikası adresi | Var: `/gizlilik` |

## E. Mağaza sürümü

- EAS "production" derlemesi (AAB). Bu ayın ücretsiz hakkı bitti, 1 Ocak 2027'de yenilenir.
- Google ile giriş ve Kayıt haritası mağaza imzasıyla yeniden denenmeli.
- Telefondaki uygulama başka anahtarla imzalı: mağaza sürümünden önce bir kez silinmeli, telefondaki kayıtlar kaybolur.

## Hazır olanlar

Hedef Android sürümü, sadeleştirilmiş izinler, uygulama içinden hesap silme, KVKK metni ve web adresi, dublaj bildirme ve moderasyon paneli, oturum güvenliği.

## Önerilen sıra

A1-A3 ve A6 → A4-A5 → A7 ve konum kararı → 1 Ocak'tan sonra mağaza derlemesi → görseller ve metinler → hesap ve kapalı test → başvuru.

A1-A3, 25 Aralık 2026'da yapıldı (sunucu, web ve mobil kod). A4-A6, 26 Aralık 2026'da yapıldı; İade ve Mesafeli Satış metinleri A7'ye bağlı olarak taslak kaldı. Telefondaki uygulama için yeni kurulum gerekir.

## Kaynaklar

1. https://support.google.com/googleplay/android-developer/answer/9876937
2. https://support.google.com/googleplay/android-developer/answer/13327111
3. https://support.google.com/googleplay/android-developer/answer/13985936
4. https://support.google.com/googleplay/android-developer/answer/17033915
5. https://support.google.com/googleplay/android-developer/answer/13628312 ve https://support.google.com/googleplay/android-developer/answer/6112435
6. https://support.google.com/googleplay/android-developer/answer/14151465
7. https://support.google.com/googleplay/android-developer/answer/9859455
8. https://support.google.com/googleplay/android-developer/answer/14747720
