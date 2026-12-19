#!/usr/bin/env bash
# Deploys to Stellar TESTNET, adds fictional households, replays 6 Feb 2023 and pays.
# Uses test XLM as the pool token, so no faucet is needed. No real money.
set -euo pipefail
cd "$(dirname "$0")/.."
NET=testnet
P=relief                                   # prefix of the local test keys
UNIT=10000000                              # 7 decimals

say() { printf '\n== %s\n' "$*"; }
key() {
  stellar keys address "$P-$1" >/dev/null 2>&1 || stellar keys generate "$P-$1" --network $NET --fund >/dev/null
  stellar keys address "$P-$1"
}

say "Test accounts"
ADMIN=$(key admin); USGS=$(key usgs); AFAD=$(key afad); ORG=$(key org); DONOR=$(key donor)
MARAS=$(key maras); HATAY=$(key hatay); IZMIR=$(key izmir)

say "Build and deploy"
stellar contract build
TOKEN=$(stellar contract id asset --asset native --network $NET)
CONFIG="{\"admin\":\"$ADMIN\",\"token\":\"$TOKEN\",\"source_a\":\"$USGS\",\"source_b\":\"$AFAD\",\"cap_bps\":5000,\"max_payout\":\"$((500 * UNIT))\",\"allow_replay\":true}"
ID=$(stellar contract deploy --wasm target/wasm32v1-none/release/relief_pool.wasm \
  --source "$P-admin" --network $NET -- --config "$CONFIG")
echo "Contract: $ID"
call() { local who=$1; shift; stellar contract invoke --id "$ID" --source "$P-$who" --network $NET -- "$@"; }

say "Regions, local organisation, households"
call admin add_region --code MARAS --lat 375800 --lon 369300
call admin add_region --code HATAY --lat 362000 --lon 361600
call admin add_region --code ADANA --lat 370000 --lon 353200
call admin add_region --code IZMIR --lat 384200 --lon 271400
call admin set_verifier --verifier "$ORG" --quota 100
call org register --verifier "$ORG" --household "$MARAS" --region MARAS
call org register --verifier "$ORG" --household "$HATAY" --region HATAY
call org register --verifier "$ORG" --household "$IZMIR" --region IZMIR

say "Donation"
call donor donate --donor "$DONOR" --amount $((1000 * UNIT))

say "Replay of 6 Feb 2023: USGS reports M7.8, AFAD confirms Mw 7.7"
QID=$(call usgs report --source "$USGS" --report '{"lat":372260,"lon":370140,"mag_x10":78,"occurred_at":1675646254,"replay":true}')
call afad confirm --source "$AFAD" --quake_id "$QID" --report '{"lat":372880,"lon":370430,"mag_x10":77,"occurred_at":1675646254,"replay":true}'

say "Payments (the families do not sign anything)"
call admin pay --quake_id "$QID" --household "$MARAS"
call admin pay --quake_id "$QID" --household "$HATAY"
call admin get_pool

printf 'NEXT_PUBLIC_CONTRACT_ID=%s\nNEXT_PUBLIC_TOKEN_ID=%s\n' "$ID" "$TOKEN" > .env.local
say "Done: https://stellar.expert/explorer/testnet/contract/$ID"
