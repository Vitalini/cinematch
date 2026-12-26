import { readFileSync } from 'node:fs';
import { fromRoot } from '../../../paths.ts';

/** A part of an OpenAPI document: a schema, an operation or the whole. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests check the document at run time
export type Node = { [key: string]: any };

export const readDocument = (): Node => JSON.parse(readFileSync(fromRoot('docs/openapi/public-v1.json'), 'utf8'));

/** The schema a node stands for: the one it refers to, with its own keys on top. */
export function resolved(doc: Node, node: Node): Node {
  if (!node.$ref) return node;
  const { $ref, ...own } = node;
  const target = resolved(doc, $ref.slice(2).split('/').reduce((at: Node, key: string) => at[key], doc));
  const merge = (a: Node, b: Node): Node =>
    Object.fromEntries(Object.keys({ ...a, ...b }).map((key) => [key, key in a && b[key]?.constructor === Object ? merge(a[key], b[key]) : (b[key] ?? a[key])]));
  return merge(target, own);
}

export const jsonSchema = (at: Node): Node => at.content['application/json'].schema;

/** The operations as `[key, operation]`, such as `POST /recommend`. */
export const operations = (doc: Node): Array<[string, Node]> =>
  Object.entries<Node>(doc.paths).flatMap(([path, methods]) => Object.entries<Node>(methods).map(([method, op]): [string, Node] => [`${method.toUpperCase()} ${path}`, op]));

/** The input of an operation as one object schema. */
function requestOf(op: Node): Node {
  if (op.requestBody) return jsonSchema(op.requestBody);
  const given: Node[] = op.parameters;
  return {
    type: 'object',
    properties: Object.fromEntries(given.map((p) => [p.name, { ...p.schema, in: p.in }])),
    required: given.filter((p) => p.required).map((p) => p.name),
  };
}

const WORDS = ['description', 'summary', 'example', 'examples'];

/** What a caller of the frozen document would notice in the current one. An addition is no break. */
export function breaks(frozen: Node, current: Node): string[] {
  const found: string[] = [];
  const compare = (a: Node, b: Node | undefined, isRequest: boolean, at: string): void => {
    if (!b) return void found.push(`${at}: gone`);
    const [was, is] = [resolved(frozen, a), resolved(current, b)];
    for (const key of new Set([...Object.keys(was), ...Object.keys(is)])) {
      if (WORDS.includes(key)) continue;
      const [old, now] = [was[key], is[key]];
      if (key === 'properties') for (const name of Object.keys(old ?? {})) compare(old[name], now?.[name], isRequest, `${at}.${name}`);
      else if (key === 'items') compare(old ?? {}, now, isRequest, `${at}[]`);
      else if (key === 'anyOf' && old?.length === now?.length) old.forEach((option: Node, i: number) => compare(option, now[i], isRequest, at));
      else if (key === 'enum' && old && now) found.push(...old.filter((value: string) => !now.includes(value)).map((value: string) => `${at}: no longer ${value}`));
      else if (key === 'required') {
        // A caller must not have to send more, and must not get less.
        const [less, more]: string[][] = isRequest ? [old ?? [], now ?? []] : [now ?? [], old ?? []];
        found.push(...more!.filter((name) => !less!.includes(name)).map((name) => `${at}.${name}: ${isRequest ? 'now required' : 'no longer always there'}`));
      } else if (JSON.stringify(old) !== JSON.stringify(now)) found.push(`${at}: ${key} was ${JSON.stringify(old)}, is ${JSON.stringify(now)}`);
    }
  };
  const now = Object.fromEntries(operations(current));
  for (const [key, op] of operations(frozen)) {
    if (!now[key]) {
      found.push(`${key}: gone`);
      continue;
    }
    compare(requestOf(op), requestOf(now[key]), true, `${key} request`);
    for (const [status, res] of Object.entries<Node>(op.responses)) {
      const same = now[key].responses[status];
      compare(jsonSchema(res), same && jsonSchema(same), false, `${key} ${status}`);
      found.push(...Object.keys(res.headers ?? {}).filter((header) => !same?.headers?.[header]).map((header) => `${key} ${status}: no ${header}`));
    }
  }
  return found;
}

/** The document without the texts for people. */
export const wordless = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(wordless);
  if (node === null || typeof node !== 'object') return node;
  // A field may have the name of a word, so only a text is left out.
  return Object.fromEntries(Object.entries(node).flatMap(([key, value]) => (WORDS.includes(key) && (typeof value === 'string' || key.startsWith('example')) ? [] : [[key, wordless(value)]])));
};

/** The calls the documentation shows, as a path with its query and the body of a POST. */
export function documentedCalls(): Array<{ from: string; path: string; body?: object }> {
  const examples = operations(readDocument()).flatMap(([key, op]) => {
    const [method, path] = key.split(' /') as [string, string];
    if (method === 'POST') return Object.entries<Node>(op.requestBody.content['application/json'].examples).map(([name, { value }]) => ({ from: `${op.operationId} ${name}`, path, body: value }));
    const query = new URLSearchParams();
    let filled = path;
    for (const { name, in: place, example } of op.parameters as Node[]) {
      if (place === 'path') filled = filled.replace(`{${name}}`, example);
      else if (example != null) query.set(name, String(example));
    }
    return [{ from: op.operationId, path: query.size ? `${filled}?${query}` : filled }];
  });
  /** A page as a shell reads it: the joined lines, with the address of `API=` in its place. */
  const page = (file: string) => {
    const text = readFileSync(fromRoot(file), 'utf8').replaceAll('\\\n', '');
    return text.replaceAll('$API', () => /^API=(.+)$/m.exec(text)![1]!);
  };
  const curls = ['README.md', 'docs/api.md'].flatMap((file) => [...page(file).matchAll(/^curl .*\/api\/public\/v1\/([^'" \n]+)(?:.* -d '([^']+)')?/gm)].map(([, path, body], i) => ({ from: `${file} curl ${i + 1}`, path: path!, ...(body && { body: JSON.parse(body) as object }) })));
  return [...examples, ...curls];
}
