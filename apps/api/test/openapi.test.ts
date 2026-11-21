import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUTES, buildOpenApi } from '../src/openapi';
import { app, startApp, stopApp } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

describe('OpenAPI', () => {
  it('documente exactement les routes réellement montées (aucun oubli, aucune route fantôme)', () => {
    const router = (app.getHttpAdapter().getInstance() as { router?: { stack: any[] }; _router?: { stack: any[] } });
    const stack = (router.router ?? router._router)!.stack as any[];
    const real = new Set<string>();
    for (const l of stack) if (l.route) for (const m of Object.keys(l.route.methods)) real.add(`${m} ${l.route.path.replace(/:(\w+)/g, '{$1}')}`);
    const docRoutes = new Set(ROUTES.map((r) => `${r.method} ${r.path}`));
    const apiReal = [...real].filter((r) => r.includes(' /v1/'));
    expect(apiReal.filter((r) => !docRoutes.has(r))).toEqual([]);
    expect([...docRoutes].filter((r) => !real.has(r))).toEqual([]);
  });
  it('le document est valide structurellement : schémas JSON des corps, sécurité, en-tête d’idempotence', () => {
    const doc = buildOpenApi() as any;
    expect(doc.openapi).toBe('3.0.3');
    const purchase = doc.paths['/v1/pro/cards/{id}/purchases'].post;
    expect(purchase.parameters.some((p: any) => p.name === 'Idempotency-Key' && p.required)).toBe(true);
    expect(purchase.security[0]).toHaveProperty('csrf');
    const verify = doc.paths['/v1/auth/otp/verify'].post.requestBody.content['application/json'].schema;
    expect(verify.properties.code.pattern).toMatch(/6/);
    expect(doc.paths['/v1/public/merchants/{slug}'].get.security).toBeUndefined();
  });
  it('est servi sur /docs-json en dehors de la production', async () => {
    const r = await (await import('supertest')).default(app.getHttpServer()).get('/docs-json').expect(200);
    expect(r.body.info.title).toContain('Art Vision');
  });
});
