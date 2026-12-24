import { ShieldCheck } from 'lucide-react'
import { useLanguage } from '../LanguageContext'
import { PRIVACY_CONTACT_EMAIL, PRIVACY_NOTICE } from '../content/privacyNotice'

function withMailLink(text: string) {
  const index = text.indexOf(PRIVACY_CONTACT_EMAIL)
  if (index < 0) return text
  return (
    <>
      {text.slice(0, index)}
      <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`} className="font-semibold text-lime underline">{PRIVACY_CONTACT_EMAIL}</a>
      {text.slice(index + PRIVACY_CONTACT_EMAIL.length)}
    </>
  )
}

/** KVKK aydınlatma metni. Sayfa olarak /gizlilik adresinde, ayrıca pencerede gösterilir. */
export function PrivacyNotice({ asPage = false }: { asPage?: boolean }) {
  const { language } = useLanguage()
  const Heading = asPage ? 'h1' : 'h2'
  return (
    <article className={asPage ? 'mx-auto max-w-3xl' : ''}>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime/10 text-lime">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <div>
          <Heading className={`${asPage ? 'text-2xl sm:text-3xl' : 'text-xl'} font-black text-white`}>{PRIVACY_NOTICE.title}</Heading>
          <p className="mt-1 text-xs text-zinc-500">{PRIVACY_NOTICE.updated}</p>
        </div>
      </div>
      {language === 'EN' && (
        <p className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-zinc-400">
          This privacy notice is provided in Turkish as required by Turkish data protection law (KVKK). For questions in English, write to {PRIVACY_CONTACT_EMAIL}.
        </p>
      )}
      <div className="mt-6 space-y-6 text-sm leading-6 text-zinc-300">
        {PRIVACY_NOTICE.sections.map((section) => (
          <section key={section.heading}>
            <h3 className="mb-2 text-base font-bold text-white">{section.heading}</h3>
            {section.paragraphs?.map((paragraph) => <p key={paragraph} className="mb-2">{withMailLink(paragraph)}</p>)}
            {section.bullets && (
              <ul className="list-disc space-y-1.5 pl-5">
                {section.bullets.map((item) => <li key={item}>{withMailLink(item)}</li>)}
              </ul>
            )}
            {section.note && <p className="mt-2">{withMailLink(section.note)}</p>}
          </section>
        ))}
      </div>
    </article>
  )
}
