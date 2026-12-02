/**
 * Prime-implicant coverage table for dsh-boolean (v0.5.0).
 *
 * The minimization engine already knows every prime implicant; the step it does
 * not show is the *table* a student draws by hand: rows are the minterms that
 * must be 1, columns are the prime implicants, and a cell is marked when the
 * implicant can cover that minterm. Reading the table answers two questions at
 * once:
 *
 *   - which implicants are essential — exactly those that are the only column
 *     marked in some row, and
 *   - whether those essentials already cover the whole on-set, or whether the
 *     remaining rows still need a choice (which is where a tie appears).
 *
 * The table itself never depends on the search budget: the prime-implicant
 * enumeration is exhaustive over the care set, so `exact: false` only says the
 * *minimum* cover is not proven — the rows and the essentials are still facts.
 *
 * Pure local computation: no network, no processes, no eval.
 *
 * @module dsh-boolean/cover
 */

import { minimizeFunction, type Implicant, type MinimizeOptions } from './minimize.ts'

/** One row of the table: an on-set minterm and the implicants that can cover it. */
export interface CoverRow {
  /** On-set minterm index (same numbering as truth_table: vars[0] is the MSB). */
  minterm: number
  /** Terms of the prime implicants that cover this minterm, in implicant order. */
  coveredBy: string[]
  /** How many prime implicants cover this minterm. */
  coveredByCount: number
  /** True when exactly one prime implicant covers it — that implicant is essential. */
  soleCover: boolean
}

export interface CoverageOutcome {
  /** Every prime implicant of the care set, ordered by (literals, signature). */
  implicants: Implicant[]
  /** One row per on-set minterm, ascending. */
  rows: CoverRow[]
  /** Terms of the essential prime implicants, in implicant order. */
  essentials: string[]
  /** On-set minterms that no essential prime implicant covers. */
  uncoveredByEssentials: number[]
  /** True when the essential implicants alone cover every on-set minterm. */
  essentialsCoverAll: boolean
  /** Minimum sum-of-products from the same engine (best found when `exact` is false). */
  minimal: string
  termCount: number
  literalCount: number
  /** True when the cover search completed, so `minimal` is proven minimum. */
  exact: boolean
  /** True when exactly one minimum cover exists (meaningful only when `exact`). */
  unique: boolean
  note?: string
}

/** A coverage table is a teaching aid; beyond this many columns it stops being readable. */
export const MAX_COVERAGE_PRIMES = 64

/** Thrown when the care set has more prime implicants than the table cap. */
export class CoverageTooLargeError extends Error {
  readonly count: number
  readonly limit: number

  constructor(count: number, limit: number) {
    super(`the care set has ${count} prime implicants; the coverage table is capped at ${limit}`)
    this.name = 'CoverageTooLargeError'
    this.count = count
    this.limit = limit
  }
}

/**
 * Build the minterm × prime-implicant coverage table of a boolean function.
 *
 * @param vars variable names, ordered as everywhere else in the plugin (vars[0] = MSB)
 * @param on on-set minterms (must be 1); duplicates and out-of-range values are ignored
 * @param dc don't-care minterms (may be 0 or 1); overlap with `on` is harmless
 */
export function coverageTable(
  vars: readonly string[],
  on: readonly number[],
  dc: readonly number[],
  options: MinimizeOptions & { maxPrimeImplicants?: number } = {},
): CoverageOutcome {
  const limit = options.maxPrimeImplicants === undefined ? MAX_COVERAGE_PRIMES : options.maxPrimeImplicants
  const outcome = minimizeFunction(vars, on, dc, { nodeBudget: options.nodeBudget })
  if (outcome.implicants.length > limit) {
    throw new CoverageTooLargeError(outcome.implicants.length, limit)
  }

  const total = 2 ** vars.length
  const onSet = new Set(on.filter((m) => Number.isInteger(m) && m >= 0 && m < total))
  const minterms = [...onSet].sort((a, b) => a - b)

  const rows: CoverRow[] = minterms.map((minterm) => {
    const coveredBy = outcome.implicants.filter((pi) => pi.covers.includes(minterm)).map((pi) => pi.term)
    return {
      minterm,
      coveredBy,
      coveredByCount: coveredBy.length,
      soleCover: coveredBy.length === 1,
    }
  })

  const essentialSet = new Set(outcome.essentials)
  const essentialCovers = new Set<number>()
  for (const pi of outcome.implicants) {
    if (!essentialSet.has(pi.term)) continue
    for (const m of pi.covers) essentialCovers.add(m)
  }
  const uncoveredByEssentials = minterms.filter((m) => !essentialCovers.has(m))

  const notes: string[] = []
  if (outcome.note !== undefined) notes.push(outcome.note)
  if (rows.length === 0) {
    notes.push('the function is false on every row: there is no minterm to cover, so the table is empty')
  }
  const dontCareOnly = outcome.implicants.filter((pi) => pi.covers.length === 0).map((pi) => pi.term)
  if (dontCareOnly.length > 0) {
    notes.push(
      `prime implicant(s) ${dontCareOnly.join(', ')} cover only don't-care minterms, so no minimum cover uses them`,
    )
  }

  const result: CoverageOutcome = {
    implicants: outcome.implicants,
    rows,
    essentials: outcome.essentials,
    uncoveredByEssentials,
    essentialsCoverAll: uncoveredByEssentials.length === 0,
    minimal: outcome.minimal,
    termCount: outcome.termCount,
    literalCount: outcome.literalCount,
    exact: outcome.exact,
    unique: outcome.unique,
  }
  if (notes.length > 0) result.note = notes.join('; ')
  return result
}
