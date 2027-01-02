import { describe, expect, it } from 'vitest'
import { commandRisk, requestRisk, riskLine } from '../../src/shared/command-risk'
import { t } from '../../src/renderer/src/strings/t'

const WORKTREE = '/repos/shop/.worktrees/checkout'

function level(command: string): string {
  return commandRisk(command, WORKTREE).level
}

describe('commands that change nothing', () => {
  it.each([
    'npm test',
    'npm run test -- tests/renderer/higgsfield.test.ts',
    'npx vitest run tests/a.test.ts',
    `cd ${WORKTREE} && npm test 2>&1 | tail -20`,
    'CI=1 pytest -q',
    'go test ./...',
    'npx playwright test --project=development e2e/board.spec.ts'
  ])('%s runs the tests', (command) => {
    expect(commandRisk(command, WORKTREE)).toEqual({ level: 'safe', kind: 'tests' })
  })

  it.each(['npm run typecheck', 'npx tsc --noEmit', 'npx eslint src', 'npx prettier --check src'])(
    '%s checks the code',
    (command) => {
      expect(commandRisk(command, WORKTREE)).toEqual({ level: 'safe', kind: 'checks' })
    }
  )

  it.each([
    'git status',
    'git log --oneline -5',
    'git diff HEAD~1 -- src',
    'git branch',
    'git branch --sort -committerdate',
    'git branch --',
    'git reflog',
    'git reflog show',
    'git stash list',
    'git diff --output-indicator-new=+',
    'git diff -- --output=a.diff',
    'git -c color.ui=never diff',
    'git -c core.quotePath=false status',
    'git -c core.pager=cat log',
    'git -c core.fsmonitor=0 status',
    'git -c pager.log=off log',
    'git -c core.hooksPath= log',
    'git --config-env=user.name=NAME log',
    'git grep -eO src',
    'git grep -- -O./x.sh',
    'git diff -Oorder.txt',
    'git grep -e -O2',
    'git grep -n -e --output -- src',
    'git log --grep --output',
    'git diff --output=/dev/null'
  ])('%s looks at the history', (command) => {
    expect(commandRisk(command, WORKTREE)).toEqual({ level: 'safe', kind: 'history' })
  })

  it.each([
    'ls -la src',
    'cat package.json',
    'grep -rn "/api/" src',
    'grep -e /api/ src',
    'grep -rn -A 3 /api/ src',
    'grep -e/api/ src',
    'grep --regexp=/api/ src',
    'grep -drecurse /api/ src',
    'ag -f /api/ src',
    'rg -ttypescript /api/ src',
    'rg -g!node_modules /api/ src',
    'rg -ng*.ts /api/ src',
    'rg useMoly src | head -5',
    `cat ${WORKTREE}/README.md`,
    'find . -name "*.ts"',
    'echo done',
    "sed -n '1,20p' src/a.ts",
    "sed 's|http|https|g' src/a.ts",
    "sed -n '/foo/Ip' src/a.ts",
    'sed -n -es/a/b/Ip src/a.ts',
    'rg --files',
    'rg --files src',
    "rg --files --glob '/src/**' src",
    'grep --files /api/ src',
    'sort notes.txt'
  ])('%s only reads', (command) => {
    expect(commandRisk(command, WORKTREE)).toEqual({ level: 'safe', kind: 'reads' })
  })
})

describe('commands that change this worktree', () => {
  it.each([
    'mkdir -p src/board',
    'npx prettier --write src',
    "sed -i '' 's/a/b/' src/x.ts",
    "sed -I '' 's/a/b/' src/a.ts",
    'git branch -- topic',
    'git reset -- --hard',
    'git tag -a v1.0.0 --message "-d was removed" HEAD',
    'git add -A && git commit -m "Board cards"',
    'echo hi > notes.txt',
    'npm run build',
    'npx eslint --fix src',
    'mv a.ts b.ts',
    "sed --in-place 's/a/b/' src/x.ts",
    "sed -Ei 's/a/b/' src/x.ts",
    "sed -i.save 's/a/b/' src/x.ts",
    'find . -fls out.txt',
    'sort -o notes.txt notes.txt',
    'npm run lint:fix',
    'git checkout main',
    'git restore --staged src/a.ts',
    'git restore --stage src/a.ts',
    'git restore -qS src/a.ts',
    'git branch -am main',
    'git branch -u origin/main',
    'git checkout -bfix',
    'git checkout -b fix origin/main',
    'git checkout -qb fix origin/main',
    'git checkout -b fix origin/main --',
    'git checkout --orphan docs main',
    'git switch -cfeature',
    'git switch -c fix origin/main',
    'git switch --create=fix origin/main',
    'git branch -m main feat',
    'git branch -c main feat',
    'git tag v1.0.0',
    'git tag -am "-f" v1.0.0',
    'git reset --keep HEAD~1',
    'git tag -a v1.0.0 -m "-d is gone"',
    'git tag -a v1.0.0 --message "- fixed the login"',
    'git stash',
    'git diff --output=src/a.ts',
    'git diff --output src/a.ts',
    'git stash show -p --output=a.diff',
    `git show --output=${WORKTREE}/a.diff`,
    'git -c user.name=Ada commit -m "Board cards"',
    'git -c core.hooksPath=/dev/null commit -m "Board cards"'
  ])('%s', (command) => {
    expect(level(command)).toBe('local')
  })
})

describe('commands that reach outside this worktree', () => {
  it.each([
    ['rm -rf dist', ['deletes']],
    ['git clean -fdx', ['deletes']],
    ['find . -name "*.log" -delete', ['deletes']],
    ['git reset --hard origin/main', ['deletes']],
    ['git reset --merge', ['deletes']],
    ['git checkout -- .', ['deletes']],
    ['git checkout main src/a.ts', ['deletes']],
    ['git checkout -f', ['deletes']],
    ['git checkout -fb fix origin/main', ['deletes']],
    ['git checkout -b fix --force origin/main', ['deletes']],
    ['git checkout -b fix --forc origin/main', ['deletes']],
    ['git checkout -B feat', ['deletes']],
    ['git checkout -qBfeat origin/main', ['deletes']],
    ['git restore .', ['deletes']],
    ['git restore -- --staged', ['deletes']],
    ['git stash drop', ['deletes']],
    ['git stash clear', ['deletes']],
    ['git reflog expire --expire=now --all', ['deletes']],
    ['git reflog delete HEAD@{0}', ['deletes']],
    ['git reflog drop --all', ['deletes']],
    ['git branch -D main', ['deletes']],
    ['git branch -df feat', ['deletes']],
    ['git branch -Df feat', ['deletes']],
    ['git branch -fd feat', ['deletes']],
    ['git branch -M main feat', ['deletes']],
    ['git branch -C main feat', ['deletes']],
    ['git branch --move --forc main feat', ['deletes']],
    ['git tag -d v1.0.0', ['deletes']],
    ['git tag -f v1.0.0', ['deletes']],
    ['git tag -afm "Board cards" v1.0.0', ['deletes']],
    ['git tag --force v1.0.0', ['deletes']],
    ['git checkout -qf main', ['deletes']],
    ['git checkout -qp', ['deletes']],
    ['git switch -qf main', ['deletes']],
    ['git switch -C feat main', ['deletes']],
    ['git switch -Cfeat', ['deletes']],
    ['git switch --force-create feat main', ['deletes']],
    ['git switch --force-create=feat main', ['deletes']],
    ['git switch --force-c=feat main', ['deletes']],
    ['git restore --staged -qW src/a.ts', ['deletes']],
    ['git restore -SW src/a.ts', ['deletes']],
    ['git restore -sRELEASE-2 src/a.ts', ['deletes']],
    ['git push --force origin feat/checkout', ['publishes']],
    ['git -c core.sshCommand=./x.sh fetch', ['network']],
    ['git -c diff.external=./x.sh clean -fdx', ['deletes']],
    ['git --config-env user.name=NAME push', ['publishes']],
    ['git --config-env diff.external=PROGRAM clean -fdx', ['deletes']],
    ['git diff --output=/tmp/a.diff', ['elsewhere']],
    ['git diff --output ../a.diff', ['elsewhere']],
    ['npm publish', ['publishes']],
    ['gh pr create --fill', ['publishes']],
    ['curl -s https://example.com', ['network']],
    ['npm install', ['network']],
    ['git pull', ['network']],
    ['cat ~/.ssh/id_rsa', ['elsewhere']],
    ['npm test -- --outputFile=/tmp/report.json', ['elsewhere']],
    ['grep -rn ~/.ssh -e PRIVATE', ['elsewhere']],
    ['grep -epattern /etc/passwd', ['elsewhere']],
    ['grep -e=pattern /etc/passwd', ['elsewhere']],
    ['grep --regexp=pattern /etc/passwd', ['elsewhere']],
    ['grep --regexp pattern /etc/passwd', ['elsewhere']],
    ['grep -repattern /etc/passwd', ['elsewhere']],
    ['grep -f /etc/passwd', ['elsewhere']],
    ['grep -f/etc/passwd foo src', ['elsewhere']],
    ['grep -rnf patterns.txt /etc/passwd', ['elsewhere']],
    ['grep --file=/etc/passwd src', ['elsewhere']],
    ['grep -epattern -- /etc/passwd', ['elsewhere']],
    ['rg -epattern /etc/passwd', ['elsewhere']],
    ['rg -f /etc/passwd', ['elsewhere']],
    ['rg -f/etc/passwd src', ['elsewhere']],
    ['rg -f=patterns.txt /etc/passwd', ['elsewhere']],
    ['sed -es/a/b/ /etc/passwd', ['elsewhere']],
    ['sed --expression=s/a/b/ /etc/passwd', ['elsewhere']],
    ['awk -f prog.awk /etc/passwd', ['elsewhere']],
    ["awk -vfile=1 '{print}' /etc/passwd", ['elsewhere']],
    ["awk -Fsep '{print}' /etc/passwd", ['elsewhere']],
    ["awk -v a=1 -v d=src/../../secret '{print}' src/a.ts", ['elsewhere']],
    ['rg --files ~/x', ['elsewhere']],
    ["awk -v f=../x '{print}' src/a.ts", ['elsewhere']],
    ['rg ~/x --files', ['elsewhere']],
    ['echo x > /tmp/out.txt', ['elsewhere']],
    ['cd .. && ls', ['elsewhere']],
    ['ls ../../other', ['elsewhere']],
    ['sudo ls', ['elsewhere']],
    ['rm notes.txt && git push', ['deletes', 'publishes']],
    ['X+=/ls rm -rf src', ['deletes']],
    ['(X[a[0]]=/ls rm -rf src)', ['deletes']],
    ['X[b/ls + 1]=2 git clean -fdx', ['deletes']],
    ['env X[a=1 rm -rf src ]=2', ['deletes']]
  ])('%s', (command, reasons) => {
    expect(commandRisk(command, WORKTREE)).toEqual({ level: 'outside', reasons })
  })
})

describe('commands continued on the next line with a backslash', () => {
  it.each([
    ['cat \\\n~/.ssh/id_rsa', 'cat ~/.ssh/id_rsa'],
    ['cat ~/.s\\\nsh/id_rsa', 'cat ~/.ssh/id_rsa'],
    ['cat "\\\n/etc/hosts"', 'cat "/etc/hosts"'],
    ['echo x > \\\n/tmp/out.txt', 'echo x > /tmp/out.txt'],
    ['cd src && \\\n  rm -rf dist', 'cd src && rm -rf dist'],
    ['git \\\n  push origin main', 'git push origin main'],
    ['r\\\nm -rf dist', 'rm -rf dist'],
    ['git push origin main 2>\\\n&1', 'git push origin main 2>&1'],
    ['npm \\\n  test', 'npm test']
  ])('%j is judged as %j', (continued, oneLine) => {
    expect(level(oneLine)).not.toBe('unknown')
    expect(commandRisk(continued, WORKTREE)).toEqual(commandRisk(oneLine, WORKTREE))
  })

  it.each([
    'echo $\\\n\\\n(rm -rf dist)',
    'echo "$\\\n(rm -rf dist)"',
    'cat <\\\n(rm -rf dist)',
    'echo >\\\n(rm -rf dist)'
  ])('%j still hides what runs', (command) => {
    expect(level(command)).toBe('unknown')
  })

  it('a backslash and a newline in single quotes stay text', () => {
    expect(commandRisk("rm -rf dist; echo 'cost $\\\n('", WORKTREE)).toEqual({
      level: 'outside',
      reasons: ['deletes']
    })
  })

  it.each(['ls # list \\\nrm -rf dist', 'echo \\\\\nrm -rf dist'])(
    '%j ends its first command at the newline',
    (command) => {
      expect(commandRisk(command, WORKTREE)).toEqual({ level: 'outside', reasons: ['deletes'] })
    }
  )
})

describe('redirects', () => {
  it.each([
    ['</dev/null git push origin main', ['publishes']],
    ['git <&3 clean -fdx', ['deletes']],
    ['npm test 2>&1#; git clean -fdx', ['deletes']],
    ['grep < /etc/passwd root', ['elsewhere']]
  ])('%s hides neither the program nor the file', (command, reasons) => {
    expect(commandRisk(command, WORKTREE)).toEqual({ level: 'outside', reasons })
  })

  it.each([
    ['npm test >&2', 'safe'],
    ['npm test 2>&-', 'safe'],
    ['npm test >&out.txt', 'local'],
    ['npm test 2>&1>out.txt', 'local']
  ])('%s is %s: only a file is written to', (command, expected) => {
    expect(level(command)).toBe(expected)
  })
})

describe('commands Moly cannot read', () => {
  it.each([
    'python script.py',
    'make deploy',
    'npm run dev',
    'echo $(whoami)',
    'echo `date`',
    'bash -c "ls"',
    'ls | xargs cat',
    'cat <<EOF > notes.txt',
    'echo done >(rm -rf dist)',
    'echo done > >(rm -rf dist)',
    "echo 'unterminated",
    '',
    'npx some-unknown-tool',
    "awk -v FS=/ '{print $1}' src/a.ts",
    `awk 'BEGIN{system("rm -rf src")}'`,
    "sed 's/x/rm -rf src/e' f",
    "sed 's/x/y/w out.txt' f",
    "sed '1e date' f",
    'rg --pre=./x.sh secret',
    'git -c diff.external=./x.sh diff',
    'git -c DIFF.External=./x.sh diff',
    'git -C src -c diff.external=./x.sh -c color.ui=never diff',
    'git -c diff.external=./x.sh diff --output=a.diff',
    'git -c diff.word.textconv=./x.sh log -p',
    'git -c core.pager=./x.sh log',
    'git -c pager.log=./x.sh log',
    'git -c core.fsmonitor=./x.sh status',
    `git -c include.path=${WORKTREE}/x.gitconfig diff`,
    'git -c filter.lfs.clean=./x.sh add -A',
    'git -c core.hooksPath=./hooks commit -m "Board cards"',
    'git -c core.hooksPath=cat commit -m "Board cards"',
    'git -c include.path=1 diff',
    // İ grows when lower-cased, which must not move where the value starts.
    'git -c filter.İ.clean=xcat add -A',
    'git -c core.alternateRefsCommand=./x.sh log --alternate-refs',
    'git --config-env=diff.external=PROGRAM diff',
    'git --config-env diff.external=PROGRAM diff',
    'git --config-env=diff.a=b.command=PROGRAM diff',
    'git grep -O./x.sh foo',
    'git grep -nO./x.sh foo',
    'git grep --open-files-in-pager=./x.sh foo',
    'git grep --open=./x.sh foo',
    'npm run build-and-publish',
    'npm run prefix-deploy',
    'npm run test-and-deploy',
    'PAGER=./x.sh git log',
    'env PAGER=./x.sh git log',
    'export PAGER=./x.sh && git log',
    'PAGER=./x.sh; git log',
    'PAGER=./x.sh export PAGER; git log',
    'GIT_CONFIG_GLOBAL=1 git diff',
    'PATH=cat ls',
    'PATH=$PWD/bin:$PATH npm test',
    'NODE_OPTIONS="--require ./x.cjs" npm test',
    'NODE_OPTIONS=--experimental_loader=./x.mjs npx vitest',
    'NODE_OPTIONS=$O npm test',
    'NODE_OPTIONS="${NODE_OPTIONS:---require ./x.cjs}" npm test',
    'env PATH=$PWD/bin:$PATH echo hi'
  ])('%j is unknown', (command) => {
    expect(level(command)).toBe('unknown')
  })

  it('an unknown part outweighs safe and local parts, but not a reach outside', () => {
    expect(level('npm test && python fix.py')).toBe('unknown')
    expect(level('python fix.py && git push')).toBe('outside')
  })
})

describe('requests without a command', () => {
  it('judges an edit by where its files are', () => {
    expect(requestRisk('edit', [`${WORKTREE}/src/a.ts`], WORKTREE, 'mac')).toEqual({
      level: 'local'
    })
    expect(requestRisk('edit', ['/etc/hosts'], WORKTREE, 'mac')).toEqual({
      level: 'outside',
      reasons: ['elsewhere']
    })
    expect(requestRisk('edit', [], WORKTREE, 'mac')).toEqual({ level: 'unknown' })
  })

  it.each([
    ['C:\\Users\\Ada\\shop\\src\\a.ts', { level: 'local' }],
    ['c:/users/ada/shop/src/a.ts', { level: 'local' }],
    ['/c/Users/Ada/shop/src/a.ts', { level: 'local' }],
    ['src\\a.ts', { level: 'local' }],
    ['~\\.ssh\\config', { level: 'outside', reasons: ['elsewhere'] }],
    ['C:\\Users\\Ada\\.ssh\\config', { level: 'outside', reasons: ['elsewhere'] }],
    ['C:\\Users\\Ada\\shop\\..\\other\\a.ts', { level: 'outside', reasons: ['elsewhere'] }],
    ['D:\\Users\\Ada\\shop\\a.ts', { level: 'outside', reasons: ['elsewhere'] }]
  ])('judges an edit of %s on Windows by where the file is', (path, risk) => {
    expect(requestRisk('edit', [path], 'C:\\Users\\Ada\\shop', 'windows')).toEqual(risk)
  })

  it('reads, deletes, fetches and anything else', () => {
    expect(requestRisk('read', [`${WORKTREE}/a.ts`], WORKTREE, 'mac')).toEqual({
      level: 'safe',
      kind: 'reads'
    })
    expect(requestRisk('delete', [`${WORKTREE}/a.ts`], WORKTREE, 'mac')).toEqual({
      level: 'outside',
      reasons: ['deletes']
    })
    expect(requestRisk('fetch', [], WORKTREE, 'mac')).toEqual({
      level: 'outside',
      reasons: ['network']
    })
    expect(requestRisk('other', [], WORKTREE, 'mac')).toEqual({ level: 'unknown' })
    expect(requestRisk(null, [], WORKTREE, 'mac')).toEqual({ level: 'unknown' })
  })
})

it('says each level in plain words', () => {
  expect(riskLine({ level: 'safe', kind: 'tests' }, 'Ada')).toBe(t('risk.safe.tests'))
  expect(riskLine({ level: 'local' }, 'Ada')).toBe(t('risk.local'))
  expect(riskLine({ level: 'outside', reasons: ['deletes', 'network', 'publishes'] }, 'Ada')).toBe(
    'Reaches outside this worktree: deletes files, uses the network, and publishes code'
  )
  expect(riskLine({ level: 'unknown' }, 'Ada')).toBe(
    "Moly can't tell what this does. Open chat and ask Ada to explain."
  )
})
