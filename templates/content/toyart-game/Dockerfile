# syntax=docker/dockerfile:1
# The Game's container image (ADR 0114): a Native AOT build of Server/ with the client embedded,
# on a chiseled base image without a shell or package manager, running as the non-root user "app".
# Every file the server writes is under the /data volume (database, uploads, backups).
#
# Build: docker build -t toygame .   Run: docker run -p 8080:8080 -v toygame-data:/data \
#   -e TOYART__AUTH__SIGNINGKEY=<base64 32 bytes> toygame
# Guide: https://github.com/ShyRed/ToyArtEngine/blob/main/docs/deploy/docker.md
ARG UBUNTU=resolute
FROM denoland/deno:bin-2.9.5 AS deno

FROM mcr.microsoft.com/dotnet/sdk:11.0-${UBUNTU} AS build
ARG TARGETARCH
# clang and zlib for the Native AOT link; Deno for Client Sync and the client build.
RUN apt-get update && apt-get install -y --no-install-recommends clang zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*
COPY --from=deno /deno /usr/local/bin/deno
WORKDIR /src
COPY . .
# The runtime stage gets no debug symbols (*.dbg, *.pdb).
RUN RID=$([ "$TARGETARCH" = "arm64" ] && echo linux-arm64 || echo linux-x64) \
    && dotnet publish Server/ToyGame.Server.csproj -c Release -r "$RID" -o /app \
    && rm -f /app/*.dbg /app/*.pdb \
    && mkdir -p /data

FROM mcr.microsoft.com/dotnet/runtime-deps:11.0-${UBUNTU}-chiseled
WORKDIR /app
COPY --from=build /app .
COPY --from=build --chown=app:app /data /data
# URLS as well: Server/appsettings.json sets "Urls" (localhost:5000), which wins over
# ASPNETCORE_URLS but not over a plain environment variable.
ENV ASPNETCORE_URLS=http://+:8080 \
    URLS=http://+:8080 \
    TOYART__STORAGE__DATABASEPATH=/data/toyart.db \
    TOYART__STORAGE__DATAROOT=/data/toyart-data \
    TOYART__BACKUPS__DIRECTORY=/data/backups
USER app
EXPOSE 8080
VOLUME /data
ENTRYPOINT ["/app/ToyGame.Server"]
