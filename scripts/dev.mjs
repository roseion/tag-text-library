// 开发模式：同时启动接口服务和 Vite，任一个退出就一起停。
import { spawn } from 'node:child_process';

const children = [];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (process.platform === 'win32') {
      // Windows 下连带结束整棵子进程树，否则 npx 下面还挂着 node
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill();
    }
  }
  setTimeout(() => process.exit(code), 300);
}

function run(name, args, env = {}) {
  const child = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, {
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

run('api', ['tsx', 'watch', 'server/src/main.ts', '--no-open'], { TAGLIB_NO_OPEN: '1' });
run('web', ['vite', '--config', 'web/vite.config.ts']);
