/**
 * Tool definitions for dsh-boolean: eight boolean-algebra tools via defineTool.
 *   truth_table        — full truth table + minterm/maxterm summary + canonical DNF/CNF
 *   logic_eval         — evaluate an expression under one complete assignment
 *   logic_equiv        — equivalence check of two expressions over all rows
 *   logic_convert      — canonical conversion: nnf / dnf / cnf / nand / nor
 *   logic_minimize     — minimum sum-of-products (Quine–McCluskey), with don't-cares
 *   logic_minimize_pos — minimum product-of-sums (the same engine on the complement)
 *   logic_kmap         — Karnaugh-map layout of a function plus the cells each cover term circles
 *   logic_cover        — prime-implicant coverage table: which columns cover each minterm, and why that makes an implicant essential
 *
 * @module dsh-boolean/tools
 */
import { defineTool } from '@deepseek-ai/dsh-tools';
import { BooleanParseError, MAX_TABLE_VARS, cnfFromMaxterms, dnfFromMinterms, evaluate, expressionVars, nandForm, norForm, parseExpression, render, toNnf, truthTable, } from "./boolean.js";
import { kmapLayout, MAX_KMAP_VARS, renderKmapText } from "./kmap.js";
import { CoverageTooLargeError, coverageTable, MAX_COVERAGE_PRIMES } from "./cover.js";
import { evaluatePos, minimizeFunction, minimizePosFunction, } from "./minimize.js";
const CONVERT_OPS = ['nnf', 'dnf', 'cnf', 'nand', 'nor'];
const EXPR_DOC = 'Operators (precedence high to low): NOT !/not/¬, AND &/and/∧, XOR ^/xor/⊕, OR |/or/∨, IMPLIES ->/=>/→, IFF <->/<=>/↔. '
    + 'Variables are single letters a-z; use parentheses () to group. Binary operators are left-associative.';
function tryParse(expr) {
    if (expr.length === 0)
        return { ok: false, error: 'expression is empty' };
    if (expr.length > 512)
        return { ok: false, error: `expression too long (${expr.length} chars, limit 512)` };
    try {
        return { ok: true, node: parseExpression(expr) };
    }
    catch (error) {
        const message = error instanceof BooleanParseError ? error.message : error.message;
        return { ok: false, error: message };
    }
}
/** Validate single-letter variable names, dedupe, sort. */
function normalizeVarList(raw, label) {
    const seen = new Set();
    const out = [];
    for (const item of raw) {
        const name = item.trim().toLowerCase();
        if (!/^[a-z]$/.test(name)) {
            return { ok: false, error: `invalid variable name '${item}' in ${label}: variables are single letters a-z` };
        }
        if (!seen.has(name)) {
            seen.add(name);
            out.push(name);
        }
    }
    out.sort();
    return { ok: true, vars: out };
}
function tableVars(node, explicit) {
    const detected = expressionVars(node);
    let vars = detected;
    if (explicit !== undefined && explicit.length > 0) {
        const normalized = normalizeVarList(explicit, 'vars');
        if (!normalized.ok)
            return normalized;
        for (const name of normalized.vars) {
            if (!detected.includes(name))
                detected.push(name);
        }
        detected.sort();
        vars = detected;
    }
    if (vars.length > MAX_TABLE_VARS) {
        return {
            ok: false,
            error: `expression involves ${vars.length} variables (${vars.join(', ')}); truth-table tools support at most ${MAX_TABLE_VARS} (2^${MAX_TABLE_VARS} = 256 rows)`,
        };
    }
    return { ok: true, vars };
}
function renderTruthTable(value) {
    const result = value;
    if (!result.valid)
        return `truth_table failed: ${result.error}`;
    const lines = [];
    lines.push(`truth table of ${result.expr} over ${result.vars?.join(', ')} (${result.nRows} rows):`);
    for (const row of result.rows) {
        const bits = result.vars.map((v) => (row.assignment[v] ? '1' : '0')).join('');
        lines.push(`  m${row.index} (${bits}) ${row.result ? '1' : '0'}`);
    }
    lines.push(`minterms m[${result.minterms?.join(', ')}] -> DNF ${result.dnf}; maxterms M[${result.maxterms?.join(', ')}] -> CNF ${result.cnf}`);
    const note = result.note === undefined ? '' : `\n  note: ${result.note}`;
    return lines.join('\n') + note;
}
function renderEval(value) {
    const result = value;
    if (!result.valid)
        return `logic_eval failed: ${result.error}`;
    const envText = Object.entries(result.assignment)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');
    return `${result.expr} with ${envText} = ${result.result}`;
}
function renderEquiv(value) {
    const result = value;
    if (!result.valid)
        return `logic_equiv failed: ${result.error}`;
    if (result.equivalent)
        return `equivalent: ${result.exprA} == ${result.exprB} (all ${result.nRows} rows agree)`;
    const cx = result.counterexample;
    const cxText = cx === undefined
        ? ''
        : ` counterexample m${cx.index}: ${Object.entries(cx.assignment)
            .map(([k, v]) => `${k}=${v}`)
            .join(', ')} (a=${cx.a}, b=${cx.b})`;
    return `not equivalent: ${result.exprA} and ${result.exprB} differ on ${result.differingRows}/${result.nRows} rows.${cxText}`;
}
function renderConvert(value) {
    const result = value;
    if (!result.valid)
        return `logic_convert failed: ${result.error}`;
    const note = result.note === undefined ? '' : `\n  note: ${result.note}`;
    return `${result.operation} of ${result.input}:\n  ${result.output}${note}`;
}
function renderMinimize(value) {
    const result = value;
    if (!result.valid)
        return `logic_minimize failed: ${result.error}`;
    const minimal = result.minimal;
    const shown = minimal.length === 0 ? '(empty: the function is false on every row)' : minimal;
    const lines = [];
    lines.push(`minimal SOP of ${result.expr} over ${result.vars.join(', ')}: ${shown}`);
    lines.push(`  ${result.termCount} term(s), ${result.literalCount} literal(s)`
        + ` (${result.exact ? 'proven minimum' : 'best found'}, ${result.unique ? 'unique' : 'a tie was resolved'})`);
    const implicants = result.primeImplicants;
    if (implicants.length > 0) {
        const parts = implicants.map((pi) => {
            const dc = pi.coversDontCare.length === 0 ? '' : ` dc[${pi.coversDontCare.join(', ')}]`;
            return `${pi.term} m[${pi.covers.join(', ')}]${dc}`;
        });
        lines.push(`  prime implicants: ${parts.join('; ')}`);
    }
    const essentials = result.essentialTerms;
    if (essentials.length > 0)
        lines.push(`  essential: ${essentials.join(', ')}`);
    const note = result.note === undefined ? '' : `\n  note: ${result.note}`;
    return lines.join('\n') + note;
}
function renderMinimizePos(value) {
    const result = value;
    if (!result.valid)
        return `logic_minimize_pos failed: ${result.error}`;
    const vars = result.vars;
    const lines = [];
    lines.push(`minimal POS of ${result.expr} over ${vars.join(', ')}: ${result.minimal}`);
    lines.push(`  ${result.termCount} sum term(s), ${result.literalCount} literal(s)`
        + ` (${result.exact ? 'proven minimum' : 'best found'}, ${result.unique ? 'unique' : 'a tie was resolved'})`);
    lines.push(`  zeros m[${result.zeroMinterms.join(', ')}]`
        + (result.dontCares === undefined || result.dontCares.length === 0
            ? ''
            : ` dc[${result.dontCares.join(', ')}]`));
    const implicates = (result.primeImplicates ?? []);
    if (implicates.length > 0) {
        const parts = implicates.map((term) => {
            const dc = term.falseOnDontCare.length === 0 ? '' : ` dc[${term.falseOnDontCare.join(', ')}]`;
            return `${term.sum} m[${term.falseOn.join(', ')}]${dc}`;
        });
        lines.push(`  prime implicates: ${parts.join('; ')}`);
    }
    const essentials = result.essentialTerms;
    if (essentials.length > 0)
        lines.push(`  essential: ${essentials.join(', ')}`);
    lines.push(`  agrees with the truth table on every non-don't-care row: ${result.matchesTruthTable === true ? 'yes' : 'NO'}`);
    const note = result.note === undefined ? '' : `\n  note: ${result.note}`;
    return lines.join('\n') + note;
}
function renderCover(value) {
    const result = value;
    if (!result.valid)
        return `logic_cover failed: ${result.error}`;
    const vars = result.vars;
    const lines = [];
    const minimal = result.minimal;
    const shown = minimal.length === 0 ? '(empty: the function is false on every row)' : minimal;
    lines.push(`prime-implicant coverage of ${result.expr} over ${vars.join(', ')}: ${shown}`);
    lines.push(`  minterms m[${result.minterms.join(', ')}]`
        + ((result.dontCares ?? []).length === 0 ? '' : ` dc[${result.dontCares.join(', ')}]`));
    const implicants = (result.primeImplicants ?? []);
    implicants.forEach((pi, index) => {
        const dc = pi.coversDontCare.length === 0 ? '' : ` dc[${pi.coversDontCare.join(', ')}]`;
        lines.push(`  PI[${index}] ${pi.term}  (${pi.literals} literal(s))  covers m[${pi.covers.join(', ')}]${dc}`);
    });
    for (const row of (result.rows ?? [])) {
        const tag = row.soleCover ? '  <- sole cover, so essential' : '';
        lines.push(`  m${row.minterm}  covered by ${row.coveredByCount}: ${row.coveredBy.join(', ')}${tag}`);
    }
    const essentials = result.essentialTerms;
    lines.push(`  essential: ${essentials.length === 0 ? '(none)' : essentials.join(', ')}`);
    const uncovered = result.uncoveredByEssentials;
    lines.push(`  essentials cover every minterm: ${result.essentialsCoverAll === true ? 'yes' : `no (still to cover: m[${uncovered.join(', ')}])`}`);
    const note = result.note === undefined ? '' : `\n  note: ${result.note}`;
    return lines.join('\n') + note;
}
/** Build all seven boolean tool definitions. */
export function buildBooleanTools() {
    const truth_table = defineTool({
        name: 'truth_table',
        description: 'Build the full truth table of a boolean expression: every assignment row with the result, minterm and '
            + 'maxterm indices, tautology/contradiction/satisfiability flags, and the canonical DNF and CNF strings. '
            + EXPR_DOC
            + ' The optional vars parameter adds extra columns to the table (single letters). '
            + 'At most 8 variables (256 rows). Use this instead of enumerating rows by hand.',
        parameters: {
            expr: { type: 'string', required: true, description: 'Boolean expression, e.g. "(a & b) | (!a & c)".' },
            vars: {
                type: 'array',
                items: { type: 'string' },
                description: 'Optional extra variables to include as columns, e.g. ["d"]. Defaults to the variables of expr.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    valid: { type: 'boolean', required: true },
                    error: { type: 'string' },
                    expr: { type: 'string' },
                    vars: { type: 'array', items: { type: 'string' } },
                    nVars: { type: 'number' },
                    nRows: { type: 'number' },
                    rows: {
                        type: 'array',
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                index: { type: 'number', required: true },
                                assignment: { type: 'object', additionalProperties: true, required: true },
                                result: { type: 'boolean', required: true },
                            },
                        },
                    },
                    trueCount: { type: 'number' },
                    falseCount: { type: 'number' },
                    minterms: { type: 'array', items: { type: 'number' } },
                    maxterms: { type: 'array', items: { type: 'number' } },
                    isTautology: { type: 'boolean' },
                    isContradiction: { type: 'boolean' },
                    isSatisfiable: { type: 'boolean' },
                    dnf: { type: 'string' },
                    cnf: { type: 'string' },
                    note: { type: 'string' },
                },
            },
            render: (_args, value) => [{ type: 'text', text: renderTruthTable(value) }],
        },
        async execute(args) {
            const parsed = tryParse(args.expr);
            if (!parsed.ok)
                return { valid: false, error: parsed.error };
            const tv = tableVars(parsed.node, args.vars);
            if (!tv.ok)
                return { valid: false, error: tv.error };
            const table = truthTable(parsed.node, tv.vars);
            const rows = table.rows.map((row) => ({ index: row.index, assignment: row.assignment, result: row.result }));
            const minterms = table.minterms;
            const maxterms = table.maxterms;
            const isContradiction = minterms.length === 0;
            const isTautology = maxterms.length === 0;
            const dnf = dnfFromMinterms(minterms, tv.vars);
            const cnf = cnfFromMaxterms(maxterms, tv.vars);
            const out = {
                valid: true,
                expr: args.expr,
                vars: tv.vars,
                nVars: tv.vars.length,
                nRows: rows.length,
                rows,
                trueCount: minterms.length,
                falseCount: maxterms.length,
                minterms,
                maxterms,
                isTautology,
                isContradiction,
                isSatisfiable: minterms.length > 0,
                dnf,
                cnf,
            };
            if (isTautology)
                out.note = 'tautology: the expression is true on every row; its CNF is empty';
            if (isContradiction)
                out.note = 'contradiction: the expression is false on every row; its DNF is empty';
            return out;
        },
    });
    const logic_eval = defineTool({
        name: 'logic_eval',
        description: 'Evaluate a boolean expression under one complete assignment. Every variable of the expression must be listed '
            + 'exactly once, either in trueVars (set to true) or in falseVars (set to false); extra listed variables are '
            + 'ignored. ' + EXPR_DOC
            + ' Use this to check a single row instead of printing a whole truth table.',
        parameters: {
            expr: { type: 'string', required: true, description: 'Boolean expression, e.g. "a -> (b | c)".' },
            trueVars: {
                type: 'array',
                items: { type: 'string' },
                description: 'Variables to assign true, e.g. ["a"]. All expression variables must be covered by trueVars + falseVars.',
            },
            falseVars: {
                type: 'array',
                items: { type: 'string' },
                description: 'Variables to assign false, e.g. ["b", "c"]. All expression variables must be covered by trueVars + falseVars.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    valid: { type: 'boolean', required: true },
                    error: { type: 'string' },
                    expr: { type: 'string' },
                    result: { type: 'boolean' },
                    vars: { type: 'array', items: { type: 'string' } },
                    assignment: { type: 'object', additionalProperties: true },
                    missingVars: { type: 'array', items: { type: 'string' } },
                },
            },
            render: (_args, value) => [{ type: 'text', text: renderEval(value) }],
        },
        async execute(args) {
            const parsed = tryParse(args.expr);
            if (!parsed.ok)
                return { valid: false, error: parsed.error };
            const truth = args.trueVars === undefined ? [] : args.trueVars;
            const falsity = args.falseVars === undefined ? [] : args.falseVars;
            const trueNorm = normalizeVarList(truth, 'trueVars');
            if (!trueNorm.ok)
                return { valid: false, error: trueNorm.error };
            const falseNorm = normalizeVarList(falsity, 'falseVars');
            if (!falseNorm.ok)
                return { valid: false, error: falseNorm.error };
            const overlap = trueNorm.vars.filter((v) => falseNorm.vars.includes(v));
            if (overlap.length > 0) {
                return { valid: false, error: `variable(s) listed in both trueVars and falseVars: ${overlap.join(', ')}` };
            }
            const vars = expressionVars(parsed.node);
            const missing = vars.filter((v) => !trueNorm.vars.includes(v) && !falseNorm.vars.includes(v));
            if (missing.length > 0) {
                const out = { valid: false, error: `missing assignment for variable(s): ${missing.join(', ')}` };
                out.missingVars = missing;
                return out;
            }
            const env = {};
            for (const v of trueNorm.vars)
                env[v] = true;
            for (const v of falseNorm.vars)
                env[v] = false;
            const result = evaluate(parsed.node, new Map(Object.entries(env)));
            const used = {};
            for (const v of vars)
                used[v] = env[v];
            return { valid: true, expr: args.expr, result, vars, assignment: used };
        },
    });
    const logic_equiv = defineTool({
        name: 'logic_equiv',
        description: 'Check whether two boolean expressions are logically equivalent by comparing all rows of their combined truth '
            + 'table (at most 8 variables). Returns how many rows differ and one concrete counterexample assignment when '
            + 'they are not equivalent. ' + EXPR_DOC
            + ' Use this to verify identities such as De Morgan or distributive rewrites.',
        parameters: {
            exprA: { type: 'string', required: true, description: 'First boolean expression, e.g. "!(a & b)".' },
            exprB: { type: 'string', required: true, description: 'Second boolean expression, e.g. "!a | !b".' },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    valid: { type: 'boolean', required: true },
                    error: { type: 'string' },
                    exprA: { type: 'string' },
                    exprB: { type: 'string' },
                    equivalent: { type: 'boolean' },
                    vars: { type: 'array', items: { type: 'string' } },
                    nRows: { type: 'number' },
                    differingRows: { type: 'number' },
                    counterexample: {
                        type: 'object',
                        additionalProperties: false,
                        properties: {
                            index: { type: 'number', required: true },
                            assignment: { type: 'object', additionalProperties: true, required: true },
                            a: { type: 'boolean', required: true },
                            b: { type: 'boolean', required: true },
                        },
                    },
                },
            },
            render: (_args, value) => [{ type: 'text', text: renderEquiv(value) }],
        },
        async execute(args) {
            const a = tryParse(args.exprA);
            if (!a.ok)
                return { valid: false, error: `exprA: ${a.error}` };
            const b = tryParse(args.exprB);
            if (!b.ok)
                return { valid: false, error: `exprB: ${b.error}` };
            const varsA = expressionVars(a.node);
            const varsB = expressionVars(b.node);
            const union = [...new Set([...varsA, ...varsB])].sort();
            if (union.length > MAX_TABLE_VARS) {
                return {
                    valid: false,
                    error: `the two expressions involve ${union.length} variables together (${union.join(', ')}); logic_equiv supports at most ${MAX_TABLE_VARS}`,
                };
            }
            const tableA = truthTable(a.node, union);
            const tableB = truthTable(b.node, union);
            const differing = [];
            for (let i = 0; i < tableA.rows.length; i += 1) {
                const rowA = tableA.rows[i];
                const rowB = tableB.rows[i];
                if (rowA.result !== rowB.result)
                    differing.push(rowA);
            }
            const out = {
                valid: true,
                exprA: args.exprA,
                exprB: args.exprB,
                equivalent: differing.length === 0,
                vars: union,
                nRows: tableA.rows.length,
                differingRows: differing.length,
            };
            if (differing.length > 0) {
                const first = differing[0];
                out.counterexample = { index: first.index, assignment: first.assignment, a: first.result, b: !first.result };
            }
            return out;
        },
    });
    const logic_convert = defineTool({
        name: 'logic_convert',
        description: 'Convert a boolean expression into a canonical form: nnf (negation normal form, NOT pushed down to variables), '
            + 'dnf (disjunctive normal form, OR of AND terms), cnf (conjunctive normal form, AND of OR clauses), '
            + 'nand (a network using only NAND gates), or nor (a network using only NOR gates). DNF and CNF come from the '
            + 'truth table, so they are limited to 8 variables; nnf/nand/nor are structural and unlimited. '
            + 'Gate outputs use function-call syntax: NAND(a,b), NOR(a,b), with NOT(x) written as NAND(x,x) or NOR(x,x). '
            + EXPR_DOC
            + ' Use this when you need a canonical form or a single-gate implementation of an expression.',
        parameters: {
            expr: { type: 'string', required: true, description: 'Boolean expression, e.g. "a xor b".' },
            operation: {
                type: 'string',
                enum: [...CONVERT_OPS],
                required: true,
                description: 'Target form: nnf, dnf, cnf, nand, or nor.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    valid: { type: 'boolean', required: true },
                    error: { type: 'string' },
                    operation: { type: 'string' },
                    input: { type: 'string' },
                    output: { type: 'string' },
                    note: { type: 'string' },
                },
            },
            render: (_args, value) => [{ type: 'text', text: renderConvert(value) }],
        },
        async execute(args) {
            const parsed = tryParse(args.expr);
            if (!parsed.ok)
                return { valid: false, error: parsed.error };
            const op = args.operation;
            if (op === 'nnf')
                return { valid: true, operation: op, input: args.expr, output: render(toNnf(parsed.node)) };
            if (op === 'nand')
                return { valid: true, operation: op, input: args.expr, output: nandForm(parsed.node) };
            if (op === 'nor')
                return { valid: true, operation: op, input: args.expr, output: norForm(parsed.node) };
            const tv = tableVars(parsed.node);
            if (!tv.ok)
                return { valid: false, error: tv.error };
            const table = truthTable(parsed.node, tv.vars);
            const out = { valid: true, operation: op, input: args.expr };
            if (op === 'dnf') {
                const dnf = dnfFromMinterms(table.minterms, tv.vars);
                out.output = dnf;
                if (dnf.length === 0)
                    out.note = 'expression is a contradiction: the DNF over these variables is empty';
                return out;
            }
            const cnf = cnfFromMaxterms(table.maxterms, tv.vars);
            out.output = cnf;
            if (cnf.length === 0)
                out.note = 'expression is a tautology: the CNF over these variables is empty';
            return out;
        },
    });
    const logic_minimize = defineTool({
        name: 'logic_minimize',
        description: 'Reduce a boolean expression to a minimum sum of products (Quine–McCluskey): the prime implicants, the '
            + 'essential ones, and a cover of minimum term count (ties broken by fewest literals). Optional dontCare '
            + 'minterm indices are treated as "may be 0 or 1", which is how a cover gets smaller than the canonical DNF: '
            + 'with dontCare [6, 7] the term "a & !b" over a,b,c collapses to "a". '
            + 'Minterm indices use the same numbering as truth_table (vars[0] is the most significant bit). '
            + EXPR_DOC
            + ' At most 8 variables. Returns "" for a function that is false on every row and "1" when the cover is the '
            + 'constant 1. Use this when you need the smallest SOP rather than the canonical one.',
        parameters: {
            expr: { type: 'string', required: true, description: 'Boolean expression, e.g. "a & b | a & !b".' },
            dontCare: {
                type: 'array',
                items: { type: 'number' },
                description: 'Optional minterm indices that may be 0 or 1 (same numbering as truth_table), e.g. [6, 7]. '
                    + 'Minterms already true are harmless. Omit for exact minimization of the expression alone.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    valid: { type: 'boolean', required: true },
                    error: { type: 'string' },
                    expr: { type: 'string' },
                    vars: { type: 'array', items: { type: 'string' } },
                    nVars: { type: 'number' },
                    minterms: { type: 'array', items: { type: 'number' } },
                    dontCares: { type: 'array', items: { type: 'number' } },
                    primeImplicants: {
                        type: 'array',
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                term: { type: 'string', required: true },
                                signature: { type: 'string', required: true },
                                literals: { type: 'number', required: true },
                                covers: { type: 'array', items: { type: 'number' }, required: true },
                                coversDontCare: { type: 'array', items: { type: 'number' }, required: true },
                            },
                        },
                    },
                    essentialTerms: { type: 'array', items: { type: 'string' } },
                    coverTerms: { type: 'array', items: { type: 'string' } },
                    minimal: { type: 'string' },
                    termCount: { type: 'number' },
                    literalCount: { type: 'number' },
                    exact: { type: 'boolean' },
                    unique: { type: 'boolean' },
                    note: { type: 'string' },
                },
            },
            render: (_args, value) => [{ type: 'text', text: renderMinimize(value) }],
        },
        async execute(args) {
            const parsed = tryParse(args.expr);
            if (!parsed.ok)
                return { valid: false, error: parsed.error };
            const detected = expressionVars(parsed.node);
            if (detected.length > MAX_TABLE_VARS) {
                return {
                    valid: false,
                    error: `expression involves ${detected.length} variables (${detected.join(', ')}); logic_minimize supports at most ${MAX_TABLE_VARS}`,
                };
            }
            const total = 2 ** detected.length;
            const requested = args.dontCare === undefined ? [] : args.dontCare;
            const bad = requested.filter((m) => !Number.isInteger(m) || m < 0 || m >= total);
            if (bad.length > 0) {
                return {
                    valid: false,
                    error: `invalid dontCare minterm(s) ${bad.join(', ')}: expected integers in 0..${total - 1} (${detected.length} variables)`,
                };
            }
            const dcSet = [...new Set(requested)].sort((a, b) => a - b);
            const table = truthTable(parsed.node, detected);
            const outcome = minimizeFunction(detected, table.minterms, dcSet);
            const notes = [];
            if (outcome.note !== undefined)
                notes.push(outcome.note);
            const alreadyTrue = dcSet.filter((m) => table.minterms.includes(m));
            if (alreadyTrue.length > 0) {
                notes.push(`dontCare minterm(s) ${alreadyTrue.join(', ')} are already true in the expression; don't-cares only widen the cover where the expression is false`);
            }
            const out = {
                valid: true,
                expr: args.expr,
                vars: detected,
                nVars: detected.length,
                minterms: table.minterms,
                dontCares: dcSet,
                primeImplicants: outcome.implicants.map((pi) => ({
                    term: pi.term,
                    signature: pi.signature,
                    literals: pi.literals,
                    covers: pi.covers,
                    coversDontCare: pi.coversDontCare,
                })),
                essentialTerms: outcome.essentials,
                coverTerms: outcome.selected.map((item) => item.term),
                minimal: outcome.minimal,
                termCount: outcome.termCount,
                literalCount: outcome.literalCount,
                exact: outcome.exact,
                unique: outcome.unique,
            };
            if (notes.length > 0)
                out.note = notes.join('; ');
            return out;
        },
    });
    const logic_minimize_pos = defineTool({
        name: 'logic_minimize_pos',
        description: 'Reduce a boolean expression to a minimum product of sums — the other canonical shape, and the one a '
            + 'NAND/NOR gate network falls out of. Every answer is a product of clauses such as "(a | !b)": each '
            + 'clause is false on exactly one cube of the function, and the clauses together equal the function. '
            + 'How it is derived: the minimum sum of products of the complement ¬F (true exactly where F is false) '
            + 'is computed with the same Quine–McCluskey engine, then each product term becomes one clause by '
            + 'De Morgan — a variable the product fixed to 1 appears negated in the clause, so the clause costs the '
            + 'same number of literals. Optional dontCare minterm indices may be 0 or 1 and can only shrink the '
            + 'answer on rows where the function is not already true (a don\'t-care that is true stays true). '
            + 'Minterm indices use the same numbering as truth_table (vars[0] is the most significant bit). '
            + EXPR_DOC
            + ' At most 8 variables. Returns "1" for a tautology (the empty product) and "0" for a contradiction. '
            + 'The answer is re-evaluated against the truth table on every non-don\'t-care row and reported as '
            + 'matchesTruthTable, so a wrong clause cannot pass silently. '
            + 'Use this when the required form is a product of sums rather than a sum of products.',
        parameters: {
            expr: { type: 'string', required: true, description: 'Boolean expression, e.g. "a & b | !a & c".' },
            dontCare: {
                type: 'array',
                items: { type: 'number' },
                description: 'Optional minterm indices that may be 0 or 1 (same numbering as truth_table), e.g. [6, 7]. '
                    + 'They widen what a clause is allowed to exclude. Omit for exact minimization of the expression alone.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    valid: { type: 'boolean', required: true },
                    error: { type: 'string' },
                    expr: { type: 'string' },
                    vars: { type: 'array', items: { type: 'string' } },
                    nVars: { type: 'number' },
                    minterms: { type: 'array', items: { type: 'number' } },
                    zeroMinterms: { type: 'array', items: { type: 'number' } },
                    dontCares: { type: 'array', items: { type: 'number' } },
                    primeImplicates: {
                        type: 'array',
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                sum: { type: 'string', required: true },
                                signature: { type: 'string', required: true },
                                literals: { type: 'number', required: true },
                                falseOn: { type: 'array', items: { type: 'number' }, required: true },
                                falseOnDontCare: { type: 'array', items: { type: 'number' }, required: true },
                            },
                        },
                    },
                    essentialTerms: { type: 'array', items: { type: 'string' } },
                    coverTerms: { type: 'array', items: { type: 'string' } },
                    minimal: { type: 'string' },
                    termCount: { type: 'number' },
                    literalCount: { type: 'number' },
                    exact: { type: 'boolean' },
                    unique: { type: 'boolean' },
                    matchesTruthTable: { type: 'boolean' },
                    note: { type: 'string' },
                },
            },
            render: (_args, value) => [{ type: 'text', text: renderMinimizePos(value) }],
        },
        async execute(args) {
            const parsed = tryParse(args.expr);
            if (!parsed.ok)
                return { valid: false, error: parsed.error };
            const detected = expressionVars(parsed.node);
            if (detected.length > MAX_TABLE_VARS) {
                return {
                    valid: false,
                    error: `expression involves ${detected.length} variables (${detected.join(', ')}); logic_minimize_pos supports at most ${MAX_TABLE_VARS}`,
                };
            }
            const total = 2 ** detected.length;
            const requested = args.dontCare === undefined ? [] : args.dontCare;
            const bad = requested.filter((m) => !Number.isInteger(m) || m < 0 || m >= total);
            if (bad.length > 0) {
                return {
                    valid: false,
                    error: `invalid dontCare minterm(s) ${bad.join(', ')}: expected integers in 0..${total - 1} (${detected.length} variables)`,
                };
            }
            const table = truthTable(parsed.node, detected);
            const onSet = new Set(table.minterms);
            const zeros = [];
            for (let m = 0; m < total; m += 1)
                if (!onSet.has(m))
                    zeros.push(m);
            const dcSet = [...new Set(requested)].sort((a, b) => a - b);
            const dcEffective = dcSet.filter((m) => !onSet.has(m));
            const outcome = minimizePosFunction(detected, zeros, dcEffective);
            let matchesTruthTable = true;
            for (let m = 0; m < total; m += 1) {
                if (dcEffective.includes(m))
                    continue;
                const got = evaluatePos(outcome.selected, m, detected.length);
                if (got !== onSet.has(m)) {
                    matchesTruthTable = false;
                    break;
                }
            }
            const notes = [];
            if (outcome.note !== undefined)
                notes.push(outcome.note);
            const droppedTrue = dcSet.filter((m) => onSet.has(m));
            if (droppedTrue.length > 0) {
                notes.push(`dontCare minterm(s) ${droppedTrue.join(', ')} are true in the expression, so no clause may exclude them; they were ignored`);
            }
            const out = {
                valid: true,
                expr: args.expr,
                vars: detected,
                nVars: detected.length,
                minterms: table.minterms,
                zeroMinterms: zeros,
                dontCares: dcEffective,
                primeImplicates: outcome.terms,
                essentialTerms: outcome.essentials,
                coverTerms: outcome.selected.map((term) => term.sum),
                minimal: outcome.minimal,
                termCount: outcome.termCount,
                literalCount: outcome.literalCount,
                exact: outcome.exact,
                unique: outcome.unique,
                matchesTruthTable,
            };
            if (notes.length > 0)
                out.note = notes.join('; ');
            return out;
        },
    });
    const logic_kmap = defineTool({
        name: 'logic_kmap',
        description: 'Lay a boolean function out as a Karnaugh map and show which cells each minimal-cover term circles. '
            + 'Cells are addressed by two Gray-coded axes, so neighbouring cells (including across the map edges) differ '
            + 'in exactly one variable — that is what lets a group of adjacent 1s collapse into one product term. '
            + 'The map axes follow the variable count: 1 variable = one row of 2, 2 variables = 1 × 2, 3 variables = '
            + '1 row of 2 (row) × 4 columns, 4 variables = 2 rows × 4 columns. Every group reports its cells as '
            + 'row/column/minterm coordinates, whether it is essential, and whether it wraps around an edge. '
            + 'Cells are 1 (must be true), x (don\'t-care, optional) or 0. '
            + 'At most 4 variables — larger functions are not readable on a map grid; use logic_minimize for those. '
            + 'Minterm indices use the same numbering as truth_table (vars[0] is the most significant bit). '
            + EXPR_DOC
            + ' Use this when you need to show or check a manual grouping rather than just the final expression.',
        parameters: {
            expr: { type: 'string', required: true, description: 'Boolean expression, e.g. "a & !b | a & c".' },
            dontCare: {
                type: 'array',
                items: { type: 'number' },
                description: 'Optional minterm indices that may be 0 or 1 (same numbering as truth_table), e.g. [6, 7]. '
                    + 'They are drawn as x cells and can be circled to make a group larger.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    valid: { type: 'boolean', required: true },
                    error: { type: 'string' },
                    expr: { type: 'string' },
                    vars: { type: 'array', items: { type: 'string' } },
                    nVars: { type: 'number' },
                    rowVars: { type: 'array', items: { type: 'string' } },
                    colVars: { type: 'array', items: { type: 'string' } },
                    columnLabels: { type: 'array', items: { type: 'string' } },
                    rows: {
                        type: 'array',
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                label: { type: 'string', required: true },
                                cells: {
                                    type: 'array',
                                    required: true,
                                    items: {
                                        type: 'object',
                                        additionalProperties: false,
                                        properties: {
                                            minterm: { type: 'number', required: true },
                                            value: { type: 'string', required: true },
                                        },
                                    },
                                },
                            },
                        },
                    },
                    groups: {
                        type: 'array',
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                term: { type: 'string', required: true },
                                signature: { type: 'string', required: true },
                                literals: { type: 'number', required: true },
                                essential: { type: 'boolean', required: true },
                                wraps: { type: 'boolean', required: true },
                                cells: {
                                    type: 'array',
                                    required: true,
                                    items: {
                                        type: 'object',
                                        additionalProperties: false,
                                        properties: {
                                            row: { type: 'number', required: true },
                                            col: { type: 'number', required: true },
                                            minterm: { type: 'number', required: true },
                                        },
                                    },
                                },
                            },
                        },
                    },
                    minterms: { type: 'array', items: { type: 'number' } },
                    dontCares: { type: 'array', items: { type: 'number' } },
                    minimal: { type: 'string' },
                    termCount: { type: 'number' },
                    literalCount: { type: 'number' },
                    map: { type: 'string' },
                    note: { type: 'string' },
                },
            },
            render: (_args, value) => {
                const result = value;
                if (!result.valid)
                    return [{ type: 'text', text: `logic_kmap failed: ${result.error}` }];
                const body = result.map;
                const note = result.note === undefined ? '' : `\nnote: ${result.note}`;
                return [{ type: 'text', text: body + note }];
            },
        },
        async execute(args) {
            const parsed = tryParse(args.expr);
            if (!parsed.ok)
                return { valid: false, error: parsed.error };
            const detected = expressionVars(parsed.node);
            if (detected.length > MAX_KMAP_VARS) {
                return {
                    valid: false,
                    error: `expression involves ${detected.length} variables (${detected.join(', ')}); logic_kmap lays out at most ${MAX_KMAP_VARS} (a 5+ variable map is not a readable grid) — use logic_minimize for that function`,
                };
            }
            const total = 2 ** detected.length;
            const requested = args.dontCare === undefined ? [] : args.dontCare;
            const bad = requested.filter((m) => !Number.isInteger(m) || m < 0 || m >= total);
            if (bad.length > 0) {
                return {
                    valid: false,
                    error: `invalid dontCare minterm(s) ${bad.join(', ')}: expected integers in 0..${total - 1} (${detected.length} variables)`,
                };
            }
            const dcSet = [...new Set(requested)].sort((a, b) => a - b);
            const table = truthTable(parsed.node, detected);
            const outcome = minimizeFunction(detected, table.minterms, dcSet);
            const layout = kmapLayout(detected, table.minterms, dcSet, outcome.selected, outcome.essentials);
            const notes = [];
            if (outcome.note !== undefined)
                notes.push(outcome.note);
            const alreadyTrue = dcSet.filter((m) => table.minterms.includes(m));
            if (alreadyTrue.length > 0) {
                notes.push(`dontCare minterm(s) ${alreadyTrue.join(', ')} are already true in the expression, so they are drawn as 1 rather than x`);
            }
            const out = {
                valid: true,
                expr: args.expr,
                vars: detected,
                nVars: detected.length,
                rowVars: layout.rowVars,
                colVars: layout.colVars,
                columnLabels: layout.columnLabels,
                rows: layout.rows,
                groups: layout.groups,
                minterms: table.minterms,
                dontCares: dcSet,
                minimal: outcome.minimal,
                termCount: outcome.termCount,
                literalCount: outcome.literalCount,
                map: renderKmapText(layout, args.expr, outcome.minimal),
            };
            if (notes.length > 0)
                out.note = notes.join('; ');
            return out;
        },
    });
    const logic_cover = defineTool({
        name: 'logic_cover',
        description: 'Draw the prime-implicant coverage table of a boolean function — the matrix you fill in by hand when '
            + 'learning Quine–McCluskey: one row per minterm that must be 1, one column per prime implicant, a row '
            + 'list of the columns that can cover it. Reading it answers the two questions the minimized answer hides: '
            + 'which implicants are essential (exactly those that are the only cover of some minterm) and whether '
            + 'those essentials already cover the whole on-set — if not, the remaining minterms are where a tie has to '
            + 'be broken, and the columns that can cover only don\'t-care minterms are listed as such rather than '
            + 'silently dropped. The table itself does not depend on the search budget: the prime-implicant set is '
            + 'exhaustive over the care set, so exact=false only means the reported minimum cover is the best found. '
            + 'Optional dontCare minterm indices may be 0 or 1. '
            + 'Minterm indices use the same numbering as truth_table (vars[0] is the most significant bit). '
            + EXPR_DOC
            + ' At most 8 variables, and at most 64 prime implicants (a wider matrix stops being readable — use '
            + 'logic_minimize for those functions). A contradiction has an empty table; a tautology has the single '
            + 'column "1". Use this to show or check a coverage table, not to get the final expression.',
        parameters: {
            expr: { type: 'string', required: true, description: 'Boolean expression, e.g. "a & b | a & !b".' },
            dontCare: {
                type: 'array',
                items: { type: 'number' },
                description: 'Optional minterm indices that may be 0 or 1 (same numbering as truth_table), e.g. [6, 7]. '
                    + 'They widen the care set, so an implicant may cover them; minterms already true are harmless.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    valid: { type: 'boolean', required: true },
                    error: { type: 'string' },
                    expr: { type: 'string' },
                    vars: { type: 'array', items: { type: 'string' } },
                    nVars: { type: 'number' },
                    minterms: { type: 'array', items: { type: 'number' } },
                    dontCares: { type: 'array', items: { type: 'number' } },
                    primeImplicants: {
                        type: 'array',
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                term: { type: 'string', required: true },
                                signature: { type: 'string', required: true },
                                literals: { type: 'number', required: true },
                                covers: { type: 'array', items: { type: 'number' }, required: true },
                                coversDontCare: { type: 'array', items: { type: 'number' }, required: true },
                            },
                        },
                    },
                    rows: {
                        type: 'array',
                        items: {
                            type: 'object',
                            additionalProperties: false,
                            properties: {
                                minterm: { type: 'number', required: true },
                                coveredBy: { type: 'array', items: { type: 'string' }, required: true },
                                coveredByCount: { type: 'number', required: true },
                                soleCover: { type: 'boolean', required: true },
                            },
                        },
                    },
                    essentialTerms: { type: 'array', items: { type: 'string' } },
                    uncoveredByEssentials: { type: 'array', items: { type: 'number' } },
                    essentialsCoverAll: { type: 'boolean' },
                    minimal: { type: 'string' },
                    termCount: { type: 'number' },
                    literalCount: { type: 'number' },
                    exact: { type: 'boolean' },
                    unique: { type: 'boolean' },
                    note: { type: 'string' },
                },
            },
            render: (_args, value) => [{ type: 'text', text: renderCover(value) }],
        },
        async execute(args) {
            const parsed = tryParse(args.expr);
            if (!parsed.ok)
                return { valid: false, error: parsed.error };
            const detected = expressionVars(parsed.node);
            if (detected.length > MAX_TABLE_VARS) {
                return {
                    valid: false,
                    error: `expression involves ${detected.length} variables (${detected.join(', ')}); logic_cover supports at most ${MAX_TABLE_VARS}`,
                };
            }
            const total = 2 ** detected.length;
            const requested = args.dontCare === undefined ? [] : args.dontCare;
            const bad = requested.filter((m) => !Number.isInteger(m) || m < 0 || m >= total);
            if (bad.length > 0) {
                return {
                    valid: false,
                    error: `invalid dontCare minterm(s) ${bad.join(', ')}: expected integers in 0..${total - 1} (${detected.length} variables)`,
                };
            }
            const dcSet = [...new Set(requested)].sort((a, b) => a - b);
            const table = truthTable(parsed.node, detected);
            let outcome;
            try {
                outcome = coverageTable(detected, table.minterms, dcSet);
            }
            catch (error) {
                if (error instanceof CoverageTooLargeError) {
                    return {
                        valid: false,
                        error: `${error.message} — the matrix stops being a readable table; use logic_minimize (which returns `
                            + 'every prime implicant without laying them out) or split the function',
                    };
                }
                throw error;
            }
            const notes = [];
            if (outcome.note !== undefined)
                notes.push(outcome.note);
            const alreadyTrue = dcSet.filter((m) => table.minterms.includes(m));
            if (alreadyTrue.length > 0) {
                notes.push(`dontCare minterm(s) ${alreadyTrue.join(', ')} are already true in the expression; don't-cares only widen the cover where the expression is false`);
            }
            const out = {
                valid: true,
                expr: args.expr,
                vars: detected,
                nVars: detected.length,
                minterms: table.minterms,
                dontCares: dcSet,
                primeImplicants: outcome.implicants,
                rows: outcome.rows,
                essentialTerms: outcome.essentials,
                uncoveredByEssentials: outcome.uncoveredByEssentials,
                essentialsCoverAll: outcome.essentialsCoverAll,
                minimal: outcome.minimal,
                termCount: outcome.termCount,
                literalCount: outcome.literalCount,
                exact: outcome.exact,
                unique: outcome.unique,
            };
            if (notes.length > 0)
                out.note = notes.join('; ');
            return out;
        },
    });
    return {
        truth_table,
        logic_eval,
        logic_equiv,
        logic_convert,
        logic_minimize,
        logic_minimize_pos,
        logic_kmap,
        logic_cover,
    };
}
//# sourceMappingURL=tools.js.map