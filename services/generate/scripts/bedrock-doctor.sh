#!/usr/bin/env bash
# Read-only check of whether this AWS account can actually call the configured
# Bedrock model. Sends no prompts, creates nothing, costs nothing.
#
#   npm run doctor -w services/generate
#   BEDROCK_MODEL_ID=amazon.nova-pro-v1:0 npm run doctor -w services/generate
#
# Exit code 0 means no blocking problem was found; 1 means at least one FAIL.

set -u
REGION="${BEDROCK_REGION:-${AWS_REGION:-$(aws configure get region 2>/dev/null || true)}}"
REGION="${REGION:-us-east-1}"
MODEL="${BEDROCK_MODEL_ID:-global.anthropic.claude-sonnet-5-5}"

# Inference profile ids carry a routing prefix; availability is per base model id.
case "$MODEL" in
  global.*|us.*|eu.*|apac.*|au.*|jp.*|in.*|ca.*) BASE="${MODEL#*.}" ;;
  *) BASE="$MODEL" ;;
esac

FAILS=0
ok()   { printf '  [ ok ] %s\n' "$1"; }
warn() { printf '  [warn] %s\n' "$1"; }
fail() { printf '  [FAIL] %s\n' "$1"; FAILS=$((FAILS + 1)); }

echo "Bedrock access check  model=$MODEL  region=$REGION"

echo "Credentials"
ARN=$(aws sts get-caller-identity --query Arn --output text 2>&1) || {
  sleep 2 # one retry: a dropped connection looks the same as bad credentials
  ARN=$(aws sts get-caller-identity --query Arn --output text 2>&1)
}
if [[ "$ARN" == arn:* ]]; then
  ok "signed in as ${ARN##*:}"
else
  fail "no working AWS credentials: ${ARN%%$'\n'*}"
  echo "       (try: aws sso login, or aws configure)"
  exit 1
fi

echo "Account plan"
PLAN_TYPE=""
PLAN_EXPIRES=""
read -r PLAN_TYPE PLAN_EXPIRES < <(aws freetier get-account-plan-state --region us-east-1 \
  --query '[accountPlanType,accountPlanExpirationDate]' --output text 2>/dev/null || true)
case "$PLAN_TYPE" in
  FREE) warn "Free plan, expires ${PLAN_EXPIRES%%T*}. Third-party models and Bedrock quotas are commonly restricted; the account closes at expiry unless upgraded to Paid." ;;
  PAID) ok "Paid plan" ;;
  *)    warn "could not read the plan (needs freetier:GetAccountPlanState)" ;;
esac

echo "Model availability ($BASE)"
AV=$(aws bedrock get-foundation-model-availability --model-id "$BASE" --region "$REGION" \
  --query '[agreementAvailability.status,authorizationStatus,entitlementAvailability,regionAvailability]' \
  --output text 2>&1) || { fail "model not found in $REGION: ${AV%%$'\n'*}"; AV=""; }
if [ -n "$AV" ]; then
  read -r AGREEMENT AUTH ENTITLEMENT REGIONAV <<<"$AV"
  [ "$AUTH" = "AUTHORIZED" ]       && ok "authorized"            || fail "authorization: $AUTH"
  [ "$ENTITLEMENT" = "AVAILABLE" ] && ok "entitlement available" || fail "entitlement: $ENTITLEMENT"
  [ "$REGIONAV" = "AVAILABLE" ]    && ok "available in $REGION"  || fail "region availability: $REGIONAV"
  [ "$AGREEMENT" = "AVAILABLE" ]   && ok "agreement available"   || fail "agreement: $AGREEMENT (Marketplace agreement cannot be created)"
fi

case "$BASE" in
  anthropic.*)
    echo "Anthropic first-use form"
    if aws bedrock get-use-case-for-model-access --region "$REGION" >/dev/null 2>&1; then
      ok "use-case form submitted"
    else
      fail "use-case form not submitted (Bedrock console, or: aws bedrock put-use-case-for-model-access)"
    fi ;;
esac

echo "Quotas"
# The CLI applies --query to each result page separately, so list the raw values
# (one per line across all pages) and count them here.
VALUES=$(aws service-quotas list-service-quotas --service-code bedrock --region "$REGION" \
  --query 'Quotas[?contains(QuotaName, `tokens per day`)].Value' --output text 2>/dev/null \
  | tr '\t' '\n' | grep -v '^$' || true)
TOTAL=$(printf '%s\n' "$VALUES" | grep -c . || true)
POSITIVE=$(printf '%s\n' "$VALUES" | awk '$1 + 0 > 0' | grep -c . || true)
if [ "${TOTAL:-0}" -eq 0 ]; then
  warn "could not read quotas (needs servicequotas:ListServiceQuotas)"
elif [ "${POSITIVE:-0}" -eq 0 ]; then
  fail "all $TOTAL daily token quotas are 0: model calls will be throttled even with an agreement"
else
  ok "$POSITIVE of $TOTAL daily token quotas are above zero"
fi

echo
if [ "$FAILS" -eq 0 ]; then
  echo "No blocking problem found. Run: npm run smoke -w services/generate -- \"<prompt>\""
else
  echo "$FAILS blocking problem(s) found."
  exit 1
fi
