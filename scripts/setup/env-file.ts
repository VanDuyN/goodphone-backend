import { randomBytes } from 'node:crypto';

/** Fills an empty `JWT_SECRET=` line, or adds one. Every other line stays as it is. */
export function withSecret(envFile: string): string {
  const line = `JWT_SECRET=${randomBytes(48).toString('hex')}`;
  if (/^JWT_SECRET=.*\S/m.test(envFile)) return envFile;
  if (/^JWT_SECRET=/m.test(envFile)) return envFile.replace(/^JWT_SECRET=.*$/m, line);
  return `${envFile.trimEnd()}\n${line}\n`;
}
