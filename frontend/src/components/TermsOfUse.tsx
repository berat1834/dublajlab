import { ScrollText } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import { TERMS_OF_USE } from '../content/termsOfUse'
import { LegalDocument } from './LegalDocument'

/** Kullanım Koşulları. Sayfa olarak /kosullar adresinde. */
export function TermsOfUse() {
  const { language } = useLanguage()
  return <LegalDocument text={TERMS_OF_USE[language]} icon={ScrollText} asPage />
}
