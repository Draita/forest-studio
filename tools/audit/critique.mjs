/*
 * L7 realism critique, tooling stub: collects captures into a numbered round folder and writes the notes template with the auditor prompt. No model calls: the lead (or a reviewer agent he starts) does the looking.
 *   node tools/audit/critique.mjs <captures dir> [--out=shots/critique] [--name=r7]
 *     <captures dir>   any folder of png / jpg (a graph-render capture shots/shots/graph/r1, a capture.js round, shot.py output)
 *     copies them to <out>/rN/<same sub paths> and writes <out>/rN_notes.md   (N = next free number, or --name)
 * The notes file has the blind-audit prompt (same as references/audit.md), a table to fill in per image, and the fix list that goes to a fixer agent. Mix real photos in with
 * tools/audit/batch.py before auditors see the folder (keep the key outside it); this tool only prepares the round.
 */
import { readdirSync, mkdirSync, copyFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find(a => a.startsWith('--' + k + '=')) || '=' + d).split('=')[1];
const src = args.find(a => !a.startsWith('--'));
if (!src || !existsSync(resolve(ROOT, src))) {
 console.error('usage: node tools/audit/critique.mjs <captures dir> [--out=shots/critique] [--name=r7]');
 process.exit(2);
}
const out = resolve(ROOT, opt('out', 'shots/critique'));
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.name.startsWith('_') ? [] : e.isDirectory() ? walk(join(d, e.name)) : /\.(png|jpe?g)$/i.test(e.name) ? [join(d, e.name)] : []));
const base = resolve(ROOT, src);
const files = walk(base);
if (!files.length) {
 console.error('no images in ' + base);
 process.exit(2);
}
mkdirSync(out, { recursive: true });
let n = 1;
while (existsSync(join(out, 'r' + n)) || existsSync(join(out, `r${n}_notes.md`))) n++;
const name = opt('name', 'r' + n);
if (existsSync(join(out, name))) {
 console.error(`${join(out, name)} exists: pick another --name`);
 process.exit(2);
}
for (const f of files) {
 const to = join(out, name, relative(base, f));
 mkdirSync(dirname(to), { recursive: true });
 copyFileSync(f, to);
}
const rel = files.map(f => relative(base, f).replaceAll('\\', '/')).sort();
const md = `# Realism critique ${name}

Captures: ${relative(ROOT, base)} (${files.length} images) copied to ${relative(ROOT, join(out, name))}. Collected ${new Date().toISOString().slice(0, 10)}.
Build under test: (commit hash)

## Auditor prompt (fresh auditor, no project context, same text for every auditor)

> Some images in <batch_dir> are real photos and some are CGI renders. For each say REAL or FAKE, confidence 0-100, and if FAKE list the concrete visual tells (what, where in frame).

Run: blind it first (py tools/audit/batch.py <batch_dir> <key.json> ${relative(ROOT, join(out, name))}/**/*.png assets/local/refs/<part>_*.jpg), key.json outside <batch_dir>.
Gate: one Haiku auditor on close / mid views; only if it says REAL everywhere, 3 Sonnet auditors on every view. A render counts as REAL at confidence >= 80; throw out an audit that calls more than 1 in 4 real photos FAKE.

## Verdicts

| image | auditor 1 | auditor 2 | auditor 3 | tells named |
|---|---|---|---|---|
${rel.map(f => `| ${f} |  |  |  |  |`).join('\n')}

## Ranked tells (by how many auditors named them)

1.
2.
3.

## Fix list (top 1-3 go to a fixer agent that owns only those files; run py tools/claude_pipeline.py local; new randomness must not shift existing seeds)

- [ ]

## Result

pass / fail, next round:
`;
writeFileSync(join(out, `${name}_notes.md`), md);
console.log(`collected ${files.length} images into ${relative(ROOT, join(out, name))}; notes template ${relative(ROOT, join(out, name + '_notes.md'))}`);
