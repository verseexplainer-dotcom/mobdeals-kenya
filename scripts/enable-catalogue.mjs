// Keep previews and legacy shop deployments on the static routing manifest.
import { readFile, writeFile } from 'node:fs/promises';
if (process.argv.includes('--if-enabled') && process.env.CATALOGUE_ENABLED !== 'true') process.exit(0);
const file = 'dist/_routes.json';
const routes = JSON.parse(await readFile(file,'utf8'));
if (!(await readFile('dist/catalogue-item.html','utf8')).includes('MD_ITEM_NAME')) throw Error('Missing product shell');
routes.include = [...new Set([...routes.include,'/products/*'])];
await writeFile(file, JSON.stringify(routes,null,2)+'\n');
