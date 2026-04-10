import * as Sentry from '@sentry/node';
import { env } from './config/process-env.js';
import { SERVICE_CONFIG } from './config/service-config.js';

// Simplified Sentry configuration focused on error tracking
Sentry.init({
  dsn: env.SENTRY_DSN,
  environment: env.NODE_ENV,
  release: '1.0.0',
  tracesSampleRate: env.NODE_ENV === 'production' ? 0.1 : 1, // Reduced for production performance
  profilesSampleRate: env.NODE_ENV === 'production' ? 0.1 : 1, // Add performance profiling
  attachStacktrace: true,
  debug: SERVICE_CONFIG.isSentryDebug,
  maxBreadcrumbs: 100,
  maxValueLength: 1000,
  sendDefaultPii: true,

  initialScope: {
    tags: {
      service_name: SERVICE_CONFIG.name,
      environment: env.NODE_ENV,
    },
  },

  beforeSend(event) {
    // Remove sensitive headers
    if (event.request?.headers) {
      delete event.request.headers.authorization;
    }

    return event;
  },
});
