FROM node:24-bookworm-slim AS frontend
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci --no-fund --no-audit
COPY web/ ./
RUN npm run build

FROM node:24-bookworm-slim AS web
WORKDIR /src
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY --from=frontend /src/web/dist/ web/dist/
COPY capacitor.config.ts ./
COPY android/ android/
RUN npm run sync

FROM ghcr.io/cirruslabs/android-sdk:36
ENV JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
RUN sdkmanager 'build-tools;35.0.0' && test -x "$ANDROID_HOME/build-tools/35.0.0/apksigner"
WORKDIR /src/android
COPY --from=web /src/ /src/
ENV GRADLE_USER_HOME=/cache/gradle
CMD ["bash", "-ec", "bash gradlew --no-daemon testDebugUnitTest assembleDebug && cp app/build/outputs/apk/debug/app-debug.apk /out/"]
