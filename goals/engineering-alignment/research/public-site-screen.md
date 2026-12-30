# Public site home screen

The TanStack file route owns registration. Home.screen.tsx owns the page.
The site uses the shared foreground, background and sans token names with
its existing palette and font stack. The page has no controls or stored
mode preferences.

Built the site with Vite before and after the move, starting at 3ef81ded1e1.
Called each server bundle's fetch entry for the home page and supplied the
resulting HTML and matching client assets to Chromium 159. All other network
requests were blocked. The new build loads a separate preloaded route chunk.

At widths of 320, 390, 768 and 1440 pixels, each 840 pixels tall, the hydrated
main markup, heading and paragraph bounds, computed palette and font stack
matched the baseline. Each pair of full-page PNG files had identical SHA-256
digests. No horizontal overflow or browser errors occurred. The browser
exposed one level-one heading named beep-effect. This local comparison
does not exercise Cloudflare routing or deployment.
