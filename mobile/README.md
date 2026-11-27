# DublajLab Mobile

DublajLab'ın React Native ve Expo ile geliştirilen mobil istemcisidir. Mevcut
FastAPI backend'ine bağlanır; katalog, topluluk dublajları, hesap/VIP bilgisi ve
günlük görevleri gösterir. Katalogdaki bir sahne açılarak video izlenebilir,
replikler tek tek kaydedilebilir, kayıtlar backend'e gönderilebilir ve tamamlanan
dublaj uygulama içinde oynatılabilir.

## Ders gereksinimleri

- `Redux Toolkit`: kamera ekranında çekilen video taslağını typed action/selector
  ile yükleme ekranına aktarır (`src/store/index.ts`).
- `expo-camera`: uygulama içinde ön veya arka kamerayla sesli video çeker; kullanıcı
  videoyu önizleyebilir, yeniden çekebilir veya API yükleme akışına gönderebilir.
- `expo-sqlite`: sahne kataloğunu cihazdaki `scene_cache` tablosunda saklar ve ağ
  hatasında son başarılı veriyi gösterir.
- REST API: JSON istekleri ile hesap/katalog verilerini, multipart istekleri ile
  video ve ses dosyalarını FastAPI backend'ine gönderir.
- `useContext`: `src/context/AuthContext.tsx` içinde oturum bilgisini bütün
  ekranlara taşır.
- `useCallback`: giriş/çıkış, kullanıcı yenileme, API listeleme, ses kaydı ve
  dublaj oluşturma işlemlerinin referanslarını kararlı tutar.
- `useMemo`: context değerini, sahne arama-sıralama sonucunu, toplam beğeniyi ve
  günlük görev tamamlanma yüzdesini yalnızca girdileri değişince hesaplar. Sahne
  ekranında kayıt sayacı ve gönderim uygunluğu da `useMemo` ile hesaplanır.

Bu hook'lar yalnızca şartı karşılamak için değil, gerçek uygulama davranışları
için kullanılmaktadır.

## Çalıştırma

1. [Node.js LTS](https://nodejs.org/) ve telefona Expo Go kurulur.
2. Bu klasörde `npm install` çalıştırılır.
3. Gerekirse `.env.example`, `.env` adıyla kopyalanıp API adresi değiştirilir.
4. `npm start` çalıştırılır ve ekrandaki QR kod Expo Go ile taranır.

İlk ses kaydında Android/iOS mikrofon izni sorar. İzin verilince her repliğin
yanındaki kayıt düğmesiyle kayıt alınır. Tüm replikler kaydedildiğinde “Dublajı
oluştur” düğmesi aktif olur; uygulama işi gönderir, sonucu takip eder ve oluşan
videoyu aynı ekranda gösterir.

Android emülatörü için `npm run android`; web önizlemesi için `npm run web`
kullanılabilir. Native giriş akışı güvenlik nedeniyle tarayıcıda kapalıdır;
giriş testi Expo Go, Android emülatörü veya iOS simülatöründe yapılmalıdır.

## Gerçek Android APK

Windows'ta yerel release derlemesi için projenin uzun klasör yolunda doğrudan
Gradle çalıştırılmaz. React Native codegen, CMake/Ninja nesne yollarını Windows
`MAX_PATH` sınırının üzerine çıkarabilir. Projedeki derleme scripti kaynakları
güvenli ve kısa `C:\dl` yoluna senkronize eder, CMake önbelleğini `C:\dc`
altında tutar. `package-lock.json` değişmedikçe `npm ci`; native yapılandırma
değişmedikçe Expo prebuild adımı tekrar çalışmaz.

Bağlı telefona en hızlı tam uygulama derlemesi ve kurulumu:

```powershell
npm run android:release:install
```

Gerçek Android cihazları için `armeabi-v7a` ve `arm64-v8a` APK:

```powershell
npm run android:release
```

Telefonlar ve emülatörler dahil dört mimarili evrensel APK:

```powershell
npm run android:release:universal
```

APK dosyaları `mobile/builds` altına yazılır. `C:\dl` veya `C:\dc` mevcutsa
script yalnızca kendisinin oluşturduğu işaret dosyası bulunan klasörleri yeniden
kullanır; başka bir klasörü silmez ya da üzerine yazmaz.

`android:release:install` yalnızca bağlı cihazın mimarisini içerir ve Play Store'a
yüklenmez. Dağıtım için en az iki gerçek cihaz mimarisini içeren
`android:release` veya EAS production/preview profili kullanılmalıdır.

Expo Go yalnızca hızlı geliştirme önizlemesidir. Hocaya veya başka bir cihaza
gösterilecek bağımsız APK aşağıdaki komutla EAS üzerinde hazırlanır:

```bash
npx eas-cli build --platform android --profile preview
```

`preview` profili `eas.json` içinde `buildType: apk` kullanır. Oluşan dosya
telefona doğrudan kurulabilir; Expo Go veya bilgisayarda çalışan geliştirme
sunucusu gerekmez. Paket kimliği `tr.com.dublajlab.mobile` şeklindedir.

Google ve Discord girişleri cihazın sistem tarayıcısında açılır. Başarılı OAuth
işleminden sonra backend yalnızca tam eşleşen `dublajlab://oauth-callback` deep
link'i üzerinden uygulamaya döner ve mobil oturum SecureStore içinde saklanır.
Discord production yapılandırması tamamlanana kadar
`EXPO_PUBLIC_DISCORD_AUTH_ENABLED=false` bırakılır; bu durumda buton web
sürümündeki gibi görünür ancak devre dışıdır.

Android Studio ile yerel native proje görmek gerekirse önce şu komut çalıştırılır:

```bash
npx expo prebuild --platform android
```

Oluşan `android` klasörü Android Studio ile açılabilir. Bu klasör üretilen native
katmandır; asıl uygulama kodları `src/app`, `src/context` ve `src/lib` içindedir.

## Sunumda gösterilecek hook örnekleri

1. `AuthContext.tsx`: `useContext` ile oturumun bütün sekmelerde paylaşılması.
2. `index.tsx`: `useCallback` ile katalog isteği, `useMemo` ile arama ve sıralama.
3. `scene/[id].tsx`: `useCallback` ile kayıt/export işlemleri, `useMemo` ile kayıt sayacı.
4. `account.tsx`: `useMemo` ile form doğrulama ve görev yüzdesi.

Ders değerlendirme ölçütlerinin kod karşılıkları ve sunum sırası için
[`GRADING_GUIDE.md`](./GRADING_GUIDE.md) dosyasına bakın. Mobil uygulama ayrıca
SQLite çevrimdışı sahne önbelleği, uygulama geneli hata sınırı ve export
tamamlanma bildirimi içerir.

## Doğrulama

```bash
npx tsc --noEmit
npm run lint
npx expo export --platform android --output-dir dist-android
```

Mobil girişin çalışması için backend'deki `/api/auth/mobile/login` değişikliğinin
canlıya deploy edilmiş olması gerekir. Oturum anahtarı Android Keystore/iOS
Keychain üzerinde Expo SecureStore ile saklanır.
