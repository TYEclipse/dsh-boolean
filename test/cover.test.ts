/**
 * Tests for the prime-implicant coverage table (v0.5.0): the module-level
 * builder (rows, sole covers, essentials, don't-care-only columns, the column
 * cap) and the `logic_cover` tool (validation, render text, lossless JSON).
 *
 * ORACLE: test/oracle/anchors.py
 *
 * Every expected value below — the minterm lists, the column counts, the
 * `coveredBy` lists, the essential terms and the 64-column cap — is printed by
 * that in-repo Python oracle, section "F. coverage anchors" (the caps are the
 * `limits` line of section "E"). The oracle walks its own exhaustive cube
 * enumeration, derives the rows from it, and its `--check` cross-checks the
 * essentials against its independent minimizer and re-evaluates every rendered
 * column over the whole truth table.
 */

import { describe, expect, it } from 'vitest'
import { evaluate, parseExpression } from '../src/boolean.ts'
import { CoverageTooLargeError, coverageTable, MAX_COVERAGE_PRIMES } from '../src/cover.ts'
import { buildBooleanTools } from '../src/tools.ts'

type Exec = (args: unknown) => Promise<unknown>

function assertNoUndefined(node: unknown, path = 'root'): void {
  if (node === null) return
  if (Array.isArray(node)) {
    node.forEach((item, i) => assertNoUndefined(item, `${path}[${i}]`))
    return
  }
  if (typeof node === 'object') {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      expect(value, `${path}.${key} must not be undefined`).not.toBeUndefined()
      assertNoUndefined(value, `${path}.${key}`)
    }
  }
}

function bitsOf(index: number, nVars: number): boolean[] {
  return Array.from({ length: nVars }, (_, i) => ((index >> (nVars - 1 - i)) & 1) === 1)
}

describe('coverageTable (oracle anchors)', () => {
  it('gives one column and two sole-cover rows for an absorbed function', () => {
    const out = coverageTable(['a', 'b'], [2, 3], [])
    expect(out.implicants.map((pi) => pi.term)).toEqual(['a'])
    expect(out.rows).toEqual([
      { minterm: 2, coveredBy: ['a'], coveredByCount: 1, soleCover: true },
      { minterm: 3, coveredBy: ['a'], coveredByCount: 1, soleCover: true },
    ])
    expect(out.essentials).toEqual(['a'])
    expect(out.essentialsCoverAll).toBe(true)
    expect(out.uncoveredByEssentials).toEqual([])
    expect(out.minimal).toBe('a')
  })

  it('marks all three majority columns essential although m7 has three covers', () => {
    const out = coverageTable(['a', 'b', 'c'], [3, 5, 6, 7], [])
    expect(out.implicants.map((pi) => pi.term)).toEqual(['a & b', 'a & c', 'b & c'])
    expect(out.essentials).toEqual(['a & b', 'a & c', 'b & c'])
    expect(out.rows.map((row) => [row.minterm, row.coveredByCount, row.soleCover])).toEqual([
      [3, 1, true],
      [5, 1, true],
      [6, 1, true],
      [7, 3, false],
    ])
    expect(out.essentialsCoverAll).toBe(true)
    expect(out.exact).toBe(true)
    expect(out.unique).toBe(true)
  })

  it('gives every xor minterm its own 3-literal column', () => {
    const out = coverageTable(['a', 'b', 'c'], [1, 2, 4, 7], [])
    expect(out.implicants.map((pi) => [pi.term, pi.literals])).toEqual([
      ['!a & !b & c', 3],
      ['!a & b & !c', 3],
      ['a & !b & !c', 3],
      ['a & b & c', 3],
    ])
    expect(out.rows.every((row) => row.soleCover && row.coveredByCount === 1)).toBe(true)
    expect(out.essentials).toHaveLength(4)
    expect(out.essentialsCoverAll).toBe(true)
  })

  it('lets don\'t-cares widen a column and reports the covered don\'t-cares', () => {
    const out = coverageTable(['a', 'b', 'c'], [4, 5], [6, 7])
    expect(out.implicants).toEqual([
      { term: 'a', signature: '1--', literals: 1, covers: [4, 5], coversDontCare: [6, 7] },
    ])
    expect(out.rows.map((row) => row.minterm)).toEqual([4, 5])
    expect(out.essentials).toEqual(['a'])
    expect(out.essentialsCoverAll).toBe(true)
  })

  it('leaves every row uncovered when no column is essential', () => {
    const out = coverageTable(['a', 'b', 'c'], [5, 6, 7], [1, 2])
    expect(out.implicants.map((pi) => pi.term)).toEqual(['a & b', 'a & c', '!b & c', 'b & !c'])
    expect(out.rows).toEqual([
      { minterm: 5, coveredBy: ['a & c', '!b & c'], coveredByCount: 2, soleCover: false },
      { minterm: 6, coveredBy: ['a & b', 'b & !c'], coveredByCount: 2, soleCover: false },
      { minterm: 7, coveredBy: ['a & b', 'a & c'], coveredByCount: 2, soleCover: false },
    ])
    expect(out.essentials).toEqual([])
    expect(out.uncoveredByEssentials).toEqual([5, 6, 7])
    expect(out.essentialsCoverAll).toBe(false)
    expect(out.unique).toBe(false)
  })

  it('keeps both columns essential when they overlap on one minterm', () => {
    const out = coverageTable(['a', 'b', 'c'], [4, 5, 7], [])
    expect(out.implicants.map((pi) => pi.term)).toEqual(['a & !b', 'a & c'])
    expect(out.rows.map((row) => [row.minterm, row.coveredByCount])).toEqual([[4, 1], [5, 2], [7, 1]])
    expect(out.essentials).toEqual(['a & !b', 'a & c'])
    expect(out.essentialsCoverAll).toBe(true)
  })

  it('lays out a four-variable disjoint function with seven rows', () => {
    const out = coverageTable(['a', 'b', 'c', 'd'], [12, 13, 14, 15, 3, 7, 11], [])
    expect(out.implicants.map((pi) => [pi.term, pi.covers])).toEqual([
      ['a & b', [12, 13, 14, 15]],
      ['c & d', [3, 7, 11, 15]],
    ])
    expect(out.rows.map((row) => row.minterm)).toEqual([3, 7, 11, 12, 13, 14, 15])
    expect(out.rows.find((row) => row.minterm === 15)).toEqual({
      minterm: 15,
      coveredBy: ['a & b', 'c & d'],
      coveredByCount: 2,
      soleCover: false,
    })
    expect(out.essentials).toEqual(['a & b', 'c & d'])
  })

  it('names the column that covers only a don\'t-care minterm', () => {
    const out = coverageTable(['a', 'b', 'c'], [7], [4])
    expect(out.implicants.map((pi) => [pi.term, pi.covers, pi.coversDontCare])).toEqual([
      ['a & !b & !c', [], [4]],
      ['a & b & c', [7], []],
    ])
    expect(out.rows).toEqual([{ minterm: 7, coveredBy: ['a & b & c'], coveredByCount: 1, soleCover: true }])
    expect(out.note).toContain("prime implicant(s) a & !b & !c cover only don't-care minterms")
  })

  it('reports a contradiction as an empty table', () => {
    const out = coverageTable(['a'], [], [])
    expect(out.implicants).toEqual([])
    expect(out.rows).toEqual([])
    expect(out.essentials).toEqual([])
    expect(out.uncoveredByEssentials).toEqual([])
    expect(out.essentialsCoverAll).toBe(true)
    expect(out.minimal).toBe('')
    expect(out.note).toContain('no minterm to cover')
  })

  it('keeps a don\'t-care-only column even when there is no row to cover', () => {
    const out = coverageTable(['a'], [], [0])
    expect(out.implicants.map((pi) => [pi.term, pi.covers, pi.coversDontCare])).toEqual([['!a', [], [0]]])
    expect(out.rows).toEqual([])
    expect(out.essentials).toEqual([])
    expect(out.note).toContain("cover only don't-care minterms")
    expect(out.note).toContain('no minterm to cover')
  })

  it('reports a tautology as the single column 1', () => {
    const out = coverageTable(['a'], [0, 1], [])
    expect(out.implicants).toEqual([{ term: '1', signature: '-', literals: 0, covers: [0, 1], coversDontCare: [] }])
    expect(out.essentials).toEqual(['1'])
    expect(out.rows).toEqual([
      { minterm: 0, coveredBy: ['1'], coveredByCount: 1, soleCover: true },
      { minterm: 1, coveredBy: ['1'], coveredByCount: 1, soleCover: true },
    ])
    expect(out.minimal).toBe('1')
    expect(out.literalCount).toBe(0)
  })

  it('caps the table at 64 columns and refuses to lay out more', () => {
    expect(MAX_COVERAGE_PRIMES).toBe(64)
    const oddParity = (nVars: number): number[] =>
      Array.from({ length: 2 ** nVars }, (_, m) => m)
        .filter((m) => (m.toString(2).match(/1/g)?.length ?? 0) % 2 === 1)
    const xor7 = coverageTable(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      oddParity(7),
      [],
    )
    expect(xor7.implicants).toHaveLength(64)
    expect(xor7.rows).toHaveLength(64)
    expect(() => coverageTable(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], oddParity(8), [])).toThrow(CoverageTooLargeError)
    try {
      coverageTable(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], oddParity(8), [])
    } catch (error) {
      const tooLarge = error as CoverageTooLargeError
      expect(tooLarge.count).toBe(128)
      expect(tooLarge.limit).toBe(64)
    }
  })

  it('keeps every rendered column true exactly on the cube it claims', () => {
    const cases: [string[], number[], number[]][] = [
      [['a', 'b', 'c'], [3, 5, 6, 7], []],
      [['a', 'b', 'c'], [5, 6, 7], [1, 2]],
      [['a', 'b', 'c', 'd'], [12, 13, 14, 15, 3, 7, 11], []],
    ]
    for (const [vars, on, dc] of cases) {
      const out = coverageTable(vars, on, dc)
      const total = 2 ** vars.length
      for (const pi of out.implicants) {
        const truth: number[] = []
        for (let m = 0; m < total; m += 1) {
          if (pi.term === '1') {
            truth.push(m)
            continue
          }
          const env = new Map<string, boolean>()
          vars.forEach((name, i) => env.set(name, bitsOf(m, vars.length)[i] as boolean))
          if (evaluate(parseExpression(pi.term), env)) truth.push(m)
        }
        expect(truth).toEqual([...pi.covers, ...pi.coversDontCare].sort((a, b) => a - b))
      }
    }
  })
})

describe('logic_cover execute', () => {
  const tools = buildBooleanTools()
  const run = tools.logic_cover.execute as unknown as Exec

  it('returns the table with its rows and essentials', async () => {
    const result = await run({ expr: '((a & b) | (a & c)) | (b & c)' }) as Record<string, unknown>
    assertNoUndefined(result)
    expect(result.valid).toBe(true)
    expect(result.vars).toEqual(['a', 'b', 'c'])
    expect(result.nVars).toBe(3)
    expect(result.minterms).toEqual([3, 5, 6, 7])
    expect(result.dontCares).toEqual([])
    expect((result.primeImplicants as unknown[]).length).toBe(3)
    expect((result.rows as unknown[]).length).toBe(4)
    expect(result.essentialTerms).toEqual(['a & b', 'a & c', 'b & c'])
    expect(result.uncoveredByEssentials).toEqual([])
    expect(result.essentialsCoverAll).toBe(true)
    expect(result.minimal).toBe('a & b | a & c | b & c')
    expect(result.termCount).toBe(3)
    expect(result.literalCount).toBe(6)
    expect(result.exact).toBe(true)
    expect(result.unique).toBe(true)
  })

  it('renders the sole-cover reading and the essential summary', async () => {
    const result = await run({ expr: '((a & b) | (a & c)) | (b & c)' }) as Record<string, unknown>
    const text = (tools.logic_cover.output.render as (args: unknown, value: unknown) => { type: string; text: string }[])({}, result)[0]?.text as string
    expect(text).toContain('prime-implicant coverage of ((a & b) | (a & c)) | (b & c) over a, b, c')
    expect(text).toContain('PI[0] a & b  (2 literal(s))  covers m[6, 7]')
    expect(text).toContain('m3  covered by 1: b & c  <- sole cover, so essential')
    expect(text).toContain('m7  covered by 3: a & b, a & c, b & c')
    expect(text).toContain('essential: a & b, a & c, b & c')
    expect(text).toContain('essentials cover every minterm: yes')
  })

  it('renders the tie case as "no" with the minterms still to cover', async () => {
    const result = await run({ expr: 'a & (b | c)', dontCare: [1, 2] }) as Record<string, unknown>
    assertNoUndefined(result)
    expect(result.essentialsCoverAll).toBe(false)
    expect(result.uncoveredByEssentials).toEqual([5, 6, 7])
    expect(result.essentialTerms).toEqual([])
    expect(result.unique).toBe(false)
    const text = (tools.logic_cover.output.render as (args: unknown, value: unknown) => { type: string; text: string }[])({}, result)[0]?.text as string
    expect(text).toContain('essential: (none)')
    expect(text).toContain('essentials cover every minterm: no (still to cover: m[5, 6, 7])')
    expect(text).toContain('dc[1, 2]')
  })

  it('renders the empty table of a contradiction', async () => {
    const result = await run({ expr: 'a & !a' }) as Record<string, unknown>
    assertNoUndefined(result)
    expect(result.valid).toBe(true)
    expect(result.rows).toEqual([])
    const text = (tools.logic_cover.output.render as (args: unknown, value: unknown) => { type: string; text: string }[])({}, result)[0]?.text as string
    expect(text).toContain('(empty: the function is false on every row)')
    expect(text).toContain('note:')
  })

  it('notes don\'t-cares that are already true in the expression', async () => {
    const result = await run({ expr: 'a & b', dontCare: [3, 0] }) as Record<string, unknown>
    assertNoUndefined(result)
    expect(result.dontCares).toEqual([0, 3])
    expect(result.note).toContain("dontCare minterm(s) 3 are already true")
  })

  it('rejects out-of-range don\'t-care indices', async () => {
    const result = await run({ expr: 'a & b', dontCare: [4] }) as Record<string, unknown>
    expect(result.valid).toBe(false)
    expect(result.error).toContain('invalid dontCare minterm(s) 4')
    expect(result.error).toContain('0..3')
  })

  it('rejects more than eight variables', async () => {
    const result = await run({ expr: 'a & b & c & d & e & f & g & h & i' }) as Record<string, unknown>
    expect(result.valid).toBe(false)
    expect(result.error).toContain('9 variables')
    expect(result.error).toContain('at most 8')
  })

  it('refuses a table wider than the 64-column cap', async () => {
    const result = await run({ expr: 'a ^ b ^ c ^ d ^ e ^ f ^ g ^ h' }) as Record<string, unknown>
    expect(result.valid).toBe(false)
    expect(result.error).toContain('128 prime implicants')
    expect(result.error).toContain('capped at 64')
    expect(result.error).toContain('use logic_minimize')
  })

  it('still lays out the 7-variable xor, which sits exactly at the cap', async () => {
    const result = await run({ expr: 'a ^ b ^ c ^ d ^ e ^ f ^ g' }) as Record<string, unknown>
    assertNoUndefined(result)
    expect(result.valid).toBe(true)
    expect((result.primeImplicants as unknown[]).length).toBe(64)
    expect((result.rows as unknown[]).length).toBe(64)
  })

  it('rejects an empty expression', async () => {
    const result = await run({ expr: '' }) as Record<string, unknown>
    expect(result.valid).toBe(false)
    expect(result.error).toContain('empty')
  })
})
