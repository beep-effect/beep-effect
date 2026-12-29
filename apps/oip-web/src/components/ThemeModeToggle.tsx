/**
 * OIP light and dark mode toggle.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

/**
 * Static OIP light/dark theme toggle. The root layout attaches the tiny
 * behavior script (see `oipThemeToggleScript`) that flips `data-theme-mode`
 * on the button, so the page swaps icons through CSS without React hydration.
 *
 * **Details**
 *
 * Renders as a quiet editorial ghost button: a hairline-bordered square that
 * holds a gold sun (light) and moon (dark) glyph. The active glyph rotates and
 * cross-fades into view while the other rotates out, driven entirely by the
 * `group-data-[theme-mode=…]` state the behavior script toggles.
 *
 * **Example** (Basic component instantiation)
 *
 * ```tsx
 * import { ThemeModeToggle } from "@/components/ThemeModeToggle"
 *
 * const toggle = <ThemeModeToggle />
 * console.log(toggle.type)
 * ```
 *
 * @category components
 * @since 0.0.0
 */
export function ThemeModeToggle() {
  return (
    <button
      aria-label="Switch to dark mode"
      aria-pressed="false"
      className="group/theme border-oip-on-soil/22 text-oip-gold hover:border-oip-on-soil/42 hover:bg-oip-on-soil/10 focus-visible:ring-oip-gold inline-flex size-9 items-center justify-center rounded-md border bg-transparent transition-colors focus-visible:ring-3 focus-visible:outline-none"
      data-oip-theme-toggle=""
      data-theme-mode="light"
      suppressHydrationWarning
      type="button"
    >
      <span aria-hidden className="relative block size-4.25" suppressHydrationWarning>
        <svg
          aria-hidden="true"
          className="absolute inset-0 size-full scale-100 rotate-0 opacity-100 transition-all duration-300 ease-out group-data-[theme-mode=dark]/theme:scale-0 group-data-[theme-mode=dark]/theme:-rotate-90 group-data-[theme-mode=dark]/theme:opacity-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2" />
          <path d="M12 20v2" />
          <path d="m4.93 4.93 1.41 1.41" />
          <path d="m17.66 17.66 1.41 1.41" />
          <path d="M2 12h2" />
          <path d="M20 12h2" />
          <path d="m6.34 17.66-1.41 1.41" />
          <path d="m19.07 4.93-1.41 1.41" />
        </svg>
        <svg
          aria-hidden="true"
          className="absolute inset-0 size-full scale-0 rotate-90 opacity-0 transition-all duration-300 ease-out group-data-[theme-mode=dark]/theme:scale-100 group-data-[theme-mode=dark]/theme:rotate-0 group-data-[theme-mode=dark]/theme:opacity-100"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      </span>
    </button>
  )
}
