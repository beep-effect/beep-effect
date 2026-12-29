/**
 * OIP public home page components.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as Str from "effect/String"

import type { Icon } from "@phosphor-icons/react"
import {
  DiscordLogoIcon,
  InstagramLogoIcon,
  LinkedinLogoIcon,
  PinterestLogoIcon,
  RedditLogoIcon,
  ThreadsLogoIcon,
  TiktokLogoIcon,
  XLogoIcon,
  YoutubeLogoIcon
} from "@phosphor-icons/react/ssr"
import Image from "next/image"

import { cn } from "@beep/ui/lib/utils"
import { A } from "@beep/utils"

import type { ContactSubmissionStatus } from "../contact"
import type { OipSiteContent, SocialPlatform } from "../content"
import { ContactForm } from "./ContactForm.component"
import { HeroVideo } from "./HeroVideo.component"
import { ThemeModeToggle } from "./ThemeModeToggle.component"

const sectionShell = "mx-auto w-full max-w-7xl px-5 sm:px-8 lg:px-12"
const monoLabel = "font-oip-mono text-xs font-medium uppercase tracking-oip-widest"
const displayClass = "font-oip-display"
const ctaClass =
  "inline-flex h-12 items-center justify-center rounded-md px-6 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-oip-gold"

type OipHomeLockupProps = { readonly className?: string; readonly width?: number }

function OipHomeLockup({ className = "", width = 176 }: OipHomeLockupProps) {
  return (
    <Image
      src="/oip/oip-lockup-horizontal.svg"
      alt="OIP - Oppold IP Law"
      width={width}
      height={Math.round(width * (100 / 320))}
      preload
      className={className}
    />
  )
}

type OipHomeNavProps = { readonly content: OipSiteContent }

function OipHomeNav({ content }: OipHomeNavProps) {
  return (
    <>
      <a
        className="focus:bg-oip-paper focus:text-oip-heading sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:px-4 focus:py-2"
        href="#main-content"
      >
        Skip to main content
      </a>
      <nav className="border-oip-on-soil/20 bg-oip-soil/82 fixed inset-x-0 top-0 z-40 border-b backdrop-blur-md">
        <div className={`${sectionShell} flex h-14 items-center gap-2`}>
          <div className="flex flex-1 justify-start">
            <a href="/" aria-label="Oppold IP Law — home" className="flex shrink-0 items-center">
              <Image
                src="/oip/oip-mark.svg"
                alt=""
                width={64}
                height={64}
                preload
                className="h-8 w-auto brightness-0 invert sm:hidden"
              />
              <Image
                src="/oip/oip-lockup-horizontal.svg"
                alt=""
                width={320}
                height={96}
                preload
                className="hidden h-9 w-auto brightness-0 invert sm:block"
              />
            </a>
          </div>
          <ul className="flex min-w-0 items-center gap-1 overflow-x-auto sm:gap-3" aria-label="Primary navigation">
            {A.map(content.nav, (item) => (
              <li key={item.href}>
                <a
                  className="font-oip-mono tracking-oip-wider text-oip-on-soil block px-2 py-2 text-2xs font-medium uppercase opacity-80 transition-opacity hover:opacity-100 sm:px-3"
                  href={item.href}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
          <div className="flex flex-1 justify-end">
            <ThemeModeToggle />
          </div>
        </div>
      </nav>
    </>
  )
}

type OipHomeHeroProps = { readonly content: OipSiteContent }

function OipHomeHero({ content }: OipHomeHeroProps) {
  const { hero } = content

  return (
    <section
      className="bg-oip-soil text-oip-on-soil lg:grid-cols-oip-hero relative isolate grid min-h-180 overflow-hidden pt-14"
      aria-labelledby="hero-title"
    >
      <div className="lg:ps-oip-hero-inset relative z-10 flex min-h-162.5 flex-col justify-center px-5 py-10 sm:px-8 sm:py-14 lg:pe-14">
        <div className="max-w-164 2xl:max-w-lg">
          <h1
            id="hero-title"
            className={`${displayClass} leading-oip-hero 2xl:text-oip-hero max-w-3xl text-5xl sm:text-6xl lg:text-7xl`}
          >
            {hero.headline}
          </h1>
          <p className={`${displayClass} text-oip-cream-muted mt-6 max-w-xl text-2xl leading-9 italic`}>{hero.lede}</p>
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <a
              className={`${ctaClass} border-oip-gold bg-oip-gold text-oip-soil hover:border-oip-gold-bright hover:bg-oip-gold-bright`}
              href={hero.primaryCta.href}
            >
              {hero.primaryCta.label}
            </a>
            <a
              className="font-oip-mono tracking-oip-wide text-oip-gold text-sm font-medium uppercase"
              href={hero.secondaryCta.href}
            >
              {hero.secondaryCta.label}
            </a>
          </div>
        </div>
      </div>

      <div className="bg-oip-soil lg:clip-oip-hero-wedge relative min-h-105 overflow-hidden lg:min-h-full">
        <HeroVideo
          clips={A.map(hero.clips, (clip) => ({
            poster: clip.poster.src,
            mp4: clip.video.src,
            webm: Str.replace(/\.mp4$/, ".webm")(clip.video.src)
          }))}
        />
        <div className="bg-oip-hero-scrim absolute inset-0" />
      </div>

      <Image
        className="pointer-events-none absolute start-1/2 bottom-0 z-20 hidden h-39/50 w-auto max-w-21/50 object-contain opacity-95 2xl:block"
        src={hero.portrait.src}
        alt={hero.portrait.alt}
        width={hero.portrait.width ?? 700}
        height={hero.portrait.height ?? 1245}
        sizes="(min-width: 1536px) 28vw, 1px"
      />
    </section>
  )
}

type OipHomeAboutProps = { readonly content: OipSiteContent }

function OipHomeAbout({ content }: OipHomeAboutProps) {
  return (
    <section className="bg-oip-paper text-oip-body py-20" id="about" aria-labelledby="about-title">
      <div className={sectionShell}>
        <h2 id="about-title" className="sr-only">
          About Thomas J. Oppold's practice
        </h2>
        <div className="grid gap-7 lg:grid-cols-3">
          {A.map(content.about, (panel) => {
            const isPortraitPanel = panel.id === "law"

            return (
              <article key={panel.id} className="flex flex-col gap-5">
                <figure
                  className={cn(
                    "border-oip-rule overflow-hidden rounded-lg border",
                    isPortraitPanel ? "bg-oip-portrait-ground" : "bg-oip-figure-ground"
                  )}
                >
                  <div className="relative aspect-4/3 w-full">
                    <Image
                      className={cn(isPortraitPanel ? "object-contain object-bottom px-7 pt-7" : "object-cover")}
                      src={panel.image.src}
                      alt={panel.image.alt}
                      fill
                      quality={60}
                      sizes="(min-width: 1024px) 31vw, 90vw"
                    />
                  </div>
                </figure>
                <div>
                  <h3 className={`${displayClass} text-oip-heading text-4xl leading-tight`}>{panel.title}</h3>
                  <p className="text-oip-body mt-4 text-base leading-7">{panel.body}</p>
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}

type OipHomePracticeProps = { readonly content: OipSiteContent }

function OipHomePractice({ content }: OipHomePracticeProps) {
  return (
    <section className="bg-oip-paper text-oip-body py-20" id="practice" aria-labelledby="practice-title">
      <div className={sectionShell}>
        <header className="max-w-3xl">
          <h2 id="practice-title" className={`${displayClass} text-oip-heading text-5xl leading-tight`}>
            Practice Areas
          </h2>
        </header>
        <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {A.map(content.practices, (practice) => (
            <article key={practice.id} className="border-oip-rule bg-oip-card rounded-lg border p-5">
              <h3 className={`${displayClass} text-oip-heading min-h-14 text-2xl leading-8`}>{practice.title}</h3>
              <p className="text-oip-body mt-4 text-sm leading-7">{practice.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

type OipHomeContactProps = {
  readonly content: OipSiteContent
  readonly initialSubmittedAt: number
  readonly status: ContactSubmissionStatus | undefined
}

function OipHomeContact({ content, initialSubmittedAt, status }: OipHomeContactProps) {
  const { contact } = content
  const mailto = `mailto:${contact.email}?subject=oip.law%20-%20new%20matter`
  const officePhoneHref = `tel:${contact.officePhone}`

  return (
    <section className="bg-oip-contact-ground text-oip-on-soil py-20" id="contact" aria-labelledby="contact-title">
      <div className={`${sectionShell} lg:grid-cols-oip-contact grid gap-10 lg:items-start`}>
        <div>
          <p className={`${monoLabel} text-oip-on-burgundy-accent`}>Contact</p>
          <h2 id="contact-title" className={`${displayClass} mt-4 text-5xl leading-tight`}>
            {contact.title}
          </h2>
          <p className="text-oip-on-soil/88 mt-6 max-w-2xl text-lg leading-8">{contact.lede}</p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <a
              className={`${ctaClass} border-oip-on-soil bg-oip-on-soil text-oip-contact-ground hover:border-white hover:bg-white`}
              href={mailto}
            >
              {contact.email}
            </a>
            <a
              className={`${ctaClass} border-oip-on-soil/42 text-oip-on-soil border hover:border-white hover:text-white`}
              href={officePhoneHref}
            >
              {contact.officePhone}
            </a>
          </div>
        </div>
        <div className="grid gap-5">
          <ContactForm email={contact.email} initialSubmittedAt={initialSubmittedAt} status={status} />
          <aside className="border-oip-on-soil/22 bg-oip-soil/22 rounded-lg border p-6">
            <p className={`${monoLabel} text-oip-on-burgundy-accent`}>Notice</p>
            <div className="text-oip-on-soil/88 mt-4 grid gap-4 text-sm leading-7">
              {A.map(contact.notice, (line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </section>
  )
}

const socialIcon: Record<SocialPlatform, Icon> = {
  instagram: InstagramLogoIcon,
  linkedin: LinkedinLogoIcon,
  x: XLogoIcon,
  youtube: YoutubeLogoIcon,
  threads: ThreadsLogoIcon,
  tiktok: TiktokLogoIcon,
  reddit: RedditLogoIcon,
  discord: DiscordLogoIcon,
  pinterest: PinterestLogoIcon
}

type OipHomeSocialLinksProps = { readonly socials: OipSiteContent["socials"] }

function OipHomeSocialLinks({ socials }: OipHomeSocialLinksProps) {
  const visible = A.filter(socials, (social) => social.active)
  if (!A.matchToBoolean(visible)) {
    return null
  }

  return (
    <ul aria-label="OIP social media" className="flex flex-wrap items-center gap-1 md:justify-end">
      {A.map(visible, (social) => {
        const Glyph = socialIcon[social.platform]

        return (
          <li key={social.platform}>
            <a
              aria-label={social.label}
              className="text-oip-on-soil hover:text-oip-gold focus-visible:ring-oip-gold inline-flex size-11 items-center justify-center rounded-md transition-colors focus-visible:ring-3 focus-visible:outline-none"
              href={social.href}
              rel="me noopener noreferrer"
              target="_blank"
            >
              <Glyph aria-hidden size={20} weight="regular" />
            </a>
          </li>
        )
      })}
    </ul>
  )
}

type OipHomeFooterProps = { readonly content: OipSiteContent }

function OipHomeFooter({ content }: OipHomeFooterProps) {
  return (
    <footer className="bg-oip-soil text-oip-on-soil py-10">
      <div className={`${sectionShell} grid gap-8 md:grid-cols-fr-auto md:items-end`}>
        <div>
          <h2 id="footer-title" className="sr-only">
            Site footer
          </h2>
          <OipHomeLockup className="h-auto w-64 brightness-0 invert md:w-75" />
          <p className={`${displayClass} text-oip-cream-muted mt-4 text-xl italic`}>
            Patent counsel for the people who build the machines.
          </p>
        </div>
        <div className="grid gap-4 text-start md:justify-items-end md:text-end">
          <OipHomeSocialLinks socials={content.socials} />
          <p className="text-oip-cream-muted text-sm">Copyright 2026 Oppold IP Law</p>
        </div>
      </div>
    </footer>
  )
}

type OipHomeProps = {
  readonly contactStatus: ContactSubmissionStatus | undefined
  readonly content: OipSiteContent
  readonly initialContactSubmittedAt: number
}

/**
 * Renders the public navigation, main sections and footer in reading order.
 *
 * **Example** (Render the public site)
 *
 * ```tsx
 * import { OipHome } from "@/components/OipHome.component"
 * import { oipSiteContent } from "@/content"
 *
 * const home = <OipHome content={oipSiteContent} contactStatus={undefined} initialContactSubmittedAt={0} />
 * console.log(home.type)
 * ```
 *
 * @category components
 */
export function OipHome({ content, contactStatus, initialContactSubmittedAt }: OipHomeProps) {
  return (
    <>
      <OipHomeNav content={content} />
      <main id="main-content">
        <OipHomeHero content={content} />
        <OipHomeAbout content={content} />
        <OipHomePractice content={content} />
        <OipHomeContact content={content} initialSubmittedAt={initialContactSubmittedAt} status={contactStatus} />
      </main>
      <OipHomeFooter content={content} />
    </>
  )
}
