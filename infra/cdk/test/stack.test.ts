import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { App } from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readSettings, type Settings } from '../lib/settings.js';
import { VibeToSwfStack } from '../lib/stack.js';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
let dist: string;

beforeAll(() => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'vts-dist-'));
  fs.mkdirSync(path.join(dist, 'ruffle'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(dist, 'ruffle', 'ruffle.js'), '//');
  fs.writeFileSync(path.join(dist, 'ruffle', 'core.wasm'), 'wasm');
  fs.writeFileSync(path.join(dist, 'assets', 'app-abc.js'), '//');
});
afterAll(() => fs.rmSync(dist, { recursive: true, force: true }));

function build(extra: Record<string, unknown> = {}): { stack: VibeToSwfStack; template: Template } {
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const settings: Settings = readSettings((k) => ({ studioDist: dist, ...extra })[k]);
  const stack = new VibeToSwfStack(app, 'Test', { settings, repoRoot });
  return { stack, template: Template.fromStack(stack) };
}

const withAlerts = { alertEmail: 'ops@example.com' };

describe('generate function', () => {
  const { template } = build(withAlerts);

  it('has the expected runtime, size and exact environment keys', () => {
    const fn = Object.values(template.findResources('AWS::Lambda::Function')).find(
      (r) => (r.Properties as { Environment?: unknown }).Environment !== undefined,
    );
    const p = fn?.Properties as Record<string, any>;
    expect(p.Runtime).toBe('nodejs24.x');
    expect(p.Architectures).toEqual(['arm64']);
    expect(p.MemorySize).toBe(1024);
    expect(p.Timeout).toBe(150);
    expect(Object.keys(p.Environment.Variables).sort()).toEqual(
      ['ALLOWED_ORIGIN', 'API_KEY', 'BEDROCK_MODEL_ID', 'MAX_ATTEMPTS', 'MAX_TOKENS'],
    );
    expect(p.Environment.Variables.BEDROCK_MODEL_ID).toBe('global.anthropic.claude-sonnet-5-5');
    expect(p).not.toHaveProperty('ReservedConcurrentExecutions');
  });

  it('exposes the key only as a Secrets Manager dynamic reference', () => {
    const json = JSON.stringify(template.toJSON());
    expect(json).toContain('{{resolve:secretsmanager:');
    const secret = Object.values(template.findResources('AWS::SecretsManager::Secret'))[0]!;
    expect(JSON.stringify(secret)).not.toMatch(/SecretString"\s*:\s*"[A-Za-z0-9]{20,}/);
  });

  it('has a Function URL without auth, without CORS, buffered', () => {
    template.hasResourceProperties('AWS::Lambda::Url', { AuthType: 'NONE', InvokeMode: 'BUFFERED', Cors: Match.absent() });
  });

  it('allows both InvokeFunctionUrl and InvokeFunction publicly', () => {
    template.hasResourceProperties('AWS::Lambda::Permission', {
      Action: 'lambda:InvokeFunctionUrl',
      Principal: '*',
      FunctionUrlAuthType: 'NONE',
    });
    template.hasResourceProperties('AWS::Lambda::Permission', {
      Action: 'lambda:InvokeFunction',
      Principal: '*',
      InvokedViaFunctionUrl: true,
    });
  });

  it('grants only bedrock:InvokeModel on named resources', () => {
    const policies = Object.values(template.findResources('AWS::IAM::Policy'));
    const statements = policies.flatMap((p) => (p.Properties as any).PolicyDocument.Statement as any[]);
    const bedrock = statements.filter((s) => JSON.stringify(s.Action).includes('bedrock'));
    expect(bedrock).toHaveLength(1);
    expect(bedrock[0].Action).toBe('bedrock:InvokeModel');
    for (const r of [bedrock[0].Resource].flat()) {
      const text = JSON.stringify(r);
      expect(text).not.toBe('"*"');
      expect(text).toMatch(/foundation-model|inference-profile/);
    }
    // The bare "*" and service-wide wildcards are never granted.
    for (const s of statements) {
      for (const a of [s.Action].flat() as string[]) expect(a).not.toMatch(/^(\*|[a-z0-9]+:\*)$/);
    }
  });

  it('keeps logs 14 days and removes them on destroy', () => {
    template.hasResource('AWS::Logs::LogGroup', {
      Properties: { RetentionInDays: 14 },
      DeletionPolicy: 'Delete',
    });
  });
});

describe('site', () => {
  const { template } = build(withAlerts);

  it('has a private, TLS-only bucket that is deleted with the stack', () => {
    template.hasResource('AWS::S3::Bucket', {
      Properties: {
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        },
      },
      DeletionPolicy: 'Delete',
    });
    template.hasResourceProperties('Custom::S3AutoDeleteObjects', Match.anyValue());
    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }),
        ]),
      },
    });
  });

  it('serves it through CloudFront with OAC, HTTPS only, TLS 1.2+', () => {
    template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1);
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultRootObject: 'index.html',
        HttpVersion: 'http2and3',
        PriceClass: 'PriceClass_100',
        DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
      }),
    });
  });

  it('has three deployments with the right content type and ordering', () => {
    const deployments = template.findResources('Custom::CDKBucketDeployment');
    const entries = Object.entries(deployments);
    expect(entries).toHaveLength(3);

    const wasm = entries.find(([, r]) => (r.Properties as any).DestinationBucketName && JSON.stringify(r.Properties).includes('application/wasm'));
    expect(wasm).toBeDefined();

    const shell = entries.find(([, r]) => (r.Properties as any).DistributionId !== undefined)!;
    expect(shell).toBeDefined();
    expect((shell[1].Properties as any).DistributionPaths).toEqual(['/*']);
    const others = entries.filter((e) => e !== shell).map(([id]) => id);
    const deps: string[] = (shell[1] as any).DependsOn ?? [];
    for (const id of others) expect(deps).toContain(id);

    // None of them prunes.
    for (const [, r] of entries) expect((r.Properties as any).Prune).toBe(false);
  });

  it('writes config.json from the function URL and the secret reference', () => {
    const shell = Object.values(template.findResources('Custom::CDKBucketDeployment')).find(
      (r) => (r.Properties as any).DistributionId !== undefined,
    )!;
    const markers = JSON.stringify((shell.Properties as any).SourceMarkers);
    expect(markers).toContain('FunctionUrl');
    expect(markers).toContain('secretsmanager');
  });
});

describe('outputs', () => {
  it('has the three outputs', () => {
    const { template } = build(withAlerts);
    for (const k of ['SiteUrl', 'GenerateUrl', 'ApiKeySecretArn']) {
      expect(template.toJSON().Outputs).toHaveProperty(k);
    }
  });
});

describe('alerts', () => {
  it('creates topic, alarm and a budget with four notifications when an email is given', () => {
    const { template } = build(withAlerts);
    template.resourceCountIs('AWS::SNS::Topic', 1);
    template.resourceCountIs('AWS::CloudWatch::Alarm', 1);
    template.resourceCountIs('AWS::Budgets::Budget', 1);
    const budget = Object.values(template.findResources('AWS::Budgets::Budget'))[0]!;
    expect((budget.Properties as any).NotificationsWithSubscribers).toHaveLength(4);
  });

  it('creates none, and warns, without an email', () => {
    const { stack, template } = build();
    template.resourceCountIs('AWS::SNS::Topic', 0);
    template.resourceCountIs('AWS::CloudWatch::Alarm', 0);
    template.resourceCountIs('AWS::Budgets::Budget', 0);
    Annotations.fromStack(stack).hasWarning('*', Match.stringLikeRegexp('alertEmail'));
  });
});

describe('options', () => {
  it('reserves concurrency only when asked', () => {
    const { template } = build({ reservedConcurrency: '2' });
    template.hasResourceProperties('AWS::Lambda::Function', { ReservedConcurrentExecutions: 2 });
  });

  it('creates an unknown runtime by name', () => {
    const { template } = build({ lambdaRuntime: 'nodejs26.x' });
    template.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs26.x' });
  });
});

describe('missing Studio build', () => {
  it('fails with the command to run', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'vts-empty-'));
    try {
      const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
      const settings = readSettings((k) => ({ studioDist: empty })[k as 'studioDist']);
      expect(() => new VibeToSwfStack(app, 'X', { settings, repoRoot })).toThrow('npm run build -w apps/studio');
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('determinism (PROP-INF-003)', () => {
  it('synthesizes the same template twice', () => {
    const a = JSON.stringify(build(withAlerts).template.toJSON());
    const b = JSON.stringify(build(withAlerts).template.toJSON());
    expect(a).toBe(b);
  });
});
