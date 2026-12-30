import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { ERROR_CODES, type ErrorCode } from './lib/errors.js';
import type { ModuleDocs, RouteDoc } from './lib/route-doc.js';
import { accountDocs } from './modules/account/openapi.js';
import { addressDocs } from './modules/addresses/openapi.js';
import { authDocs } from './modules/auth/openapi.js';
import { passwordResetDocs } from './modules/password-reset/openapi.js';
import { cartDocs } from './modules/cart/openapi.js';
import { chatDocs } from './modules/chat/openapi.js';
import { customerDocs } from './modules/customers/openapi.js';
import { discountDocs } from './modules/discounts/openapi.js';
import { favouriteDocs } from './modules/favourites/openapi.js';
import { orderDocs } from './modules/orders/openapi.js';
import { productDocs } from './modules/products/openapi.js';
import { reviewDocs } from './modules/reviews/openapi.js';
import { stockAlertDocs } from './modules/stock-alerts/openapi.js';
import { statsDocs } from './modules/stats/openapi.js';

const GROUPS: Record<string, ModuleDocs> = {
  Auth: { ...authDocs, ...passwordResetDocs },
  Profile: accountDocs,
  Products: productDocs,
  Reviews: reviewDocs,
  Favourites: favouriteDocs,
  'Stock alerts': stockAlertDocs,
  Cart: cartDocs,
  Addresses: addressDocs,
  Orders: orderDocs,
  Discounts: discountDocs,
  Customers: customerDocs,
  Chat: chatDocs,
  Stats: statsDocs,
};

export interface DocumentedRoute extends RouteDoc {
  id: string;
  tag: string;
}

export const documentedRoutes: DocumentedRoute[] = Object.entries(GROUPS).flatMap(([tag, docs]) =>
  Object.entries(docs).map(([id, route]) => ({ ...route, id, tag })),
);

export const successStatus = ({ answer, csv, status = 200, stream }: RouteDoc) =>
  (answer ?? csv ?? stream) ? status : 204;

const errorStatuses = Object.entries(ERROR_CODES) as [string, readonly ErrorCode[]][];

/** Every error code that a route can answer with. */
export function errorCodes(route: RouteDoc): ErrorCode[] {
  const { access, body, headers, image, path, query, errors = [] } = route;
  const codes: ErrorCode[] = ['INTERNAL_ERROR', ...errors];
  if (body ?? headers ?? query) codes.push('VALIDATION_ERROR');
  if (body) codes.push('INVALID_JSON', 'INVALID_BODY', 'BODY_TOO_LARGE');
  if (image) codes.push('INVALID_UPLOAD', 'FILE_TOO_LARGE');
  if (path.includes(':')) codes.push('INVALID_URL');
  if (access !== 'public') codes.push('UNAUTHORIZED', 'TOKEN_EXPIRED');
  if (access === 'admin') codes.push('FORBIDDEN');
  return codes;
}

const errorSchema = z
  .object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      details: z.array(z.object({ field: z.string(), message: z.string() })),
    }),
  })
  .meta({ id: 'Error' });

function errorResponses(route: RouteDoc) {
  const codes = errorCodes(route);
  return Object.fromEntries(
    errorStatuses
      .map(([status, all]) => [status, all.filter((code) => codes.includes(code))] as const)
      .filter(([, possible]) => possible.length > 0)
      .map(([status, possible]) => [
        status,
        {
          description: possible.join(', '),
          content: { 'application/json': { schema: errorSchema } },
        },
      ]),
  );
}

function requestBody({ body, image }: RouteDoc) {
  if (!body && !image) return {};
  const file = z.string().meta({
    description: 'JPEG, PNG or WebP, at most 5 MB',
    format: 'binary',
  });
  const form = z.object({
    ...(body && { data: z.string().meta({ description: 'The JSON body, as text' }) }),
    image: image === 'required' ? file : file.optional(),
  });
  return {
    body: {
      required: true,
      content: {
        ...(body && { 'application/json': { schema: body } }),
        ...(image && { 'multipart/form-data': { schema: form } }),
      },
    },
  };
}

function success({ answer, csv, stream }: RouteDoc) {
  if (csv) return { description: 'A file', content: { 'text/csv': { schema: z.string() } } };
  if (stream) {
    return {
      description: 'Events named `message`, with this as JSON in `data`, until either side closes',
      content: { 'text/event-stream': { schema: stream } },
    };
  }
  if (!answer) return { description: 'Done, with nothing to say' };
  return { description: 'Done', content: { 'application/json': { schema: answer } } };
}

function pathParams(path: string) {
  const names = [...path.matchAll(/:(\w+)/g)].map(([, name = '']) => name);
  if (names.length === 0) return {};
  return { params: z.object(Object.fromEntries(names.map((name) => [name, z.string()]))) };
}

/** The OpenAPI description of the API, made from the schemas that also check the requests. */
export function createOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  const token = registry.registerComponent('securitySchemes', 'accessToken', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  const security = {
    public: [],
    optional: [{}, { [token.name]: [] }],
    user: [{ [token.name]: [] }],
    admin: [{ [token.name]: [] }],
  };

  for (const route of documentedRoutes) {
    const { access, headers, id, method, path, query, summary, tag } = route;
    registry.registerPath({
      method,
      path: path.replace(/:(\w+)/g, '{$1}'),
      operationId: id,
      tags: [tag],
      summary: access === 'admin' ? `${summary} (admin)` : summary,
      security: security[access],
      request: {
        ...pathParams(path),
        ...(query && { query }),
        ...(headers && { headers }),
        ...requestBody(route),
      },
      responses: {
        [successStatus(route)]: success(route),
        ...errorResponses(route),
      },
    });
  }

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Good Phone API',
      version: '1',
      description: 'The rules behind the routes are in docs/API.md of the repository.',
    },
    servers: [{ url: '/api/v1' }],
    tags: Object.keys(GROUPS).map((name) => ({ name })),
  });
}
