import { spawn } from 'node:child_process';

// 用 -EncodedCommand 传脚本，避免引号和中文带来的转义问题；输出统一成 UTF-8 以便正确读回中文路径
const SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = '选择一个文件夹作为库'
$dialog.ShowNewFolderButton = $true
if ($dialog.ShowDialog() -eq 'OK') {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  [Console]::out.Write($dialog.SelectedPath)
}`;

/** 弹出系统的“选择文件夹”对话框。取消、失败或不在 Windows 上时返回 null，由界面退回手填路径。 */
export function pickFolder(): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((resolve) => {
    const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-Sta', '-EncodedCommand', encoded], { windowsHide: true });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.on('error', () => resolve(null));
    child.on('close', () => resolve(output.trim() || null));
  });
}
