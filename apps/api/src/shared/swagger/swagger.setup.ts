import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { applyConditionalGetDocumentation } from './conditional-get.openapi.js';

// Root-level path, deliberately outside the `api` prefix: the Swagger UI is a
// development aid for humans, not part of the versioned API surface, and the
// global prefix/versioning applies to Nest routes, not to this registration.
export const SWAGGER_DOCS_PATH = 'docs';

// The API version mirrors the URI-versioning defaultVersion in main.ts; both
// must change together when a new API version ships.
const OPENAPI_API_VERSION = '1';

/**
 * Registers the Swagger UI at `/{SWAGGER_DOCS_PATH}` and the OpenAPI JSON at
 * `/{SWAGGER_DOCS_PATH}/json`. Development-only: the environment gate lives
 * in the bootstrap function (main.ts), keeping one explicit decision point.
 *
 * The JSON/YAML URLs are set explicitly (instead of the library defaults
 * `docs-json`/`docs-yaml`) so every documentation URL shares the UI's path
 * convention.
 */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Neo Bank API')
    .setDescription('REST API for Neo Bank. Versioned under /api/v1.')
    .setVersion(OPENAPI_API_VERSION)
    .addGlobalParameters({
      in: 'header',
      name: 'Accept-Language',
      description: 'Preferred response language',
      required: false,
      schema: {
        type: 'string',
        enum: ['fa', 'en'],
        default: 'en',
      },
    })
    // ENR-SEC-021 / Phase 8: EnrollmentToken bearer scheme for protected endpoints.
    // Opaque token (32 random bytes, SHA-256 digest in Redis) — not a JWT.
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'opaque',
        description:
          'Enrollment access token (opaque, 43-char Base64URL). Obtained from POST /api/v1/enrollments/verify.',
      },
      'EnrollmentToken',
    )
    .build();

  const document = applyConditionalGetDocumentation(SwaggerModule.createDocument(app, config));
  SwaggerModule.setup(SWAGGER_DOCS_PATH, app, document, {
    jsonDocumentUrl: `${SWAGGER_DOCS_PATH}/json`,
    yamlDocumentUrl: `${SWAGGER_DOCS_PATH}/yaml`,
  });
}
