import { Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { createOpenApiDocument } from './openapi.js';

/** `/docs` shows the API in a browser, `/docs/openapi.json` is for tools. */
export function docsRoutes(): Router {
  const document = createOpenApiDocument();
  const router = Router();
  // A phone on the same network opens this page over plain HTTP, where there is no HTTPS to
  // upgrade to.
  router.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
      strictTransportSecurity: false,
    }),
  );
  router.get('/openapi.json', (_req, res) => {
    res.json(document);
  });
  router.use(swaggerUi.serve, swaggerUi.setup(document, { customSiteTitle: 'Good Phone API' }));
  return router;
}
