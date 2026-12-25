import { PRIVACY_CONTACT_EMAIL, type LegalText } from './privacyNotice'

// Kullanım Koşulları. Mobildeki kopyası: mobile/src/app/legal/[page].tsx (terms).
// İkisini birlikte güncelleyin. Anlamı değiştiren bir düzenlemede TERMS_VERSION da
// değişmeli (backend/models_db.py, lib/terms.ts, mobile/src/lib/terms.ts); o zaman
// herkese yeniden sorulur.
export const TERMS_OF_USE: Record<'TR' | 'EN', LegalText> = {
  TR: {
    title: 'Kullanım Koşulları',
    updated: 'Son güncelleme: 25 Aralık 2026',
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
          `Kararın yanlış olduğunu düşünüyorsanız ${PRIVACY_CONTACT_EMAIL} adresine yazarak yeniden incelenmesini isteyebilirsiniz.`,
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
          `Sorularınız için: ${PRIVACY_CONTACT_EMAIL}`,
        ],
      },
    ],
  },
  EN: {
    title: 'Terms of Use',
    updated: 'Last updated: 25 December 2026',
    sections: [
      {
        heading: '1. The service and your acceptance',
        paragraphs: [
          'DublajLab lets you dub short videos with your own voice or an AI voice and publish them if you wish. It is run by Berat Baylan as a personal project.',
          'You must accept these terms before you upload a video, make a dub, publish or comment. If you do not accept them, please do not use these features.',
        ],
      },
      {
        heading: '2. Age and account',
        bullets: [
          'You must be at least 13 years old. If you are under 18, you may use the service with the permission of a parent or guardian.',
          'You are responsible for what is done with your account and for protecting your password.',
          'You can delete your account at any time on your account page.',
        ],
      },
      {
        heading: '3. Your content',
        bullets: [
          'You are responsible for the videos, sound and text you add. Only upload content you have the right to use.',
          'You keep the rights to your content. You only give us the permission needed to run the service: to store and process it and, if you choose to publish it, to show it to other users.',
          'Anyone can watch, download and share the link of a dub you publish. You can unpublish or delete it, but we cannot take back copies others have already downloaded.',
        ],
      },
      {
        heading: '4. Prohibited content and behaviour',
        paragraphs: ['You may not upload, publish or write in comments:'],
        bullets: [
          'Child sexual abuse material or any content that harms children.',
          'Sexual content, nudity, or private images taken or shared without consent.',
          'Hate speech, or content that degrades people because of race, religion, gender, sexual orientation, disability or similar reasons.',
          'Harassment, bullying, threats, or calls to target someone.',
          'Content that praises or encourages violence, terrorism, self-harm or crime.',
          'Content that misleads people by making a real person appear to say something they did not say, or that imitates a person\'s voice without permission.',
          'Content that violates someone else\'s copyright or personal data.',
          'Fraud, spam and misleading advertising.',
          'Attempts to disrupt the service, get around its limits or enter someone else\'s account.',
        ],
      },
      {
        heading: '5. Reporting and blocking',
        bullets: [
          'You can send us dubs, comments and users you find inappropriate with the "Report" button.',
          'If you block a user, you no longer see their dubs and comments, and they cannot comment on your dubs. You can unblock them on your account page.',
        ],
      },
      {
        heading: '6. If the rules are broken',
        paragraphs: [
          'We review reports. We may hide or remove content that breaks these terms, and close the account after serious or repeated violations. Where the law requires it, we inform the authorities.',
          `If you think a decision is wrong, write to ${PRIVACY_CONTACT_EMAIL} and ask for another review.`,
        ],
      },
      {
        heading: '7. AI voices',
        paragraphs: ['AI voices can be wrong or unexpected. Listen to the result before you publish it, and tell us if you get an inappropriate one.'],
      },
      {
        heading: '8. State of the service',
        paragraphs: [
          'DublajLab is in beta. The service may be interrupted, features may change and usage limits may apply. Videos are kept only for a limited time, so download the work that matters to you.',
          'Liability that cannot be limited by law, and your consumer rights, are not affected.',
        ],
      },
      {
        heading: '9. Changes, law and contact',
        paragraphs: [
          'If the terms change significantly, we ask for your acceptance again. The law of the Republic of Türkiye applies.',
          `Questions: ${PRIVACY_CONTACT_EMAIL}`,
        ],
      },
    ],
  },
}
