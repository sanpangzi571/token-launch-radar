// Launch Radar entry point (Node 22, standard library only).
//
// Reads the sealed snapshot (--input <file|dir>, default /input/snapshot.json),
// scores every protocol that records no token with the model in lib/model.ts,
// and writes the run's outputs:
//   board.json    the ranked board the gate checks
//   data.js       the same board, as the dashboard's data file
//   dashboard/    a copy of this repository's dashboard/
//   screenshots/  a copy of this repository's screenshots/
//   dossier.json  buildDossier from vendor/makefun-board.ts, written last
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output.
// The program is deterministic: two runs over the same snapshot write the
// same bytes. Nothing here reads the clock or the network.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

function argument(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const at = args.indexOf(`--${name}`);
  if (at >= 0 && args[at + 1] !== undefined) return args[at + 1]!;
  const joined = args.find((a) => a.startsWith(`--${name}=`));
  return joined === undefined ? fallback : joined.slice(name.length + 3);
}

const inputArg = argument('input', '/input');
const inputPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputPath)) {
  process.stderr.write(`launch radar: no snapshot at ${inputPath} (pass --input <snapshot.json|directory>)\n`);
  process.exit(2);
}
const outputDir = argument('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`launch radar: refusing to write a board the gate would refuse: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
const boardRows = board.map((row) => ({
  slug: row.slug,
  name: row.name,
  rank: row.rank,
  implied_value_usd: row.implied_value_usd,
  farm_steps: row.farm_steps,
  category: row.category,
  tvl_usd: row.tvl_usd,
  watchlist: row.watchlist,
}));
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: boardRows })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

function copyFlat(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const source = join(from, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(to, name));
    copied.push(name);
  }
  return copied;
}

const pageFiles = copyFlat(join(root, 'dashboard'), join(outputDir, 'dashboard'));
const shots = copyFlat(join(root, 'screenshots'), join(outputDir, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  process.stderr.write(`launch radar: screenshots/ holds ${shots.length} images; the gate wants 3 to 4\n`);
  process.exit(1);
}

writeFileSync(
  join(outputDir, 'dossier.json'),
  buildDossier(outputDir, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const watchlistRows = board.filter((row) => row.watchlist).length;
process.stdout.write(
  `launch radar: ${snapshot.protocols.length} protocols read, ${radar.tokenised_count} already tokenised (comparables), ` +
    `${board.length} pre-token rows ranked, ${watchlistRows}/${snapshot.watchlist.length} watchlist covered\n` +
    `launch radar: wrote board.json, data.js, dashboard/ (${pageFiles.length} files), screenshots/ (${shots.length} images), dossier.json\n`,
);
