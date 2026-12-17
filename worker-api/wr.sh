#!/usr/bin/env bash
# wrangler with the project-local login (dragonkim646 account), leaving the global wrangler login untouched.
cd "$(dirname "$0")"
export XDG_CONFIG_HOME="$(pwd -W 2>/dev/null || pwd)/.wrangler-auth"
export CLOUDFLARE_ACCOUNT_ID=29b941976c1dabe713a791e426e409a1
export WRANGLER_HIDE_BANNER=true
exec npx wrangler "$@"
