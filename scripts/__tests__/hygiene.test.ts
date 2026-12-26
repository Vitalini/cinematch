import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..', '..');
let repo: string;

function git(...args: string[]) {
  execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
}

function run(script: string, ...args: string[]) {
  return spawnSync('bash', [join(repo, script), ...args], { cwd: repo, encoding: 'utf8' });
}

function stage(name: string, content: string) {
  writeFileSync(join(repo, name), content);
  git('add', name);
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'cinematch-hygiene-'));
  git('init', '-q');
  cpSync(join(root, 'scripts'), join(repo, 'scripts'), { recursive: true });
  for (const f of ['.secretlintrc.json', '.secretlintignore', '.pii-allow']) cpSync(join(root, f), join(repo, f));
  writeFileSync(join(repo, '.gitignore'), 'node_modules\n');
  symlinkSync(join(root, 'node_modules'), join(repo, 'node_modules'));
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('pre-commit hook', () => {
  it('blocks a staged AWS-style secret', () => {
    // Built at runtime so this file never contains a literal key.
    const id = ['AKIA', 'QYLPMN5HHHFPZAM2'].join('');
    const secret = ['1tUm636uS1yOEcfP5pvf', 'qJ/ml36mF7AkyHsEU0IU'].join('');
    stage('creds.txt', `aws_access_key_id = ${id}\naws_secret_access_key = ${secret}\n`);
    expect(run('scripts/hooks/pre-commit').status).toBe(1);
  });

  it('passes clean staged files', () => {
    stage('notes.txt', 'A film list for tonight.\n');
    expect(run('scripts/hooks/pre-commit').status).toBe(0);
  });
});

describe('scan-pii.sh --staged', () => {
  it('flags an absolute home path', () => {
    stage('a.txt', `ok\nsee ${['', 'Users', 'someone', 'notes'].join('/')}\n`);
    const r = run('scripts/scan-pii.sh', '--staged');
    expect(r.status).toBe(1);
    expect(r.stdout.trim()).toBe('a.txt:2');
  });

  it('flags an email address', () => {
    stage('b.txt', `write to ${['someone', 'example.org'].join('@')}\n`);
    const r = run('scripts/scan-pii.sh', '--staged');
    expect(r.status).toBe(1);
    expect(r.stdout.trim()).toBe('b.txt:1');
  });

  it('allows a GitHub noreply address', () => {
    stage('c.txt', `author ${['123+someone', 'users.noreply.github.com'].join('@')}\n`);
    expect(run('scripts/scan-pii.sh', '--staged').status).toBe(0);
  });

  it('flags names from the local denylist', () => {
    writeFileSync(join(repo, '.pii-denylist'), 'Jane Example\n');
    stage('d.txt', 'Made by jane example.\n');
    const r = run('scripts/scan-pii.sh', '--staged');
    expect(r.status).toBe(1);
    expect(r.stdout.trim()).toBe('d.txt:1');
  });

  it('flags a denylisted name on a line with an allowed noreply address', () => {
    writeFileSync(join(repo, '.pii-denylist'), 'Jane Example\n');
    stage('f.txt', `Co-authored-by: Jane Example <${['123+someone', 'users.noreply.github.com'].join('@')}>\n`);
    const r = run('scripts/scan-pii.sh', '--staged');
    expect(r.status).toBe(1);
    expect(r.stdout.trim()).toBe('f.txt:1');
  });

  it('scans a file that was renamed and edited', () => {
    stage('g.txt', 'A film list for tonight.\n'.repeat(20));
    git('-c', 'user.name=t', '-c', `user.email=${['t', 'users.noreply.github.com'].join('@')}`, 'commit', '-qm', 'base', '--no-verify');
    git('mv', 'g.txt', 'h.txt');
    stage('h.txt', 'A film list for tonight.\n'.repeat(20) + `write to ${['someone', 'example.org'].join('@')}\n`);
    const r = run('scripts/scan-pii.sh', '--staged');
    expect(r.status).toBe(1);
    expect(r.stdout.trim()).toBe('h.txt:21');
    expect(run('scripts/hooks/pre-commit').status).toBe(1);
  });

  it('passes a clean tree', () => {
    stage('e.txt', 'Nothing personal here.\n');
    expect(run('scripts/scan-pii.sh', '--staged').status).toBe(0);
  });
});

describe('scan-pii.sh commit metadata', () => {
  const commit = (author: string, message: string) =>
    git('-c', 'user.name=GitHub', '-c', `user.email=${['noreply', 'github.com'].join('@')}`, 'commit', '-q', '--allow-empty', '--no-verify', `--author=${author}`, '-m', message);

  it('allows a Dependabot commit with its sign-off', () => {
    commit(`dependabot[bot] <${['49699333+dependabot[bot]', 'users.noreply.github.com'].join('@')}>`, `Bump a package\n\nSigned-off-by: dependabot[bot] <${['support', 'github.com'].join('@')}>`);
    expect(run('scripts/scan-pii.sh').status).toBe(0);
  });

  it('flags a sign-off with another address', () => {
    commit(`t <${['t', 'users.noreply.github.com'].join('@')}>`, `Fix a typo\n\nSigned-off-by: Someone <${['someone', 'example.org'].join('@')}>`);
    const r = run('scripts/scan-pii.sh');
    expect(r.status).toBe(1);
    expect(r.stdout.trim()).toBe('commit-metadata:7');
  });
});
