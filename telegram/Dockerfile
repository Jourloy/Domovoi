# Built from the repository root: the service uses the API's crate (../backend).
FROM rust:1.97-slim-bookworm AS build
WORKDIR /build
COPY backend/Cargo.toml backend/Cargo.lock backend/
COPY backend/src backend/src
COPY backend/migrations backend/migrations
COPY telegram/Cargo.toml telegram/Cargo.lock telegram/
COPY telegram/src telegram/src
WORKDIR /build/telegram
RUN --mount=type=cache,id=domovoi-cargo-registry,target=/usr/local/cargo/registry \
    --mount=type=cache,id=domovoi-telegram-target,target=/build/telegram/target \
    cargo build --locked --release \
    && cp target/release/domovoi-telegram /domovoi-telegram

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 domovoi
COPY --from=build /domovoi-telegram /usr/local/bin/domovoi-telegram
USER domovoi
ENTRYPOINT ["/usr/local/bin/domovoi-telegram"]
