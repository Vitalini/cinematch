import tseslint from 'typescript-eslint';

/**
 * TMDB data is display-only: it never reaches embeddings, mood axes, ranking, reasons, the evaluation or an LLM prompt
 * (the TMDB terms bar its use with ML and AI systems).
 */
const TMDB_BAN = {
  patterns: [
    { group: ['**/data/tmdb', '**/data/tmdb/*', '**/tmdb/*', '**/film-images', '**/film-images/**', '**/watch', '**/watch.ts'], message: 'TMDB data is display-only and must not reach ranking, tagging or LLM code.' },
    { group: ['**/db/schema*'], importNames: ['tmdbDisplay', 'tmdbWatch'], message: 'TMDB data is display-only and must not reach ranking, tagging or LLM code.' },
  ],
};

const PROFILE_MESSAGE = 'The public API must not reach a stored profile.';
const PROFILE_MODULES = ['api', 'recommend-service', 'profile', 'themes', 'films', 'session', 'reactions', 'about-store', 'stats', 'series', 'releases', 'lookup-rule'];

/** Bans the server modules that read or write a stored profile, by the folder a file imports them from, and the profile tables. */
const profileBan = (from, modules = PROFILE_MODULES) => ({
  patterns: [
    ...TMDB_BAN.patterns,
    { regex: `^${from}(${modules.join('|')})(\\.ts)?$`, message: PROFILE_MESSAGE },
    // The check of the caller's address is the one part of the admin that a public route needs.
    { regex: '/admin/(?!(access|peer)(\\.ts)?$)', message: PROFILE_MESSAGE },
    { group: ['**/db/schema*'], importNames: ['profile', 'reaction', 'profileTaste', 'recommendationLog', 'tvSeriesWatch'], message: PROFILE_MESSAGE },
  ],
});
/** The folder `src/server/` as a file below it, or below `src/app/`, writes it. */
const FROM_BELOW = '(\\./)?(\\.\\./)+(server/)?';

export default tseslint.config(
  { ignores: ['node_modules/', 'data/', '.data/', '.cache/', '.next/', '.next-*/', '.playwright-mcp/', '.worktrees/', '.gate-logs/', 'coverage/', 'drizzle/', 'next-env.d.ts', 'playwright-report/', 'test-results/'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // The engine is pure: no UI, database, model, file system or network module (KTD1).
    files: ['src/engine/**/*.ts'],
    ignores: ['src/engine/__tests__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['drizzle-orm', 'drizzle-orm/*', '@electric-sql/*', 'pg', 'pg/*'], message: 'The engine must not touch the database.' },
            { group: ['@huggingface/*'], message: 'The engine must not load a model.' },
            { group: ['next', 'next/*', 'react', 'react/*', 'react-dom', 'react-dom/*'], message: 'The engine must not import UI code.' },
            {
              group: ['node:http', 'node:https', 'node:net', 'node:dgram', 'node:dns', 'node:fs', 'node:fs/*', 'node:child_process', 'undici', 'axios'],
              message: 'The engine must not do I/O.',
            },
            { group: ['../*', '!./*'], message: 'The engine imports only its own modules.' },
            ...TMDB_BAN.patterns,
          ],
        },
      ],
    },
  },
  {
    // The engine and the public API have their own blocks. This one: what feeds or words a pick, and the text and facts behind it.
    files: [
      'src/server/{candidates,reason-line,reason-templates,recommend-service,build-profile,profile,themes,theme-ids,scale-cache,search,parse-text,kids-words,text-names,request-parts,rating,overrides,conditions,text-words,negation-scope,refusals,refused-titles,releases,release-list,genre-order,suitability,lookup-rule,film-marks,about-answers,series}.ts',
      'src/data/{wikidata,wikipedia,releases}/**/*.ts',
      'src/data/{derive,film-facts}.ts',
      'src/eval/**/*.ts',
      'src/data/axes/**/*.ts',
      'src/data/embed/**/*.ts',
      'src/llm/**/*.ts',
    ],
    ignores: ['**/__tests__/**'],
    rules: { 'no-restricted-imports': ['error', TMDB_BAN] },
  },
  {
    // No public answer depends on a stored profile. Only the public runtime may open the shared one.
    files: ['src/server/public/**/*.ts', 'src/app/api/public/**/*.{ts,tsx,js,jsx}'],
    ignores: ['**/__tests__/**', 'src/server/public/runtime.ts'],
    rules: { 'no-restricted-imports': ['error', profileBan(FROM_BELOW, [...PROFILE_MODULES, 'runtime'])] },
  },
  {
    files: ['src/server/public/runtime.ts'],
    rules: { 'no-restricted-imports': ['error', profileBan(FROM_BELOW)] },
  },
  {
    files: ['src/server/recommend-core.ts'],
    rules: { 'no-restricted-imports': ['error', profileBan('\\./', [...PROFILE_MODULES, 'runtime'])] },
  },
  {
    // The MCP server is a client of the HTTP API: it opens no catalogue and no profile. Standard output is its protocol channel.
    files: ['mcp/**/*.ts'],
    ignores: ['**/__tests__/**'],
    rules: {
      'no-console': ['error', { allow: ['error'] }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!\\./[\\w-]+\\.ts$|\\.\\./src/server/public/schemas\\.ts$|@modelcontextprotocol/server(/stdio)?$|zod$|node:)',
              message: 'The MCP server imports only the public schemas, its SDK, zod and node modules.',
            },
          ],
        },
      ],
    },
  },
  {
    // Every visible UI string comes from the dictionary in src/i18n.
    files: ['src/app/**/*.tsx', 'src/components/**/*.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'JSXText[value=/[A-Za-z]/]', message: 'UI text comes from the dictionary in src/i18n.' },
        { selector: 'JSXElement > JSXExpressionContainer > Literal[value=/[A-Za-z]/]', message: 'UI text comes from the dictionary in src/i18n.' },
        { selector: 'JSXElement > JSXExpressionContainer > TemplateLiteral', message: 'UI text comes from the dictionary in src/i18n.' },
        {
          selector: 'JSXAttribute[name.name=/^(aria-label|aria-description|placeholder|title|alt|label)$/] > Literal',
          message: 'UI text comes from the dictionary in src/i18n.',
        },
      ],
    },
  },
);
