const swaggerUi = require('swagger-ui-express');
const envConfig = require('./env_config');

function joinPaths(prefix, routePath) {
  const base = Array.isArray(prefix) ? prefix[0] : prefix;
  const target = Array.isArray(routePath) ? routePath[0] : routePath;
  const combined = `${base || ''}/${target || ''}`.replace(/\/+/g, '/');
  if (combined.length > 1 && combined.endsWith('/')) {
    return combined.slice(0, -1);
  }
  return combined || '/';
}

function toOpenApiPath(expressPath) {
  const params = [];
  const openApiPath = expressPath.replace(/:([A-Za-z0-9_]+)/g, (_match, paramName) => {
    params.push(paramName);
    return `{${paramName}}`;
  });
  return { openApiPath, params };
}

function inferTag(apiPath) {
  const segments = apiPath
    .split('/')
    .filter((seg) => seg && !seg.startsWith('{') && !/^v\d+$/i.test(seg) && seg !== 'api');
  return segments[0] || 'general';
}

function collectRoutes(stack, prefix = '') {
  const routes = [];
  if (!Array.isArray(stack)) {
    return routes;
  }

  for (const layer of stack) {
    if (layer.route && layer.route.path) {
      const routePaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methods = Object.keys(layer.route.methods || {}).filter(
        (m) => layer.route.methods[m] && m !== '_all'
      );

      for (const routePath of routePaths) {
        const fullPath = joinPaths(prefix, routePath);
        if (fullPath === '/api-docs' || fullPath === '/api-docs.json') {
          continue;
        }
        for (const method of methods) {
          routes.push({ path: fullPath, method });
        }
      }
      continue;
    }

    if (layer.handle && Array.isArray(layer.handle.stack)) {
      const mountPaths = Array.isArray(layer.rawPath)
        ? layer.rawPath
        : [layer.rawPath || ''];
      for (const mountPath of mountPaths) {
        if (mountPath === '/api-docs') {
          continue;
        }
        const nextPrefix = joinPaths(prefix, mountPath === '/' ? '' : mountPath);
        routes.push(...collectRoutes(layer.handle.stack, nextPrefix));
      }
    }
  }

  return routes;
}

function buildOpenApiSpec(app) {
  const paths = {};
  const stack = app.router ? app.router.stack : [];
  const discoveredRoutes = collectRoutes(stack);

  for (const { path, method } of discoveredRoutes) {
    const { openApiPath, params } = toOpenApiPath(path);
    if (!paths[openApiPath]) {
      paths[openApiPath] = {};
    }

    const operation = {
      tags: [inferTag(openApiPath)],
      summary: `${method.toUpperCase()} ${openApiPath}`,
      responses: {
        200: {
          description: 'Success',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ApiSuccessResponse' },
            },
          },
        },
        400: {
          description: 'Error',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ApiErrorResponse' },
            },
          },
        },
      },
    };

    if (params.length > 0) {
      operation.parameters = params.map((name) => ({
        name,
        in: 'path',
        required: true,
        schema: { type: 'string' },
      }));
    }

    if (['post', 'put', 'patch'].includes(method)) {
      operation.requestBody = {
        required: false,
        content: {
          'application/json': {
            schema: { type: 'object', additionalProperties: true },
          },
        },
      };
    }

    if (
      openApiPath.startsWith('/api/admin') ||
      openApiPath.startsWith('/api/websites') ||
      (openApiPath.startsWith('/api/billing') &&
        !['/api/billing/plans', '/api/billing/webhook'].includes(openApiPath)) ||
      ['/api/auth/me', '/api/auth/logout-all'].includes(openApiPath)
    ) {
      operation.security = [{ bearerAuth: [] }];
    }

    paths[openApiPath][method] = operation;
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'FlowPilot API',
      version: '1.0.0',
    },
    servers: [
      {
        url: `http://localhost:${envConfig.port}`,
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
      schemas: {
        ApiSuccessResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            statusCode: { type: 'integer', example: 200 },
            message: { type: 'string', example: 'Success' },
            data: { nullable: true },
          },
        },
        ApiErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            statusCode: { type: 'integer', example: 400 },
            message: { type: 'string', example: 'Error message' },
            errors: { nullable: true },
          },
        },
      },
    },
    paths,
  };
}

function setupSwagger(app) {
  app.get('/api-docs.json', (_req, res, next) => {
    try {
      res.json(buildOpenApiSpec(app));
    } catch (error) {
      next(error);
    }
  });

  app.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(null, {
      swaggerUrl: '/api-docs.json',
      customSiteTitle: 'FlowPilot API Docs',
    })
  );
}

module.exports = {
  setupSwagger,
  buildOpenApiSpec,
};
