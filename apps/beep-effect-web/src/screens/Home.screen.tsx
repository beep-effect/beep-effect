/**
 * Public landing screen for beep-effect.com.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
/**
 * Renders the starter page.
 *
 * **Example** (Render the home page)
 *
 * ```ts
 * import { Home } from "@/screens/Home.screen"
 *
 * const page = Home()
 * console.log(page.type) // "main"
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function Home() {
  return (
    <main>
      <h1>beep-effect</h1>
      <p>Served from a Cloudflare Worker, deployed with Alchemy.</p>
    </main>
  )
}
