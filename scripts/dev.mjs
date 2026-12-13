// 开发模式：同时启动接口服务（改了后端代码自动重启）和 Vite（改了界面自动刷新），任一个退出就一起停。
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tool = (...parts) => path.join(root, 'node_modules', ...parts);

const children = [];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (process.platform === 'win32') {
      // Windows 下连带结束整棵子进程树，否则 watch 下面还挂着子进程
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill();
    }
  }
  setTimeout(() => process.exit(code), 300);
}

// 直接用 node 运行工具的入口脚本：新版 Node 不允许直接启动 .cmd 文件，所以不经过 npx
function run(name, args, env = {}) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  child.on('exit', (code) => {
    console.log(`[${name}] 已退出`);
    stop(code ?? 0);
  });
  children.push(child);
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

run('api', [tool('tsx', 'dist', 'cli.mjs'), 'watch', 'server/src/main.ts', '--no-open'], { TAGLIB_NO_OPEN: '1' });
run('web', [tool('vite', 'bin', 'vite.js'), '--config', 'web/vite.config.ts']);
