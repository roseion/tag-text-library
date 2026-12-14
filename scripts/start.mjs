// 双击「启动.cmd」时实际执行的脚本：检查 Node 版本 → 缺依赖就安装 → 构建界面 → 启动服务。
// 提示文字都放在这里由 Node 打印：cmd.exe 读含中文的批处理文件时会错行。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const major = Number(process.versions.node.split('.')[0]);
if (!(major >= 20)) {
  fail(`Node.js 版本太低（当前 ${process.version}）。本程序需要 20 或更高版本，请到 https://nodejs.org 升级后再运行。`);
}

// npm 在 Windows 上是 npm.cmd，经 shell 调用最省事；这里的参数都是固定的小写单词，不涉及引号
const run = (args) => spawnSync('npm', args, { cwd: root, stdio: 'inherit', shell: true });

if (!existsSync(path.join(root, 'node_modules'))) {
  console.log('第一次运行，正在安装依赖，请稍候……');
  if (run(['install']).status !== 0) fail('依赖安装失败。请查看上面的错误信息，检查网络后重试。');
}

// 每次启动都重新构建，保证运行的界面与当前代码一致；只需不到一秒
console.log('正在准备界面……');
if (run(['run', 'build']).status !== 0) fail('构建失败。请查看上面的错误信息。');

// 是否打开浏览器由服务启动时决定，相关的提示也由它打印
console.log('正在启动……');
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const server = spawnSync(process.execPath, [tsx, 'server/src/main.ts', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
// 被 Ctrl+C 结束时 status 为 null，这是正常退出，不需要让窗口停住
process.exit(server.status ?? 0);
