import { exec } from 'node:child_process';
import { buildApp } from './app.ts';

const DEFAULT_PORT = 4790;
const PORT_ATTEMPTS = 20;

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--open') out.open = true;
    else if (arg === '--no-open') out.open = false;
    else if ((arg === '--data' || arg === '--port') && argv[i + 1] !== undefined) out[arg.slice(2)] = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const preferredPort = Number(args.port ?? process.env.TAGLIB_PORT ?? DEFAULT_PORT);
// 数据目录也可以用环境变量 TAGLIB_DATA 指定，方便开发时与真实数据分开
const dataRoot = typeof args.data === 'string' ? args.data : (process.env.TAGLIB_DATA || undefined);

const app = await buildApp(dataRoot ? { dataRoot } : {});
let address = '';
for (let attempt = 0; attempt < PORT_ATTEMPTS && !address; attempt++) {
  try {
    address = await app.listen({ port: preferredPort + attempt, host: '127.0.0.1' });
  } catch (error) {
    // 端口被占用就顺延到下一个
    if ((error as { code?: string }).code !== 'EADDRINUSE') throw error;
  }
}
if (!address) {
  console.error(`从 ${preferredPort} 开始的 ${PORT_ATTEMPTS} 个端口都被占用了，请用 --port 指定一个。`);
  process.exit(1);
}

console.log(`标签文本库已启动：${address}`);

const openBrowser = args.open === true || (args.open !== false && process.env.TAGLIB_NO_OPEN !== '1');
// 提示跟着实际情况走：由启动器托管时不会弹浏览器，也没有可以关掉的窗口
console.log(openBrowser ? '浏览器会自动打开。保持这个窗口开着；按 Ctrl+C 停止。' : '不会自动打开浏览器，需要时请打开上面的地址。');
if (openBrowser && process.platform === 'win32') exec(`start "" "${address}"`);
