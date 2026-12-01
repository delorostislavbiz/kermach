# t1752, круг 2: карта частной памяти процесса (VirtualQueryEx). Только чтение чужого процесса — своего пробного демона.
# Пишет JSON: блоки MEM_COMMIT + MEM_PRIVATE, сгруппированные по AllocationBase (база резервирования), и модули процесса.
param([int]$ProcId, [string]$Out)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class VmDump {
  [StructLayout(LayoutKind.Sequential)]
  public struct MBI { public IntPtr BaseAddress; public IntPtr AllocationBase; public uint AllocationProtect; public ushort PartitionId; public IntPtr RegionSize; public uint State; public uint Protect; public uint Type; }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint a, bool i, int pid);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr VirtualQueryEx(IntPtr h, IntPtr addr, out MBI m, IntPtr len);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static string Run(int pid) {
    IntPtr h = OpenProcess(0x0400 | 0x0010, false, pid);
    if (h == IntPtr.Zero) throw new Exception("OpenProcess " + Marshal.GetLastWin32Error());
    var by = new Dictionary<long, long[]>();
    long addr = 0; MBI m; int sz = Marshal.SizeOf(typeof(MBI));
    while (VirtualQueryEx(h, new IntPtr(addr), out m, new IntPtr(sz)) != IntPtr.Zero) {
      long rs = m.RegionSize.ToInt64();
      if (m.State == 0x1000 && m.Type == 0x20000) {
        long ab = m.AllocationBase.ToInt64();
        long[] v; if (!by.TryGetValue(ab, out v)) { v = new long[3]; by[ab] = v; }
        v[0] += rs; v[1]++; if ((m.Protect & 0x100) != 0) v[2] = 1;
      }
      long next = m.BaseAddress.ToInt64() + rs; if (next <= addr) break; addr = next;
    }
    CloseHandle(h);
    var sb = new System.Text.StringBuilder("[");
    bool first = true;
    foreach (var kv in by) { if (!first) sb.Append(","); first = false; sb.Append("[" + kv.Key + "," + kv.Value[0] + "," + kv.Value[1] + "," + kv.Value[2] + "]"); }
    return sb.Append("]").ToString();
  }
}
'@
$regions = [VmDump]::Run($ProcId)
$p = Get-Process -Id $ProcId
$threads = ($p.Threads | ForEach-Object { $_.Id }) -join ','
"{`"priv`":$($p.PrivateMemorySize64),`"threads`":[$threads],`"regions`":$regions}" | Out-File -FilePath $Out -Encoding utf8
