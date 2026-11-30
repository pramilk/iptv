// IPTV Player starter: a tiny program that installs, updates and starts IPTV Player.
//
//  * First run: downloads the app (a few hundred KB) and Node.js (one time, official download, checked against a
//    pinned SHA-256) into %LOCALAPPDATA%\IPTV Player, then starts it.
//  * Every run: asks the website whether a newer version exists. An update is only installed if its information is
//    signed with the developer's private key (checked with the public key built into this program), the download
//    matches its signed SHA-256 and size, and the version is newer. Anything else is ignored.
//  * Nothing needs administrator rights; everything stays in the user's own folder.
//  * No console window on a normal start. One is opened only for a first-time download or an error.
//
// Written for the C# 5 compiler that ships with Windows, so it needs nothing installed to build.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

[assembly: AssemblyTitle("IPTV Player")]
[assembly: AssemblyProduct("IPTV Player")]
[assembly: AssemblyDescription("Installs, updates and starts IPTV Player")]
[assembly: AssemblyVersion("__VERSION__.0")]
[assembly: AssemblyFileVersion("__VERSION__.0")]

class UpdateRejected : Exception
{
    public UpdateRejected(string message) : base(message) { }
}

static class Program
{
    // filled in by scripts/build-launcher.js
    const string ReleaseUrl = "__RELEASE_URL__";
    const string NodeVersion = "__NODE_VERSION__";
    const string NodeUrl = "__NODE_URL__";
    const string NodeSha256 = "__NODE_SHA256__";
    const string NodeEntry = "__NODE_ENTRY__";
    const string PublicKey = "__PUBLIC_KEY__"; // base64 of X || Y (ECDSA P-256)

    static string Env(string name)
    {
        string v = Environment.GetEnvironmentVariable(name);
        return string.IsNullOrEmpty(v) ? null : v;
    }

    // ------------------------------------------------------------------ the console window
    [DllImport("kernel32.dll")] static extern bool AllocConsole();
    [DllImport("kernel32.dll")] static extern bool FreeConsole();
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);

    static bool noOutput; // true when nothing is capturing what we print (the usual double-click)
    static bool opened;

    static void ShowConsole()
    {
        if (!noOutput || opened || !AllocConsole()) return;
        opened = true;
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true });
        Console.SetError(new StreamWriter(Console.OpenStandardError()) { AutoFlush = true });
        try { Console.Title = "IPTV Player"; } catch { }
        Console.WriteLine("IPTV Player");
    }

    static void HideConsole()
    {
        if (!opened) return;
        FreeConsole();
        opened = false;
    }

    static int Main(string[] args)
    {
        IntPtr stdout = GetStdHandle(-11);
        noOutput = stdout == IntPtr.Zero || stdout == new IntPtr(-1);
        try { return Run(); }
        catch (Exception e)
        {
            ShowConsole();
            Console.Error.WriteLine();
            Console.Error.WriteLine("IPTV Player could not start: " + e.Message);
            Pause();
            return 1;
        }
    }

    static void Pause()
    {
        if (Env("IPTV_NO_PAUSE") == "1") return;
        Console.Error.WriteLine("Press any key to close this window.");
        try { Console.ReadKey(true); } catch { }
    }

    static int Run()
    {
        ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
        string home = Env("IPTV_HOME") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "IPTV Player");
        string release = (Env("IPTV_RELEASE_URL") ?? ReleaseUrl).TrimEnd('/');
        Directory.CreateDirectory(home);

        string current = ReadCurrent(home);
        Console.WriteLine("IPTV Player");

        try
        {
            string updated = CheckForUpdate(home, release, current);
            if (updated != null) current = updated;
        }
        catch (UpdateRejected e)
        {
            if (current == null) throw new Exception("the app could not be installed: " + e.Message);
            Console.WriteLine("  The update was not installed: " + Short(e.Message) + ". Starting the installed version.");
        }
        catch (Exception e)
        {
            if (current == null)
                throw new Exception("couldn't download the app (" + Short(e.Message) + ").\nPlease check your internet connection and try again.");
            Console.WriteLine("  Couldn't check for updates (" + Short(e.Message) + "). Starting the installed version.");
        }

        string node = EnsureNode(home);
        return RunServer(node, AppDir(home, current));
    }

    // ------------------------------------------------------------------ versions and folders
    static string AppDir(string home, string version) { return Path.Combine(home, "app", version); }

    static bool ValidVersion(string v) { return v != null && Regex.IsMatch(v, @"^\d{1,4}\.\d{1,4}\.\d{1,4}$"); }

    static int Compare(string a, string b)
    {
        string[] x = a.Split('.'); string[] y = b.Split('.');
        for (int i = 0; i < 3; i++)
        {
            int c = int.Parse(x[i]).CompareTo(int.Parse(y[i]));
            if (c != 0) return c;
        }
        return 0;
    }

    static string ReadCurrent(string home)
    {
        try
        {
            string v = File.ReadAllText(Path.Combine(home, "current.txt")).Trim();
            if (ValidVersion(v) && File.Exists(Path.Combine(AppDir(home, v), "server.js"))) return v;
        }
        catch { }
        return null;
    }

    static string Short(string m)
    {
        if (m == null) return "unknown error";
        m = m.Replace("\r", " ").Replace("\n", " ");
        return m.Length > 90 ? m.Substring(0, 90) + "..." : m;
    }

    // ------------------------------------------------------------------ updates
    static string CheckForUpdate(string home, string release, string current)
    {
        string json = DownloadString(release + "/version.json", 8000);
        JavaScriptSerializer js = new JavaScriptSerializer();
        Dictionary<string, object> m = js.Deserialize<Dictionary<string, object>>(json);
        Dictionary<string, object> app = (Dictionary<string, object>)m["app"];
        string version = (string)m["version"];
        string file = (string)app["file"];
        string sha = ((string)app["sha256"]).ToLowerInvariant();
        long size = Convert.ToInt64(app["size"]);
        string signature = (string)m["signature"];

        // the signed text covers exactly what we are about to download
        string canonical = "iptv-player\n" + version + "\n" + file + "\n" + sha + "\n" + size;
        if (!VerifySignature(canonical, signature))
            throw new UpdateRejected("the update information could not be verified, so it was ignored");
        if (!ValidVersion(version) || !Regex.IsMatch(file, @"^app-\d+\.\d+\.\d+\.zip$") || !Regex.IsMatch(sha, "^[0-9a-f]{64}$"))
            throw new UpdateRejected("the update information is not valid");
        if (current != null && Compare(version, current) <= 0) return null; // up to date, and never go backwards

        if (current == null) ShowConsole(); // a first install takes a while: show that something is happening
        Console.WriteLine(current == null ? "Installing IPTV Player " + version + "..." : "Updating IPTV Player to " + version + "...");
        string tmp = Path.Combine(home, "download-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tmp);
        try
        {
            string zip = Path.Combine(tmp, file);
            Download(release + "/download/" + file, zip, size);
            if (new FileInfo(zip).Length != size || Sha256(zip) != sha)
                throw new UpdateRejected("the downloaded app did not match its signed checksum");

            string stage = Path.Combine(tmp, "app");
            ExtractAll(zip, stage);
            if (!File.Exists(Path.Combine(stage, "server.js"))) throw new UpdateRejected("the downloaded app is incomplete");

            Directory.CreateDirectory(Path.Combine(home, "app"));
            string dest = AppDir(home, version);
            if (Directory.Exists(dest)) Directory.Delete(dest, true);
            Directory.Move(stage, dest);
            File.WriteAllText(Path.Combine(home, "current.txt"), version);
            Prune(home, version, current);
            return version;
        }
        finally { try { Directory.Delete(tmp, true); } catch { } }
    }

    static void Prune(string home, string keepA, string keepB)
    {
        try
        {
            foreach (string d in Directory.GetDirectories(Path.Combine(home, "app")))
            {
                string name = Path.GetFileName(d);
                if (name != keepA && name != keepB) { try { Directory.Delete(d, true); } catch { } }
            }
        }
        catch { }
    }

    static bool VerifySignature(string canonical, string signatureBase64)
    {
        try
        {
            byte[] key = Convert.FromBase64String(PublicKey);
            if (key.Length != 64) return false;
            byte[] blob = new byte[72];
            blob[0] = 0x45; blob[1] = 0x43; blob[2] = 0x53; blob[3] = 0x31; // 'ECS1': BCRYPT_ECDSA_PUBLIC_P256_MAGIC
            blob[4] = 32;                                                   // key length
            Array.Copy(key, 0, blob, 8, 64);
            byte[] sig = Convert.FromBase64String(signatureBase64);
            using (CngKey ck = CngKey.Import(blob, CngKeyBlobFormat.EccPublicBlob))
            using (ECDsaCng ec = new ECDsaCng(ck))
            {
                return ec.VerifyData(Encoding.UTF8.GetBytes(canonical), sig);
            }
        }
        catch { return false; }
    }

    // ------------------------------------------------------------------ Node.js
    static string EnsureNode(string home)
    {
        string dir = Path.Combine(home, "runtime", "node-" + NodeVersion);
        string exe = Path.Combine(dir, "node.exe");
        if (File.Exists(exe)) return exe;

        ShowConsole();
        Console.WriteLine("Setting up Node.js" + NodeVersion + " (one time, about 36 MB)...");
        string tmp = Path.Combine(home, "download-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tmp);
        try
        {
            string zip = Path.Combine(tmp, "node.zip");
            Download(NodeUrl, zip, 0);
            if (Sha256(zip) != NodeSha256.ToLowerInvariant())
                throw new Exception("the Node.js download did not match its expected checksum, so it was not used");
            string stage = Path.Combine(tmp, "node");
            Directory.CreateDirectory(stage);
            using (ZipArchive za = ZipFile.OpenRead(zip))
            {
                ZipArchiveEntry e = za.GetEntry(NodeEntry);
                if (e == null) throw new Exception("the Node.js package is not what was expected");
                e.ExtractToFile(Path.Combine(stage, "node.exe"), true);
            }
            Directory.CreateDirectory(Path.Combine(home, "runtime"));
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
            Directory.Move(stage, dir);
            return exe;
        }
        finally { try { Directory.Delete(tmp, true); } catch { } }
    }

    static int RunServer(string node, string appDir)
    {
        ProcessStartInfo psi = new ProcessStartInfo(node, "\"" + Path.Combine(appDir, "server.js") + "\"");
        psi.WorkingDirectory = appDir;
        psi.UseShellExecute = false;
        psi.EnvironmentVariables["IPTV_OPEN_BROWSER"] = "1";
        Console.WriteLine("Starting...");
        HideConsole(); // the player has its own window; closing that one quits
        Queue<string> errors = new Queue<string>(); // kept to explain a failed start
        if (noOutput)
        {
            psi.CreateNoWindow = true;
            psi.RedirectStandardInput = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
        }
        Stopwatch sw = Stopwatch.StartNew();
        using (Process p = Process.Start(psi))
        {
            if (noOutput)
            {
                p.OutputDataReceived += delegate { };
                p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs d)
                {
                    if (d.Data == null) return;
                    lock (errors) { errors.Enqueue(d.Data); if (errors.Count > 10) errors.Dequeue(); }
                };
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
            }
            p.WaitForExit();
            if (p.ExitCode != 0 && sw.Elapsed.TotalSeconds < 15)
            {
                ShowConsole();
                lock (errors) foreach (string line in errors) Console.Error.WriteLine(line);
                Console.Error.WriteLine("IPTV Player stopped unexpectedly (code " + p.ExitCode + ").");
                Pause();
            }
            return p.ExitCode;
        }
    }

    // ------------------------------------------------------------------ downloading and files
    static string DownloadString(string url, int timeoutMs)
    {
        HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(url);
        rq.UserAgent = "IPTV-Player-Starter"; rq.Timeout = timeoutMs; rq.ReadWriteTimeout = timeoutMs;
        rq.Headers["Cache-Control"] = "no-cache";
        using (WebResponse rs = rq.GetResponse())
        using (StreamReader r = new StreamReader(rs.GetResponseStream(), Encoding.UTF8))
            return r.ReadToEnd();
    }

    static void Download(string url, string path, long expected)
    {
        HttpWebRequest rq = (HttpWebRequest)WebRequest.Create(url);
        rq.UserAgent = "IPTV-Player-Starter"; rq.Timeout = 30000; rq.ReadWriteTimeout = 30000;
        using (WebResponse rs = rq.GetResponse())
        using (Stream s = rs.GetResponseStream())
        using (FileStream f = File.Create(path))
        {
            long len = expected > 0 ? expected : rs.ContentLength;
            byte[] buf = new byte[81920]; long total = 0; int n; int last = -1;
            while ((n = s.Read(buf, 0, buf.Length)) > 0)
            {
                f.Write(buf, 0, n); total += n;
                if (len > 1048576)
                {
                    int pct = (int)Math.Min(100, total * 100 / len);
                    if (pct != last) { last = pct; Console.Write("\r  " + pct + "%  (" + (total / 1048576) + " MB)   "); }
                }
            }
            if (last >= 0) Console.WriteLine();
        }
    }

    static string Sha256(string path)
    {
        using (FileStream f = File.OpenRead(path))
        using (SHA256 h = SHA256.Create())
        {
            byte[] d = h.ComputeHash(f);
            StringBuilder sb = new StringBuilder();
            foreach (byte b in d) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }
    }

    // extracts a zip, refusing any entry that would land outside the destination folder
    static void ExtractAll(string zip, string dest)
    {
        Directory.CreateDirectory(dest);
        string root = Path.GetFullPath(dest).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        using (ZipArchive za = ZipFile.OpenRead(zip))
        {
            foreach (ZipArchiveEntry e in za.Entries)
            {
                string target = Path.GetFullPath(Path.Combine(dest, e.FullName));
                if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new UpdateRejected("the package contains an unsafe path");
                if (e.FullName.EndsWith("/") || e.FullName.EndsWith("\\")) { Directory.CreateDirectory(target); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                e.ExtractToFile(target, true);
            }
        }
    }
}
