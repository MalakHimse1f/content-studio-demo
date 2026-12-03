import path from 'node:path';

export function inside(root: string, file: string): boolean {
  const fold = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const relative = path.relative(fold(root), fold(file));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}
