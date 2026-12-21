import path from 'node:path';

import {
  generateEvalVectorsFiles,
  verifyEvalVectorsFiles,
} from './tajwid-eval';

function parseFlagValue(
  args: readonly string[],
  flag: string,
): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function main(): void {
  const args = process.argv.slice(2);
  const shouldGenerate = args.includes('--generate');
  const shouldVerify = args.includes('--verify');

  if (shouldGenerate && shouldVerify) {
    throw new Error('Pass either --generate or --verify, not both.');
  }

  const cwd = process.cwd();
  const vectorsPath = path.resolve(
    cwd,
    parseFlagValue(args, '--vectors') ?? 'tajwid_eval_vectors.json',
  );
  const sha256Path = path.resolve(
    cwd,
    parseFlagValue(args, '--sha256') ?? 'tajwid_eval_vectors.sha256',
  );

  if (shouldGenerate) {
    const digest = generateEvalVectorsFiles({ vectorsPath, sha256Path });
    console.info(`Generated ${vectorsPath} (sha256=${digest})`);
    return;
  }

  const count = verifyEvalVectorsFiles({ vectorsPath, sha256Path });
  console.info(
    `Verified ${count} Tajwid v2 vectors and SHA-256 pin OK (${path.basename(vectorsPath)}).`,
  );
}

main();
