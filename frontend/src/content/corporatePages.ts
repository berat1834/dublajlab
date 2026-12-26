import { PRIVACY_CONTACT_EMAIL, type LegalText } from './privacyNotice'

// Hakkımızda, İletişim, Telif ve Hesap silme metinleri. İlk üçünün mobildeki kopyası:
// mobile/src/app/legal/[page].tsx. Birlikte güncelleyin.
export const SUPPORT_EMAIL = 'destek@dublajlab.com.tr'

type Localized = Record<'TR' | 'EN', LegalText>

const UPDATED = { TR: 'Son güncelleme: 26 Aralık 2026', EN: 'Last updated: 26 December 2026' }

export const ABOUT: Localized = {
  TR: {
    title: 'Hakkımızda',
    updated: UPDATED.TR,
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
  EN: {
    title: 'About Us',
    updated: UPDATED.EN,
    sections: [
      {
        heading: 'What is DublajLab?',
        paragraphs: [
          'DublajLab is a website and mobile app for dubbing short videos with your own voice or an AI voice. You can pick a ready-made scene or upload your own video, and publish the result if you wish.',
        ],
      },
      {
        heading: 'Who runs it?',
        paragraphs: ['DublajLab is developed and run by Berat Baylan as a personal project.'],
      },
      {
        heading: 'Beta period',
        paragraphs: ['The service is in beta and free during this period. Features and usage limits may change.'],
      },
    ],
  },
}

export const CONTACT: Localized = {
  TR: {
    title: 'İletişim',
    updated: UPDATED.TR,
    sections: [
      {
        heading: 'Bize yazın',
        paragraphs: [`Soru, öneri ve hata bildirimleriniz için: ${SUPPORT_EMAIL}`],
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
  EN: {
    title: 'Contact',
    updated: UPDATED.EN,
    sections: [
      {
        heading: 'Write to us',
        paragraphs: [`For questions, suggestions and bug reports: ${SUPPORT_EMAIL}`],
      },
      {
        heading: 'For a faster answer',
        bullets: [
          'When you report a bug, tell us what you did, which device you use and what the screen said. A screenshot helps a lot.',
          'To report a dub, a comment or a user, use the "Report" button next to it.',
          'Never send your password. We do not ask for it.',
        ],
      },
    ],
  },
}

export const COPYRIGHT: Localized = {
  TR: {
    title: 'Telif Bildirimi',
    updated: UPDATED.TR,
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
          `Eserinizin izinsiz kullanıldığını düşünüyorsanız dublajın yanındaki "Bildir" düğmesini kullanabilir veya ${PRIVACY_CONTACT_EMAIL} adresine yazabilirsiniz. E-postanızda şunlar bulunsun:`,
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
          `Dublajınızın yanlışlıkla kaldırıldığını düşünüyorsanız ${PRIVACY_CONTACT_EMAIL} adresine yazarak yeniden incelenmesini isteyebilirsiniz.`,
        ],
      },
    ],
  },
  EN: {
    title: 'Copyright Notice',
    updated: UPDATED.EN,
    sections: [
      {
        heading: 'Rules for uploads',
        bullets: [
          'Only upload videos and sound that are yours, that you have permission to use, or whose licence allows it.',
          'Do not imitate a person\'s voice without permission or make anyone appear to say something they did not say.',
          'The source and licence of each ready-made scene are shown on its page.',
        ],
      },
      {
        heading: 'If your rights were violated',
        paragraphs: [
          `If you think your work was used without permission, use the "Report" button next to the dub or write to ${PRIVACY_CONTACT_EMAIL}. Please include:`,
        ],
        bullets: [
          'The link to the dub.',
          'Which work is yours, and information showing that you hold the rights.',
          'A name and e-mail address where we can reach you.',
        ],
      },
      {
        heading: 'What happens next?',
        paragraphs: [
          'We review the report. If there is a violation we take the dub down, and we may close the account after repeated violations.',
          `If you think your dub was removed by mistake, write to ${PRIVACY_CONTACT_EMAIL} and ask for another review.`,
        ],
      },
    ],
  },
}

// Google Play asks for a public page that explains this without signing in.
export const ACCOUNT_DELETION: Localized = {
  TR: {
    title: 'DublajLab hesabını silme',
    updated: UPDATED.TR,
    sections: [
      {
        heading: 'Hesabınızı kendiniz silin',
        bullets: [
          'Web sitesinde: giriş yapın, "Hesabım" sayfasını açın, en alttaki "Hesabımı silmek istiyorum" düğmesine basın ve onaylayın.',
          'Mobil uygulamada: "Hesabım" sekmesini açın, "Hesabı sil" bölümündeki düğmeye basın ve onaylayın.',
          'Onay için kullanıcı adınız, şifreniz varsa şifreniz de istenir. Silme hemen yapılır ve geri alınamaz.',
        ],
      },
      {
        heading: 'Giriş yapamıyorsanız',
        paragraphs: [
          `Hesabınızda kayıtlı e-posta adresinden ${PRIVACY_CONTACT_EMAIL} adresine "Hesabımı silin" yazınız. Talebiniz en geç 30 gün içinde ücretsiz olarak sonuçlandırılır. Şifrenizi göndermeyiniz.`,
        ],
      },
      {
        heading: 'Silinenler',
        bullets: [
          'Kullanıcı adınız, e-posta adresiniz ve diğer hesap bilgileriniz.',
          'Dublajlarınız, video dosyaları ve dublajlarınıza gelen beğeni ve yorumlar.',
          'Yazdığınız yorumlar, beğenileriniz ve engellediğiniz kullanıcıların listesi.',
        ],
      },
      {
        heading: 'Bir süre saklananlar',
        bullets: [
          'Veritabanı yedekleri: 30 gün saklanır, sonra otomatik silinir.',
          'Dublajlarınız hakkında yapılmış bildirimler: adınız çıkarılarak moderasyon kaydı olarak saklanır.',
          'Ödeme yaptıysanız ödeme kayıtları: kanunen gereken süre boyunca saklanır.',
        ],
        note: 'Başkalarının daha önce indirdiği kopyaları geri alamayız. Mobil uygulamanın yalnızca telefonunuzda tuttuğu kayıtlar, uygulamayı telefondan kaldırdığınızda silinir.',
      },
      {
        heading: 'Hesabı silmeden yalnızca dublaj silmek',
        paragraphs: ['Tek bir dublajı "Kütüphanem" sayfasından istediğiniz an silebilirsiniz.'],
      },
    ],
  },
  EN: {
    title: 'Deleting your DublajLab account',
    updated: UPDATED.EN,
    sections: [
      {
        heading: 'Delete your account yourself',
        bullets: [
          'On the website: log in, open your account page, press "I want to delete my account" at the bottom and confirm.',
          'In the mobile app: open the "Hesabım" (account) tab, press the button under "Hesabı sil" (delete account) and confirm.',
          'We ask for your username, and your password if you have one. Deletion happens at once and cannot be undone.',
        ],
      },
      {
        heading: 'If you cannot log in',
        paragraphs: [
          `Write "Delete my account" to ${PRIVACY_CONTACT_EMAIL} from the e-mail address of your account. We complete the request free of charge within 30 days. Do not send your password.`,
        ],
      },
      {
        heading: 'What is deleted',
        bullets: [
          'Your username, e-mail address and other account details.',
          'Your dubs, their video files, and the likes and comments on them.',
          'Your comments, your likes and the list of users you blocked.',
        ],
      },
      {
        heading: 'What is kept for a while',
        bullets: [
          'Database backups: kept for 30 days, then deleted automatically.',
          'Reports about your dubs: kept as a moderation record without your name.',
          'Payment records, if you made payments: kept for as long as the law requires.',
        ],
        note: 'We cannot take back copies that others already downloaded. Records the mobile app keeps only on your phone are deleted when you remove the app.',
      },
      {
        heading: 'Deleting a dub without deleting the account',
        paragraphs: ['You can delete a single dub from your library at any time.'],
      },
    ],
  },
}
