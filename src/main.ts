import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';

const AUTO_AUTHORIZE_ON_LOGIN_JS = `
  (function () {
    var originalFetch = window.fetch;
    window.fetch = function () {
      var args = arguments;
      return originalFetch.apply(this, args).then(function (response) {
        try {
          var request = args[0];
          var url = typeof request === 'string' ? request : request.url;
          var method = ((args[1] && args[1].method) || 'GET').toUpperCase();
          if (response.ok && method === 'POST' && url.indexOf('/auth/login') !== -1) {
            response
              .clone()
              .json()
              .then(function (body) {
                var token = body && body.data && body.data.accessToken;
                if (token && window.ui) {
                  window.ui.preauthorizeApiKey('bearer', token);
                }
              })
              .catch(function () {});
          }
        } catch (e) {}
        return response;
      });
    };
  })();
`;

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  configureApp(app);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('DohaInstitute API')
    .setDescription('Hierarchical org/department/project/task backend with RBAC and batched notifications')
    .setVersion('1.0')
    .addBearerAuth()
    // Explicit tag order controls Swagger UI's group order - Health first,
    // then the hierarchy top-down.
    .addTag('Health')
    .addTag('Auth')
    .addTag('Users')
    .addTag('Organizations')
    .addTag('Departments')
    .addTag('Projects')
    .addTag('Tasks')
    .addTag('Notifications')
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, swaggerDocument, {
    swaggerOptions: { docExpansion: 'none', persistAuthorization: true },
    customJsStr: AUTO_AUTHORIZE_ON_LOGIN_JS,
  });

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
}

bootstrap();
