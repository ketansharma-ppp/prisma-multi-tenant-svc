import pino from 'pino';
import { SERVICE_CONFIG } from '../config/service-config.js';

export const logger = pino({
  level: SERVICE_CONFIG.logLevel,
  transport: {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'SYS:standard',
      ignore: 'pid,hostname',
    },
  },
});

export function printInfo(icon: string, action: string, tenantId: string, logHelper: string, message: string): void {
  logger.info(`${icon}[${action}] [${tenantId}]${logHelper.length > 0 ? ` | ${logHelper}` : ''} | ${message}`);
}

export function printWarning(icon: string, action: string, tenantId: string, logHelper: string, message: string): void {
  logger.warn(`⚠️ ${icon}[${action}] [${tenantId}]${logHelper.length > 0 ? ` | ${logHelper}` : ''} | ${message}`);
}

export function printError(icon: string, action: string, tenantId: string, logHelper: string, message: string): void {
  logger.error(`❌ ${icon}[${action}] [${tenantId}]${logHelper.length > 0 ? ` | ${logHelper}` : ''} | ${message}`);
}
