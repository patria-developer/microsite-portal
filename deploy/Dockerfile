FROM oven/bun:1.4.3-alpine

WORKDIR /app
# Only what the pages are built from, in the versions of the lock file.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src ./src

# A new volume takes the owner of this folder. Without it the first start cannot write.
RUN mkdir -p /data && chown bun:bun /data

ENV DATA_DIR=/data
USER bun
EXPOSE 4400
CMD ["bun", "run", "start"]
