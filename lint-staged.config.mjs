export default {
  // lint-staged automatically passes filenames safely as arguments
  'src/**/*.ts': ['eslint --fix --cache', 'prettier --write'],
  // Ensure your Prisma schema is formatted on every change
  'prisma/**/*.prisma': 'prisma format',
  // Optional: Check for secret leaks in JSON or Env files
  '*.json': 'prettier --write',
};
