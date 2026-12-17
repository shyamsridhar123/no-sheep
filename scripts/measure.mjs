import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MiB = 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

// Only the controller-pinned owner module is executable. Parse the data in its
// own realm: no host Map, process, loader or network globals. This is defense
// in depth for trusted calculations, not a sandbox for running target code.
// Only the fixed bootstrap can write the result pipe (fd 3). Any stdout or stderr blocks.
const bootstrap = `
  import { readFileSync, writeFileSync } from 'node:fs';
  import { constants, createContext, SourceTextModule } from 'node:vm';
  const context = createContext(constants.DONT_CONTEXTIFY, {
    codeGeneration: { strings: false, wasm: false },
  });
  delete context.console; // The default VM console silently discards noise.
  const { source, files, question } = context.JSON.parse(readFileSync(0, 'utf8'));
  const snapshot = new context.Map(files);
  const owner = new SourceTextModule(source, { context });
  await owner.link(() => { throw Error(); });
  await owner.evaluate();
  const { measure, alternative } = owner.namespace;
  const text = value => typeof value === 'string' && value.isWellFormed();
  if (question !== undefined) {
    const value = await alternative(question, snapshot.get(question.path));
    if (!text(value)) throw Error();
    writeFileSync(3, '=' + value); // Empty text is a result; an empty pipe is not.
  } else {
    const result = await measure(snapshot);
    const ids = Reflect.ownKeys(result);
    const proto = Object.getPrototypeOf(result);
    if (!ids.length || (proto !== null && proto !== context.Object.prototype)) throw Error();
    // JSON.stringify alone can omit failed checks or call a custom toJSON.
    const observations = Object.create(null);
    for (const id of ids) {
      const { enumerable, value } = Object.getOwnPropertyDescriptor(result, id);
      if (!text(id) || !id.trim() || !enumerable || !text(value)) throw Error();
      observations[id] = value;
    }
    writeFileSync(3, JSON.stringify(observations));
  }
`;

function request(source, files, question) {
  if (!(files instanceof Map)) throw Error();
  if (question !== undefined && (!Object.hasOwn(question, 'path') || !files.has(question.path))) throw Error();
  // Limit the snapshot before copying it, then count escapes and framing on the wire.
  let bytes = 0;
  function count(text, cap) {
    if (typeof text !== 'string' || text.length > cap || !text.isWellFormed()) throw Error();
    const size = Buffer.byteLength(text);
    bytes += size;
    if (size > cap || bytes > 8 * MiB) throw Error();
  }
  count(source, MiB);
  const entries = [];
  for (const [path, blob] of files) {
    count(path, 8 * MiB);
    if (blob !== null) count(blob, 2 * MiB);
    entries.push([path, blob]);
  }
  const input = JSON.stringify({ source, files: entries, question });
  if (Buffer.byteLength(input) > 8 * MiB) throw Error();
  return input;
}

// Node 24. UTF-8 limits: 1 MiB owner, 2 MiB/blob, 8 MiB request JSON,
// 1 MiB observation JSON or 2 MiB alternative plus its one-byte marker.
// The five-second process limit includes startup; 128 MiB caps V8 old space, not RSS.
export function trial(source, files, question, timeoutMs = 5_000) {
  try {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5_000) throw Error();
    const input = request(source, files, question);
    const cwd = mkdtempSync(join(realpathSync(tmpdir()), 'no-sheep-trial-'));
    let run;
    try {
      run = spawnSync(process.execPath, ['--permission', '--max-old-space-size=128',
        '--experimental-vm-modules', '--disable-warning=ExperimentalWarning', '--unhandled-rejections=strict',
        '--input-type=module', '--eval', bootstrap], {
        // Node can propagate coverage into children even with an explicit env.
        cwd, env: { NODE_V8_COVERAGE: '' }, windowsHide: true, input, stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
        timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: question === undefined ? MiB : 2 * MiB + 1,
      });
    } finally { rmdirSync(cwd); }
    if (run.error) throw run.error;
    if (run.signal || run.status !== 0 || run.stdout.length || run.stderr.length) throw Error();
    const output = utf8.decode(run.output[3]);
    if (question === undefined) return JSON.parse(output);
    if (!output.startsWith('=')) throw Error();
    return output.slice(1);
  } catch (error) {
    // Never propagate diagnostics, source excerpts, observations or parser errors.
    const code = error?.code === 'ETIMEDOUT' ? 'ETIMEDOUT' : 'measurement_failed';
    throw Object.assign(Error('Measurement failed'), { code });
  }
}
