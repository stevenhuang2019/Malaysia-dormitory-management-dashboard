#!/usr/bin/env node
/**
 * 一键发布脚本（住宿看板）：本地改完 → 自动 npm run check → 自动提交 → 快进推送 main → 线上验收
 *
 * 用法（在 residence-v2.7 目录下）：
 *   npm run ship
 *       默认：跑 check → 提交全部改动（信息 "chore: 自动发布 YYYY-MM-DD HH:mm"）→ 推送 origin main
 *   npm run ship -- -m "fix: 调整总览预警"
 *       自定义提交信息
 *   GH_PUSH_TOKEN=github_pat_xxx npm run ship -- -m "..."
 *       本机没有 git 凭据时，用环境变量传临时 PAT（只在本进程内通过临时 askpass 使用，不落盘、不写入 git 配置）
 *   RENDER_API_KEY=rnd_xxx npm run ship
 *       可选：推送后通过 Render API 主动触发部署并等待 live，再验收 /health；
 *       未设环境变量时会自动读取 ~/Downloads/render_api_key.txt（可用 RENDER_API_KEY_FILE 指定路径）；
 *       都没有则只轮询 /health
 *   说明：Render 对该仓库的 GitHub 自动部署（autoDeployTrigger=commit）实际未生效，
 *        因此脚本在推送后调用 Render API 触发本次提交的部署作为兜底。
 *   npm run ship -- --dry-run          只跑 check 并展示待提交内容，不提交、不推送
 *   npm run ship -- --no-wait          推送后不等线上验收
 *   npm run ship -- --no-secret-scan   跳过敏感信息扫描（默认会拦截 PAT / Render Key / 带密码连接串）
 *   npm run ship -- --timeout 300      线上等待上限（秒，默认 240）
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ONLINE = 'https://malaysia-residence-management.onrender.com';
const SERVICE_ID = 'srv-dcnq08mi0phs73bvae90';
const argv = process.argv.slice(2);

const flag = (...names) => names.some((n) => argv.includes(n));
const opt = (...names) => {
  for (const n of names) {
    const i = argv.indexOf(n);
    if (i >= 0) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('-')) fail(`${n} 需要一个值`);
      return v;
    }
  }
  return undefined;
};
const DRY = flag('--dry-run');
const NO_WAIT = flag('--no-wait');
const NO_SCAN = flag('--no-secret-scan');
const TIMEOUT_RAW = Number(opt('--timeout') ?? 240);
const TIMEOUT = Number.isFinite(TIMEOUT_RAW) && TIMEOUT_RAW > 0 ? TIMEOUT_RAW : 240;

const SECRET_PATTERNS = [
  { name: 'GitHub 细粒度 PAT', re: /github_pat_[A-Za-z0-9_]{20,}/ },
  { name: 'GitHub 经典 PAT', re: /\bghp_[A-Za-z0-9]{30,}/ },
  { name: 'Render API Key', re: /\brnd_[A-Za-z0-9]{16,}/ },
  { name: '带密码的 Postgres 连接串', re: /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/ },
  { name: 'Resend API Key', re: /\bre_[A-Za-z0-9_]{24,}/ },
];

function fail(msg) {
  console.error('\n✗ ' + msg + '\n');
  process.exit(1);
}
function usage() {
  console.log(`住宿看板一键发布：check → 提交 → 推送 main →（可选）线上验收

  npm run ship                         默认提交信息「chore: 自动发布 YYYY-MM-DD HH:mm」
  npm run ship -- -m "feat: xxx"       自定义提交信息
  npm run ship -- --dry-run            只跑 check 并展示待提交内容，不提交不推送
  npm run ship -- --no-wait            推送后不等线上验收
  npm run ship -- --no-secret-scan     跳过提交前的敏感信息扫描
  npm run ship -- --timeout 300        线上等待上限（秒，默认 240）
  npm run ship -- -h                   显示本帮助

环境变量：
  GH_PUSH_TOKEN=github_pat_xxx   临时 PAT（不落盘、不写入 git 配置；不设则用系统 git 凭据）
  RENDER_API_KEY=rnd_xxx         推送后触发 Render 部署并等待 live；不设则读 ~/Downloads/render_api_key.txt
  RENDER_API_KEY_FILE=/path      自定义 Render API Key 文件路径
`);
}
function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function redact(text) {
  let s = String(text || '');
  for (const k of ['GH_PUSH_TOKEN', 'GITHUB_TOKEN', 'RENDER_API_KEY']) {
    const v = (process.env[k] || '').trim();
    if (v.length > 8) s = s.split(v).join('***');
  }
  return s;
}

function git(args, opts = {}) {
  return spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
}
function gitOut(args) {
  const r = git(args);
  if (r.status !== 0) fail(`git ${args.join(' ')} 失败：${redact((r.stderr || '').trim())}`);
  return (r.stdout || '').trim();
}

/** 若提供 GH_PUSH_TOKEN / GITHUB_TOKEN，则临时生成 askpass 脚本完成鉴权，用完即删 */
function withGitAuth(fn) {
  const token = (process.env.GH_PUSH_TOKEN || process.env.GITHUB_TOKEN || '').trim();
  if (!token) return fn(process.env);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-auth-'));
  const askpass = path.join(dir, 'askpass.sh');
  fs.writeFileSync(
    askpass,
    ['#!/bin/sh', 'case "$1" in', '  *Username*) printf "%s" "x-access-token" ;;', '  *Password*) printf "%s" "$GH_PUSH_TOKEN" ;;', 'esac', ''].join('\n'),
    { mode: 0o700 }
  );
  try {
    return fn({ ...process.env, GH_PUSH_TOKEN: token, GIT_ASKPASS: askpass, GIT_TERMINAL_PROMPT: '0' });
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

function scanStaged() {
  const diff = git(['-c', 'core.quotepath=false', 'diff', '--cached', '-U0', '--no-color']);
  const hits = [];
  let file = '';
  for (const line of (diff.stdout || '').split('\n')) {
    if (line.startsWith('+++ b/')) { file = line.slice(6); continue; }
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    for (const p of SECRET_PATTERNS) if (p.re.test(line)) hits.push(`${file}（${p.name}）`);
  }
  return [...new Set(hits)];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchHealth() {
  try {
    const res = await fetch(ONLINE + '/health', { signal: AbortSignal.timeout(20000) });
    let j = null;
    try { j = await res.json(); } catch {}
    return { ok: res.ok && !!j, status: res.status, j };
  } catch (e) {
    return { ok: false, status: 0, err: String(e && e.message ? e.message : e) };
  }
}

function printHealth(h) {
  if (h.ok) console.log(`  /health HTTP ${h.status} → version ${h.j.version} / storage ${h.j.storage} / status ${h.j.status}`);
  else console.log(`  /health 暂不可达（${h.err || 'HTTP ' + h.status}）`);
}

/** Render API Key：优先环境变量，其次 RENDER_API_KEY_FILE / ~/Downloads/render_api_key.txt */
function renderKey() {
  const env = (process.env.RENDER_API_KEY || '').trim();
  if (env) return env;
  const file = (process.env.RENDER_API_KEY_FILE || '').trim() || path.join(os.homedir(), 'Downloads', 'render_api_key.txt');
  try {
    const v = fs.readFileSync(file, 'utf8').trim();
    if (v) return v;
  } catch {}
  return '';
}

async function renderApi(key, method, apiPath, body) {
  const res = await fetch(`https://api.render.com/v1${apiPath}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  let j = null;
  try { j = await res.json(); } catch {}
  return { status: res.status, ok: res.ok, j };
}

async function verifyOnline(sha, pkg) {
  const renderKeyVal = renderKey();
  const deadline = Date.now() + TIMEOUT * 1000;
  const short = sha.slice(0, 7);

  if (renderKeyVal) {
    console.log(`\n[6/6] 触发 Render 部署提交 ${short} 并等待上线（最长 ${TIMEOUT}s）…`);
    let depId = '';
    try {
      const list = await renderApi(renderKeyVal, 'GET', `/services/${SERVICE_ID}/deploys?limit=8`);
      if (list.status === 401 || list.status === 403) {
        fail('RENDER_API_KEY 无效或无权限（HTTP ' + list.status + '），请检查后重试，改用仅 /health 轮询。');
      }
      const items = Array.isArray(list.j) ? list.j : (list.j && list.j.items) || [];
      const existing = items
        .map((x) => x.deploy || x)
        .find((d) => ((d.commit || {}).id || '') === sha && !['deactivated', 'canceled', 'build_failed', 'update_failed'].includes(d.status || ''));
      if (existing) {
        depId = existing.id;
        console.log(`  Render 已有该提交的部署 ${depId}（${existing.status}，trigger=${existing.trigger || 'auto'}），直接等待…`);
      } else {
        const created = await renderApi(renderKeyVal, 'POST', `/services/${SERVICE_ID}/deploys`, { clearCache: 'do_not_clear' });
        if (!created.ok) fail(`触发 Render 部署失败（HTTP ${created.status}）：${JSON.stringify(created.j)}`);
        const dep = created.j && (created.j.deploy || created.j);
        depId = (dep && dep.id) || '';
        if (!depId) fail('触发 Render 部署未返回部署 ID：' + JSON.stringify(created.j));
        console.log(`  已触发部署 ${depId}（${dep.status || 'created'}，trigger=${dep.trigger || 'api'}）`);
      }
    } catch (e) {
      fail('调用 Render API 失败：' + redact(e && e.message ? e.message : e));
    }

    let lastNote = '';
    let live = false;
    while (Date.now() < deadline) {
      try {
        const r = await renderApi(renderKeyVal, 'GET', `/services/${SERVICE_ID}/deploys/${depId}`);
        if (r.ok) {
          const dep = (r.j && r.j.deploy) || r.j || {};
          const st = dep.status || '';
          if (st !== lastNote) {
            const c = dep.commit || {};
            console.log(`  部署 ${depId}：${st}（commit ${String(c.id || '').slice(0, 7) || '?'} · trigger=${dep.trigger || 'api'}）`);
            lastNote = st;
          }
          if (st === 'live') { live = true; break; }
          if (['build_failed', 'update_failed', 'canceled', 'deactivated'].includes(st)) {
            fail(`Render 部署失败（${depId} 状态 ${st}）。请到 Render 控制台 → 服务 → Events / Logs 查看原因。`);
          }
        }
      } catch (e) {
        console.log('  查询 Render 部署状态出错（重试中）：' + redact(e && e.message ? e.message : e));
      }
      await sleep(5000);
    }
    if (!live) {
      const h = await fetchHealth();
      printHealth(h);
      fail(`未在 ${TIMEOUT}s 内确认部署 ${depId} 变为 live；推送与部署触发已成功，请到 Render 控制台查看部署进度，稍后用 /health 复核。`);
    }
    console.log('  部署已 live，开始线上验收…');
  } else {
    console.log('\n[6/6] 线上健康检查（未找到 Render API Key，仅轮询 /health）…');
    let h = await fetchHealth();
    if (!h.ok || String(h.j.version) !== String(pkg.version)) {
      while (Date.now() < deadline) {
        await sleep(5000);
        h = await fetchHealth();
        if (h.ok && String(h.j.version) === String(pkg.version)) break;
      }
    }
    printHealth(h);
    if (!h.ok || String(h.j.version) !== String(pkg.version)) {
      fail(`线上未在 ${TIMEOUT}s 内返回预期版本 ${pkg.version}；推送已成功，请稍后访问 ${ONLINE}/health 复核。`);
    }
    console.log(`  线上版本与 package.json 一致（${pkg.version}）。`);
    console.log('  提示：若本次未升版本号，/health 无法区分新旧进程（Render 通常 30–60 秒完成切换）。');
    console.log('        需要精确等待部署完成时，设置 RENDER_API_KEY，或到 Render 控制台 → Events 查看。');
  }
  const h2 = renderKeyVal ? await fetchHealth() : null;
  if (h2 && (!h2.ok || String(h2.j.version) !== String(pkg.version))) {
    printHealth(h2);
    fail(`部署已 live，但 /health 返回异常或版本不是 ${pkg.version}，请人工复核。`);
  }
  console.log(`\n✓ 发布完成：${short} 已推送 main，线上服务正常（${ONLINE}）。`);
}

async function main() {
  if (flag('-h', '--help')) { usage(); process.exit(0); }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  console.log('\n住宿看板 · 一键发布（check → 提交 → 推送 main → 自动部署验收）');
  console.log(`  目录：${ROOT}\n  版本：${pkg.version}\n`);

  if (!fs.existsSync(path.join(ROOT, '.git'))) fail('当前目录不是 git 仓库：' + ROOT);
  const branch = gitOut(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== 'main') fail(`当前分支是 ${branch}，请先切到 main 再发布：git checkout main && git pull --ff-only origin main`);

  console.log('[1/6] 运行 npm run check（语法检查 + 全部测试）…\n');
  const check = spawnSync('npm', ['run', 'check'], { cwd: ROOT, stdio: 'inherit' });
  if (check.status !== 0) fail('npm run check 未通过，已中止：没有提交，也没有推送。');

  console.log('\n[2/6] 暂存改动并做敏感信息扫描…');
  gitOut(['add', '-A']);
  const staged = gitOut(['-c', 'core.quotepath=false', 'diff', '--cached', '--name-only']).split('\n').filter(Boolean);
  if (staged.length === 0) {
    console.log('  工作区没有新的改动，跳过提交。');
  } else {
    console.log(`  待提交 ${staged.length} 个文件：${staged.slice(0, 8).join('、')}${staged.length > 8 ? ' …' : ''}`);
    if (!NO_SCAN) {
      const hits = scanStaged();
      if (hits.length) {
        fail('检测到疑似密钥 / 凭据，已中止提交与推送：\n  - ' + hits.join('\n  - ') + '\n  请移除后再发布；确认无误可加 --no-secret-scan 跳过本次扫描。');
      }
      console.log('  敏感信息扫描通过。');
    }
  }
  if (DRY) { console.log('\n--dry-run：check 已通过，未提交、未推送。'); process.exit(0); }

  console.log('\n[3/6] 提交改动…');
  if (staged.length) {
    const msg = opt('-m', '--message') || `chore: 自动发布 ${stamp()}`;
    gitOut(['commit', '-q', '-m', msg]);
    console.log(`  已提交 ${gitOut(['rev-parse', '--short', 'HEAD'])}：${msg}`);
  } else {
    console.log('  无新改动，沿用当前提交。');
  }
  const head = gitOut(['rev-parse', 'HEAD']);

  console.log('\n[4/6] 检查远端 main 是否有新提交…');
  const fetchRes = withGitAuth((env) => git(['fetch', '-q', 'origin', 'main'], { env, stdio: ['ignore', 'ignore', 'pipe'] }));
  if (fetchRes.status !== 0) {
    fail('git fetch origin main 失败：' + (redact((fetchRes.stderr || '').trim()) || '网络或仓库不可达'));
  }
  const remote = gitOut(['rev-parse', 'FETCH_HEAD']);
  if (remote === head) {
    console.log(`  本地与 origin/main 一致（${head.slice(0, 7)}），没有需要推送的提交。`);
    if (NO_WAIT) process.exit(0);
    const h = await fetchHealth();
    printHealth(h);
    if (!h.ok || String(h.j.version) !== String(pkg.version)) {
      fail(`线上 /health 异常或版本不是 ${pkg.version}；可到 Render 控制台 → Manual Deploy 触发重新部署。`);
    }
    console.log(`  线上版本与 package.json 一致（${pkg.version}），无需部署。`);
    return;
  }
  const anc = git(['merge-base', '--is-ancestor', remote, head]);
  if (anc.status !== 0) {
    fail(`远端 main 有本地缺少的提交（origin/main ${remote.slice(0, 7)}）。请先运行 git pull --rebase origin main 处理后再重试。`);
  }
  console.log(`  远端 ${remote.slice(0, 7)} 是本地 ${head.slice(0, 7)} 的祖先，可快进推送。`);

  console.log('\n[5/6] 推送到 origin main（并将触发 Render 部署）…');
  const pushRes = withGitAuth((env) => git(['push', 'origin', 'main'], { env, stdio: 'inherit' }));
  if (pushRes.status !== 0) {
    fail('git push 失败。若为鉴权失败，请带临时 PAT 重试：GH_PUSH_TOKEN=github_pat_xxx npm run ship -- -m "提交说明"（凭据不落盘、不写入 git 配置）。');
  }
  console.log(`  已推送 ${head.slice(0, 7)} → origin/main。`);

  if (NO_WAIT) { console.log('\n[6/6] 已跳过线上验收（--no-wait）。'); return; }
  await verifyOnline(head, pkg);
}

await main();
