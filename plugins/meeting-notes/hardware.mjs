import {stat} from "node:fs/promises";
import {join} from "node:path";
import {runChild} from "./engine.mjs";

const windows = process.env.SystemRoot ?? "C:/Windows";

export async function hasNvidia() {
  const paths = [join(windows, "System32", "nvidia-smi.exe")];
  if (process.env.ProgramFiles) paths.push(join(process.env.ProgramFiles, "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe"));
  return (await Promise.all(paths.map((path) => stat(path).then((info) => info.isFile(), () => false)))).some(Boolean);
}

export function threadsFor(cores, logical) {
  const fastest = Math.max(...cores);
  const performance = cores.filter((value) => value === fastest).length;
  return Math.max(1, Math.min(6, logical - 2, performance + Math.floor((cores.length - performance) / 2)));
}

// CPU sets expose topology and efficiency classes in one Windows API call sequence.
const topology = `$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class MeetingTopology {
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetSystemCpuSetInformation(IntPtr info, uint size, out uint length, IntPtr process, uint flags);
    public static string Read() {
        uint length;
        GetSystemCpuSetInformation(IntPtr.Zero, 0, out length, IntPtr.Zero, 0);
        if (length == 0) throw new InvalidOperationException();
        IntPtr buffer = Marshal.AllocHGlobal((int)length);
        try {
            if (!GetSystemCpuSetInformation(buffer, length, out length, IntPtr.Zero, 0))
                throw new InvalidOperationException();
            var cores = new Dictionary<int, byte>();
            int logical = 0;
            for (int offset = 0; offset < length;) {
                IntPtr row = IntPtr.Add(buffer, offset);
                int size = Marshal.ReadInt32(row);
                if (size < 8 || offset + size > length) throw new InvalidOperationException();
                if (Marshal.ReadInt32(row, 4) == 0 && size >= 20) {
                    // SYSTEM_CPU_SET_INFORMATION: Group, CoreIndex and EfficiencyClass.
                    int group = (ushort)Marshal.ReadInt16(row, 12);
                    int core = Marshal.ReadByte(row, 15);
                    cores[group * 256 + core] = Marshal.ReadByte(row, 18);
                    logical++;
                }
                offset += size;
            }
            return logical + ":" + string.Join(",", cores.Values);
        } finally { Marshal.FreeHGlobal(buffer); }
    }
}
'@
[MeetingTopology]::Read()`;

let cachedThreads;
export function cpuThreads() {
  return cachedThreads ??= (async () => {
    try {
      const reply = await runChild(join(windows, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        ["-NoProfile", "-NonInteractive", "-Command", topology], {signal: AbortSignal.timeout(2000)});
      const match = /^(\d+):(\d+(?:,\d+)*)$/.exec(reply.stdout.trim());
      if (reply.code !== 0 || !match) return 4;
      return threadsFor(match[2].split(",").map(Number), Number(match[1]));
    } catch {
      return 4;
    }
  })();
}
