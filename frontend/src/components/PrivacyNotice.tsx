import { ShieldCheck } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import { PRIVACY_CONTACT_EMAIL, PRIVACY_NOTICE } from '../content/privacyNotice'
import { LegalDocument } from './LegalDocument'

/** KVKK aydınlatma metni. Sayfa olarak /gizlilik adresinde, ayrıca pencerede gösterilir. */
export function PrivacyNotice({ asPage = false }: { asPage?: boolean }) {
  const { language } = useLanguage()
  return (
    <LegalDocument
      text={PRIVACY_NOTICE}
      icon={ShieldCheck}
      asPage={asPage}
      notice={language === 'EN'
        ? `This privacy notice is provided in Turkish as required by Turkish data protection law (KVKK). For questions in English, write to ${PRIVACY_CONTACT_EMAIL}.`
        : undefined}
    />
  )
}
