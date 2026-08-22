import { access, copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';

const source = new URL('../miniprogram/config/env.example.ts', import.meta.url);
const target = new URL('../miniprogram/config/env.local.ts', import.meta.url);

try {
  await access(target, constants.F_OK);
} catch {
  await copyFile(source, target);
}
