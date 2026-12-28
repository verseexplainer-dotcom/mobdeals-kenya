import { copyFile, cp, mkdir } from 'node:fs/promises';
const target = 'output/admin';
await mkdir(target, { recursive: true });
await cp('admin/public', target, { recursive: true });
await copyFile('public/images/landing/mobdeals.webp', target + '/mobdeals.webp');
await copyFile('public/favicon.ico', target + '/favicon.ico');
await copyFile('node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2', target + '/dm.woff2');
