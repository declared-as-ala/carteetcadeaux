import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildOpenApi } from './openapi';

writeFileSync(join(__dirname, '..', '..', '..', 'docs', 'openapi.json'), JSON.stringify(buildOpenApi(), null, 2));
console.log('docs/openapi.json généré');
