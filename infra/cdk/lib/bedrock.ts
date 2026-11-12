/**
 * IAM resources for calling Bedrock (REQ-INF-007).
 *
 * Least privilege means naming the exact model, never `*`. The model id comes from a CDK
 * context value, i.e. from a command line, so it is validated here: a stray `*` or `/`
 * must not be able to widen the policy.
 */

/** Routing prefixes of Bedrock inference profile ids, e.g. `global.anthropic.claude-...`. */
const ROUTING_PREFIXES = new Set(['global', 'us', 'eu', 'apac', 'au', 'jp', 'in', 'ca', 'us-gov']);

const MODEL_ID = /^[a-z0-9][a-z0-9._:-]*$/i;

export interface ParsedModelId {
  /** The foundation model id, without any routing prefix. */
  base: string;
  /** The full inference profile id, present only when `modelId` carried a routing prefix. */
  profile?: string;
}

export function parseModelId(modelId: string): ParsedModelId {
  if (!MODEL_ID.test(modelId)) {
    throw new Error(
      `Invalid Bedrock model id ${JSON.stringify(modelId)}: use letters, digits and . : - only (no wildcards or slashes).`,
    );
  }
  const dot = modelId.indexOf('.');
  const head = dot === -1 ? '' : modelId.slice(0, dot);
  if (ROUTING_PREFIXES.has(head)) {
    const base = modelId.slice(dot + 1);
    // "us." alone, or a prefix followed by nothing usable, is not a model.
    if (!MODEL_ID.test(base) || !base.includes('.')) {
      throw new Error(`Invalid Bedrock inference profile id ${JSON.stringify(modelId)}.`);
    }
    return { base, profile: modelId };
  }
  return { base: modelId };
}

export interface ArnScope {
  region: string;
  account: string;
  partition: string;
}

/**
 * The ARNs `bedrock:InvokeModel` must be allowed on.
 *
 * - Inference profile id (`global.anthropic.claude-sonnet-5-5`): the foundation model in ANY
 *   region (a global profile may route anywhere) plus that exact profile in this account and region.
 * - Plain model id (`amazon.nova-pro-v1:0`): that foundation model in this region only.
 */
export function bedrockResources(modelId: string, scope: ArnScope): string[] {
  const { base, profile } = parseModelId(modelId);
  const { region, account, partition } = scope;

  if (profile === undefined) {
    return [`arn:${partition}:bedrock:${region}::foundation-model/${base}`];
  }
  return [
    `arn:${partition}:bedrock:*::foundation-model/${base}`,
    `arn:${partition}:bedrock:${region}:${account}:inference-profile/${profile}`,
  ];
}
