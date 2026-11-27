import fg, { type Options, type Pattern } from 'fast-glob';

const slashes = (pattern: string | string[]): string | string[] =>
  typeof pattern === 'string'
    ? pattern.replace(/\\/g, '/')
    : pattern.map(p => p.replace(/\\/g, '/'));

export function glob(source: Pattern | Pattern[], options?: Options): Promise<string[]> {
  return fg(slashes(source), {
    absolute: true,
    ignore: ['**/node_modules/**'],
    ...options,
  });
}
