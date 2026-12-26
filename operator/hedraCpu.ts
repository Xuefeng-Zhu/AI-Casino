// This constant, never the user's strategy, is the container entry point.
// The strategy lives in a fresh permission-restricted Deno worker per board.
// The game server only sends JSON, never imports, evals or spawns submitted code.
import { randomUUID } from 'node:crypto';
import type { StrategyDiagnostic } from '../src/heistBenchmark';
import type { StrategyState } from './heistBenchmark';

const image = 'denoland/deno@sha256:680ec22f2d0d183a2eb33bec35370a3177e05eceb71f22795e6b7b881d67ba38';
export const cpuRate = 0.0828;
export const sandboxSeconds = 120;

// Only these labels can reach the author. Worker messages can contain arbitrary
// thrown text, code, paths or instructions. Never include them in the result.
const diagnostics: Record<string, StrategyDiagnostic> = {
  expression: { kind: 'syntax', message: 'SyntaxError: Expression expected' },
  eof: { kind: 'syntax', message: 'SyntaxError: Unexpected end of input' },
  token: { kind: 'syntax', message: 'SyntaxError: Unexpected token' },
  duplicate: { kind: 'syntax', message: 'SyntaxError: Duplicate declaration' },
  syntax: { kind: 'syntax', message: 'SyntaxError: Module could not be parsed' },
  missing: { kind: 'runtime', fault: 'entry', message: 'ReferenceError: Define a function named decide' },
  reference: {
    kind: 'runtime',
    fault: 'reference',
    message: 'ReferenceError: Undefined variable or access before initialization',
  },
  property: { kind: 'runtime', fault: 'property', message: 'TypeError: Cannot read a property of null or undefined' },
  callable: { kind: 'runtime', message: 'TypeError: Value is not a function' },
  iterable: { kind: 'runtime', message: 'TypeError: Value is not iterable' },
  type: { kind: 'runtime', message: 'TypeError: Invalid operation for this value' },
  recursion: { kind: 'runtime', message: 'RangeError: Maximum call stack size exceeded' },
  range: { kind: 'runtime', message: 'RangeError: Value out of range' },
  denied: { kind: 'runtime', message: 'Permission denied. Use only the supplied board and standard JavaScript.' },
  runtime: { kind: 'runtime', message: 'Uncaught strategy exception' },
  timeout: { kind: 'timeout', message: 'Exceeded 2200 ms per board. Bound the search or track visited states.' },
  route: { kind: 'output', fault: 'route', message: 'Return a route array of 1 to 36 integer tiles.' },
  powers: {
    kind: 'output',
    fault: 'powers',
    message: 'Return both cloak and freeze as integer move indices, or 0 when unused.',
  },
};

// Run these fixed patterns inside Hedra. Only a code and optional coordinates
// leave the worker supervisor. Specific matches precede generic error classes.
const errorPatterns = {
  expression: 'expression expected',
  eof: 'unexpected end of input|unexpected eof|unterminated',
  token: 'unexpected token',
  duplicate: 'already been declared|duplicate declaration',
  syntax: 'syntaxerror|module.*could not be parsed',
  missing: 'decide is not defined',
  reference: 'referenceerror|is not defined|before initialization',
  property: 'cannot read propert(?:y|ies) of (?:undefined|null)',
  callable: 'is not a function',
  iterable: 'is not iterable',
  type: 'typeerror',
  recursion: 'maximum call stack size exceeded',
  range: 'rangeerror',
  denied: 'notcapable|permissiondenied|permission denied',
};
const runner = String.raw`
const decode=s=>new TextDecoder().decode(Uint8Array.from(atob(s), c=>c.charCodeAt(0)));
const {code,states,tag}=JSON.parse(decode(Deno.env.get("CASINO_BOARD")));
Deno.env.delete("CASINO_BOARD");
const sources=[code];
for (const name of ["CASINO_DRAFT","CASINO_FIRST"]) {
 const encoded=Deno.env.get(name);
 if(encoded===undefined) continue;
 Deno.env.delete(name);
 sources.push(decode(encoded));
}
const patterns=Object.entries(${JSON.stringify(errorPatterns)}).map(([id,re])=>[id,new RegExp(re,"i")]);
const results=[];
for (const source of sources) {
 const src=new Blob([source,"\nself.onmessage=e=>{const p=decide(e.data); self.postMessage({route:p?.route,cloak:p?.cloak,freeze:p?.freeze})}"],{type:"application/javascript"});
 const url=URL.createObjectURL(src);
 for (const board of states) {
  const start=performance.now();
  const worker=new Worker(url,{type:"module"});
  const result=await new Promise(resolve=>{
    const finish=value=>{clearTimeout(timer);resolve(value)};
    const timer=setTimeout(()=>finish({plan:null,diagnostic:{code:"timeout"}}),2200);
    worker.onerror=e=>{
      e.preventDefault();
      const msg=String(e.message||"").slice(0,768);
      const code=patterns.find(([,re])=>re.test(msg))?.[0]??"runtime";
      const pos=msg.match(/blob:[^\s]+?:(\d+):(\d+)\b/);
      const line=e.lineno||Number(pos?.[1]);
      const column=e.colno||Number(pos?.[2]);
      finish({plan:null,diagnostic:{code,line,column}});
    };
    worker.onmessage=e=>{
      const p=e.data;
      if (!Array.isArray(p?.route)||!p.route.length||p.route.length>36||!p.route.every(Number.isSafeInteger))
        return finish({plan:null,diagnostic:{code:"route"}});
      if (![p.cloak,p.freeze].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=36))
        return finish({plan:null,diagnostic:{code:"powers"}});
      finish({plan:{route:p.route,cloak:p.cloak,freeze:p.freeze}});
    };
    worker.postMessage(board);
  });
  worker.terminate();
  results.push({...result,ms:Math.max(1,Math.round(performance.now()-start))});
 }
 URL.revokeObjectURL(url);
}
console.log(tag+JSON.stringify(results));
`;

export function sandboxTask(code: string, states: StrategyState[], seat = 1, draft?: string, first?: string) {
  if (draft === undefined && first !== undefined) throw Error('Missing sandbox reference');
  const nonce = randomUUID().replaceAll('-', '');
  const tag = 'CASINO_' + nonce + ':';
  const input = Buffer.from(JSON.stringify({ code, states, tag })).toString('base64');
  const env = {
    CASINO_BOARD: input,
    ...(draft === undefined ? {} : { CASINO_DRAFT: Buffer.from(draft).toString('base64') }),
    ...(first === undefined ? {} : { CASINO_FIRST: Buffer.from(first).toString('base64') }),
  };
  if (Object.values(env).some((value) => value.length > 32500)) throw Error('Sandbox input too large');
  const body = {
    name: `casino-s${seat}-${nonce.slice(0, 22)}`,
    image,
    resources: { cpu: 1, memory_gb: 2 },
    ttl_seconds: sandboxSeconds,
    restart: 'never',
    command: [
      'deno',
      'run',
      '--no-config',
      '--no-lock',
      '--cached-only',
      '--no-remote',
      '--no-npm',
      '--no-prompt',
      '--deny-import',
      '--deny-net',
      '--deny-ffi',
      '--deny-read',
      '--deny-write',
      '--deny-run',
      '--deny-sys',
      '--allow-env=CASINO_BOARD,CASINO_DRAFT,CASINO_FIRST',
      'data:application/javascript;base64,' + Buffer.from(runner).toString('base64'),
    ],
    env,
  };
  return { body, tag, count: states.length * (first !== undefined ? 3 : draft !== undefined ? 2 : 1) };
}

function readDiagnostic(value: unknown): StrategyDiagnostic | undefined {
  if (!value || typeof value !== 'object') return;
  const { code, line, column } = value as Record<string, unknown>;
  if (typeof code !== 'string' || !Object.hasOwn(diagnostics, code)) return;
  const known = diagnostics[code];
  const result = { ...known };
  const coordinate = (n: unknown): n is number =>
    typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 12288;
  if ((known.kind === 'syntax' || known.kind === 'runtime') && coordinate(line)) {
    result.line = line;
    if (coordinate(column)) result.column = column;
  }
  return result;
}

export function readSimulation(log: unknown, tag: string, count: number) {
  if (typeof log !== 'string' || log.length > 65536) throw Error('Invalid CPU log');
  const line = log.split(/\r?\n/).find((l) => l.includes(tag));
  if (!line) return;
  let result;
  try {
    result = JSON.parse(line.slice(line.indexOf(tag) + tag.length));
  } catch {
    throw Error('Invalid CPU result');
  }
  if (!Array.isArray(result) || result.length !== count) throw Error('Invalid CPU result');
  return result.map((item) => {
    if (
      !item ||
      typeof item !== 'object' ||
      !('plan' in item) ||
      !Number.isSafeInteger(item.ms) ||
      item.ms < 1 ||
      item.ms > 120000
    )
      throw Error('Invalid CPU result');
    const diagnostic = item.plan === null && readDiagnostic(item.diagnostic);
    return { plan: item.plan as unknown, ms: item.ms as number, ...(diagnostic ? { diagnostic } : {}) };
  });
}
