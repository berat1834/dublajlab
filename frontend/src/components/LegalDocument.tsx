import type { LucideIcon } from 'lucide-react'
import { SUPPORT_EMAIL } from '../content/corporatePages'
import { PRIVACY_CONTACT_EMAIL, type LegalText } from '../content/privacyNotice'

function withMailLink(text: string) {
  const email = [PRIVACY_CONTACT_EMAIL, SUPPORT_EMAIL].find((address) => text.includes(address))
  if (!email) return text
  const index = text.indexOf(email)
  return (
    <>
      {text.slice(0, index)}
      <a href={`mailto:${email}`} className="font-semibold text-lime underline">{email}</a>
      {text.slice(index + email.length)}
    </>
  )
}

interface LegalDocumentProps {
  text: LegalText
  icon: LucideIcon
  asPage?: boolean
  /** Shown above the text, e.g. when it exists in Turkish only. */
  notice?: string
}

export function LegalDocument({ text, icon: Icon, asPage = false, notice }: LegalDocumentProps) {
  const Heading = asPage ? 'h1' : 'h2'
  return (
    <article className={asPage ? 'mx-auto max-w-3xl' : ''}>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime/10 text-lime">
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <Heading className={`${asPage ? 'text-2xl sm:text-3xl' : 'text-xl'} font-black text-white`}>{text.title}</Heading>
          <p className="mt-1 text-xs text-zinc-500">{text.updated}</p>
        </div>
      </div>
      {notice && <p className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-zinc-400">{notice}</p>}
      <div className="mt-6 space-y-6 text-sm leading-6 text-zinc-300">
        {text.sections.map((section) => (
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
