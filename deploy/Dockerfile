FROM node:24-bookworm-slim AS frontend
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci --no-fund --no-audit
COPY web/ ./
RUN npm run build

FROM golang:1.26-bookworm AS builder
WORKDIR /src
COPY protocol/ protocol/
COPY backend/go.* backend/
COPY agent/go.* agent/
RUN cd backend && go mod download && cd ../agent && go mod download
COPY backend/ backend/
COPY agent/ agent/
COPY --from=frontend /src/web/dist/ backend/internal/site/dist/
ENV CGO_ENABLED=0 GOOS=linux
RUN cd backend && go build -trimpath -ldflags='-s -w' -o /out/cvu ./cmd/server
RUN cd agent && for arch in amd64 arm64; do \
    GOARCH=$arch go build -trimpath -ldflags='-s -w' -o /out/bin/cvu-agent-linux-$arch ./cmd/cvu-agent || exit 1; \
    done && cd /out/bin && sha256sum cvu-agent-linux-* > SHA256SUMS
COPY deploy/install-agent.sh /out/bin/
RUN mkdir -p /out/data && chown 65532:65532 /out/data && chmod 700 /out/data

FROM debian:bookworm-slim
WORKDIR /opt/cvu
COPY --from=builder /out/ ./
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
ENV CVU_LISTEN=0.0.0.0:8080 CVU_DATA_DIR=/opt/cvu/data CVU_AGENT_DIR=/opt/cvu/bin
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/opt/cvu/cvu"]
