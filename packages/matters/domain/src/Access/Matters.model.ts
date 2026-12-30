import * as Domain from "@alchemy.run/domain"

import { Authorize } from "./Authorize.query.ts"

/** Read a fixed access policy without granting a command surface.
 * @category models
 */
export class Matters extends Domain.Model("Matters", { aggregates: [], queries: [Authorize] }) {}
