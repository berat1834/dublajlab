# Google Play form cevapları (taslak)

Tarih: 27 Aralık 2026. Uygulama: `tr.com.dublajlab.mobile`, 1.6.0 (16).

Cevaplar uygulamanın ve sunucunun koduna bakılarak hazırlandı. Google'ın tanımları aynı gün yardım sayfalarından okundu. [1][2][3][4]
Formu dolduran ve doğruluğundan sorumlu olan, geliştirici hesabının sahibidir. Yanlış beyan uygulamanın kaldırılmasına yol açabilir.

İşaretler:
- 🟡 Senin kararın gerekiyor.
- 🔎 Google'ın yardım sayfasında sorunun tam metni yok. Play Console'da farklı yazıyorsa cevabı yeniden düşün.

## 0. Göndermeden önce

| Konu | Durum |
|---|---|
| 🟡 Hedef yaş | Bölüm 3'te iki seçenek var |
| 🟡 İnceleme ekibi için deneme hesabı | Açılmadı (bölüm 5) |
| Kullanılmayan barkod parçası | Kamera kütüphanesi, Google'ın barkod okuyucusunu (ML Kit) uygulamaya ekliyor. Kullanmıyoruz. Mağaza sürümünden önce `app.json` içinde `barcodeScannerEnabled: false` ile çıkarılmalı. Çıkarılmazsa bu parçanın topladığı cihaz verileri de forma yazılmalı. |
| Reklam ya da VIP satışı eklenirse | Bu formlar yeniden doldurulmalı |

## 1. Kısa beyanlar

| Soru | Cevap |
|---|---|
| Gizlilik politikası | `https://www.dublajlab.com.tr/gizlilik` |
| Uygulama reklam içeriyor mu? | Hayır |
| Reklam kimliği (Advertising ID) kullanılıyor mu? 🔎 | Hayır. Uygulamada bu izin yok. |
| Haber uygulaması mı? 🔎 | Hayır |
| Devlet kurumu uygulaması mı? 🔎 | Hayır |
| Finansal özellikler 🔎 | Yok |
| Sağlık özellikleri 🔎 | Yok |
| Kategori | Video Oynatıcılar ve Düzenleyiciler |
| İletişim e-postası | `destek@dublajlab.com.tr` |

## 2. Veri güvenliği

### Genel sorular

| Soru | Cevap | Neden |
|---|---|---|
| Uygulama kullanıcı verisi topluyor ya da paylaşıyor mu? | Evet | Hesap, video ve ses sunucuya gönderiliyor. |
| Verilerin tamamı aktarılırken şifreleniyor mu? | Evet | Bütün bağlantılar HTTPS. |
| Hesap oluşturma yöntemi 🔎 | Kullanıcı adı ve şifre; OAuth | E-posta ve şifre, Google, Discord. |
| Hesap silme adresi | `https://www.dublajlab.com.tr/hesap-silme` | Giriş istemeden açılıyor. |
| Hesabı silmeden veri silinebiliyor mu? 🔎 | Evet, adres aynı | Kütüphanem'den tek tek dublaj silinebiliyor. |

### Toplanan veriler

"Toplamak", verinin telefondan dışarı gönderilmesi demektir. "Zorunlu", kullanıcının o özelliği kullanırken vazgeçemediği veridir.

| Veri türü | Paylaşılıyor mu? | Zorunlu mu? | Amaç | Uygulamadaki karşılığı |
|---|---|---|---|---|
| Ad | Hayır | İsteğe bağlı | Uygulama işlevi, Hesap yönetimi | Kullanıcı adı; Google ya da Discord'dan gelen ad |
| E-posta adresi | Hayır | İsteğe bağlı | Uygulama işlevi, Hesap yönetimi, Güvenlik | Giriş, doğrulama, şifre sıfırlama |
| Kullanıcı kimlikleri | Hayır | İsteğe bağlı | Uygulama işlevi, Hesap yönetimi, Güvenlik | Hesap numarası; Google ya da Discord kimliği |
| Diğer kişisel bilgiler | Hayır | İsteğe bağlı | Uygulama işlevi | Profil resmi bağlantısı |
| Videolar | Hayır | Zorunlu | Uygulama işlevi | Yüklenen video ve hazırlanan dublaj |
| Ses kayıtları | Hayır | İsteğe bağlı | Uygulama işlevi | Dublaj oluşturulurken gönderilen kayıtlar |
| Kullanıcının oluşturduğu diğer içerik | **Evet** | İsteğe bağlı | Uygulama işlevi, Güvenlik | Replikler, yorumlar, bildirimler |
| Uygulama etkileşimleri | Hayır | Zorunlu | Uygulama işlevi, Güvenlik | Beğeni, izlenme sayısı, engelleme, günlük kullanım sayaçları |
| Yaklaşık konum | Hayır | İsteğe bağlı | Uygulama işlevi | Yalnızca harita açılınca (aşağıda) |
| Cihaz kimliği ya da diğer kimlikler | Hayır | Zorunlu | Güvenlik | IP adresi: misafir sınırı ve saldırı koruması |

Hesap verileri "isteğe bağlı", çünkü uygulama hesap açmadan da kullanılabiliyor.

Hiçbir veri için **analiz**, **reklam** ya da **kişiselleştirme** amacı işaretlenmez.
Hiçbir veri için "geçici olarak işleniyor" işaretlenmez.

### Neden böyle?

- **Replikler neden "paylaşılıyor"?** Yapay zekâ sesinde asıl servis ElevenLabs; veriyi bizim adımıza işliyor. Yedek olarak kullandığımız Microsoft ve Google ses servisleriyle ise bir sözleşmemiz yok. Bu yüzden onları "hizmet sağlayıcı" saymak doğru olmaz. Doğru ve temkinli cevap "paylaşılıyor".
- **Yaklaşık konum neden "toplanıyor"?** Kayıtların yeri yalnızca telefonda tutuluyor ve sunucumuza gelmiyor. Ama harita açılınca bulunulan bölgenin harita resimleri OpenStreetMap'ten indiriliyor, yani bölge bilgisi telefondan çıkmış oluyor. Bunu gizlemek yerine beyan etmek daha güvenli. Kullanıcı haritayı kendisi açtığı için "paylaşım" sayılmaz.
- **Herkese açık dublajlar neden "paylaşım" değil?** Kullanıcı kendi isteğiyle yayınlıyor. Google bunu paylaşım saymıyor. [1]
- **Railway, Cloudflare, Resend, ElevenLabs neden "paylaşım" değil?** Veriyi bizim adımıza işleyen hizmet sağlayıcılar.
- **Otomatik yerleştirme (Google Gemini)** beta süresince kullanıcılara kapalı. VIP dönerse "Videolar" ve "Ses kayıtları" satırları yeniden değerlendirilmeli.

### İşaretlenmeyecekler

Kesin konum, telefon numarası, adres, ödeme bilgisi, sağlık, mesajlar, fotoğraflar, müzik, dosyalar, takvim, rehber, arama geçmişi, yüklü uygulamalar, web geçmişi, çökme kayıtları, tanılama.

Dublaj Koçu'nun puanları ve deneme geçmişi telefonda kaldığı için toplanmış sayılmaz.

## 3. Hedef kitle ve içerik 🟡

Google'ın grupları: 5 ve altı, 6-8, 9-12, 13-15, 16-17, 18 ve üstü. [3]

| Seçenek | Sonucu |
|---|---|
| **A. Yalnızca 18 ve üstü (önerim)** | En az yükümlülük. "18 yaş altını engelle" ayarı açılmazsa gençler uygulamayı yine indirebilir. |
| B. 13-15, 16-17 ve 18 üstü | Kullanım Koşulları'ndaki 13 yaş sınırıyla aynı. Ama 18 yaş altı bazı ülkelerde çocuk sayılıyor. O zaman Google'ın aile kurallarına uymak ve reklam eklenirse yalnızca onaylı reklam sistemlerini kullanmak gerekir. |

A'yı ancak uygulamayı gerçekten yetişkinler için tanıtacaksan seç. Lise öğrencilerine de tanıtmayı düşünüyorsan doğru cevap B'dir.
A seçilirse Kullanım Koşulları'ndaki yaş maddesini de 18'e çıkarmayı düşünmek gerekir. Bu, koşulların anlamını değiştirir ve herkesten yeniden onay ister.

| Soru | Cevap |
|---|---|
| Mağaza sayfası istemeden çocukların ilgisini çekebilir mi? | Hayır. Çizgi karakter, oyuncak ya da çocuk görseli yok. |

## 4. İçerik derecelendirme 🔎

Soruları Google'ın çalıştığı derecelendirme kuruluşları (IARC) soruyor. Yaş sınırını da onlar veriyor. Soru metinleri yardım sayfasında olmadığı için burada konulara göre cevap var.

| Konu | Cevap | Neden |
|---|---|---|
| Kategori | Oyun ya da sosyal ağ değil; diğer uygulama türleri | Asıl işlev video dublajı |
| Şiddet | Kendi içeriğimizde yok; tek sahnede silah görünüyor | "Yayın Başlıyor" sahnesinde tüfek var, şiddet eylemi yok. Soru silah görüntüsünü kapsıyorsa evet de. |
| Cinsellik, çıplaklık | Yok | Koşullarda da yasak |
| Kaba dil | Hazır sahnelerde yok | Kullanıcı yorumları ayrıca soruluyor |
| Uyuşturucu, alkol, tütün | Teşvik yok; tek sahnede şişe görünüyor | "Kayınpederle Tanışma" sahnesi |
| Kumar | Yok | |
| Kullanıcılar etkileşime girebiliyor mu? | **Evet** | Yorum, beğeni |
| Kullanıcı içeriği paylaşılıyor mu? | **Evet** | Herkese açık dublajlar |
| Bildirme ve engelleme var mı? | **Evet** | Dublaj, yorum, kullanıcı ve yapay zekâ sonucu bildirilebiliyor; kullanıcı engellenebiliyor |
| Konum başka kullanıcılara gösteriliyor mu? | Hayır | Harita yalnızca kullanıcının kendi telefonunda |
| Dijital ürün satışı var mı? | Hayır | |
| Sınırsız internet erişimi (tarayıcı gibi) var mı? | Hayır | |

## 5. Uygulamaya erişim

Cevap: uygulamanın bir bölümü giriş istiyor.

🟡 **Yapılacak:** İnceleme ekibi için ayrı bir hesap aç. Yönetici hesabını **verme**. Google ya da Discord ile değil, e-posta ve şifreyle açılmalı ve e-postası doğrulanmış olmalı. Hesap bilgilerini yalnızca Play Console'a yaz; bu dosyaya ya da GitHub'a yazma.

Play Console'a yapıştırılacak açıklama (inceleme ekibi için İngilizce):

```
Most of the app works without signing in: open a scene in the first tab (Sahneler), record the lines and create the video.

Signing in is needed for AI voices, the library (Kütüphanem), comments, likes, reporting and blocking.

To sign in: open the last tab (Hesabım), enter the email and password below and tap the sign-in button. No verification code is needed.

To try reporting and blocking: open the Dublajlar tab, open a dub made by another user, and use the "Bildir" button.

To see account deletion: Hesabım tab, "Hesabı sil" section. Please do not complete the deletion, so the account stays usable.
```

## 6. Satıcı (trader) durumu 🔎

Uygulama ücretsiz, reklamsız ve satışsız kişisel bir proje olduğu için şu an "satıcı değilim" cevabı uygun görünüyor. Reklam ya da VIP satışı başlarsa yeniden değerlendirilmeli. Bu hukuki bir beyan; emin değilsen bir uzmana sor.

## Kaynaklar

1. Veri güvenliği: https://support.google.com/googleplay/android-developer/answer/10787469
2. İçerik derecelendirme: https://support.google.com/googleplay/android-developer/answer/9859655
3. Hedef kitle: https://support.google.com/googleplay/android-developer/answer/9867159
4. İncelemeye hazırlık: https://support.google.com/googleplay/android-developer/answer/9859455
5. Reklam beyanı: https://support.google.com/googleplay/android-developer/answer/9857753
