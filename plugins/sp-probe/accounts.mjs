import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { webOf } from "./client.mjs";

const script = String.raw`
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$accounts = Get-ItemProperty 'HKCU:\Software\Microsoft\OneDrive\Accounts\Business*' -Name ServiceEndpointUri -ErrorAction SilentlyContinue |
  Select-Object ServiceEndpointUri
$libraries = Get-ItemProperty 'HKCU:\Software\SyncEngines\Providers\OneDrive\*' -Name UrlNamespace,LibraryType -ErrorAction SilentlyContinue |
  Select-Object UrlNamespace,LibraryType
ConvertTo-Json -InputObject @($accounts; $libraries) -Compress
`;

export function addresses(rows) {
  const accounts = new Set(), fallback = new Set(), sites = new Set();
  for (const row of rows) {
    const raw = row?.ServiceEndpointUri ?? row?.UrlNamespace;
    if (typeof raw !== "string") continue;
    try {
      const web = webOf(raw), path = new URL(web).pathname;
      if (row.ServiceEndpointUri) {
        if (/^\/personal\//i.test(path)) accounts.add(web);
      } else if (/^\/(sites|teams)\//i.test(path)) sites.add(web);
      // 공유받은 폴더도 /personal/ 아래에 있으므로 경로만으로 내 계정이라 판단하지 않는다.
      else if (row.LibraryType === "mysite" && /^\/personal\//i.test(path)) fallback.add(web);
    } catch {}
  }
  return { my: [...(accounts.size ? accounts : fallback)], sites: [...sites] };
}

export async function findAccounts() {
  if (process.platform === "win32") {
    try {
      const exe = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      const { stdout } = await promisify(execFile)(exe, ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 8000 });
      return addresses(JSON.parse(stdout));
    } catch {}
  }
  return { my: [], sites: [] };
}
