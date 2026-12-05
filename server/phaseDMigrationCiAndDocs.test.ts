import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Phase D — Migration Catalog Sync, CI PostgreSQL 17 Alignment & Documentation', () => {
  const rootDir = process.cwd();

  it('catalogs every single SQL migration file in supabase/migrations/README.md and .github/workflows/backend-ci.yml', () => {
    const migrationsDir = path.join(rootDir, 'supabase/migrations');
    const sqlFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    expect(sqlFiles.length).toBeGreaterThanOrEqual(42);

    const migrationsReadme = fs.readFileSync(
      path.join(migrationsDir, 'README.md'),
      'utf8'
    );
    const backendCi = fs.readFileSync(
      path.join(rootDir, '.github/workflows/backend-ci.yml'),
      'utf8'
    );

    expect(backendCi).toContain('image: postgres:17');

    for (const file of sqlFiles) {
      expect(migrationsReadme).toContain(file);
      expect(backendCi).toContain(`supabase/migrations/${file}`);
    }
  });

  it('documents multi-provider AI keys and signal worker tokens in .env.example and README.md', () => {
    const envExample = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
    const readme = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf8');

    for (const key of [
      'GEMINI_API_KEY',
      'DEEPSEEK_API_KEY',
      'OPENAI_API_KEY',
      'ANTHROPIC_API_KEY',
      'SABI_AI_PROVIDER_ORDER',
      'SABI_DEEPSEEK_MODEL',
      'SIGNAL_WORKER_SECRET',
      'SABI_INTERNAL_JOB_TOKEN',
    ]) {
      expect(envExample).toContain(`${key}=`);
    }

    expect(readme).toContain('DEEPSEEK_API_KEY');
    expect(readme).toContain('SIGNAL_WORKER_SECRET');
    expect(readme).toContain('CONTRIBUTING.md');
    expect(readme).toContain('docs/openapi.json');
  });

  it('provides CONTRIBUTING.md and a valid OpenAPI 3.1 contract snapshot at docs/openapi.json', () => {
    const contributingPath = path.join(rootDir, 'CONTRIBUTING.md');
    expect(fs.existsSync(contributingPath)).toBe(true);
    const contributing = fs.readFileSync(contributingPath, 'utf8');
    expect(contributing).toContain('Database Migration Rules');
    expect(contributing).toContain('Multi-Provider AI Gateway');
    expect(contributing).toContain('npm run android:play:check');

    const openapiPath = path.join(rootDir, 'docs/openapi.json');
    expect(fs.existsSync(openapiPath)).toBe(true);
    const spec = JSON.parse(fs.readFileSync(openapiPath, 'utf8'));
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.version).toBe('2.4.0');
    expect(spec.paths['/api/health']).toBeDefined();
    expect(spec.paths['/api/profile/onboarding']).toBeDefined();
    expect(spec.paths['/api/learning/activity/sync']).toBeDefined();
    expect(spec.paths['/api/ai/explain']).toBeDefined();
    expect(spec.paths['/api/ai/chat']).toBeDefined();
    expect(spec.paths['/api/ai/tutor/question-help']).toBeDefined();
    expect(spec.paths['/api/ai/tutor/chat']).toBeDefined();
    expect(spec.paths['/api/gamification/league']).toBeDefined();
    expect(spec.paths['/api/internal/dispatch-signals']).toBeDefined();
  });
});
