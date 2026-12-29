import { Router, type Request } from 'express';
import { badRequest } from '../../lib/errors.js';
import type { AuthGuards } from '../../middleware/auth.js';
import { imageUpload, readDataPart } from '../../middleware/upload.js';
import {
  createProductSchema,
  homeSchema,
  listProductsSchema,
  updateProductSchema,
} from './schemas.js';
import type { ProductService } from './service.js';

function requireFile(req: Request): Buffer {
  if (!req.file) throw badRequest('INVALID_UPLOAD', 'Send the file in a part named "image"');
  return req.file.buffer;
}

export function productRoutes(products: ProductService): Router {
  const router = Router();

  router.get('/products', (req, res) => {
    res.json(products.list(listProductsSchema.parse(req.query)));
  });

  router.get('/products/home', (req, res) => {
    res.json(products.home(homeSchema.parse(req.query).limit));
  });

  router.get('/products/:id', (req, res) => {
    res.json(products.get(req.params.id));
  });

  router.get('/brands', (_req, res) => {
    res.json(products.brands());
  });

  return router;
}

export function adminProductRoutes(products: ProductService, guards: AuthGuards): Router {
  const router = Router();
  // The guard runs before the upload, so strangers cannot make the server buffer files.
  router.use(guards.requireAdmin);

  router.post('/', imageUpload, async (req, res) => {
    const data = readDataPart(req.body, Boolean(req.is('multipart/form-data')));
    res.status(201).json(await products.create(createProductSchema.parse(data), req.file?.buffer));
  });

  router.patch('/:id', (req, res) => {
    res.json(products.update(req.params.id, updateProductSchema.parse(req.body)));
  });

  router.put('/:id/image', imageUpload, async (req, res) => {
    res.json(await products.replaceImage(String(req.params.id), requireFile(req)));
  });

  router.post('/:id/photos', imageUpload, async (req, res) => {
    res.status(201).json(await products.addPhoto(String(req.params.id), requireFile(req)));
  });

  router.delete('/:id/photos/:photoId', async (req, res) => {
    await products.removePhoto(req.params.id, req.params.photoId);
    res.status(204).end();
  });

  router.delete('/:id', async (req, res) => {
    await products.remove(req.params.id);
    res.status(204).end();
  });

  return router;
}
