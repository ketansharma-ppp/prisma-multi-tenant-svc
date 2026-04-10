# Forwardly team to follow these instructions:

## Tips for multi-file Prisma Schemas

- Organize your files by domain: group related models into the same file. For example, keep all user-related models in user.prisma while post-related models go in post.prisma. Try to avoid having “kitchen sink” schema files.
- <b>[IMPORTANT]</b> Use clear naming conventions: schema files should be named clearly and succinctly. Use names like user.prisma and post.prisma and not myModels.prisma or CommentFeaturesSchema.prisma.

## 🔄 Migrations & Database Management

## ⚡ Generating Prisma Client

Run this command **whenever you update your schema**:

```sh
npx prisma generate
```

### 2️⃣ Create a New Migration

```sh
npx prisma migrate dev --name init
```

- Creates and applies a new migration to the database.

### 3️⃣ Apply Migrations in Database

```sh
npx prisma migrate deploy
```

- Runs all pending migrations in **database**.

### 4️⃣ Check Migration Status

```sh
npx prisma migrate status
```
