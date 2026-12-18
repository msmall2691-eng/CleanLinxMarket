# ---- Build Stage ----
FROM node:22-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Accept Google Maps API key at build time so Vite can inline it
ARG VITE_GOOGLE_MAPS_API_KEY
ENV VITE_GOOGLE_MAPS_API_KEY=$VITE_GOOGLE_MAPS_API_KEY

# Build the React frontend into dist/
RUN npm run build

# Bundle the Express server + all server/ modules into a single JS file.
# This avoids shipping tsx or ts-node in production.
RUN npx esbuild server.ts \
      --bundle \
      --platform=node \
      --target=node22 \
      --format=esm \
      --outfile=server.mjs \
      --external:firebase-admin \
      --external:stripe \
      --external:google-auth-library \
      --external:@grpc/grpc-js \
      --external:vite \
      --banner:js="import{createRequire}from'module';const require=createRequire(import.meta.url);"

# ---- Production Stage ----
FROM node:22-slim AS production

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ENV NODE_ENV=production

# Copy only production dependencies manifest and install
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy the bundled server and built frontend
COPY --from=build /app/server.mjs ./server.mjs
COPY --from=build /app/dist ./dist

# US town table for town search and distances (read lazily by server/townDirectory.ts)
COPY --from=build /app/server/data ./server/data

# Copy the Firebase config (read at runtime by firebaseAdmin.ts)
COPY firebase-applet-config.json ./

EXPOSE 8080
ENV PORT=8080

CMD ["node", "server.mjs"]
