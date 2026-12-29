import type { ContactSubmissionStatus } from "../contact"
import type { OipSiteContent } from "../content"
import { BackToTop } from "./BackToTop.component"
import { OipHome } from "./OipHome.component"

type OipHomePageProps = {
  readonly contactStatus: ContactSubmissionStatus | undefined
  readonly content: OipSiteContent
  readonly initialContactSubmittedAt: number
}

/**
 * Renders the OIP public home page.
 *
 * **Example** (Rendering OipHomePage with content)
 *
 * ```tsx
 * import { OipHomePage } from "@/components/OipHomePage.screen"
 * import { oipSiteContent } from "@/content"
 *
 * const page = <OipHomePage contactStatus={undefined} content={oipSiteContent} initialContactSubmittedAt={0} />
 * console.log(page.type)
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function OipHomePage({ contactStatus, content, initialContactSubmittedAt }: OipHomePageProps) {
  return (
    <div className="bg-oip-paper text-oip-body min-h-screen">
      <OipHome content={content} contactStatus={contactStatus} initialContactSubmittedAt={initialContactSubmittedAt} />
      <BackToTop />
    </div>
  )
}
