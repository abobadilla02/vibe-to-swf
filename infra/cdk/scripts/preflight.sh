#!/usr/bin/env bash
# Read-only checks before `npm run deploy -w infra/cdk`. Creates nothing, changes nothing.
#
#   ALERT_EMAIL=you@example.com npm run preflight -w infra/cdk
#   RESERVED_CONCURRENCY=2 BEDROCK_MODEL_ID=... npm run preflight -w infra/cdk
#
# Exit 0: no blocker. Exit 1: at least one FAIL (the deploy script stops there).
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region 2>/dev/null || true)}}"
REGION="${REGION:-us-east-1}"
FAILS=0
ok()   { printf '  [ ok ] %s\n' "$1"; }
warn() { printf '  [warn] %s\n' "$1"; }
fail() { printf '  [FAIL] %s\n' "$1"; FAILS=$((FAILS + 1)); }

echo "Deploy preflight  region=$REGION"

echo "Studio build"
DIST="$ROOT/apps/studio/dist"
if [[ -f "$DIST/index.html" && -f "$DIST/ruffle/ruffle.js" ]]; then
  ok "built Studio found"
else
  fail "Studio is not built. Run: npm run build -w apps/studio"
fi

echo "Credentials"
if ! aws sts get-caller-identity --query Arn --output text >/dev/null 2>&1; then
  fail "no working AWS credentials (try: aws sso login, or aws configure)"
else
  ok "signed in"

  echo "CDK bootstrap"
  if aws cloudformation describe-stacks --stack-name CDKToolkit --region "$REGION" >/dev/null 2>&1; then
    ok "CDKToolkit stack exists in $REGION"
  else
    fail "this account/region is not bootstrapped. The owner runs: npx cdk bootstrap (in infra/cdk)"
  fi

  echo "Lambda concurrency"
  LIMIT=$(aws lambda get-account-settings --region "$REGION" --query 'AccountLimit.ConcurrentExecutions' --output text 2>/dev/null || echo "")
  UNRES=$(aws lambda get-account-settings --region "$REGION" --query 'AccountLimit.UnreservedConcurrentExecutions' --output text 2>/dev/null || echo "")
  if [[ -z "$LIMIT" || "$LIMIT" == "None" ]]; then
    warn "could not read the Lambda concurrency limit"
  else
    ok "account limit $LIMIT, unreserved $UNRES"
    if [[ -n "${RESERVED_CONCURRENCY:-}" && "$UNRES" =~ ^[0-9]+$ ]]; then
      if (( UNRES - RESERVED_CONCURRENCY < 10 )); then
        fail "reserving $RESERVED_CONCURRENCY would leave $((UNRES - RESERVED_CONCURRENCY)) unreserved; Lambda requires at least 10"
      fi
    fi
  fi
fi

echo "Alerts"
if [[ -n "${ALERT_EMAIL:-}" ]]; then
  ok "ALERT_EMAIL is set (confirm the SNS subscription email after deploy)"
else
  warn "no ALERT_EMAIL: the stack will have no budget or invocation alarm"
fi

echo "Bedrock"
if ! bash "$ROOT/services/generate/scripts/bedrock-doctor.sh"; then
  FAILS=$((FAILS + 1))
fi

echo
if (( FAILS > 0 )); then
  echo "Preflight: $FAILS blocker(s). Nothing was changed."
  exit 1
fi
echo "Preflight: no blockers."
