FROM node:20-alpine AS builder
WORKDIR /app

# Install deps
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps; else npm install --legacy-peer-deps; fi

# Copy sources
COPY . .

# --- Build-time envs for Next ---
ARG DOCKER
ARG NEXT_PUBLIC_API_BASE
ARG NEXT_PUBLIC_API_BASIC_USER
ARG NEXT_PUBLIC_API_BASIC_PASS
ENV DOCKER=${DOCKER}
ENV NEXT_PUBLIC_API_BASE=${NEXT_PUBLIC_API_BASE}
ENV NEXT_PUBLIC_API_BASIC_USER=${NEXT_PUBLIC_API_BASIC_USER}
ENV NEXT_PUBLIC_API_BASIC_PASS=${NEXT_PUBLIC_API_BASIC_PASS}

# Build
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Copy only what next start needs
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.js ./next.config.js
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 3000
CMD ["npm", "run", "start"]
