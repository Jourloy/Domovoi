FROM rust:1.97-slim-bookworm AS build
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY migrations ./migrations
RUN --mount=type=cache,id=domovoi-cargo-registry,target=/usr/local/cargo/registry \
    --mount=type=cache,id=domovoi-cargo-target,target=/build/target \
    cargo build --locked --release --bin domovoi-api \
    && cp target/release/domovoi-api /domovoi-api

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 domovoi
COPY --from=build /domovoi-api /usr/local/bin/domovoi-api
USER domovoi
EXPOSE 8099
ENTRYPOINT ["/usr/local/bin/domovoi-api"]
