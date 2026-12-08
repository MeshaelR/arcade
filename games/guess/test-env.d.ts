// The games project compiles without Node types; the word-list tests read data-src/ and tools/ files.
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
}
interface ImportMeta {
  readonly dirname: string;
}
