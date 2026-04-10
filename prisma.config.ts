import path from 'node:path';
import { defineConfig } from 'prisma/config';
import 'dotenv/config';

export default defineConfig({
  schema: path.resolve(process.cwd(), 'prisma'),
  migrations: {
    path: path.resolve(process.cwd(), 'prisma', 'migrations'),
  },
  datasource: {
    url: process.env.PRISMA_DATABASE_URL ?? '',
  },
});
