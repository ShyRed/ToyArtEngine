using System.Net.WebSockets;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Tests.Dev;

/// <summary>
/// A stand-in for the Vite dev server on a real Kestrel socket: <c>/echo</c> describes the request it
/// received, <c>/hmr</c> is a WebSocket echo that accepts the <c>vite-hmr</c> subprotocol.
/// </summary>
internal sealed class FakeVite : IAsyncDisposable
{
    private FakeVite(WebApplication app, string url)
    {
        App = app;
        Url = url;
    }

    /// <summary>The running upstream.</summary>
    public WebApplication App { get; }

    /// <summary>Its base URL, e.g. <c>http://127.0.0.1:51234</c>.</summary>
    public string Url { get; }

    /// <summary>Starts the fake on a free loopback port.</summary>
    /// <returns>The running fake.</returns>
    public static async Task<FakeVite> StartAsync()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        var app = builder.Build();
        app.UseWebSockets();
        app.Map("/echo", DescribeRequestAsync);
        app.Map("/hmr", EchoWebSocketAsync);
        await app.StartAsync().ConfigureAwait(false);
        return new FakeVite(app, app.Urls.First());
    }

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await App.StopAsync().ConfigureAwait(false);
        await App.DisposeAsync().ConfigureAwait(false);
    }

    private static async Task DescribeRequestAsync(HttpContext context)
    {
        var body = await new StreamReader(context.Request.Body).ReadToEndAsync(context.RequestAborted).ConfigureAwait(false);
        var lines = new StringBuilder();
        lines.Append("method=").AppendLine(context.Request.Method);
        lines.Append("path=").AppendLine(context.Request.Path + context.Request.QueryString);
        lines.Append("host=").AppendLine(context.Request.Host.Value);
        lines.Append("x-forwarded-host=").AppendLine(context.Request.Headers["X-Forwarded-Host"]);
        lines.Append("x-forwarded-proto=").AppendLine(context.Request.Headers["X-Forwarded-Proto"]);
        lines.Append("x-custom=").AppendLine(context.Request.Headers["X-Custom"]);
        lines.Append("keep-alive=").AppendLine(context.Request.Headers["Keep-Alive"]);
        lines.Append("proxy-foo=").AppendLine(context.Request.Headers["Proxy-Foo"]);
        lines.Append("body=").AppendLine(body);
        context.Response.Headers["X-Upstream"] = "fake-vite";
        context.Response.Headers["Keep-Alive"] = "timeout=5";
        context.Response.Headers["Proxy-Agent"] = "fake";
        context.Response.ContentType = "text/plain; charset=utf-8";
        await context.Response.WriteAsync(lines.ToString(), context.RequestAborted).ConfigureAwait(false);
    }

    private static async Task EchoWebSocketAsync(HttpContext context)
    {
        if (!context.WebSockets.IsWebSocketRequest)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }

        var protocol = context.WebSockets.WebSocketRequestedProtocols.Contains("vite-hmr") ? "vite-hmr" : null;
        using var socket = await context.WebSockets.AcceptWebSocketAsync(protocol).ConfigureAwait(false);
        var buffer = new byte[4096];
        while (true)
        {
            var result = await socket.ReceiveAsync(buffer, context.RequestAborted).ConfigureAwait(false);
            if (result.MessageType == WebSocketMessageType.Close)
            {
                await socket.CloseAsync(result.CloseStatus ?? WebSocketCloseStatus.NormalClosure, result.CloseStatusDescription, context.RequestAborted).ConfigureAwait(false);
                return;
            }

            await socket.SendAsync(buffer.AsMemory(0, result.Count), result.MessageType, result.EndOfMessage, context.RequestAborted).ConfigureAwait(false);
        }
    }
}
