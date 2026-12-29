import type { Express, Response } from 'express';
import type { z } from 'zod';
import { documentedRoutes, errorCodes, successStatus } from '../../src/openapi.js';

const API = '/api/v1';
const problems: string[] = [];

const routes = documentedRoutes
  .map((route) => ({
    ...route,
    pattern: new RegExp(`^${API}${route.path.replace(/:\w+/g, '[^/]+')}/?$`),
  }))
  // `/products/home` has to be tried before `/products/:id`.
  .sort((a, b) => Number(a.path.includes(':')) - Number(b.path.includes(':')));

/** What is wrong with an answer, compared to the OpenAPI description. */
function compare(method: string, url: string, status: number, body: unknown): string | undefined {
  const path = url.split('?')[0] ?? '';
  const route = routes.find((r) => r.method === method.toLowerCase() && r.pattern.test(path));
  if (!route) return undefined;
  if (status >= 400) {
    const { code } = (body as { error: { code: never } }).error;
    return errorCodes(route).includes(code) ? undefined : `${route.id} may answer ${code}`;
  }
  if (status !== successStatus(route) || !route.answer) return `${route.id} answers ${status}`;
  return compareBody(route.id, route.answer, body);
}

function compareBody(id: string, schema: z.ZodType, body: unknown): string | undefined {
  // Undefined fields are left out of the JSON, so they are compared as the client sees them.
  const seen: unknown = JSON.parse(JSON.stringify(body));
  const { success, data, error } = schema.safeParse(seen);
  if (!success) return `${id} answers with another shape: ${error.message}`;
  // Zod drops the fields that a schema does not name.
  const same = sorted(data) === sorted(seen);
  return same ? undefined : `${id} answers with fields that are not described: ${sorted(seen)}`;
}

const sorted = (value: unknown) =>
  JSON.stringify(value, (_key, part: unknown) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  );

/** Compares every JSON answer of a test app with the description. `setup.ts` reports the rest. */
export function checkAnswers(app: Express): Express {
  const { json } = app.response;
  app.response.json = function (this: Response, body: unknown) {
    const problem = compare(this.req.method, this.req.originalUrl, this.statusCode, body);
    if (problem) problems.push(problem);
    return json.call(this, body);
  };
  return app;
}

export const takeProblems = () => problems.splice(0);
