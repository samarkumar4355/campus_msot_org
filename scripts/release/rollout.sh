#!/usr/bin/env bash
set -euo pipefail
set +x
fail() { printf '%s\n' "$1" >&2; exit 1; }
: "${RELEASE_ENVIRONMENT:?RELEASE_ENVIRONMENT}"
: "${RELEASE_ADAPTER:?RELEASE_ADAPTER}"
[[ "$RELEASE_ENVIRONMENT" == staging || "$RELEASE_ENVIRONMENT" == production ]] || fail RELEASE_ENVIRONMENT
[[ "$RELEASE_ADAPTER" == /* && -x "$RELEASE_ADAPTER" ]] || fail 'RELEASE_ADAPTER must be an operator-installed absolute executable'
case "${1:-}" in
  preflight) "$RELEASE_ADAPTER" preflight "$RELEASE_ENVIRONMENT" ;;
  rollout)
    : "${WEB_IMAGE:?WEB_IMAGE}" "${WORKER_IMAGE:?WORKER_IMAGE}" "${RELEASE_SHA:?RELEASE_SHA}"
    [[ "$WEB_IMAGE" =~ ^ghcr.io/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$ && "$WORKER_IMAGE" =~ ^ghcr.io/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$ ]] || fail 'WEB_IMAGE WORKER_IMAGE must be immutable digests'
    [[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]] || fail RELEASE_SHA
    "$RELEASE_ADAPTER" rollout "$RELEASE_ENVIRONMENT" "$WEB_IMAGE" "$WORKER_IMAGE" "$RELEASE_SHA"
    "$RELEASE_ADAPTER" verify "$RELEASE_ENVIRONMENT" "$RELEASE_SHA"
    ;;
  *) fail 'Use preflight or rollout' ;;
esac
