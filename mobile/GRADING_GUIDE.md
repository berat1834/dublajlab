# DublajLab Mobile — Değerlendirme Rehberi

Bu belge, mobil uygulamadaki teknik kararları ders değerlendirme ölçütleriyle
eşleştirir. Uygulama React Native, Expo ve TypeScript ile geliştirilmiştir.

## 1. Kod kalitesi

- Ekranlar `src/app`, tekrar kullanılabilir arayüzler `src/components`, veri
  erişimi `src/lib`, ortak state ise `src/context` altında ayrılmıştır.
- TypeScript tipleri `src/types.ts` içinde merkezî olarak tanımlanır.
- Yorumlar yalnızca kararın nedenini açıkladığı yerlerde kullanılır.
- `npm run typecheck`, `npm run lint` ve `npm test` (Jest) kalite kapılarıdır.
  API katmanının hata dönüştürme ve token ekleme davranışı birim testleriyle
  doğrulanır (`src/lib/__tests__`).

## 2. Hata yönetimi

- `AppErrorBoundary`, beklenmeyen render hatalarında boş ekran yerine kurtarma
  ekranı gösterir.
- `http.ts` içindeki axios response interceptor'ı ağ kopmasını, 20 saniyelik
  zaman aşımını, HTTP hata mesajını ve sunucu hatalarını tek noktada kullanıcı
  dostu mesajlara çevirir; 401 durumunda `ApiError.status` ile oturum
  kapatılır.
- Liste ekranlarında hata, boş durum ve tekrar deneme akışları bulunur.
- Bildirim hatası tamamlanmış bir video export'unu başarısız saymaz.

## 3. Veritabanı kullanımı

- Canlı kullanıcı, üyelik, proje ve etkileşim verileri FastAPI üzerinden
  PostgreSQL veritabanında saklanır.
- Mobilde `expo-sqlite` veritabanı `src/lib/database.ts` içinde tek bağlantı
  olarak açılır ve `PRAGMA user_version` ile sürümlenen migration'larla
  güncellenir; eski kurulumlar veri kaybetmeden yeni şemaya geçer.
- `scene_cache` tablosu: son başarılı katalog JSON olarak saklanır ve bağlantı
  yoksa çevrimdışı gösterilir.
- `coach_attempts` tablosu: Dublaj Koçu denemeleri. Replik metni ve puanlar
  sorgulanabilir sütunlarda, tam analiz (dalga formu dahil) JSON sütununda,
  ses kaydı ise uygulamanın belge klasöründe tutulur; tabloda yalnızca dosya
  yolu bulunur. En yeni 60 deneme saklanır, eskileri dosyalarıyla silinir.
  Metin + ses + yapılandırılmış veri aynı kayıtta birleşir.
- 3. migration, var olan tabloya `latitude`/`longitude` sütunları (`ALTER TABLE`)
  ve `app_settings` ayar tablosunu ekler: şema değişikliğinin veri kaybetmeden
  uygulandığı somut örnek.
- Oturum token'ı düz metin veritabanına değil, işletim sisteminin güvenli
  `SecureStore` alanına yazılır.

## 4. API entegrasyonu

- Mobil uygulama production FastAPI REST servisleriyle JSON ve multipart veri
  alışverişi yapar.
- JSON istekleri `src/lib/http.ts` içindeki tek bir **axios** instance'ı
  üzerinden gider: `baseURL` ve `timeout` merkezîdir, request interceptor'ı
  oturum token'ını `Authorization` başlığına ekler, response interceptor'ı
  hataları normalize eder. Ekranlar yalnızca `api.ts` içindeki tipli
  fonksiyonları çağırır.
- Video ve ses yüklemeleri `expo/fetch` ile dosya akışı olarak gönderilir;
  böylece büyük dosyalar belleğe base64 olarak alınmaz.
- Google OAuth sistem tarayıcısı ve güvenli deep link callback'iyle çalışır.
- Video, ses kayıtları ve zaman çizelgesi backend'e gönderilir; asenkron iş
  durumu tamamlanana kadar sorgulanır.

## 5. Estetik ve görsel tasarım

- Renkler ve yüzeyler `app-theme.ts` tasarım token'larından gelir.
- Kart, buton, boş durum ve başlık bileşenleri bütün ekranlarda tutarlıdır.
- Koyu tema, yüksek kontrast, dokunma durumları ve erişilebilir etiketler vardır.

## 6. Navigasyon

- Expo Router ile beş sekme kullanılır: Sahneler, Dublajlar, Görevler, Kütüphanem ve Hesabım
  (`src/app/(tabs)/_layout.tsx`); bütün sayfalar `src/app/_layout.tsx` içindeki Stack'te tanımlıdır.
- Dinamik `/scene/[id]` rotası sahne detayını açar; detay ekranında geri dönüş
  bulunur.

## 7. Performans iyileştirme

- Uzun listeler `FlatList` ile sanallaştırılır.
- `useMemo` arama, sıralama ve hesaplanan değerleri; `useCallback` ağ ve kullanıcı
  eylemlerini gereksiz yeniden oluşturmaya karşı korur.
- SQLite önbelleği yeniden açılışta ve zayıf bağlantıda ağ bağımlılığını azaltır.
- Büyük video/ses verileri base64'e çevrilmeden dosya ve multipart olarak taşınır.
- Dublaj Koçu'nun 100 ms'lik ses ölçümleri render tetiklememesi için `useRef`
  içinde toplanır; Redux'a yalnızca analiz sonucu yazılır. Canlı gösterge,
  dalga formu ve sonuç kartı `React.memo` ile sarılıdır; koç özeti
  `createSelector` ile memoize edilir.

## 8. State yönetimi

- Redux Toolkit store'u `src/store/index.ts` içinde tanımlıdır. Kamera ekranında
  çekilen videonun URI, dosya adı ve MIME türü `mediaDraft` slice'ına yazılır;
  yükleme ekranı bu veriyi typed selector ile okuyup API'ye gönderir ve başarıdan
  sonra action ile temizler.
- `coach` slice'ı (`src/store/coachSlice.ts`) Dublaj Koçu'nun oturumunu
  (boşta → geri sayım → kayıt), replik başına son analizleri ve SQLite
  geçmişini yönetir. Veritabanı işlemleri `createAsyncThunk` ile yapılır
  (`pending/fulfilled/rejected`); deneme sayısı, ortalama, en iyi skor,
  gelişim ve grafik verisi memoize `selectCoachSummary` selector'ıyla
  hesaplanır. Slice ve thunk'lar birim testleriyle doğrulanır.
- `AuthContext`, kullanıcı, token, yüklenme, giriş ve çıkış state'ini bütün
  ekranlarda paylaşır.
- Ekrana özel geçici state ilgili ekran içinde tutulur; global state gereksiz
  büyütülmez.
- Context değeri `useMemo`, eylemler `useCallback` ile kararlı tutulur.

## 9. Yerel platform özellikleri

- `expo-camera` ile uygulamadan çıkmadan ön/arka kamerayla sesli video çekilir,
  çekim önizlenir, yeniden çekilebilir ve dublaj akışına aktarılır.
- Mikrofon izni ve `expo-audio` ile gerçek ses kaydı yapılır; kayıt sırasında
  mikrofon seviyesi (metering) 100 ms aralıkla okunur.
- Titreşim: geri sayımın her adımında, kayıt başladığında ve replik süresi
  dolduğunda (fazlası videoda kesilecek uyarısı) dokunsal geri bildirim.
- Konum ve harita (`src/app/recording-map.tsx`): Hesabım → "Nerede kaydettin?"
  ekranı. Kullanıcı ayarı açarsa (izin bu anda istenir) her koç denemesinin
  konumu `expo-location` ile alınır, yalnızca yaklaşık izinle, ~1 km'ye yuvarlanır ve yalnızca cihazdaki
  SQLite'a yazılır. Leaflet + OpenStreetMap haritasında denemeler puan rengine
  göre iğne olarak görünür (açılır pencerede puan, sahne, replik, tarih);
  "Konumum" düğmesi cihazın anlık konumunu mavi nokta ile gösterir. Kayıt anında
  izin istenmez, konum 4 sn'de alınamazsa deneme konumsuz kaydedilir.
  Konumlar tek dokunuşla silinebilir.
- Export tamamlandığında `expo-notifications` ile cihaz içi bildirim gösterilir.
- Token Android Keystore/iOS Keychain destekli SecureStore'da tutulur.

## 10. Ekstra özellikler

### Dublaj Koçu (bu dönem eklenen özgün özellik)

Kullanıcı bir repliği kaydederken koç, telefonun mikrofon seviyesini analiz
ederek kaydın final videoya nasıl oturacağını puanlar. Analiz tamamen cihazda,
saf TypeScript ile yapılır (`src/lib/coach/analysis.ts`).

- **Neden önemli:** Backend her kaydı replik aralığının başına yerleştirip aralık
  uzunluğunda keser. Kaydın başındaki sessizlik sesi dudaklardan geç duyurur,
  aralığı aşan konuşma ise videoda kesilir. Koç bu iki sorunu kayıt biter bitmez
  somut olarak gösterir: "Konuşmanın son 0,8 sn'si videoda kesilecek."
- **Akış:** 3-2-1 geri sayım (titreşimli) → canlı gösterge (ses seviyesi ve
  hedef süre çubuğu, süre dolunca titreşim) → sonuç kartı.
- **Ölçümler:** konuşma başlangıcı ve bitişi (uyarlanabilir gürültü eşiği; tek
  tık sesi konuşma sayılmaz), kesilecek süre, aralığın dolma oranı, ortalama ses
  seviyesi, patlama (clipping) oranı, iç sessizlik oranı, karakter/sn tempo.
- **Puan:** Sığma %35, Giriş %25, Tempo %20, Ses %20; en fazla 3 uygulanabilir
  Türkçe ipucu.
- **Görselleştirme:** dalga formu; konuşma yeşil, kesilecek kısım kırmızı,
  aralık sonu çizgisi.
- **Geçmiş:** her deneme SQLite'a ve ses dosyasıyla birlikte cihaza kaydedilir;
  "Koç geçmişim" ekranında ortalama, en iyi skor, gelişim, son 12 deneme
  grafiği, tekrar dinleme ve silme.
- **Kendi videom ekranı:** aralık elle değiştirildiğinde puan anında yeniden
  hesaplanır; "Aralığı konuşmama göre uzat" düğmesi kayıt süresini değil
  konuşmanın gerçekten bittiği anı kullanır.
- **Test:** `src/lib/coach/__tests__` ve `src/store/__tests__`.

### Diğer

- Video önizleme, zaman çizelgeli çoklu replik kaydı ve sunucuda dublaj export'u.
- Google OAuth, parola sıfırlama, VIP bilgisi, günlük görev ve seri takibi.
- Topluluk dublajları, oynatma/beğeni istatistikleri ve çevrimdışı katalog.

## Sunumda hızlı doğrulama

```powershell
cd "C:\src\Meme Dublaj Studio MVP\mobile"
npm run typecheck
npm run lint
npm test
npx expo start --android
```

Gösterim sırası:

1. Bir sahne aç → repliği bilerek geç başlayıp uzun oku → koçun "kesilecek" ve
   "geç başlıyor" uyarılarını ve kırmızı dalga formunu göster.
2. Aynı repliği düzgün oku → skorun yükseldiğini ve "en iyi skor" rozetini göster.
3. Hesabım → Dublaj Koçu → geçmiş, gelişim grafiği, eski denemeyi dinlet.
4. Hesabım → "Nerede kaydettin?" → kayıt konumunu aç, bir replik kaydet, haritada
   puan renkli iğneyi ve "Konumum" mavi noktasını göster.
5. Kendi video ekranını aç → uygulama içinde video çek → önizle ve Redux
   üzerinden yükleme ekranına aktar.
6. Kodda `lib/coach/analysis.ts`, `store/coachSlice.ts`, `lib/database.ts`,
   `lib/http.ts`, `api.ts`, `camera.tsx` dosyalarını aç; `npm test` çalıştır.
