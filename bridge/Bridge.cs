// Counter Intelligence - Kinect bridge
//
// A tiny local web server that:
//   1. serves the browser app (the /web folder) at http://localhost:8080 (this laptop only)
//   2. streams Kinect v2 depth frames to the browser over a WebSocket (/ws)
//   3. stores settings/calibration in %LOCALAPPDATA%\CounterIntelligence
//
// Guests' phones and the phone remote don't talk to this bridge: they go through the internet
// (ntfy.sh, see web/js/net.js and docs/guest.html), so no Wi-Fi or firewall setup is needed.
//
// Written in C# 5 on purpose so it compiles with the compiler that ships
// inside Windows (no Visual Studio or .NET SDK install needed).
// Built by start.bat. When the Kinect SDK is found it is compiled with
// /define:KINECT; otherwise it runs in "mouse only" mode.
//
// API (this laptop only):
//   GET  /api/status      { type, version, kinectCompiled, kinect }
//   GET|PUT /api/config   the app's settings (config.json)
//   /ws                   Kinect depth frames + status

using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.WebSockets;
using System.Text;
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

static class Program
{
    const string Version = "0.3.0";
    const byte FrameTypeDepth = 1;

    const int MaxConfigBody = 32 * 1024 * 1024; // the config can hold a background image

    static string webRoot;
    static string dataDir;
    static int port = 8080;

    static readonly object clientsGate = new object();
    static readonly List<Client> clients = new List<Client>();

    static volatile bool kinectAvailable;
    static volatile bool kinectCompiled;
    static long framesSent;

    static readonly object gate = new object(); // config.json writes

    static int Main(string[] args)
    {
        Console.Title = "Counter Intelligence bridge";
        if (args.Length > 0) int.TryParse(args[0], out port);
        webRoot = args.Length > 1 ? args[1] : Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"..\..\web");
        webRoot = Path.GetFullPath(webRoot.TrimEnd('\\', '/', '"'));
        dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CounterIntelligence");
        Directory.CreateDirectory(dataDir);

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

        HttpListener listener = new HttpListener();
        listener.Prefixes.Add("http://localhost:" + port + "/");
        try
        {
            listener.Start();
        }
        catch (HttpListenerException ex)
        {
            Console.WriteLine("ERROR: could not listen on port " + port + ": " + ex.Message);
            Console.WriteLine("Is another copy of the bridge already running? Close it and try again.");
            Console.WriteLine("Press Enter to exit.");
            Console.ReadLine();
            return 1;
        }
        Console.WriteLine("  app       : http://localhost:" + port + "/");
        Console.WriteLine("  phones    : guests and the phone remote scan the QR codes on the table (needs internet)");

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

    // ------------------------------------------------------------------ HTTP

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


    static async Task Handle(HttpListenerContext ctx)
    {
        try
        {
            string path = ctx.Request.Url.AbsolutePath;
            if (path == "/ws")
            {
                if (!IsLocal(ctx)) { ctx.Response.StatusCode = 403; ctx.Response.Close(); return; }
                if (ctx.Request.IsWebSocketRequest) { await HandleSocket(ctx); }
                else { ctx.Response.StatusCode = 400; ctx.Response.Close(); }
                return;
            }
            if (path.StartsWith("/api/")) { HandleApi(ctx, path); return; }
            ServeFrom(ctx, webRoot, Uri.UnescapeDataString(path).TrimStart('/'));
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

        if (!IsLocal(ctx)) { Fail(res, 403, "This laptop only"); return; }

        if (path == "/api/status")
        {
            WriteText(res, StatusJson("status"), "application/json");
            return;
        }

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

        res.StatusCode = 404;
        res.Close();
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


    static void Ok(HttpListenerResponse res)
    {
        WriteText(res, "{\"ok\":true}", "application/json");
    }

    static void Fail(HttpListenerResponse res, int status, string error)
    {
        res.StatusCode = status;
        WriteText(res, "{\"ok\":false,\"error\":\"" + error.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"}", "application/json");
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
        StringBuilder sb = new StringBuilder();
        sb.Append("{\"type\":\"").Append(type).Append("\",\"version\":\"").Append(Version).Append("\",\"kinectCompiled\":")
          .Append(kinectCompiled ? "true" : "false").Append(",\"kinect\":").Append(kinectAvailable ? "true" : "false");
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
