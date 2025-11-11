# Use a multi-stage build to compile TypeScript and produce a lean runtime image
FROM node:20-alpine AS build
WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm ci

# Copy source needed for the build
COPY tsconfig.json ./
COPY src ./src
COPY public ./public
COPY boards ./boards
COPY test ./test

# Compile TypeScript to JavaScript in dist/
RUN npm run build

# Runtime image
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

# Install only production dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy compiled output and runtime assets
COPY --from=build /app/dist ./dist
COPY public ./public
COPY boards ./boards

# Configure default board/port; can be overridden at runtime
ENV PORT=64188
ENV BOARD_FILE=boards/ab.txt

EXPOSE 64188

CMD ["node", "dist/src/server.js"]
