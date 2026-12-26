// KVKK aydınlatma metni ve gizlilik politikası. Mobildeki kopyası:
// mobile/src/app/legal/[page].tsx (privacy). İkisini birlikte güncelleyin.

export const PRIVACY_CONTACT_EMAIL = 'beratbaylan123@gmail.com'

export type LegalSection = {
  heading: string
  paragraphs?: string[]
  bullets?: string[]
  /** Shown after the bullets. */
  note?: string
}

export type LegalText = { title: string; updated: string; sections: LegalSection[] }

export const PRIVACY_NOTICE: LegalText = {
  title: 'Gizlilik Politikası ve KVKK Aydınlatma Metni',
  updated: 'Son güncelleme: 26 Aralık 2026',
  sections: [
    {
      heading: '1. Veri sorumlusu',
      paragraphs: [
        '6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") kapsamında DublajLab\'de işlenen kişisel verilerin veri sorumlusu Berat Baylan\'dır. DublajLab kişisel bir proje olarak yürütülmektedir.',
        `Bu metinle ilgili her türlü soru ve başvuru için: ${PRIVACY_CONTACT_EMAIL}`,
      ],
    },
    {
      heading: '2. İşlenen kişisel veriler',
      bullets: [
        'Hesap bilgileri: e-posta adresi, kullanıcı adı, isteğe bağlı profil resmi bağlantısı. Şifreniz yalnızca geri çevrilemeyen bir özet (hash) olarak saklanır; şifrenizi biz de göremeyiz. Google veya Discord ile giriş yaparsanız bu hizmetlerin paylaştığı e-posta, ad ve hesap kimliği.',
        'İçerikler: yüklediğiniz videolar, ses kayıtlarınız, replik metinleri, oluşturulan dublajlar; yorumlar, beğeniler, şikâyetler ve engellediğiniz kullanıcılar; Kullanım Koşulları\'nı kabul ettiğiniz tarih.',
        'Kullanım ve güvenlik bilgileri: IP adresi, giriş denemeleri, günlük kullanım sayaçları (yükleme ve dublaj hakları), işlem ve hata kayıtları, yönetici işlem kayıtları.',
        'Yalnızca cihazınızda kalan bilgiler (mobil uygulama): Dublaj Koçu denemeleri ve ses kayıtları ile isteğe bağlı olarak açtığınız yaklaşık kayıt konumu (semt düzeyinde, yaklaşık 1 kilometreye yuvarlanır). Bu bilgiler sunucularımıza gönderilmez.',
      ],
    },
    {
      heading: '3. İşleme amaçları ve hukuki sebepler',
      bullets: [
        'Hizmeti sunmak: hesap oluşturma, dublaj hazırlama, dublajları saklama ve paylaşma. Hukuki sebep: sözleşmenin kurulması ve ifası (KVKK m. 5/2-c).',
        'Güvenlik ve kötüye kullanımın önlenmesi: giriş denemesi sınırı, günlük kullanım limitleri, şikâyetlerin incelenmesi ve içerik moderasyonu. Hukuki sebep: meşru menfaat (KVKK m. 5/2-f).',
        'Bildirimler: e-posta doğrulama, şifre sıfırlama ve hizmetle ilgili zorunlu bildirimler. Hukuki sebep: sözleşmenin ifası ve meşru menfaat (KVKK m. 5/2-c, f).',
        'Yasal yükümlülükler, resmî talepler ve olası hukuki uyuşmazlıklar. Hukuki sebep: KVKK m. 5/2-ç ve m. 5/2-e.',
      ],
      note: 'Kişisel verileriniz satılmaz ve reklam amacıyla üçüncü kişilerle paylaşılmaz. Sitede reklam veya takip çerezi kullanılmaz.',
    },
    {
      heading: '4. Verilerin aktarıldığı hizmet sağlayıcılar ve yurt dışına aktarım',
      paragraphs: ['Hizmeti sunabilmek için aşağıdaki hizmet sağlayıcılarla çalışıyoruz. Bu sağlayıcılar verileri bizim adımıza ve yalnızca hizmet için işler. Sunucuları çoğunlukla yurt dışında (ABD ve Avrupa Birliği) bulunduğundan veriler yurt dışına aktarılır; aktarım KVKK m. 9\'daki şartlara uygun olarak yapılır.'],
      bullets: [
        'Railway: sunucu ve veritabanı.',
        'Vercel: web sitesinin yayınlanması.',
        'Cloudflare (R2): dublaj videolarının ve veritabanı yedeklerinin saklanması.',
        'Resend: doğrulama, şifre sıfırlama ve bildirim e-postaları.',
        'ElevenLabs: yapay zekâ sesi (yazdığınız replik metni seslendirilir) ve "Otomatik yerleştir" özelliğinde videonun sesinin yazıya çevrilmesi.',
        'Google (Gemini): "Otomatik yerleştir" özelliğinde videonun incelenmesi.',
        'Microsoft ve Google ses servisleri: yedek seslendirme.',
        'Google ve Discord: bu hesaplarla giriş yapmayı seçerseniz kimlik doğrulama.',
        'OpenStreetMap ve unpkg (mobil uygulama): yalnızca "Kayıt haritası"nı açarsanız harita görüntüleri ve harita yazılımı bu hizmetlerden indirilir. Bu sırada IP adresinizi, OpenStreetMap ayrıca haritada görüntülediğiniz bölgeyi görebilir. Kayıtlı konum bilgileriniz onlara gönderilmez.',
      ],
    },
    {
      heading: '5. Saklama süreleri',
      bullets: [
        'Dublaj videoları: gizli dublajlar oluşturulduktan sonra 24 saat, herkese açık dublajlar 30 gün saklanır ve süre sonunda otomatik silinir. Dilediğiniz an Kütüphanem\'den silebilirsiniz; kesin silinme tarihi orada yazar.',
        'Yüklenen kaynak videolar ve ses kayıtları: yalnızca dublajı hazırlamak için tutulur, en geç 24 saat içinde silinir.',
        'Hesap bilgileri: hesabınız açık olduğu sürece saklanır, hesabınızı sildiğinizde silinir. Şikâyet kayıtları ve kanunen saklanması gereken işlem kayıtları gerekli süre boyunca saklanabilir.',
        'Veritabanı yedekleri: 30 gün saklanır, sonra otomatik silinir.',
      ],
    },
    {
      heading: '6. Çerezler ve tarayıcı depolaması',
      paragraphs: ['Yalnızca hizmetin çalışması için gerekli olanları kullanırız: oturumunuzu açık tutan bir oturum çerezi veya tarayıcı depolaması ve dil tercihiniz. Reklam, analiz veya takip çerezi kullanılmaz.'],
    },
    {
      heading: '7. Haklarınız (KVKK m. 11)',
      bullets: [
        'Kişisel verilerinizin işlenip işlenmediğini öğrenme ve işlenmişse buna ilişkin bilgi talep etme,',
        'İşlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme,',
        'Yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme,',
        'Eksik veya yanlış işlenmişse düzeltilmesini isteme,',
        'KVKK m. 7\'deki şartlar çerçevesinde silinmesini veya yok edilmesini isteme,',
        'Düzeltme ve silme işlemlerinin verilerin aktarıldığı üçüncü kişilere bildirilmesini isteme,',
        'Münhasıran otomatik sistemlerle analiz edilmesi sonucu aleyhinize bir sonuç çıkmasına itiraz etme,',
        'Kanuna aykırı işleme nedeniyle zarara uğramanız hâlinde zararın giderilmesini talep etme.',
      ],
    },
    {
      heading: '8. Başvuru',
      paragraphs: [
        `Haklarınızı kullanmak için ${PRIVACY_CONTACT_EMAIL} adresine, hesabınızda kayıtlı e-posta adresinden yazabilirsiniz. Başvurunuz en geç 30 gün içinde ücretsiz olarak yanıtlanır. Yanıtı yeterli bulmazsanız Kişisel Verileri Koruma Kurulu'na şikâyette bulunabilirsiniz.`,
        'Hesabınızı ve verilerinizi dilediğiniz an Hesabım sayfasından kendiniz de silebilirsiniz.',
      ],
    },
    {
      heading: '9. Değişiklikler',
      paragraphs: ['Bu metin gerektiğinde güncellenir. Güncel hâli her zaman bu sayfada yayınlanır ve en üstteki tarih değişir.'],
    },
  ],
}
