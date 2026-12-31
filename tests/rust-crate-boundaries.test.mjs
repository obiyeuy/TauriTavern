import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const checker = path.join(root, 'scripts/check-rust-crate-boundaries.mjs');

test('Rust boundary CLI preserves the actual Cargo spawn failure and exits unsuccessfully', async t => {
    const emptyBin = await mkdtemp(path.join(tmpdir(), 'tt-boundary-spawn-'));
    t.after(() => rm(emptyBin, { recursive: true, force: true }));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'path'));
    env.PATH = emptyBin;
    const result = spawnSync(process.execPath, [checker], {
        cwd: root, env, encoding: 'utf8', timeout: 10_000,
    });

    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /\bENOENT\b/, 'The diagnostic must retain the missing executable error');
    assert.match(result.stderr, /\bcargo\b/, 'The diagnostic must identify the failing executable');
});
