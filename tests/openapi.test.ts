import { readFileSync } from 'node:fs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createOpenApiDocument, documentedRoutes, successStatus } from '../src/openapi.js';
import { createTestApp } from './support/app.js';

const contract = readFileSync(new URL('../docs/API.md', import.meta.url), 'utf8');
const ACCESS = { public: 'public', optional: 'public or user', user: 'user', admin: 'admin' };

describe('OpenAPI', () => {
  it('says the same as docs/API.md about routes, access, status and type', () => {
    const rows = [...contract.matchAll(/^\| `([A-Z]+ \/\S*)` \| ([\w ]+?) \| (.+) \|$/gm)].map(
      ([, route, access, success = '']) => {
        const [status, page, type] =
          /^(\d{3})(?: (page of )?([A-Z]\w+))?/.exec(success)?.slice(1) ?? [];
        return { route, access, status: Number(status), type: type && (page ?? '') + type };
      },
    );
    const routes = documentedRoutes.map((route) => {
      const { answer } = route;
      const items = (answer?.meta() ? undefined : answer) as
        { shape?: { pagination?: unknown; items?: { element: typeof answer } } } | undefined;
      const id = items?.shape?.pagination
        ? `page of ${String(items.shape.items?.element?.meta()?.id)}`
        : answer?.meta()?.id;
      return {
        route: `${route.method.toUpperCase()} ${route.path}`,
        access: ACCESS[route.access],
        status: successStatus(route),
        type: id,
      };
    });
    const byRoute = (a: { route: string | undefined }, b: { route: string | undefined }) =>
      String(a.route).localeCompare(String(b.route));
    expect(routes.sort(byRoute)).toEqual(rows.sort(byRoute));
  });

  it('gives every operation its own id', () => {
    const ids = documentedRoutes.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('describes requests with the rules that check them', () => {
    const { paths, components } = createOpenApiDocument();
    expect(Object.keys(components?.schemas ?? {})).toContain('Order');
    const register = paths?.['/auth/register']?.post;
    expect(register).toMatchObject({
      operationId: 'register',
      requestBody: {
        content: {
          'application/json': {
            schema: { properties: { password: { minLength: 8, maxLength: 50 } } },
          },
        },
      },
    });
  });

  it('is served as a page and as JSON', async () => {
    const { app } = createTestApp();
    const json = await request(app).get('/docs/openapi.json');
    expect(json.body).toEqual(JSON.parse(JSON.stringify(createOpenApiDocument())));
    const page = await request(app).get('/docs/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('Good Phone API');
    // Everything the page loads comes from this server.
    expect(page.text).not.toMatch(/(src|href)="(https?:)?\/\//);
  });
});
