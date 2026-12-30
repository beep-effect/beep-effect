/**
 * Home page of beep-effect.com.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { createFileRoute } from "@tanstack/react-router"

import { Home } from "../screens/Home.screen.tsx"

/**
 * File route for `/`.
 *
 * **Example** (Read the home route path)
 *
 * ```ts
 * import { Route } from "@/routes/index"
 *
 * console.log(Route.fullPath) // "/"
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const Route = createFileRoute("/")({
  component: Home
})
