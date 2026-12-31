import { existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.txt', '.map']);

export function staticHandler(distDir: string): (req: Request) => Promise<Response> {
  const root = resolve(distDir);
  const gz = new Map<string, Uint8Array>();

  const send = async (file: string, rel: string, req: Request): Promise<Response> => {
    const st = statSync(file);
    const ext = extname(file).toLowerCase();
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const hashed = rel.startsWith('assets/');
    const headers = new Headers({
      'content-type': TYPES[ext] ?? 'application/octet-stream',
      etag,
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
    let body: Uint8Array = new Uint8Array(await Bun.file(file).arrayBuffer());
    if (COMPRESSIBLE.has(ext) && body.length > 512 && /\bgzip\b/.test(req.headers.get('accept-encoding') ?? '')) {
      let z = gz.get(file + etag);
      if (!z) {
        z = gzipSync(body);
        gz.set(file + etag, z);
      }
      body = z;
      headers.set('content-encoding', 'gzip');
    }
    headers.append('vary', 'accept-encoding');
    headers.set('content-length', String(body.length));
    if (req.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(body as unknown as ArrayBuffer, { status: 200, headers });
  };

  return async (req) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('method not allowed', { status: 405 });
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url).pathname);
    } catch {
      return new Response('bad request', { status: 400 });
    }
    if (pathname.includes('\0')) return new Response('bad request', { status: 400 });
    const rel = normalize(pathname).replace(/^[\\/]+/, '');
    const abs = resolve(join(root, rel));
    if (abs !== root && !abs.startsWith(root + sep)) return new Response('not found', { status: 404 });
    if (rel !== '' && existsSync(abs) && statSync(abs).isFile()) return send(abs, rel.split(sep).join('/'), req);
    const last = pathname.split('/').pop() ?? '';
    if (last.includes('.')) return new Response('not found', { status: 404 }); // a missing file, not an app route
    const index = join(root, 'index.html');
    if (!existsSync(index)) return new Response('not built: run npm run build', { status: 503 });
    return send(index, 'index.html', req);
  };
}
