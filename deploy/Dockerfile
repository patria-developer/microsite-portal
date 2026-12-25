FROM oven/bun:1.4.3-alpine

# No install step: the portal uses only what is built into Bun.
WORKDIR /app
COPY package.json ./
COPY src ./src

# A new volume takes the owner of this folder. Without it the first start cannot write.
RUN mkdir -p /data && chown bun:bun /data

ENV DATA_DIR=/data
USER bun
EXPOSE 4400
CMD ["bun", "run", "start"]
