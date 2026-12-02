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
import { type Implicant, type MinimizeOptions } from './minimize.ts';
/** One row of the table: an on-set minterm and the implicants that can cover it. */
export interface CoverRow {
    /** On-set minterm index (same numbering as truth_table: vars[0] is the MSB). */
    minterm: number;
    /** Terms of the prime implicants that cover this minterm, in implicant order. */
    coveredBy: string[];
    /** How many prime implicants cover this minterm. */
    coveredByCount: number;
    /** True when exactly one prime implicant covers it — that implicant is essential. */
    soleCover: boolean;
}
export interface CoverageOutcome {
    /** Every prime implicant of the care set, ordered by (literals, signature). */
    implicants: Implicant[];
    /** One row per on-set minterm, ascending. */
    rows: CoverRow[];
    /** Terms of the essential prime implicants, in implicant order. */
    essentials: string[];
    /** On-set minterms that no essential prime implicant covers. */
    uncoveredByEssentials: number[];
    /** True when the essential implicants alone cover every on-set minterm. */
    essentialsCoverAll: boolean;
    /** Minimum sum-of-products from the same engine (best found when `exact` is false). */
    minimal: string;
    termCount: number;
    literalCount: number;
    /** True when the cover search completed, so `minimal` is proven minimum. */
    exact: boolean;
    /** True when exactly one minimum cover exists (meaningful only when `exact`). */
    unique: boolean;
    note?: string;
}
/** A coverage table is a teaching aid; beyond this many columns it stops being readable. */
export declare const MAX_COVERAGE_PRIMES = 64;
/** Thrown when the care set has more prime implicants than the table cap. */
export declare class CoverageTooLargeError extends Error {
    readonly count: number;
    readonly limit: number;
    constructor(count: number, limit: number);
}
/**
 * Build the minterm × prime-implicant coverage table of a boolean function.
 *
 * @param vars variable names, ordered as everywhere else in the plugin (vars[0] = MSB)
 * @param on on-set minterms (must be 1); duplicates and out-of-range values are ignored
 * @param dc don't-care minterms (may be 0 or 1); overlap with `on` is harmless
 */
export declare function coverageTable(vars: readonly string[], on: readonly number[], dc: readonly number[], options?: MinimizeOptions & {
    maxPrimeImplicants?: number;
}): CoverageOutcome;
//# sourceMappingURL=cover.d.ts.map