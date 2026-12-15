// Counter Intelligence - Kinect bridge
//
// A tiny local web server that:
//   1. serves the browser app (the /web folder) at http://localhost:8080
//   2. streams Kinect v2 depth frames to the browser over a WebSocket (/ws)
//   3. stores settings/calibration in %LOCALAPPDATA%\CounterIntelligence
//   4. lets phones on the party Wi-Fi send messages and photos (/guest.html) and lets the host
//      drive the table from a phone (/remote.html, protected by a 4-digit PIN shown in this window)
//
// Written in C# 5 on purpose so it compiles with the compiler that ships
// inside Windows (no Visual Studio or .NET SDK install needed).
// Built by start.bat. When the Kinect SDK is found it is compiled with
// /define:KINECT; otherwise it runs in "mouse only" mode.
//
// Network API (see web/js/net.js). "Host" = request from this laptop (127.0.0.1 / ::1) or one
// that carries the PIN (header X-Pin, or ?pin= for the WebSocket).
//   GET  /api/status                 anyone; host also gets { lan, lanUrls, pin }
//   GET|PUT /api/config              host
//   /ws                              host
//   POST /api/guest/message          anyone, { name, text }      1 per 10 s per address
//   POST /api/guest/photo            anyone, image/jpeg <= 5 MB  1 per 20 s per address, X-Name
//   GET  /api/guest/feed?since=N     host
//   POST /api/host/hide              host, { id, hidden }
//   POST /api/remote/cmd             host, { cmd, arg }
//   GET  /api/remote/poll            this laptop only: takes the queued commands
//   POST /api/remote/state           this laptop only: the app's state (about once a second)
//   GET  /api/remote/state           host: { ok, age, state }
//   GET  /party-data/photos/<id>.jpg anyone (ids are random); the rest of /party-data/ is host-only

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
#if KINECT
using Microsoft.Kinect;
#endif

class Client
{
    public WebSocket Socket;
    public readonly object Gate = new object();
    public byte[] PendingFrame;
    public Queue<string> PendingText = new Queue<string>();
    public SemaphoreSlim Signal = new SemaphoreSlim(0, 1);
    public volatile bool Closed;

    public void Wake()
    {
        try { Signal.Release(); }
        catch (SemaphoreFullException) { }
    }
}

class FeedItem
{
    public long Seq;
    public string Id;
    public string Type; // "message" | "photo"
    public string Name;
    public string Text;
    public string Url;
    public long T; // ms since 1970 (UTC)
    public bool Hidden;

    public string ToJson()
    {
        StringBuilder sb = new StringBuilder();
        sb.Append("{\"seq\":").Append(Seq);
        sb.Append(",\"id\":").Append(Json.Str(Id));
        sb.Append(",\"type\":").Append(Json.Str(Type));
        sb.Append(",\"name\":").Append(Json.Str(Name));
        if (Text != null) sb.Append(",\"text\":").Append(Json.Str(Text));
        if (Url != null) sb.Append(",\"url\":").Append(Json.Str(Url));
        sb.Append(",\"t\":").Append(T);
        sb.Append(",\"hidden\":").Append(Hidden ? "true" : "false");
        sb.Append("}");
        return sb.ToString();
    }

    public static FeedItem FromJson(Dictionary<string, object> d)
    {
        FeedItem it = new FeedItem();
        it.Seq = (long)Json.Num(d, "seq", 0);
        it.Id = Json.Text(d, "id", null);
        it.Type = Json.Text(d, "type", "message");
        it.Name = Json.Text(d, "name", "");
        it.Text = Json.Text(d, "text", null);
        it.Url = Json.Text(d, "url", null);
        it.T = (long)Json.Num(d, "t", 0);
        object h;
        it.Hidden = d.TryGetValue("hidden", out h) && h is bool && (bool)h;
        return it.Id == null ? null : it;
    }
}

// Minimal JSON reader/writer (no external assemblies). Objects become Dictionary<string, object>,
// arrays List<object>, numbers double, plus string / bool / null.
static class Json
{
    public static object Parse(string s)
    {
        int i = 0;
        object v = Value(s, ref i);
        Ws(s, ref i);
        if (i != s.Length) throw new FormatException("trailing characters");
        return v;
    }

    static void Ws(string s, ref int i)
    {
        while (i < s.Length && (s[i] == ' ' || s[i] == '\t' || s[i] == '\r' || s[i] == '\n')) i++;
    }

    static object Value(string s, ref int i)
    {
        Ws(s, ref i);
        if (i >= s.Length) throw new FormatException("unexpected end");
        char c = s[i];
        if (c == '{')
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            i++; Ws(s, ref i);
            if (i < s.Length && s[i] == '}') { i++; return d; }
            while (true)
            {
                Ws(s, ref i);
                string k = Str(s, ref i);
                Ws(s, ref i);
                if (i >= s.Length || s[i] != ':') throw new FormatException("expected :");
                i++;
                d[k] = Value(s, ref i);
                Ws(s, ref i);
                if (i < s.Length && s[i] == ',') { i++; continue; }
                if (i < s.Length && s[i] == '}') { i++; return d; }
                throw new FormatException("expected , or }");
            }
        }
        if (c == '[')
        {
            List<object> l = new List<object>();
            i++; Ws(s, ref i);
            if (i < s.Length && s[i] == ']') { i++; return l; }
            while (true)
            {
                l.Add(Value(s, ref i));
                Ws(s, ref i);
                if (i < s.Length && s[i] == ',') { i++; continue; }
                if (i < s.Length && s[i] == ']') { i++; return l; }
                throw new FormatException("expected , or ]");
            }
        }
        if (c == '"') return Str(s, ref i);
        if (string.CompareOrdinal(s, i, "true", 0, 4) == 0) { i += 4; return true; }
        if (string.CompareOrdinal(s, i, "false", 0, 5) == 0) { i += 5; return false; }
        if (string.CompareOrdinal(s, i, "null", 0, 4) == 0) { i += 4; return null; }
        int start = i;
        while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0) i++;
        double num;
        if (i == start || !double.TryParse(s.Substring(start, i - start), NumberStyles.Float, CultureInfo.InvariantCulture, out num))
            throw new FormatException("bad value");
        return num;
    }

    static string Str(string s, ref int i)
    {
        if (i >= s.Length || s[i] != '"') throw new FormatException("expected string");
        i++;
        StringBuilder sb = new StringBuilder();
        while (i < s.Length)
        {
            char c = s[i++];
            if (c == '"') return sb.ToString();
            if (c != '\\') { sb.Append(c); continue; }
            if (i >= s.Length) break;
            char e = s[i++];
            switch (e)
            {
                case 'n': sb.Append('\n'); break;
                case 'r': sb.Append('\r'); break;
                case 't': sb.Append('\t'); break;
                case 'b': sb.Append('\b'); break;
                case 'f': sb.Append('\f'); break;
                case 'u':
                    if (i + 4 > s.Length) throw new FormatException("bad escape");
                    sb.Append((char)int.Parse(s.Substring(i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
                    i += 4;
                    break;
                default: sb.Append(e); break;
            }
        }
        throw new FormatException("unterminated string");
    }

    public static string Str(string s)
    {
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder(s.Length + 2);
        sb.Append('"');
        foreach (char c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20 || c == (char)0x2028 || c == (char)0x2029 || c == '<') sb.Append("\\u").Append(((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }

    public static string Write(object v)
    {
        if (v == null) return "null";
        if (v is string) return Str((string)v);
        if (v is bool) return (bool)v ? "true" : "false";
        if (v is double)
        {
            double d = (double)v;
            if (double.IsNaN(d) || double.IsInfinity(d)) return "null";
            return d.ToString("R", CultureInfo.InvariantCulture);
        }
        Dictionary<string, object> obj = v as Dictionary<string, object>;
        if (obj != null)
        {
            StringBuilder sb = new StringBuilder("{");
            bool first = true;
            foreach (KeyValuePair<string, object> kv in obj)
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Str(kv.Key)).Append(':').Append(Write(kv.Value));
            }
            return sb.Append('}').ToString();
        }
        List<object> list = v as List<object>;
        if (list != null)
        {
            StringBuilder sb = new StringBuilder("[");
            for (int k = 0; k < list.Count; k++)
            {
                if (k > 0) sb.Append(',');
                sb.Append(Write(list[k]));
            }
            return sb.Append(']').ToString();
        }
        return Str(v.ToString());
    }

    public static string Text(Dictionary<string, object> d, string key, string def)
    {
        object v;
        if (d == null || !d.TryGetValue(key, out v) || v == null) return def;
        return v is string ? (string)v : Write(v);
    }

    public static double Num(Dictionary<string, object> d, string key, double def)
    {
        object v;
        if (d == null || !d.TryGetValue(key, out v) || !(v is double)) return def;
        return (double)v;
    }
}

static class Program
{
    const string Version = "0.2.0";
    const byte FrameTypeDepth = 1;

    const int MaxJsonBody = 64 * 1024;
    const int MaxStateBody = 512 * 1024;
    const int MaxConfigBody = 32 * 1024 * 1024; // the config can hold a background image
    const int MaxPhotoBody = 5 * 1024 * 1024;
    const int MaxName = 24;
    const int MaxText = 140;
    const int MessageEverySec = 10;
    const int PhotoEverySec = 20;
    const int MaxFeedItems = 3000;
    const int MaxPhotos = 800;
    const int MaxQueuedCmds = 50;

    static string webRoot;
    static string dataDir;
    static string partyDir;
    static string photoDir;
    static int port = 8080;
    static bool lanListening;
    static string pin;

    static readonly object clientsGate = new object();
    static readonly List<Client> clients = new List<Client>();

    static volatile bool kinectAvailable;
    static volatile bool kinectCompiled;
    static long framesSent;

    // Everything below is guarded by `gate`.
    static readonly object gate = new object();
    static readonly List<FeedItem> feed = new List<FeedItem>();
    static long feedSeq;
    static int photoCount;
    static readonly Dictionary<string, DateTime> lastMessage = new Dictionary<string, DateTime>();
    static readonly Dictionary<string, DateTime> lastPhoto = new Dictionary<string, DateTime>();
    static readonly Dictionary<string, int> badPins = new Dictionary<string, int>();
    static readonly Dictionary<string, DateTime> pinLockedUntil = new Dictionary<string, DateTime>();
    static readonly List<string> pendingCmds = new List<string>();
    static string remoteState; // raw JSON from the app
    static DateTime remoteStateAt = DateTime.MinValue;
    static List<string> cachedLanUrls = new List<string>();
    static DateTime lanUrlsAt = DateTime.MinValue;

    static readonly RandomNumberGenerator rng = RandomNumberGenerator.Create();

    static int Main(string[] args)
    {
        Console.Title = "Counter Intelligence bridge";
        try { Console.OutputEncoding = Encoding.UTF8; } catch { } // guest names with accents and emoji
        if (args.Length > 0) int.TryParse(args[0], out port);
        webRoot = args.Length > 1 ? args[1] : Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"..\..\web");
        webRoot = Path.GetFullPath(webRoot.TrimEnd('\\', '/', '"'));
        dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CounterIntelligence");
        Directory.CreateDirectory(dataDir);
        // party-data/ sits next to web/ (guest messages and photos from the night)
        partyDir = args.Length > 2 ? Path.GetFullPath(args[2].TrimEnd('\\', '/', '"')) : Path.Combine(Path.GetDirectoryName(webRoot), "party-data");
        photoDir = Path.Combine(partyDir, "photos");

        Console.WriteLine("Counter Intelligence bridge v" + Version);
        Console.WriteLine("  web files : " + webRoot);
        Console.WriteLine("  settings  : " + dataDir);

        if (!File.Exists(Path.Combine(webRoot, "index.html")))
        {
            Console.WriteLine("ERROR: could not find index.html in " + webRoot);
            Console.WriteLine("Press Enter to exit.");
            Console.ReadLine();
            return 1;
        }

        try
        {
            Directory.CreateDirectory(photoDir);
            LoadFeed();
            Console.WriteLine("  party data: " + partyDir + " (" + feed.Count + " guest posts so far)");
        }
        catch (Exception ex)
        {
            Console.WriteLine("  party data: could not open " + partyDir + ": " + ex.Message);
        }

        pin = RandomPin();

        HttpListener listener = StartListener();
        if (listener == null)
        {
            Console.WriteLine("Press Enter to exit.");
            Console.ReadLine();
            return 1;
        }
        Console.WriteLine("  app       : http://localhost:" + port + "/");
        PrintPhoneInfo();

#if KINECT
        kinectCompiled = true;
        Thread kinectThread = new Thread(KinectLoop);
        kinectThread.IsBackground = true;
        kinectThread.Start();
#else
        Console.WriteLine("  kinect    : not compiled in (Kinect SDK 2.0 not found) - mouse mode only");
#endif

        Thread statsThread = new Thread(StatsLoop);
        statsThread.IsBackground = true;
        statsThread.Start();

        Console.WriteLine();
        Console.WriteLine("Running. Leave this window open; close it to stop.");

        while (true)
        {
            HttpListenerContext ctx;
            try { ctx = listener.GetContext(); }
            catch (Exception ex)
            {
                Console.WriteLine("listener error: " + ex.Message);
                Thread.Sleep(200);
                continue;
            }
            HttpListenerContext captured = ctx;
            Task.Run(() => Handle(captured));
        }
    }

    // Listen on every network card (so phones can connect) when Windows allows it; otherwise
    // fall back to this laptop only and explain how to allow it.
    static HttpListener StartListener()
    {
        HttpListener lan = new HttpListener();
        lan.Prefixes.Add("http://+:" + port + "/");
        try
        {
            lan.Start();
            lanListening = true;
            return lan;
        }
        catch (HttpListenerException ex)
        {
            try { lan.Close(); } catch { }
            if (ex.ErrorCode != 5) // 5 = access denied (no URL reservation yet)
            {
                Console.WriteLine("ERROR: could not listen on port " + port + ": " + ex.Message);
                Console.WriteLine("Is another copy of the bridge already running? Close it and try again.");
                return null;
            }
        }
        catch (Exception) { try { lan.Close(); } catch { } }

        HttpListener local = new HttpListener();
        local.Prefixes.Add("http://localhost:" + port + "/");
        try
        {
            local.Start();
        }
        catch (HttpListenerException ex)
        {
            Console.WriteLine("ERROR: could not listen on port " + port + ": " + ex.Message);
            Console.WriteLine("Is another copy of the bridge already running? Close it and try again.");
            return null;
        }
        lanListening = false;
        return local;
    }

    static void PrintPhoneInfo()
    {
        if (!lanListening)
        {
            Console.WriteLine();
            Console.WriteLine("  *** Phones can't connect yet (Windows only allows this laptop). ***");
            Console.WriteLine("  To let guests send messages/photos and use the phone remote:");
            Console.WriteLine("    1. close this window");
            Console.WriteLine("    2. double-click setup-party-wifi.bat (click Yes when Windows asks)");
            Console.WriteLine("    3. run start.bat again");
            Console.WriteLine("  The table itself works fine without it.");
            Console.WriteLine();
            return;
        }
        List<string> urls = LanUrls();
        if (urls.Count == 0)
        {
            Console.WriteLine("  phones    : no Wi-Fi/network address found yet (connect to the party Wi-Fi)");
        }
        else
        {
            Console.WriteLine("  phones    : " + urls[0] + "guest.html   (guests: messages + photos)");
            Console.WriteLine("              " + urls[0] + "remote.html  (your phone remote)");
            for (int i = 1; i < urls.Count; i++) Console.WriteLine("              also " + urls[i]);
        }
        Console.WriteLine("  remote PIN: " + pin);
        Console.WriteLine("  (if phones can't connect, run setup-party-wifi.bat once and mark the Wi-Fi as Private)");
    }

    static string RandomPin()
    {
        byte[] b = new byte[4];
        rng.GetBytes(b);
        uint v = BitConverter.ToUInt32(b, 0) % 10000;
        return v.ToString("0000");
    }

    static string RandomId(string prefix)
    {
        byte[] b = new byte[8];
        rng.GetBytes(b);
        StringBuilder sb = new StringBuilder(prefix);
        foreach (byte x in b) sb.Append(x.ToString("x2"));
        return sb.ToString();
    }

    // LAN IPv4 addresses, Wi-Fi first. Skips loopback, link-local (169.254) and virtual adapters.
    static List<string> LanUrls()
    {
        lock (gate)
        {
            if ((DateTime.UtcNow - lanUrlsAt).TotalSeconds < 10) return new List<string>(cachedLanUrls);
        }
        List<KeyValuePair<int, string>> found = new List<KeyValuePair<int, string>>();
        try
        {
            foreach (NetworkInterface ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                NetworkInterfaceType t = ni.NetworkInterfaceType;
                if (t == NetworkInterfaceType.Loopback || t == NetworkInterfaceType.Tunnel) continue;
                string desc = (ni.Name + " " + ni.Description).ToLowerInvariant();
                bool virt = desc.Contains("virtual") || desc.Contains("vmware") || desc.Contains("vbox") ||
                            desc.Contains("hyper-v") || desc.Contains("vethernet") || desc.Contains("wsl") ||
                            desc.Contains("docker") || desc.Contains("loopback") || desc.Contains("bluetooth") ||
                            desc.Contains("tap-") || desc.Contains("vpn") || desc.Contains("tailscale") || desc.Contains("zerotier");
                IPInterfaceProperties props;
                try { props = ni.GetIPProperties(); } catch { continue; }
                bool gateway = false;
                try
                {
                    foreach (GatewayIPAddressInformation g in props.GatewayAddresses)
                        if (g.Address != null && g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any)) gateway = true;
                }
                catch { }
                foreach (UnicastIPAddressInformation ua in props.UnicastAddresses)
                {
                    IPAddress a = ua.Address;
                    if (a.AddressFamily != AddressFamily.InterNetwork || IPAddress.IsLoopback(a)) continue;
                    byte[] b = a.GetAddressBytes();
                    if (b[0] == 169 && b[1] == 254) continue;
                    bool priv = b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168);
                    int score = 0;
                    if (t == NetworkInterfaceType.Wireless80211) score += 100;
                    else if (t == NetworkInterfaceType.Ethernet || t == NetworkInterfaceType.GigabitEthernet) score += 50;
                    if (gateway) score += 40;
                    if (priv) score += 20;
                    if (virt) score -= 200;
                    found.Add(new KeyValuePair<int, string>(score, "http://" + a + ":" + port + "/"));
                }
            }
        }
        catch (Exception) { }
        found.Sort(delegate (KeyValuePair<int, string> x, KeyValuePair<int, string> y) { return y.Key.CompareTo(x.Key); });
        List<string> urls = new List<string>();
        foreach (KeyValuePair<int, string> kv in found)
            if (kv.Key > -100 && !urls.Contains(kv.Value)) urls.Add(kv.Value);
        if (urls.Count == 0) foreach (KeyValuePair<int, string> kv in found) if (!urls.Contains(kv.Value)) urls.Add(kv.Value);
        lock (gate)
        {
            cachedLanUrls = urls;
            lanUrlsAt = DateTime.UtcNow;
        }
        return new List<string>(urls);
    }

    // ------------------------------------------------------------------ HTTP

    static string RemoteIp(HttpListenerContext ctx)
    {
        IPAddress a = RemoteAddress(ctx);
        return a == null ? "?" : a.ToString();
    }

    static IPAddress RemoteAddress(HttpListenerContext ctx)
    {
        try
        {
            IPEndPoint ep = ctx.Request.RemoteEndPoint;
            if (ep == null) return null;
            IPAddress a = ep.Address;
            if (a.IsIPv4MappedToIPv6) a = a.MapToIPv4();
            return a;
        }
        catch { return null; }
    }

    // Request from this laptop itself (the table app).
    static bool IsLocal(HttpListenerContext ctx)
    {
        IPAddress a = RemoteAddress(ctx);
        return a != null && IPAddress.IsLoopback(a);
    }

    // This laptop, or a phone that knows the PIN. Too many wrong PINs lock that address for a minute.
    static bool IsHost(HttpListenerContext ctx)
    {
        if (IsLocal(ctx)) return true;
        string given = ctx.Request.Headers["X-Pin"];
        if (string.IsNullOrEmpty(given)) given = ctx.Request.QueryString["pin"];
        if (string.IsNullOrEmpty(given)) return false;
        string ip = RemoteIp(ctx);
        lock (gate)
        {
            DateTime until;
            if (pinLockedUntil.TryGetValue(ip, out until) && until > DateTime.UtcNow) return false;
            if (given.Trim() == pin) { badPins.Remove(ip); return true; }
            int n;
            badPins.TryGetValue(ip, out n);
            n++;
            badPins[ip] = n;
            if (n >= 5)
            {
                badPins.Remove(ip);
                pinLockedUntil[ip] = DateTime.UtcNow.AddSeconds(60);
                Console.WriteLine("remote: too many wrong PINs from " + ip + " - locked for 60 s");
            }
            return false;
        }
    }

    static async Task Handle(HttpListenerContext ctx)
    {
        try
        {
            string path = ctx.Request.Url.AbsolutePath;
            if (path == "/ws")
            {
                if (!IsHost(ctx)) { ctx.Response.StatusCode = 403; ctx.Response.Close(); return; }
                if (ctx.Request.IsWebSocketRequest) { await HandleSocket(ctx); }
                else { ctx.Response.StatusCode = 400; ctx.Response.Close(); }
                return;
            }
            if (path.StartsWith("/api/")) { HandleApi(ctx, path); return; }
            if (path.StartsWith("/party-data/")) { ServePartyData(ctx, path); return; }
            ServeFile(ctx, path);
        }
        catch (Exception ex)
        {
            Console.WriteLine("request error: " + ex.Message);
            try { ctx.Response.StatusCode = 500; ctx.Response.Close(); } catch { }
        }
    }

    static void HandleApi(HttpListenerContext ctx, string path)
    {
        HttpListenerResponse res = ctx.Response;
        res.Headers["Cache-Control"] = "no-store";
        string method = ctx.Request.HttpMethod;

        if (path == "/api/status")
        {
            WriteText(res, StatusJson("status", IsHost(ctx)), "application/json");
            return;
        }

        // ---- guests (anyone on the Wi-Fi)
        if (path == "/api/guest/message" && method == "POST") { GuestMessage(ctx); return; }
        if (path == "/api/guest/photo" && method == "POST") { GuestPhoto(ctx); return; }

        // ---- the app on this laptop only
        if (path == "/api/remote/poll" || (path == "/api/remote/state" && method == "POST"))
        {
            if (!IsLocal(ctx)) { Fail(res, 403, "This laptop only"); return; }
            if (path == "/api/remote/poll")
            {
                string list;
                lock (gate)
                {
                    list = string.Join(",", pendingCmds.ToArray());
                    pendingCmds.Clear();
                }
                WriteText(res, "{\"cmds\":[" + list + "]}", "application/json");
                return;
            }
            string body = ReadText(ctx.Request, MaxStateBody);
            if (body == null) { Fail(res, 413, "Too big"); return; }
            object parsed;
            try { parsed = Json.Parse(body); } catch { Fail(res, 400, "Bad JSON"); return; }
            if (!(parsed is Dictionary<string, object>)) { Fail(res, 400, "Expected an object"); return; }
            lock (gate)
            {
                remoteState = body;
                remoteStateAt = DateTime.UtcNow;
            }
            Ok(res);
            return;
        }

        // ---- everything else needs the host (this laptop or the PIN)
        if (!IsHost(ctx)) { Fail(res, 403, "Wrong PIN"); return; }

        if (path == "/api/config")
        {
            string file = Path.Combine(dataDir, "config.json");
            if (method == "GET")
            {
                string json = File.Exists(file) ? File.ReadAllText(file) : "{}";
                WriteText(res, json, "application/json");
                return;
            }
            if (method == "PUT" || method == "POST")
            {
                string body = ReadText(ctx.Request, MaxConfigBody);
                if (body == null) { Fail(res, 413, "Too big"); return; }
                lock (gate) WriteAtomic(file, body);
                Ok(res);
                return;
            }
        }

        if (path == "/api/guest/feed" && method == "GET")
        {
            long since = 0;
            long.TryParse(ctx.Request.QueryString["since"] ?? "0", out since);
            StringBuilder sb = new StringBuilder();
            lock (gate)
            {
                sb.Append("{\"seq\":").Append(feedSeq).Append(",\"items\":[");
                bool first = true;
                foreach (FeedItem it in feed)
                {
                    if (it.Seq <= since) continue;
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append(it.ToJson());
                }
                sb.Append("]}");
            }
            WriteText(res, sb.ToString(), "application/json");
            return;
        }

        if (path == "/api/host/hide" && method == "POST")
        {
            Dictionary<string, object> d = ReadJsonObject(ctx.Request);
            if (d == null) { Fail(res, 400, "Bad JSON"); return; }
            string id = Json.Text(d, "id", null);
            object h;
            bool hidden = !d.TryGetValue("hidden", out h) || !(h is bool) || (bool)h;
            bool found = false;
            lock (gate)
            {
                foreach (FeedItem it in feed)
                {
                    if (it.Id != id) continue;
                    it.Hidden = hidden;
                    it.Seq = ++feedSeq; // re-sent to anyone polling with ?since
                    found = true;
                }
                if (found)
                {
                    feed.Sort(delegate (FeedItem x, FeedItem y) { return x.Seq.CompareTo(y.Seq); });
                    SaveFeed();
                }
            }
            if (!found) { Fail(res, 404, "Not found"); return; }
            Ok(res);
            return;
        }

        if (path == "/api/remote/cmd" && method == "POST")
        {
            Dictionary<string, object> d = ReadJsonObject(ctx.Request);
            string cmd = d == null ? null : Json.Text(d, "cmd", null);
            if (cmd == null || cmd.Length > 32 || !Regex.IsMatch(cmd, "^[a-zA-Z0-9_-]+$")) { Fail(res, 400, "Bad command"); return; }
            object arg;
            if (!d.TryGetValue("arg", out arg)) arg = null;
            string entry = "{\"cmd\":" + Json.Str(cmd) + ",\"arg\":" + Json.Write(arg) + "}";
            lock (gate)
            {
                pendingCmds.Add(entry);
                while (pendingCmds.Count > MaxQueuedCmds) pendingCmds.RemoveAt(0);
            }
            Ok(res);
            return;
        }

        if (path == "/api/remote/state" && method == "GET")
        {
            string state;
            DateTime at;
            lock (gate) { state = remoteState; at = remoteStateAt; }
            long age = state == null ? -1 : (long)(DateTime.UtcNow - at).TotalMilliseconds;
            WriteText(res, "{\"ok\":true,\"age\":" + age + ",\"state\":" + (state ?? "null") + "}", "application/json");
            return;
        }

        res.StatusCode = 404;
        res.Close();
    }

    // ------------------------------------------------------------- guests

    static void GuestMessage(HttpListenerContext ctx)
    {
        HttpListenerResponse res = ctx.Response;
        Dictionary<string, object> d = ReadJsonObject(ctx.Request);
        if (d == null) { Fail(res, 400, "Couldn't read that message"); return; }
        string name = CleanName(Json.Text(d, "name", ""));
        string text = Clean(Json.Text(d, "text", ""), MaxText);
        if (text.Length == 0) { Fail(res, 400, "Write something first"); return; }
        bool host = IsHost(ctx);
        string ip = RemoteIp(ctx);
        lock (gate)
        {
            int wait = host ? 0 : Wait(lastMessage, ip, MessageEverySec);
            if (wait > 0) { RateLimited(res, wait); return; }
            if (feed.Count >= MaxFeedItems) { Fail(res, 507, "The message wall is full"); return; }
            lastMessage[ip] = DateTime.UtcNow;
            FeedItem it = new FeedItem();
            it.Seq = ++feedSeq;
            it.Id = RandomId("m");
            it.Type = "message";
            it.Name = name;
            it.Text = Profanity.Mask(text);
            it.T = NowMs();
            feed.Add(it);
            SaveFeed();
            Console.WriteLine("guest message from " + it.Name + " (" + ip + ")");
        }
        Ok(res);
    }

    static void GuestPhoto(HttpListenerContext ctx)
    {
        HttpListenerResponse res = ctx.Response;
        string ip = RemoteIp(ctx);
        bool host = IsHost(ctx);
        lock (gate)
        {
            int wait = host ? 0 : Wait(lastPhoto, ip, PhotoEverySec);
            if (wait > 0) { RateLimited(res, wait); return; }
            if (photoCount >= MaxPhotos) { Fail(res, 507, "The photo wall is full"); return; }
            lastPhoto[ip] = DateTime.UtcNow; // hold the slot while the upload arrives
        }
        if (!SavePhoto(ctx, ip, host)) lock (gate) lastPhoto.Remove(ip);
    }

    static bool SavePhoto(HttpListenerContext ctx, string ip, bool host)
    {
        HttpListenerResponse res = ctx.Response;
        string type = (ctx.Request.ContentType ?? "").ToLowerInvariant();
        if (!type.StartsWith("image/jpeg") && !type.StartsWith("image/jpg")) { Fail(res, 415, "Please send a JPEG photo"); return false; }
        byte[] data = ReadBody(ctx.Request, MaxPhotoBody);
        if (data == null) { Fail(res, 413, "That photo is too big (5 MB max)"); return false; }
        if (data.Length < 100 || data[0] != 0xFF || data[1] != 0xD8) { Fail(res, 415, "That doesn't look like a JPEG photo"); return false; }

        string rawName = ctx.Request.Headers["X-Name"] ?? "";
        try { rawName = Uri.UnescapeDataString(rawName); } catch { }
        string name = CleanName(rawName);

        string id = RandomId("p");
        string file = Path.Combine(photoDir, id + ".jpg");
        try
        {
            Directory.CreateDirectory(photoDir);
            string tmp = file + ".tmp";
            File.WriteAllBytes(tmp, data);
            File.Move(tmp, file);
        }
        catch (Exception ex)
        {
            Console.WriteLine("photo save failed: " + ex.Message);
            Fail(res, 500, "Couldn't save the photo");
            return false;
        }
        lock (gate)
        {
            FeedItem it = new FeedItem();
            it.Seq = ++feedSeq;
            it.Id = id;
            it.Type = "photo";
            it.Name = name;
            it.Url = "/party-data/photos/" + id + ".jpg";
            it.T = NowMs();
            feed.Add(it);
            photoCount++;
            SaveFeed();
            Console.WriteLine("guest photo from " + it.Name + " (" + ip + ", " + (data.Length / 1024) + " KB)");
        }
        Ok(res);
        return true;
    }

    static int Wait(Dictionary<string, DateTime> last, string ip, int everySec)
    {
        DateTime t;
        if (!last.TryGetValue(ip, out t)) return 0;
        double left = everySec - (DateTime.UtcNow - t).TotalSeconds;
        return left > 0 ? (int)Math.Ceiling(left) : 0;
    }

    static void RateLimited(HttpListenerResponse res, int wait)
    {
        res.StatusCode = 429;
        res.Headers["Retry-After"] = wait.ToString();
        WriteText(res, "{\"ok\":false,\"error\":\"Easy, elf! Try again in " + wait + " s\",\"wait\":" + wait + "}", "application/json");
    }

    static string CleanName(string s)
    {
        string n = Profanity.Mask(Clean(s, MaxName));
        return n.Length == 0 ? "Guest" : n;
    }

    // Drop control characters, squash whitespace, trim, cut to max (without splitting an emoji).
    static string Clean(string s, int max)
    {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        bool space = false;
        foreach (char c in s)
        {
            if (char.IsWhiteSpace(c) || char.IsControl(c)) { space = sb.Length > 0; continue; }
            if (space) { sb.Append(' '); space = false; }
            sb.Append(c);
        }
        string r = sb.ToString();
        if (r.Length > max)
        {
            int cut = max;
            if (char.IsLowSurrogate(r[cut])) cut--;
            r = r.Substring(0, cut).TrimEnd();
        }
        return r;
    }

    static long NowMs()
    {
        return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
    }

    // ------------------------------------------------------------- feed.json (call under gate)

    static string FeedFile() { return Path.Combine(partyDir, "feed.json"); }

    static void LoadFeed()
    {
        string file = FeedFile();
        if (!File.Exists(file)) return;
        try
        {
            Dictionary<string, object> d = Json.Parse(File.ReadAllText(file, Encoding.UTF8)) as Dictionary<string, object>;
            if (d == null) return;
            feedSeq = (long)Json.Num(d, "seq", 0);
            object items;
            if (d.TryGetValue("items", out items) && items is List<object>)
            {
                foreach (object o in (List<object>)items)
                {
                    Dictionary<string, object> od = o as Dictionary<string, object>;
                    FeedItem it = od == null ? null : FeedItem.FromJson(od);
                    if (it == null) continue;
                    feed.Add(it);
                    if (it.Seq > feedSeq) feedSeq = it.Seq;
                    if (it.Type == "photo") photoCount++;
                }
            }
            feed.Sort(delegate (FeedItem x, FeedItem y) { return x.Seq.CompareTo(y.Seq); });
        }
        catch (Exception ex)
        {
            // keep the damaged file for a human to look at and start a fresh feed
            Console.WriteLine("  party data: feed.json could not be read (" + ex.Message + "); starting fresh");
            try { File.Copy(file, file + ".broken-" + DateTime.Now.ToString("HHmmss"), true); } catch { }
            feed.Clear();
        }
    }

    static void SaveFeed()
    {
        try
        {
            Directory.CreateDirectory(partyDir);
            StringBuilder sb = new StringBuilder();
            sb.Append("{\"seq\":").Append(feedSeq).Append(",\"items\":[\n");
            for (int i = 0; i < feed.Count; i++)
            {
                if (i > 0) sb.Append(",\n");
                sb.Append(feed[i].ToJson());
            }
            sb.Append("\n]}\n");
            WriteAtomic(FeedFile(), sb.ToString());
        }
        catch (Exception ex)
        {
            Console.WriteLine("could not save feed.json: " + ex.Message);
        }
    }

    // Write to a temp file, then swap it in, so a crash never leaves half a file.
    static void WriteAtomic(string file, string text)
    {
        string tmp = file + ".tmp";
        File.WriteAllText(tmp, text, new UTF8Encoding(false));
        if (File.Exists(file))
        {
            try { File.Replace(tmp, file, null); return; }
            catch (Exception) { File.Delete(file); }
        }
        File.Move(tmp, file);
    }

    // ------------------------------------------------------------- request / response helpers

    static byte[] ReadBody(HttpListenerRequest req, int max)
    {
        if (req.ContentLength64 > max) return null;
        MemoryStream ms = new MemoryStream();
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = req.InputStream.Read(buf, 0, buf.Length)) > 0)
        {
            if (ms.Length + n > max) return null;
            ms.Write(buf, 0, n);
        }
        return ms.ToArray();
    }

    static string ReadText(HttpListenerRequest req, int max)
    {
        byte[] b = ReadBody(req, max);
        return b == null ? null : Encoding.UTF8.GetString(b);
    }

    static Dictionary<string, object> ReadJsonObject(HttpListenerRequest req)
    {
        string body = ReadText(req, MaxJsonBody);
        if (body == null) return null;
        try { return Json.Parse(body) as Dictionary<string, object>; }
        catch { return null; }
    }

    static void Ok(HttpListenerResponse res)
    {
        WriteText(res, "{\"ok\":true}", "application/json");
    }

    static void Fail(HttpListenerResponse res, int status, string error)
    {
        res.StatusCode = status;
        WriteText(res, "{\"ok\":false,\"error\":" + Json.Str(error) + "}", "application/json");
    }

    static void ServeFile(HttpListenerContext ctx, string urlPath)
    {
        HttpListenerResponse res = ctx.Response;
        // A guest who types just the address gets the guest page, not the table app.
        if ((urlPath == "/" || urlPath == "/index.html") && !IsLocal(ctx) && string.IsNullOrEmpty(ctx.Request.Headers["X-Pin"]))
        {
            res.StatusCode = 302;
            res.RedirectLocation = "/guest.html";
            res.Close();
            return;
        }
        if (urlPath == "/guest" || urlPath == "/remote") urlPath += ".html";
        ServeFrom(ctx, webRoot, Uri.UnescapeDataString(urlPath).TrimStart('/'));
    }

    // /party-data/photos/<id>.jpg for anyone; anything else in party-data only for the host.
    static void ServePartyData(HttpListenerContext ctx, string urlPath)
    {
        string rel = Uri.UnescapeDataString(urlPath.Substring("/party-data/".Length));
        bool photo = Regex.IsMatch(rel, "^photos/[A-Za-z0-9_-]+\\.jpg$");
        if (!photo && !IsHost(ctx)) { Fail(ctx.Response, 403, "Host only"); return; }
        ServeFrom(ctx, partyDir, rel);
    }

    static void ServeFrom(HttpListenerContext ctx, string root, string rel)
    {
        HttpListenerResponse res = ctx.Response;
        if (ctx.Request.HttpMethod != "GET" && ctx.Request.HttpMethod != "HEAD")
        {
            res.StatusCode = 405;
            res.Close();
            return;
        }
        if (rel.Length == 0 || rel.EndsWith("/")) rel += "index.html";
        string full = Path.GetFullPath(Path.Combine(root, rel.Replace('/', Path.DirectorySeparatorChar)));
        string rootSlash = root.EndsWith(Path.DirectorySeparatorChar.ToString()) ? root : root + Path.DirectorySeparatorChar;
        if (!full.StartsWith(rootSlash, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
        {
            res.StatusCode = 404;
            WriteText(res, "Not found", "text/plain");
            return;
        }
        byte[] data = File.ReadAllBytes(full);
        res.ContentType = ContentType(full);
        res.Headers["Cache-Control"] = "no-store";
        res.Headers["X-Content-Type-Options"] = "nosniff";
        res.ContentLength64 = data.Length;
        if (ctx.Request.HttpMethod != "HEAD") res.OutputStream.Write(data, 0, data.Length);
        res.Close();
    }

    static string ContentType(string file)
    {
        switch (Path.GetExtension(file).ToLowerInvariant())
        {
            case ".html": case ".htm": return "text/html; charset=utf-8";
            case ".js": case ".mjs": return "text/javascript; charset=utf-8";
            case ".css": return "text/css; charset=utf-8";
            case ".json": case ".map": return "application/json";
            case ".webmanifest": return "application/manifest+json";
            case ".txt": return "text/plain; charset=utf-8";
            case ".png": return "image/png";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".gif": return "image/gif";
            case ".webp": return "image/webp";
            case ".ico": return "image/x-icon";
            case ".svg": return "image/svg+xml";
            case ".wav": return "audio/wav";
            case ".mp3": return "audio/mpeg";
            case ".ogg": return "audio/ogg";
            case ".woff2": return "font/woff2";
            case ".woff": return "font/woff";
            default: return "application/octet-stream";
        }
    }

    static void WriteText(HttpListenerResponse res, string text, string type)
    {
        byte[] data = Encoding.UTF8.GetBytes(text);
        res.ContentType = type;
        res.ContentLength64 = data.Length;
        res.OutputStream.Write(data, 0, data.Length);
        res.Close();
    }

    static string StatusJson(string type)
    {
        return StatusJson(type, false);
    }

    static string StatusJson(string type, bool host)
    {
        StringBuilder sb = new StringBuilder();
        sb.Append("{\"type\":\"").Append(type).Append("\",\"version\":\"").Append(Version).Append("\",\"kinectCompiled\":")
          .Append(kinectCompiled ? "true" : "false").Append(",\"kinect\":").Append(kinectAvailable ? "true" : "false");
        if (host)
        {
            sb.Append(",\"lan\":").Append(lanListening ? "true" : "false");
            sb.Append(",\"lanUrls\":[");
            if (lanListening)
            {
                List<string> urls = LanUrls();
                for (int i = 0; i < urls.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(Json.Str(urls[i]));
                }
            }
            sb.Append("],\"pin\":").Append(Json.Str(pin));
        }
        sb.Append('}');
        return sb.ToString();
    }

    // ------------------------------------------------------------- WebSocket

    static async Task HandleSocket(HttpListenerContext ctx)
    {
        HttpListenerWebSocketContext wsc = await ctx.AcceptWebSocketAsync(null);
        Client c = new Client();
        c.Socket = wsc.WebSocket;
        lock (clientsGate) clients.Add(c);
        Console.WriteLine("browser connected (" + ClientCount() + " open)");
        QueueText(c, StatusJson("hello"));

        Task receive = ReceiveLoop(c);
        try
        {
            while (!c.Closed && c.Socket.State == WebSocketState.Open)
            {
                await c.Signal.WaitAsync();
                byte[] frame;
                List<string> texts = new List<string>();
                lock (c.Gate)
                {
                    frame = c.PendingFrame;
                    c.PendingFrame = null;
                    while (c.PendingText.Count > 0) texts.Add(c.PendingText.Dequeue());
                }
                foreach (string t in texts)
                {
                    byte[] bytes = Encoding.UTF8.GetBytes(t);
                    await c.Socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, CancellationToken.None);
                }
                if (frame != null)
                {
                    await c.Socket.SendAsync(new ArraySegment<byte>(frame), WebSocketMessageType.Binary, true, CancellationToken.None);
                    Interlocked.Increment(ref framesSent);
                }
            }
        }
        catch (Exception) { }
        finally
        {
            c.Closed = true;
            lock (clientsGate) clients.Remove(c);
            try { c.Socket.Abort(); } catch { }
            Console.WriteLine("browser disconnected (" + ClientCount() + " open)");
        }
        await receive;
    }

    static async Task ReceiveLoop(Client c)
    {
        byte[] buffer = new byte[4096];
        try
        {
            while (c.Socket.State == WebSocketState.Open)
            {
                WebSocketReceiveResult r = await c.Socket.ReceiveAsync(new ArraySegment<byte>(buffer), CancellationToken.None);
                if (r.MessageType == WebSocketMessageType.Close) break;
            }
        }
        catch (Exception) { }
        c.Closed = true;
        c.Wake();
    }

    static int ClientCount()
    {
        lock (clientsGate) return clients.Count;
    }

    static void QueueText(Client c, string text)
    {
        lock (c.Gate) c.PendingText.Enqueue(text);
        c.Wake();
    }

    static void BroadcastText(string text)
    {
        Client[] snapshot;
        lock (clientsGate) snapshot = clients.ToArray();
        foreach (Client c in snapshot) QueueText(c, text);
    }

    static void BroadcastFrame(byte[] frame)
    {
        Client[] snapshot;
        lock (clientsGate) snapshot = clients.ToArray();
        foreach (Client c in snapshot)
        {
            lock (c.Gate) c.PendingFrame = frame; // newest frame wins; slow clients skip frames
            c.Wake();
        }
    }

    static void StatsLoop()
    {
        long last = 0;
        while (true)
        {
            Thread.Sleep(10000);
            long now = Interlocked.Read(ref framesSent);
            if (now != last && ClientCount() > 0)
                Console.WriteLine(string.Format("streaming: {0:0.0} frames/s to {1} browser(s)", (now - last) / 10.0, ClientCount()));
            last = now;
        }
    }

    // ---------------------------------------------------------------- Kinect

#if KINECT
    static void KinectLoop()
    {
        KinectSensor sensor = null;
        DepthFrameReader reader = null;
        ushort[] depth = null;
        bool lastAvailable = false;
        try
        {
            sensor = KinectSensor.GetDefault();
            if (sensor == null)
            {
                Console.WriteLine("  kinect    : no sensor found (is the Kinect runtime installed?)");
                return;
            }
            sensor.Open();
            reader = sensor.DepthFrameSource.OpenReader();
            Console.WriteLine("  kinect    : waiting for sensor...");
        }
        catch (Exception ex)
        {
            Console.WriteLine("  kinect    : failed to start: " + ex.Message);
            return;
        }

        while (true)
        {
            bool available = sensor.IsAvailable;
            if (available != lastAvailable)
            {
                lastAvailable = available;
                kinectAvailable = available;
                Console.WriteLine(available ? "kinect connected" : "kinect NOT available (check power + USB 3 cable)");
                BroadcastText(StatusJson("status"));
            }

            bool got = false;
            try
            {
                using (DepthFrame f = reader.AcquireLatestFrame())
                {
                    if (f != null)
                    {
                        FrameDescription d = f.FrameDescription;
                        int count = d.Width * d.Height;
                        if (depth == null || depth.Length != count) depth = new ushort[count];
                        f.CopyFrameDataToArray(depth);

                        // 8-byte header: type, reserved, width, height, reserved
                        byte[] msg = new byte[8 + count * 2];
                        msg[0] = FrameTypeDepth;
                        msg[2] = (byte)(d.Width & 0xff); msg[3] = (byte)(d.Width >> 8);
                        msg[4] = (byte)(d.Height & 0xff); msg[5] = (byte)(d.Height >> 8);
                        Buffer.BlockCopy(depth, 0, msg, 8, count * 2);
                        BroadcastFrame(msg);
                        got = true;
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine("kinect frame error: " + ex.Message);
                Thread.Sleep(500);
            }
            Thread.Sleep(got ? 10 : 5);
        }
    }
#endif
}

// A small bad-word filter: masks the word but its first letter ("f***"). The host can still hide
// anything from the phone remote. Keep the list in sync with web/js/net.js.
static class Profanity
{
    static readonly Regex Bad = new Regex(
        @"\b(f+u+c+k\w*|f+u+k+\w*|f+c+k+\w*|motherf\w*|sh+i+t+\w*|bullshit\w*|bitch\w*|cunt\w*|c+o+c+k+s*u+c+k\w*|cocks?|dicks?|dickhead\w*|pussy|pussies|ass+hole\w*|arse+hole\w*|bastard\w*|slut\w*|whore\w*|fag+s?|fag+ot\w*|nigg\w*|retard\w*|twat\w*|wank\w*|douche\w*|jackass\w*|tits?|titties|boob\w*|porn\w*|rape\w*|kys)\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static string Mask(string s)
    {
        if (string.IsNullOrEmpty(s)) return s;
        return Bad.Replace(s, delegate (Match m) { return m.Value.Substring(0, 1) + new string('*', m.Value.Length - 1); });
    }
}
