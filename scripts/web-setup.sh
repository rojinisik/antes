#!/usr/bin/env bash
# Adds fictional households in Türkiye and Chile to the TESTNET contract and prepares the website.
# Safe to run again: existing regions and households are skipped.
set -euo pipefail
cd "$(dirname "$0")/.."
NET=testnet; P=relief
ID=${1:-$(sed -n 's/.*"contractId": "\(C[A-Z0-9]*\)".*/\1/p' web/demo.json)}
echo "Contract: $ID"

key() {
  stellar keys address "$P-$1" >/dev/null 2>&1 || stellar keys generate "$P-$1" --network $NET --fund >/dev/null
  stellar keys address "$P-$1"
}
call() { local who=$1; shift; stellar contract invoke --id "$ID" --source "$P-$who" --network $NET -- "$@"; }
# Runs a call up to four times, because the test network sometimes drops one.
# The contract error number given first means "already done" and counts as success.
once() {
  local code=$1 out try; shift
  for try in 1 2 3 4; do
    if out=$(call "$@" 2>&1); then return 0; fi
    if grep -q "Error(Contract, #$code)" <<<"$out"; then echo "  already there"; return 0; fi
    echo "  no answer, trying again ($try)"; sleep 4
  done
  echo "$out" >&2
  echo "STOPPED. Run this script again; finished steps are skipped." >&2
  exit 1
}

ORG=$(stellar keys address $P-org)
key payer >/dev/null
(umask 077; {
  echo "SOURCE_A_SECRET=$(stellar keys secret $P-usgs)"
  echo "SOURCE_B_SECRET=$(stellar keys secret $P-afad)"
  echo "PAYER_SECRET=$(stellar keys secret $P-payer)"
  echo "CRON_SECRET=$(openssl rand -hex 24)"
} > web/.env.local)

LIST=""
# The list arrives on descriptor 3 so the CLI cannot swallow it from stdin.
while read -r CODE LAT LON <&3; do
  echo "== $CODE"
  once 7 admin add_region --code "$CODE" --lat="$LAT" --lon="$LON"
  HOME_ADDR=$(key "$(tr '[:upper:]' '[:lower:]' <<<"$CODE")")
  once 8 org register --verifier "$ORG" --household "$HOME_ADDR" --region "$CODE"
  LIST="$LIST${LIST:+,
    }{ \"region\": \"$CODE\", \"address\": \"$HOME_ADDR\" }"
done 3<<'REGIONS'
MARAS 375800 369300
GAZIANTEP 370700 373800
HATAY 362000 361600
ADIYAMAN 377600 382800
ADANA 370000 353200
URFA 371600 387900
MALATYA 383500 383100
ANKARA 399300 328600
IZMIR 384200 271400
CONCEPCION -368300 -730500
CHILLAN -366100 -721000
CONSTITUCION -353300 -724100
TALCA -354300 -716600
TEMUCO -387400 -725900
SANTIAGO -334500 -706600
VALPARAISO -330500 -716200
LA_SERENA -299000 -712500
PUERTO_MONTT -414700 -729400
REGIONS

printf '{\n  "contractId": "%s",\n  "households": [\n    %s\n  ]\n}\n' "$ID" "$LIST" > web/demo.json
echo "== Topping up the pool with test XLM"
# A new donor each time: the test network gives every new account 10,000 free XLM.
NEW="donor-$(date +%s)"
if DONOR=$(key "$NEW") && call "$NEW" donate --donor "$DONOR" --amount 50000000000 >/dev/null 2>&1; then
  echo "  5,000 XLM added"
else
  echo "  skipped: the test network did not answer. You can donate on the site instead."
fi
echo "== Ready. Next: cd web && npm install && npm run dev"
