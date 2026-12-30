import type { z } from 'zod';
import type { ErrorCode } from './errors.js';

/** What a client has to know about one route. `src/openapi.ts` turns these into OpenAPI. */
export interface RouteDoc {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** As Express writes it, without the version: `/orders/:id`. */
  path: string;
  /** `optional` works without a token, but may answer differently with one. */
  access: 'public' | 'optional' | 'user' | 'admin';
  summary: string;
  query?: z.ZodObject;
  headers?: z.ZodObject;
  body?: z.ZodType;
  /** The route takes an image as form data, alone or beside the body. */
  image?: 'required' | 'optional';
  /** Left out when the route answers 204 and nothing more. */
  answer?: z.ZodType;
  /** The route answers with a CSV file in place of JSON. */
  csv?: true;
  /** The route stays open and sends server-sent events, each with this as its data. */
  stream?: z.ZodType;
  /** The status that goes with `answer`, 200 unless said otherwise. */
  status?: 200 | 201;
  /** The error codes of its own. The ones that follow from the fields above are added. */
  errors?: ErrorCode[];
}

/** The routes of a module by operation id, which client generators turn into method names. */
export type ModuleDocs = Record<string, RouteDoc>;
