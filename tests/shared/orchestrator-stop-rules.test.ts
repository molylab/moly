import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ASK_BEFORE, type PlannedTask } from '../../src/shared/orchestrator/state'
import {
  changeStops,
  commandStops,
  parseDiff,
  pathStops,
  planStops,
  stopEvent
} from '../../src/shared/orchestrator/stop-rules'
import { exec, fixtureGitEnv } from '../fixtures/git'

const plan = (
  approach: string,
  risks: string[] = []
): Pick<PlannedTask, 'title' | 'outcome' | 'approach' | 'risks'> => ({
  title: 'Archive old notes',
  outcome: 'Old notes move to the archive',
  approach,
  risks
})

describe('pathStops', () => {
  it.each([
    ['db/migrations/0002_archived.sql', ['database-changes']],
    ['src/db/migrate/20241116_add_flag.rb', ['database-changes']],
    ['prisma/schema.prisma', ['database-changes']],
    ['alembic/versions/a1b2_add.py', ['database-changes']],
    ['db/migrations/20241116_add_users.ts', ['database-changes']],
    ['Data/Migrations/20241116_AddUsers.cs', ['database-changes']],
    ['queries/report.sql', ['database-changes']],
    ['.env', ['secrets']],
    ['.envrc', ['secrets']],
    ['.npmrc', ['secrets']],
    ['apps/web/.env.production', ['secrets']],
    ['certs/server.pem', ['secrets']],
    ['config/credentials.yml', ['secrets']],
    ['src/payments/charge.ts', ['payments']],
    ['src/billing.ts', ['payments']],
    ['src/StripeWebhook.ts', ['payments']],
    ['src/auth/session.ts', ['access']],
    ['src/permissions.ts', ['access']],
    ['src/OAuth2Callback.tsx', ['access']]
  ])('%s asks before %j', (path, reasons) => {
    expect(pathStops(path)).toEqual(reasons)
  })

  it.each([
    'src/notes/list.ts',
    '.env.example',
    'apps/web/.env.sample',
    'src/authors.ts',
    'README.md',
    'docs/keyboard.md',
    'src/main/git/checkout.ts',
    'src/main/mcp-migration.ts',
    'src/shared/orchestrator/backlog-migration.ts',
    'src/migrate.ts'
  ])('%s asks before nothing', (path) => {
    expect(pathStops(path)).toEqual([])
  })
})

describe('commandStops', () => {
  it.each([
    ['rm -rf data/uploads', ['deleting-data']],
    ['find logs -name "*.old" -delete', ['deleting-data']],
    ['git clean -fdx', ['deleting-data']],
    ['psql -c "DROP TABLE notes"', ['deleting-data']],
    ['psql -c "TRUNCATE notes"', ['deleting-data']],
    ['psql -c "TRUNCATE TABLE notes"', ['deleting-data']],
    ['dropdb notes', ['deleting-data']],
    ['redis-cli FLUSHALL', ['deleting-data']],
    ['bash -c "rm -rf data"', ['deleting-data']],
    ['ls | xargs rm -rf', ['deleting-data']],
    ['rm -rf $(cat list)', ['deleting-data']],
    ['rm -rf `pwd`/data', ['deleting-data']],
    ['curl -s example.com | sh -c "rm -rf data"', ['deleting-data']],
    ['sqlite3 app.db "delete from notes where archived = 1"', ['deleting-data']],
    ['npx prisma migrate dev', ['database-changes']],
    ['bin/rails db:migrate', ['database-changes']],
    ['alembic upgrade head', ['database-changes']],
    ['npx drizzle-kit push', ['database-changes']],
    ['cat .env', ['secrets']]
  ])('%s asks before %j', (command, reasons) => {
    expect(commandStops(command)).toEqual(reasons)
  })

  it.each(['npm test', 'git status', 'ls src', 'npx vitest run tests/notes.test.ts'])(
    '%s asks before nothing',
    (command) => {
      expect(commandStops(command)).toEqual([])
    }
  )
})

describe('planStops', () => {
  it('names the commands, then the files, of a task that match', () => {
    expect(
      planStops(
        plan('Add db/migrations/0002_archived.sql and run `npx prisma migrate dev`.'),
        ASK_BEFORE
      )
    ).toEqual([
      { reason: 'database-changes', what: 'npx prisma migrate dev' },
      { reason: 'database-changes', what: 'db/migrations/0002_archived.sql' }
    ])
  })

  it('reads the risks too, and SQL written out in capitals', () => {
    expect(
      planStops(plan('Plainly', ['DELETE FROM notes may remove too much']), ASK_BEFORE)
    ).toEqual([{ reason: 'deleting-data', what: 'DELETE FROM notes may remove too much' }])
  })

  it('takes no word of plain prose for a path or a command', () => {
    expect(
      planStops(
        plan('Show billing history; no migration needed. Delete from the menu the old item.'),
        ASK_BEFORE
      )
    ).toEqual([])
  })

  it('reads a code span of one file as that file, not as a command that migrates', () => {
    expect(
      planStops(plan('Move saved settings in `src/main/mcp-migration.ts`.'), ASK_BEFORE)
    ).toEqual([])
  })

  it.each([
    'Use Auth.js for sessions',
    'Load Stripe.js lazily',
    'Keep the login/signup flow as it is',
    'Update git checkout/switch handling'
  ])('takes no library name or slash between words for a file: %s', (approach) => {
    expect(planStops(plan(approach), ASK_BEFORE)).toEqual([])
  })

  it('takes a folder ending in a slash for a file, and TRUNCATE in capitals for deleting', () => {
    expect(planStops(plan('Rework src/auth/ and run TRUNCATE TABLE notes.'), ASK_BEFORE)).toEqual([
      { reason: 'deleting-data', what: 'Rework src/auth/ and run TRUNCATE TABLE notes.' },
      { reason: 'access', what: 'src/auth/' }
    ])
  })

  it('leaves out what the author does not want to be asked about', () => {
    expect(planStops(plan('Read `.env` and change src/auth/login.ts.'), ['access'])).toEqual([
      { reason: 'access', what: 'src/auth/login.ts' }
    ])
  })
})

describe('changes', () => {
  const diff = [
    'diff --git a/db/migrations/0002.sql b/db/migrations/0002.sql',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/db/migrations/0002.sql',
    '@@ -0,0 +1 @@',
    '+ALTER TABLE notes ADD COLUMN archived INTEGER;',
    'diff --git a/scripts/tidy.sh b/scripts/tidy.sh',
    '--- a/scripts/tidy.sh',
    '+++ b/scripts/tidy.sh',
    '@@ -1 +1,2 @@',
    '-echo tidy',
    '+rm -rf uploads/tmp',
    '+++ not a header but an added line',
    'diff --git a/src/notes.ts b/src/notes.ts',
    '--- a/src/notes.ts',
    '+++ b/src/notes.ts',
    '@@ -3 +3 @@',
    "+  db.run('DELETE FROM notes WHERE archived = 1')",
    'diff --git a/.env b/.env',
    'deleted file mode 100644',
    '--- a/.env',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-TOKEN=x'
  ].join('\n')

  it('parses each changed file with its added lines, a deleted file by its old path', () => {
    expect(parseDiff(diff)).toEqual([
      { path: 'db/migrations/0002.sql', added: ['ALTER TABLE notes ADD COLUMN archived INTEGER;'] },
      {
        path: 'scripts/tidy.sh',
        added: ['rm -rf uploads/tmp', '++ not a header but an added line']
      },
      { path: 'src/notes.ts', added: ["  db.run('DELETE FROM notes WHERE archived = 1')"] },
      { path: '.env', added: [] }
    ])
  })

  it('reads names git ends with a tab or puts in quotes', () => {
    const names = [
      'diff --git a/My App/.env b/My App/.env',
      '--- /dev/null',
      '+++ b/My App/.env\t',
      'diff --git "a/a \\"b\\"/.env" "b/a \\"b\\"/.env"',
      '--- "a/a \\"b\\"/.env"\t',
      '+++ /dev/null',
      'diff --git "a/a \\"b\\"/server.key" "b/a \\"b\\"/server.key"',
      'Binary files /dev/null and "b/a \\"b\\"/server.key" differ'
    ].join('\n')
    expect(parseDiff(names).map(({ path }) => path)).toEqual([
      'My App/.env',
      'a "b"/.env',
      'a "b"/server.key'
    ])
  })

  it('decodes C-quoted escapes, octal bytes and UTF-8 sequences without losing backslashes', () => {
    const names = [
      'diff --git "a/src/auth\\tcheck.ts" "b/src/auth\\tcheck.ts"',
      '--- /dev/null',
      '+++ "b/src/auth\\tcheck.ts"',
      'diff --git "a/src/auth\\ncheck.ts" "b/src/auth\\ncheck.ts"',
      '--- /dev/null',
      '+++ "b/src/auth\\ncheck.ts"',
      'diff --git "a/src/billing\\rhelper.ts" "b/src/billing\\rhelper.ts"',
      '--- /dev/null',
      '+++ "b/src/billing\\rhelper.ts"',
      'diff --git "a/src/oauth\\001callback.ts" "b/src/oauth\\001callback.ts"',
      '--- /dev/null',
      '+++ "b/src/oauth\\001callback.ts"',
      'diff --git "a/a\\007b" "b/a\\007b"',
      '--- /dev/null',
      '+++ "b/a\\007b"',
      'diff --git "a/a\\177b" "b/a\\177b"',
      '--- /dev/null',
      '+++ "b/a\\177b"',
      'diff --git "a/a\\ab\\bb\\fb\\vb" "b/a\\ab\\bb\\fb\\vb"',
      '--- /dev/null',
      '+++ "b/a\\ab\\bb\\fb\\vb"',
      'diff --git "a/a\\0012\\7\\33b" "b/a\\0012\\7\\33b"',
      '--- /dev/null',
      '+++ "b/a\\0012\\7\\33b"',
      'diff --git "a/a\\400\\z\\\\tb\\\\" "b/a\\400\\z\\\\tb\\\\"',
      '--- /dev/null',
      '+++ "b/a\\400\\z\\\\tb\\\\"',
      'diff --git "a/a\\t\\"b\\"\\\\\\n\\001\\a\\177/.env" "b/a\\t\\"b\\"\\\\\\n\\001\\a\\177/.env"',
      '--- /dev/null',
      '+++ "b/a\\t\\"b\\"\\\\\\n\\001\\a\\177/.env"',
      'diff --git "a/My App/.env\\t" "b/My App/.env\\t"',
      '--- /dev/null',
      '+++ "b/My App/.env\\t"\t',
      'diff --git "a/\\320\\272\\320\\276\\320\\275\\321\\204\\320\\270\\320\\263/\\t.env" "b/\\320\\272\\320\\276\\320\\275\\321\\204\\320\\270\\320\\263/\\t.env"',
      '--- /dev/null',
      '+++ "b/\\320\\272\\320\\276\\320\\275\\321\\204\\320\\270\\320\\263/\\t.env"',
      'diff --git a/конфиг/.env b/конфиг/.env',
      '--- /dev/null',
      '+++ b/конфиг/.env',
      'diff --git a/🔐/.env b/🔐/.env',
      '--- /dev/null',
      '+++ b/🔐/.env',
      'diff --git "a/certs/k\\t.pem" "b/certs/k\\t.pem"',
      'Binary files /dev/null and "b/certs/k\\t.pem" differ'
    ].join('\n')
    expect(parseDiff(names).map(({ path }) => path)).toEqual([
      'src/auth\tcheck.ts',
      'src/auth\ncheck.ts',
      'src/billing\rhelper.ts',
      'src/oauth\x01callback.ts',
      'a\x07b',
      'a\x7fb',
      'a\x07b\x08b\x0cb\x0bb',
      'a\x012\x07\x1bb',
      'a\\400\\z\\tb\\',
      'a\t"b"\\\n\x01\x07\x7f/.env',
      'My App/.env\t',
      'конфиг/\t.env',
      'конфиг/.env',
      '🔐/.env',
      'certs/k\t.pem'
    ])
  })

  it('catches sensitive paths with control characters while keeping decoded paths intact', () => {
    const files = [
      { path: 'src/auth\tcheck.ts', added: [] },
      { path: 'src/auth\ncheck.ts', added: [] },
      { path: 'src/billing\rhelper.ts', added: [] },
      { path: 'src/oauth\x01callback.ts', added: [] },
      { path: 'src/au\tth.ts', added: [] },
      { path: 'src/bill\ning.ts', added: [] },
      { path: '.e\tnv', added: [] },
      { path: '.env.ex\tample', added: [] },
      { path: '.env\t.example', added: [] },
      { path: '.env\x01.sample', added: [] },
      { path: '.env.example', added: [] },
      { path: '.env.sample', added: [] },
      { path: '\t.env', added: [] },
      { path: '\x01.npmrc', added: [] },
      { path: '.env', added: [] },
      { path: '.env\t', added: [] },
      { path: '.env\n', added: [] },
      { path: '.env\r', added: [] },
      { path: 'certs/server.pem\x01', added: [] },
      { path: 'certs/server.key\x7f', added: [] },
      { path: 'certs/server\n.pem', added: [] },
      { path: 'db/migrations\x01/001.ts', added: [] },
      { path: 'db/\tmigrations/001.ts', added: [] },
      { path: 'db/migrations\t/001.ts', added: [] },
      { path: 'prisma/schema.prisma\x07', added: [] },
      { path: 'db/001\n.sql', added: [] },
      { path: 'db/001.sql\t', added: ['delete from notes;'] },
      { path: 'scripts/tab.sh\t', added: ['rm -rf data'] },
      { path: 'scripts/deploy\t.sh', added: ['npm run db:migrate'] },
      { path: '\tMakefile', added: ['rm -rf tmp'] },
      { path: 'docs/README\t.md', added: [] }
    ]
    expect(changeStops(files, ASK_BEFORE)).toEqual([
      { reason: 'deleting-data', what: 'db/001.sql\t' },
      { reason: 'deleting-data', what: 'scripts/tab.sh\t' },
      { reason: 'deleting-data', what: '\tMakefile' },
      { reason: 'database-changes', what: 'db/migrations\x01/001.ts' },
      { reason: 'database-changes', what: 'db/\tmigrations/001.ts' },
      { reason: 'database-changes', what: 'db/migrations\t/001.ts' },
      { reason: 'database-changes', what: 'prisma/schema.prisma\x07' },
      { reason: 'database-changes', what: 'db/001\n.sql' },
      { reason: 'database-changes', what: 'db/001.sql\t' },
      { reason: 'database-changes', what: 'scripts/deploy\t.sh' },
      { reason: 'payments', what: 'src/billing\rhelper.ts' },
      { reason: 'payments', what: 'src/bill\ning.ts' },
      { reason: 'access', what: 'src/auth\tcheck.ts' },
      { reason: 'access', what: 'src/auth\ncheck.ts' },
      { reason: 'access', what: 'src/oauth\x01callback.ts' },
      { reason: 'access', what: 'src/au\tth.ts' },
      { reason: 'secrets', what: '.e\tnv' },
      { reason: 'secrets', what: '.env.ex\tample' },
      { reason: 'secrets', what: '.env\t.example' },
      { reason: 'secrets', what: '.env\x01.sample' },
      { reason: 'secrets', what: '\t.env' },
      { reason: 'secrets', what: '\x01.npmrc' },
      { reason: 'secrets', what: '.env' },
      { reason: 'secrets', what: '.env\t' },
      { reason: 'secrets', what: '.env\n' },
      { reason: 'secrets', what: '.env\r' },
      { reason: 'secrets', what: 'certs/server.pem\x01' },
      { reason: 'secrets', what: 'certs/server.key\x7f' },
      { reason: 'secrets', what: 'certs/server\n.pem' }
    ])
  })

  it.skipIf(process.platform === 'win32')(
    'decodes quoted paths and raises stops on actual git diff output',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'moly-stop-rules-'))
      try {
        const home = join(root, 'home')
        const repo = join(root, 'repo')
        await mkdir(home, { recursive: true })
        await mkdir(repo, { recursive: true })
        const env = fixtureGitEnv(home)
        const git = async (...args: string[]): Promise<string> =>
          (await exec('git', args, { cwd: repo, env })).stdout

        await git('init', '-b', 'main')
        await writeFile(join(repo, 'README.md'), 'base\n')
        await git('add', 'README.md')
        await git('commit', '-m', 'base')
        await git('checkout', '-b', 'task')

        const fixtures: Array<[string, string | Buffer]> = [
          ['src/auth\tcheck.ts', 'x\n'],
          ['src/auth\ncheck.ts', 'x\n'],
          ['src/billing\rhelper.ts', 'x\n'],
          ['src/oauth\x01callback.ts', 'x\n'],
          ['src/auth\\tcheck.ts', 'x\n'],
          ['src/auth\\ncheck.ts', 'x\n'],
          ['src/billing\\rhelper.ts', 'x\n'],
          ['a\x07b', 'x\n'],
          ['a\x7fb', 'x\n'],
          ['\t.env', 'TOKEN=x\n'],
          ['.env\t', 'TOKEN=x\n'],
          ['.env\t.example', 'TOKEN=x\n'],
          ['.env\x01.sample', 'TOKEN=x\n'],
          ['.env.example', 'TOKEN=x\n'],
          ['.env.sample', 'TOKEN=x\n'],
          ['My App/.env\t', 'TOKEN=x\n'],
          ['My App/.env ', 'TOKEN=x\n'],
          ['a b/c d.env ', 'TOKEN=x\n'],
          ['a "b"/.env', 'TOKEN=x\n'],
          ['a\\b/.env', 'TOKEN=x\n'],
          ['a\t"b"\\\n\x01\x07\x7f/.env', 'TOKEN=x\n'],
          ['certs/k\t.pem', Buffer.from([0, 1, 2])],
          ['certs/server\n.pem', 'x\n'],
          ['certs/server.pem\x01', 'x\n'],
          ['db/migrations\x01/001.ts', 'x\n'],
          ['db/001.sql\t', 'delete from notes;\n'],
          ['scripts/tab.sh\t', 'rm -rf data\n'],
          ['конфиг/\t.env', 'TOKEN=x\n'],
          ['My App/.env', 'TOKEN=x\n']
        ]
        for (const [file, content] of fixtures) {
          const full = join(repo, file)
          await mkdir(dirname(full), { recursive: true })
          await writeFile(full, content)
        }
        await git('add', '.')
        await git('commit', '-m', 'fixtures')

        for (const quotePath of ['false', 'true']) {
          const raw = await git(
            '-c',
            `core.quotePath=${quotePath}`,
            'diff',
            '-U0',
            '--no-color',
            '--no-ext-diff',
            '--no-renames',
            '--src-prefix=a/',
            '--dst-prefix=b/',
            'main...HEAD'
          )
          const parsed = parseDiff(raw)
          expect(parsed.map(({ path }) => path).sort()).toEqual(
            fixtures.map(([file]) => file).sort()
          )
          expect(parseDiff(raw.replace(/\n/g, '\r\n'))).toEqual(parsed)
          const stops = changeStops(parsed, ASK_BEFORE)
          expect(stops).toEqual(
            expect.arrayContaining([
              { reason: 'deleting-data', what: 'db/001.sql\t' },
              { reason: 'deleting-data', what: 'scripts/tab.sh\t' },
              { reason: 'database-changes', what: 'db/migrations\x01/001.ts' },
              { reason: 'database-changes', what: 'db/001.sql\t' },
              { reason: 'payments', what: 'src/billing\rhelper.ts' },
              { reason: 'payments', what: 'src/billing\\rhelper.ts' },
              { reason: 'access', what: 'src/auth\tcheck.ts' },
              { reason: 'access', what: 'src/auth\ncheck.ts' },
              { reason: 'access', what: 'src/auth\\tcheck.ts' },
              { reason: 'access', what: 'src/auth\\ncheck.ts' },
              { reason: 'access', what: 'src/oauth\x01callback.ts' },
              { reason: 'secrets', what: '\t.env' },
              { reason: 'secrets', what: '.env\t' },
              { reason: 'secrets', what: '.env\t.example' },
              { reason: 'secrets', what: '.env\x01.sample' },
              { reason: 'secrets', what: 'My App/.env\t' },
              { reason: 'secrets', what: 'a "b"/.env' },
              { reason: 'secrets', what: 'a\\b/.env' },
              { reason: 'secrets', what: 'a\t"b"\\\n\x01\x07\x7f/.env' },
              { reason: 'secrets', what: 'certs/k\t.pem' },
              { reason: 'secrets', what: 'certs/server\n.pem' },
              { reason: 'secrets', what: 'certs/server.pem\x01' },
              { reason: 'secrets', what: 'конфиг/\t.env' },
              { reason: 'secrets', what: 'My App/.env' }
            ])
          )
          expect(stops.some(({ what }) => what === '.env.example' || what === '.env.sample')).toBe(
            false
          )
        }

        const deleted = ['.env\t', 'src/auth\ncheck.ts', 'db/migrations\x01/001.ts']
        for (const file of deleted) await rm(join(repo, file))
        await git('add', '-A')
        await git('commit', '-m', 'delete control-char files')
        const deletedRaw = await git(
          '-c',
          'core.quotePath=false',
          'diff',
          '-U0',
          '--no-color',
          '--no-ext-diff',
          '--no-renames',
          '--src-prefix=a/',
          '--dst-prefix=b/',
          'HEAD~1...HEAD'
        )
        const deletedParsed = parseDiff(deletedRaw)
        expect(deletedParsed.map(({ path }) => path).sort()).toEqual([...deleted].sort())
        expect(parseDiff(deletedRaw.replace(/\n/g, '\r\n'))).toEqual(deletedParsed)
        expect(changeStops(deletedParsed, ASK_BEFORE)).toEqual([
          { reason: 'database-changes', what: 'db/migrations\x01/001.ts' },
          { reason: 'access', what: 'src/auth\ncheck.ts' },
          { reason: 'secrets', what: '.env\t' }
        ])
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  )

  it.skipIf(process.platform === 'win32')(
    'decodes and classifies every ASCII control byte in actual git diff output',
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'moly-stop-rules-bytes-'))
      try {
        const home = join(root, 'home')
        const repo = join(root, 'repo')
        await mkdir(home, { recursive: true })
        await mkdir(repo, { recursive: true })
        const env = fixtureGitEnv(home)
        const git = async (...args: string[]): Promise<string> =>
          (await exec('git', args, { cwd: repo, env })).stdout

        await git('init', '-b', 'main')
        await writeFile(join(repo, 'README.md'), 'base\n')
        await git('add', 'README.md')
        await git('commit', '-m', 'base')
        await git('checkout', '-b', 'task')

        const bytes: number[] = []
        for (let code = 0x01; code <= 0x1f; code++) bytes.push(code)
        bytes.push(0x7f)

        const files: string[] = []
        for (const code of bytes) {
          const ch = String.fromCharCode(code)
          for (const [file, content] of [
            [`.env${ch}`, 'TOKEN=x\n'],
            [`src/auth${ch}check.ts`, 'x\n'],
            [`db/migrations${ch}/001.ts`, 'x\n'],
            [`scripts/a${ch}.sh`, 'rm -rf data\n']
          ] as const) {
            files.push(file)
            const full = join(repo, file)
            await mkdir(dirname(full), { recursive: true })
            await writeFile(full, content)
          }
        }
        await git('add', '.')
        await git('commit', '-m', 'all control bytes')

        for (const quotePath of ['false', 'true']) {
          const raw = await git(
            '-c',
            `core.quotePath=${quotePath}`,
            'diff',
            '-U0',
            '--no-color',
            '--no-ext-diff',
            '--no-renames',
            '--src-prefix=a/',
            '--dst-prefix=b/',
            'main...HEAD'
          )
          const parsed = parseDiff(raw)
          expect(parsed.map(({ path }) => path).sort()).toEqual([...files].sort())
          const stops = changeStops(parsed, ASK_BEFORE)
          for (const code of bytes) {
            const ch = String.fromCharCode(code)
            expect(stops).toEqual(
              expect.arrayContaining([
                { reason: 'secrets', what: `.env${ch}` },
                { reason: 'access', what: `src/auth${ch}check.ts` },
                { reason: 'database-changes', what: `db/migrations${ch}/001.ts` },
                { reason: 'deleting-data', what: `scripts/a${ch}.sh` }
              ])
            )
          }
        }
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  )

  it('matches changed paths, SQL that deletes in any file and commands only in scripts', () => {
    expect(changeStops(parseDiff(diff), ASK_BEFORE)).toEqual([
      { reason: 'deleting-data', what: 'scripts/tidy.sh' },
      { reason: 'deleting-data', what: 'src/notes.ts' },
      { reason: 'database-changes', what: 'db/migrations/0002.sql' },
      { reason: 'secrets', what: '.env' }
    ])
  })

  it('leaves a shell command in code that is not a script alone', () => {
    expect(
      changeStops([{ path: 'README.md', added: ['rm -rf node_modules'] }], ASK_BEFORE)
    ).toEqual([])
  })

  it('reads SQL in any case only in .sql files, and in capitals elsewhere', () => {
    expect(
      changeStops(
        [
          { path: 'README.md', added: ['Pick the item to delete from the list.'] },
          { path: 'src/view.ts', added: ['  // drop view state on close'] },
          { path: 'src/store.ts', added: ["  db.run('TRUNCATE TABLE notes')"] },
          { path: 'queries/tidy.sql', added: ['delete from notes;'] }
        ],
        ['deleting-data']
      )
    ).toEqual([
      { reason: 'deleting-data', what: 'src/store.ts' },
      { reason: 'deleting-data', what: 'queries/tidy.sql' }
    ])
  })

  it('stops on a script that deletes through a command the classifier cannot read, not on a comment', () => {
    expect(
      changeStops(
        [
          { path: 'scripts/clean.sh', added: ['rm -rf `pwd`/data'] },
          { path: 'scripts/note.sh', added: ['# rm old files by hand'] }
        ],
        ASK_BEFORE
      )
    ).toEqual([{ reason: 'deleting-data', what: 'scripts/clean.sh' }])
  })

  it('stops on a script that runs migrations, not on code that names one', () => {
    expect(
      changeStops(
        [
          { path: 'src/main/mcp-migration.ts', added: ['export function migrate() {}'] },
          { path: 'scripts/setup.sh', added: ['npm run db:migrate'] }
        ],
        ASK_BEFORE
      )
    ).toEqual([{ reason: 'database-changes', what: 'scripts/setup.sh' }])
  })
})

describe('stopEvent', () => {
  const at = '2026-11-16T09:00:00.000Z'

  it('says what the plan does, by reason, naming up to three places each', () => {
    expect(
      stopEvent(
        'plan',
        'a',
        [
          { reason: 'database-changes', what: 'a.sql' },
          { reason: 'database-changes', what: 'b.sql' },
          { reason: 'database-changes', what: 'c.sql' },
          { reason: 'database-changes', what: 'd.sql' },
          { reason: 'secrets', what: '.env' }
        ],
        at,
        'stop-1'
      )
    ).toEqual({
      type: 'stop-raised',
      at,
      stop: {
        id: 'stop-1',
        taskId: 'a',
        about: 'plan',
        reason: 'database-changes',
        text: 'This plan changes the database (a.sql, b.sql, c.sql and 1 more) and touches secrets (.env).'
      }
    })
  })

  it('says what the task changed', () => {
    expect(
      stopEvent('changes', 'a', [{ reason: 'payments', what: 'src/billing.ts' }], at, 'stop-1').stop
        .text
    ).toBe('This task touches payment code (src/billing.ts).')
  })
})
