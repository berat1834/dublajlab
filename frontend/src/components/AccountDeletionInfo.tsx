import { UserX } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import { ACCOUNT_DELETION } from '../content/corporatePages'
import { LegalDocument } from './LegalDocument'

/** Hesap silme anlatımı; giriş istemez. Sayfa olarak /hesap-silme adresinde. */
export function AccountDeletionInfo() {
  const { language } = useLanguage()
  return <LegalDocument text={ACCOUNT_DELETION[language]} icon={UserX} asPage />
}
