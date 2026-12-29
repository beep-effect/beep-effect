/**
 * OIP Atom registry provider.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

"use client"

import { RegistryProvider, useAtomMount } from "@effect/atom-react"

import type { ReactNode } from "react"

import { oipBrowserRuntime } from "./OipAtomRuntime"

type OipAtomProviderProps = { readonly children: ReactNode }
type OipAtomProviderMountProps = OipAtomProviderProps

function OipAtomProviderMount({ children }: OipAtomProviderMountProps) {
  useAtomMount(oipBrowserRuntime)

  return <>{children}</>
}

/**
 * Provides the OIP app-local Atom registry and browser runtime.
 *
 * **Example** (Rendering atom provider)
 *
 * ```tsx
 * import { OipAtomProvider } from "@/runtime/OipAtomProvider.component"
 *
 * const provider = <OipAtomProvider><main /></OipAtomProvider>
 * console.log(provider.type)
 * ```
 *
 * @category providers
 * @since 0.0.0
 */
export function OipAtomProvider({ children }: OipAtomProviderProps) {
  return (
    <RegistryProvider defaultIdleTTL={1_000}>
      <OipAtomProviderMount>{children}</OipAtomProviderMount>
    </RegistryProvider>
  )
}
