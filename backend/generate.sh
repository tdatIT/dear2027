#!/bin/sh
# Regenerates internal/api from ../openapi.yaml and internal/store from the SQL files.
# Needs Go, and Docker or Podman for sqlc.
set -eu
cd "$(dirname "$0")"
engine=$(command -v docker || command -v podman)
go run github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.9.0 -config oapi-codegen.yaml ../openapi.yaml
dir=$(pwd -W 2>/dev/null || pwd)
MSYS_NO_PATHCONV=1 "$engine" run --rm -v "$dir:/src" -w /src docker.io/sqlc/sqlc:1.32.0 generate
