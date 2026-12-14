// The stand-in for Kermach-Setup.exe in the updater end-to-end test (test/smoke/run-updater.mts builds it with csc /target:winexe).
// It writes its arguments, its own path and its process number as JSON to the file named by KERMACH_STUB_OUT, and exits with 0.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;

static class Stub
{
    static string Q(string s)
    {
        var b = new StringBuilder("\"");
        foreach (char c in s)
        {
            if (c == '\\' || c == '"') b.Append('\\');
            b.Append(c);
        }
        return b.Append('"').ToString();
    }

    static int Main(string[] args)
    {
        string outFile = Environment.GetEnvironmentVariable("KERMACH_STUB_OUT");
        if (string.IsNullOrEmpty(outFile)) return 2;
        var list = new StringBuilder("[");
        for (int i = 0; i < args.Length; i++)
        {
            if (i > 0) list.Append(',');
            list.Append(Q(args[i]));
        }
        list.Append(']');
        string json = "{\"args\":" + list + ",\"exe\":" + Q(Assembly.GetExecutingAssembly().Location) + ",\"pid\":" + Process.GetCurrentProcess().Id + "}";
        File.WriteAllText(outFile + ".tmp", json, new UTF8Encoding(false));
        File.Move(outFile + ".tmp", outFile);
        return 0;
    }
}
