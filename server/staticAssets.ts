import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * Serves the built files in dist/assets faster:
 * - Their names carry a content hash, so browsers may cache them for a year.
 * - JS and CSS are sent as the .br or .gz copy made at build time when the browser accepts it.
 *
 * Only files found in dist/assets at startup are ever served from here, so a request
 * can't reach anything outside that folder.
 */
export function createStaticAssetMiddleware(distDir: string) {
  const assetsDir = path.join(distDir, 'assets');
  const compressed = new Map<string, { br?: string; gz?: string }>();
  if (fs.existsSync(assetsDir)) {
    for (const name of fs.readdirSync(assetsDir)) {
      const match = /^(.*)\.(br|gz)$/.exec(name);
      if (!match) continue;
      const entry = compressed.get(match[1]) || {};
      entry[match[2] as 'br' | 'gz'] = path.join(assetsDir, name);
      compressed.set(match[1], entry);
    }
  }

  return (req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.path.startsWith('/assets/')) {
      next();
      return;
    }
    res.setHeader('Cache-Control', `public, max-age=${ONE_YEAR_SECONDS}, immutable`);

    const name = req.path.slice('/assets/'.length);
    const variants = name.includes('/') ? undefined : compressed.get(name);
    const type = CONTENT_TYPES[path.extname(name)];
    if (!variants || !type) {
      next();
      return;
    }
    const accept = String(req.headers['accept-encoding'] || '');
    const encoding = variants.br && /\bbr\b/.test(accept) ? 'br' : variants.gz && /\bgzip\b/.test(accept) ? 'gzip' : null;
    res.setHeader('Vary', 'Accept-Encoding');
    if (!encoding) {
      next();
      return;
    }
    const file = encoding === 'br' ? variants.br! : variants.gz!;
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Encoding', encoding);
    res.sendFile(file, { headers: { 'Content-Type': type, 'Content-Encoding': encoding } }, (err) => {
      if (err) next(err);
    });
  };
}
