import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import { BackBar, BrandHeader, EmptyState, Screen } from '@/components/ui';
import { theme } from '@/constants/app-theme';

const legalPages = {
  about: {
    // Web'deki frontend/src/content/corporatePages.ts ile aynı metin. Birlikte güncelleyin.
    title: 'Hakkımızda',
    paragraphs: ['Son güncelleme: 26 Aralık 2026'],
    final: true,
    sections: [
      {
        heading: 'DublajLab nedir?',
        paragraphs: [
          'DublajLab, kısa videoları kendi sesinizle veya yapay zekâ sesiyle dublajlamanızı sağlayan bir web sitesi ve mobil uygulamadır. Hazır bir sahne seçebilir ya da kendi videonuzu yükleyebilir, isterseniz sonucu herkese açık yayınlayabilirsiniz.',
        ],
      },
      {
        heading: 'Kim yürütüyor?',
        paragraphs: ['DublajLab, Berat Baylan tarafından kişisel bir proje olarak geliştirilir ve yürütülür.'],
      },
      {
        heading: 'Beta dönemi',
        paragraphs: ['Hizmet beta aşamasındadır ve bu süre boyunca ücretsizdir. Özellikler ve kullanım sınırları değişebilir.'],
      },
    ],
  },
  contact: {
    // Web'deki frontend/src/content/corporatePages.ts ile aynı metin. Birlikte güncelleyin.
    title: 'İletişim',
    paragraphs: ['Son güncelleme: 26 Aralık 2026'],
    final: true,
    email: 'destek@dublajlab.com.tr',
    sections: [
      {
        heading: 'Bize yazın',
        paragraphs: [`Soru, öneri ve hata bildirimleriniz için: destek@dublajlab.com.tr`],
      },
      {
        heading: 'Daha hızlı çözüm için',
        bullets: [
          'Bir hata bildiriyorsanız ne yaptığınızı, hangi cihazı kullandığınızı ve ekranda ne yazdığını belirtiniz. Ekran görüntüsü çok yardımcı olur.',
          'Bir dublajı, yorumu veya kullanıcıyı bildirmek için yanındaki "Bildir" düğmesini kullanınız.',
          'Şifrenizi hiçbir zaman göndermeyiniz. Sizden şifre istemeyiz.',
        ],
      },
    ],
  },
  privacy: {
    // Web'deki frontend/src/content/privacyNotice.ts ile aynı metin. İkisini birlikte güncelleyin.
    title: 'Gizlilik Politikası ve KVKK Aydınlatma Metni',
    paragraphs: ['Son güncelleme: 25 Aralık 2026'],
    final: true,
    fullTextUrl: 'https://www.dublajlab.com.tr/gizlilik',
    sections: [
      {
        heading: '1. Veri sorumlusu',
        paragraphs: [
          '6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") kapsamında DublajLab\'de işlenen kişisel verilerin veri sorumlusu Berat Baylan\'dır. DublajLab kişisel bir proje olarak yürütülmektedir.',
          `Bu metinle ilgili her türlü soru ve başvuru için: beratbaylan123@gmail.com`,
        ],
      },
      {
        heading: '2. İşlenen kişisel veriler',
        bullets: [
          'Hesap bilgileri: e-posta adresi, kullanıcı adı, isteğe bağlı profil resmi bağlantısı. Şifreniz yalnızca geri çevrilemeyen bir özet (hash) olarak saklanır; şifrenizi biz de göremeyiz. Google veya Discord ile giriş yaparsanız bu hizmetlerin paylaştığı e-posta, ad ve hesap kimliği.',
          'İçerikler: yüklediğiniz videolar, ses kayıtlarınız, replik metinleri, oluşturulan dublajlar; yorumlar, beğeniler, şikâyetler ve engellediğiniz kullanıcılar; Kullanım Koşulları\'nı kabul ettiğiniz tarih.',
          'Kullanım ve güvenlik bilgileri: IP adresi, giriş denemeleri, günlük kullanım sayaçları (yükleme ve dublaj hakları), işlem ve hata kayıtları, yönetici işlem kayıtları.',
          'Yalnızca cihazınızda kalan bilgiler (mobil uygulama): Dublaj Koçu denemeleri ve ses kayıtları ile isteğe bağlı olarak açtığınız yaklaşık kayıt konumu (yaklaşık 100 metreye yuvarlanır). Bu bilgiler sunucularımıza gönderilmez.',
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
          `Haklarınızı kullanmak için beratbaylan123@gmail.com adresine, hesabınızda kayıtlı e-posta adresinden yazabilirsiniz. Başvurunuz en geç 30 gün içinde ücretsiz olarak yanıtlanır. Yanıtı yeterli bulmazsanız Kişisel Verileri Koruma Kurulu'na şikâyette bulunabilirsiniz.`,
          'Hesabınızı ve verilerinizi dilediğiniz an Hesabım sayfasından kendiniz de silebilirsiniz.',
        ],
      },
      {
        heading: '9. Değişiklikler',
        paragraphs: ['Bu metin gerektiğinde güncellenir. Güncel hâli her zaman bu sayfada yayınlanır ve en üstteki tarih değişir.'],
      },
    ],
  },
  terms: {
    // Web'deki frontend/src/content/termsOfUse.ts (TR) ile aynı metin. İkisini birlikte güncelleyin.
    title: 'Kullanım Koşulları',
    paragraphs: ['Son güncelleme: 25 Aralık 2026'],
    final: true,
    fullTextUrl: 'https://www.dublajlab.com.tr/kosullar',
    sections: [
      {
        heading: '1. Hizmet ve kabul',
        paragraphs: [
          'DublajLab; kısa videoları kendi sesinizle veya yapay zekâ sesiyle dublajlamanızı ve isterseniz yayınlamanızı sağlayan, Berat Baylan tarafından kişisel bir proje olarak yürütülen bir hizmettir.',
          'Video yüklemeden, dublaj hazırlamadan, yayınlamadan veya yorum yazmadan önce bu koşulları kabul etmeniz gerekir. Kabul etmiyorsanız bu özellikleri kullanmayınız.',
        ],
      },
      {
        heading: '2. Yaş ve hesap',
        bullets: [
          'Hizmeti kullanmak için en az 13 yaşında olmalısınız. 18 yaşından küçükseniz velinizin izniyle kullanabilirsiniz.',
          'Hesabınızla yapılan işlemlerden ve şifrenizi korumaktan siz sorumlusunuz.',
          'Hesabınızı istediğiniz zaman hesap sayfanızdan silebilirsiniz.',
        ],
      },
      {
        heading: '3. İçeriğiniz',
        bullets: [
          'Yüklediğiniz videonun, sesin ve yazdığınız metnin sorumluluğu size aittir. Yalnızca kullanma hakkınız olan içerikleri yükleyiniz.',
          'İçeriğinizin hakları sizde kalır. Bize yalnızca hizmeti sunmak için gereken izni verirsiniz: içeriği saklamak, işlemek ve yayınlamayı seçtiyseniz diğer kullanıcılara göstermek.',
          'Yayınladığınız dublajı herkes izleyebilir, indirebilir ve bağlantısını paylaşabilir. Yayından kaldırabilir veya silebilirsiniz; ancak başkalarının daha önce indirdiği kopyaları geri alamayız.',
        ],
      },
      {
        heading: '4. Yasak içerik ve davranışlar',
        paragraphs: ['Aşağıdakileri yüklemek, yayınlamak veya yorumlara yazmak yasaktır:'],
        bullets: [
          'Çocukların cinsel istismarı veya çocuklara zarar veren her türlü içerik.',
          'Cinsel içerik, çıplaklık ve kişilerin rızası olmadan çekilmiş veya paylaşılmış özel görüntüler.',
          'Nefret söylemi; ırk, din, cinsiyet, cinsel yönelim, engellilik veya benzeri nedenlerle aşağılama.',
          'Taciz, zorbalık, tehdit ve hedef gösterme.',
          'Şiddeti, terörü, kendine zarar vermeyi veya suçu öven ya da teşvik eden içerik.',
          'Gerçek bir kişiyi söylemediği bir şeyi söylemiş gibi göstererek insanları yanıltan içerik; bir kişinin sesini izinsiz taklit etmek.',
          'Başkasının telif hakkını veya kişisel verilerini ihlal eden içerik.',
          'Dolandırıcılık, spam ve yanıltıcı reklam.',
          'Hizmeti bozmaya çalışmak, kullanım sınırlarını aşmanın yollarını aramak veya başkasının hesabına girmek.',
        ],
      },
      {
        heading: '5. Bildirme ve engelleme',
        bullets: [
          'Uygunsuz bulduğunuz dublajları, yorumları ve kullanıcıları "Bildir" düğmesiyle bize iletebilirsiniz.',
          'Bir kullanıcıyı engellerseniz onun dublajlarını ve yorumlarını görmezsiniz; o da sizin dublajlarınıza yorum yazamaz. Engeli hesap sayfanızdan kaldırabilirsiniz.',
        ],
      },
      {
        heading: '6. Kurallara uyulmaması',
        paragraphs: [
          'Bildirimleri inceleriz. Bu koşullara aykırı içeriği gizleyebilir veya kaldırabilir, ağır ya da tekrarlanan ihlallerde hesabı kapatabiliriz. Kanunun gerektirdiği durumlarda yetkili makamlara bilgi veririz.',
          `Kararın yanlış olduğunu düşünüyorsanız beratbaylan123@gmail.com adresine yazarak yeniden incelenmesini isteyebilirsiniz.`,
        ],
      },
      {
        heading: '7. Yapay zekâ sesleri',
        paragraphs: ['Yapay zekâ ile oluşturulan sesler hatalı veya beklenmedik olabilir. Yayınlamadan önce sonucu dinleyiniz. Uygunsuz bir sonuçla karşılaşırsanız bize bildiriniz.'],
      },
      {
        heading: '8. Hizmetin durumu',
        paragraphs: [
          'DublajLab beta aşamasındadır. Hizmet kesintiye uğrayabilir, özellikler değişebilir ve kullanım sınırları uygulanabilir. Videolar yalnızca belirli bir süre saklanır; önemli çalışmalarınızı cihazınıza indiriniz.',
          'Kanunen sınırlanamayan sorumluluklarımız ve tüketici haklarınız saklıdır.',
        ],
      },
      {
        heading: '9. Değişiklikler, hukuk ve iletişim',
        paragraphs: [
          'Koşullar önemli ölçüde değişirse yeniden onayınızı isteriz. Bu koşullara Türkiye Cumhuriyeti hukuku uygulanır.',
          `Sorularınız için: beratbaylan123@gmail.com`,
        ],
      },
    ],
  },
  copyright: {
    // Web'deki frontend/src/content/corporatePages.ts ile aynı metin. Birlikte güncelleyin.
    title: 'Telif Bildirimi',
    paragraphs: ['Son güncelleme: 26 Aralık 2026'],
    final: true,
    email: 'beratbaylan123@gmail.com',
    sections: [
      {
        heading: 'Yükleme kuralları',
        bullets: [
          'Yalnızca size ait olan, kullanma izniniz bulunan veya lisansı buna izin veren videoları ve sesleri yükleyiniz.',
          'Bir kişinin sesini izinsiz taklit etmeyiniz ve kimseyi söylemediği bir şeyi söylemiş gibi göstermeyiniz.',
          'Hazır sahnelerin kaynağı ve lisansı sahne sayfasında yazar.',
        ],
      },
      {
        heading: 'Hakkınız ihlal edildiyse',
        paragraphs: [
          `Eserinizin izinsiz kullanıldığını düşünüyorsanız dublajın yanındaki "Bildir" düğmesini kullanabilir veya beratbaylan123@gmail.com adresine yazabilirsiniz. E-postanızda şunlar bulunsun:`,
        ],
        bullets: [
          'Dublajın bağlantısı.',
          'Hangi eserin size ait olduğu ve hak sahibi olduğunuzu gösteren bilgi.',
          'Size ulaşabileceğimiz ad ve e-posta adresi.',
        ],
      },
      {
        heading: 'Sonra ne olur?',
        paragraphs: [
          'Bildirimi inceleriz. İhlal varsa dublajı yayından kaldırırız; tekrarlanan ihlallerde hesabı kapatabiliriz.',
          `Dublajınızın yanlışlıkla kaldırıldığını düşünüyorsanız beratbaylan123@gmail.com adresine yazarak yeniden incelenmesini isteyebilirsiniz.`,
        ],
      },
    ],
  },
  refund: {
    title: 'İade ve İptal Koşulları (Taslak)',
    paragraphs: ['Not: Aşağıdaki bilgiler taslak niteliğindedir; satın alma koşulları ödeme sağlayıcısının güncel sayfasında ayrıca gösterilir.'],
    bullets: [
      'Dijital hizmet ve cayma hakkı koşulları yürürlükteki mevzuata ve işlem detaylarına bağlıdır.',
      'Teknik bir nedenle vaat edilen hizmet sağlanamıyorsa destek kanalı üzerinden inceleme talep edebilirsin.',
    ],
  },
  distance_selling: {
    title: 'Mesafeli Satış Sözleşmesi (Taslak)',
    paragraphs: [
      'Bu metin taslaktır ve yasal satıcı bilgileri tamamlanmadan bağlayıcı sözleşme olarak değerlendirilmemelidir.',
      'VIP hizmetin kapsamı ve teslimi satın alma sırasında ödeme sağlayıcısının sayfasında gösterilir.',
      'Gerçek ticari faaliyet başladığında bu metin güncel yasal bilgilerle yenilenmelidir.',
    ],
  },
} as const;

type LegalPage = keyof typeof legalPages;

export default function LegalScreen() {
  const { page } = useLocalSearchParams<{ page: string }>();
  const pageKey = page as LegalPage;
  const content = legalPages[pageKey];

  if (!content) {
    return <Screen><BackBar fallback="/(tabs)/account" /><EmptyState loading={false} icon="compass-outline" title="Sayfa bulunamadı" message="İstenen bilgilendirme sayfası mevcut değil." /></Screen>;
  }

  return (
    <Screen>
      <BackBar fallback="/(tabs)/account" />
      <ScrollView contentContainerStyle={styles.content}>
        <BrandHeader eyebrow="DublajLab · Bilgilendirme" title={content.title} />
        <View style={styles.card}>
          {content.paragraphs.map((paragraph) => <Text key={paragraph} style={styles.paragraph}>{paragraph}</Text>)}
          {'bullets' in content ? content.bullets.map((item) => <Text key={item} style={styles.bullet}>•  {item}</Text>) : null}
          {'sections' in content ? content.sections.map((section) => (
            <View key={section.heading} style={styles.section}>
              <Text style={styles.sectionHeading}>{section.heading}</Text>
              {'paragraphs' in section ? section.paragraphs.map((paragraph) => <Text key={paragraph} style={styles.paragraph}>{paragraph}</Text>) : null}
              {'bullets' in section ? section.bullets.map((item) => <Text key={item} style={styles.bullet}>•  {item}</Text>) : null}
              {'note' in section ? <Text style={styles.paragraph}>{section.note}</Text> : null}
            </View>
          )) : null}
          {'fullTextUrl' in content ? (
            <Pressable onPress={() => void Linking.openURL(content.fullTextUrl)}>
              <Text style={styles.email}>Metni web sitesinde aç</Text>
            </Pressable>
          ) : null}
          {'email' in content ? (
            <Pressable onPress={() => void Linking.openURL(`mailto:${content.email}`)}>
              <Text style={styles.email}>{content.email}</Text>
            </Pressable>
          ) : null}
          {'final' in content ? null : <Text style={styles.draft}>Bu sayfa taslak/beta bilgilendirmesidir. Güncel resmi koşulların yerine geçmez.</Text>}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 36 },
  card: { marginHorizontal: 20, padding: 20, gap: 15, borderRadius: 20, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border },
  paragraph: { color: theme.text, lineHeight: 22 },
  bullet: { color: theme.muted, lineHeight: 22, paddingLeft: 3 },
  section: { gap: 8 },
  sectionHeading: { color: theme.text, fontSize: 16, fontWeight: '900', marginTop: 4 },
  email: { color: theme.green, fontWeight: '900', textDecorationLine: 'underline' },
  draft: { color: '#fbbf24', fontSize: 12, lineHeight: 18, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 12 },
});
