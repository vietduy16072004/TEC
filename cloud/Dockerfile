# syntax=docker/dockerfile:1
FROM rust:slim-bookworm AS build
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY migrations ./migrations
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/build/target cargo build --locked -j 3 && cp target/debug/tec-cloud /tec-cloud
FROM debian:bookworm-slim
COPY --from=build /tec-cloud /usr/local/bin/tec-cloud
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/tec-cloud"]
