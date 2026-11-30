using System.Net;
using System.Net.WebSockets;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Dev;

/// <summary>
/// The Development Dev Proxy (§5.3, SRV-03, DEV-07, ADR 0058): forwards every request no endpoint
/// handles to Vite, HTTP through one <see cref="HttpClient"/> and WebSocket upgrades (Vite's HMR
/// socket) through a <see cref="ClientWebSocket"/>, so the browser sees one origin. When Vite does
/// not answer it serves a self-refreshing 502 page (TAE8507). Registered in Development only (S10).
/// </summary>
internal sealed partial class ViteDevProxy : IDisposable
{
    private static readonly HashSet<string> HopByHopHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Connection", "Keep-Alive", "Transfer-Encoding", "Upgrade", "Proxy-Connection", "Proxy-Authenticate",
        "Proxy-Authorization", "TE", "Trailer",
    };

    private readonly Uri _viteUrl;
    private readonly string _viteUrlText;
    private readonly HttpClient _client;
    private readonly ILogger _logger;
    private int _viteDown;

    /// <summary>Creates the proxy for <c>Dev:ViteUrl</c>.</summary>
    /// <param name="options">The engine options.</param>
    /// <param name="loggerFactory">Logs one warning per Vite outage (category <c>ToyArtEngine.Server</c>).</param>
    public ViteDevProxy(IOptions<ToyArtOptions> options, ILoggerFactory loggerFactory)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(loggerFactory);
        _viteUrl = new Uri(options.Value.Dev.ViteUrl);
        _viteUrlText = _viteUrl.ToString();
        _logger = loggerFactory.CreateLogger(ToyArtLogCategories.Server);
        var handler = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            UseProxy = false,
            AutomaticDecompression = DecompressionMethods.None,
        };
        _client = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
    }

    /// <summary>Forwards one request (HTTP or a WebSocket upgrade) to Vite.</summary>
    /// <param name="context">The request context.</param>
    /// <returns>The completed answer.</returns>
    public Task ForwardAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        return context.WebSockets.IsWebSocketRequest ? ForwardWebSocketAsync(context) : ForwardHttpAsync(context);
    }

    /// <summary>True for the headers a proxy must not forward (RFC 9110 §7.6.1 plus <c>Proxy-*</c>).</summary>
    /// <param name="name">A header name.</param>
    /// <returns>Whether the header is hop-by-hop.</returns>
    public static bool IsHopByHop(string name) =>
        HopByHopHeaders.Contains(name) || name.StartsWith("Proxy-", StringComparison.OrdinalIgnoreCase);

    /// <inheritdoc/>
    public void Dispose() => _client.Dispose();

    private async Task ForwardHttpAsync(HttpContext context)
    {
        using var request = new HttpRequestMessage(new HttpMethod(context.Request.Method), TargetUri(context, _viteUrl.Scheme));
        if (HasBody(context.Request))
        {
            request.Content = new StreamContent(context.Request.Body);
        }

        foreach (var (name, values) in context.Request.Headers)
        {
            if (IsHopByHop(name) || string.Equals(name, "Host", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (!request.Headers.TryAddWithoutValidation(name, (IEnumerable<string?>)values))
            {
                request.Content?.Headers.TryAddWithoutValidation(name, (IEnumerable<string?>)values);
            }
        }

        request.Headers.Host = _viteUrl.Authority;
        request.Headers.TryAddWithoutValidation("X-Forwarded-Host", context.Request.Host.Value);
        request.Headers.TryAddWithoutValidation("X-Forwarded-Proto", context.Request.Scheme);

        HttpResponseMessage response;
        try
        {
            response = await _client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, context.RequestAborted).ConfigureAwait(false);
        }
        catch (HttpRequestException exception)
        {
            await WriteViteDownAsync(context, exception.Message).ConfigureAwait(false);
            return;
        }

        using (response)
        {
            MarkViteUp();
            context.Response.StatusCode = (int)response.StatusCode;
            CopyResponseHeaders(response.Headers, context.Response);
            CopyResponseHeaders(response.Content.Headers, context.Response);
            await response.Content.CopyToAsync(context.Response.Body, context.RequestAborted).ConfigureAwait(false);
        }
    }

    private async Task ForwardWebSocketAsync(HttpContext context)
    {
        using var upstream = new ClientWebSocket();
        foreach (var protocol in context.WebSockets.WebSocketRequestedProtocols)
        {
            upstream.Options.AddSubProtocol(protocol);
        }

        if (!string.IsNullOrEmpty(context.Request.Headers.Origin))
        {
            upstream.Options.SetRequestHeader("Origin", context.Request.Headers.Origin.ToString());
        }

        var socketScheme = _viteUrl.Scheme == Uri.UriSchemeHttps ? "wss" : "ws";
        try
        {
            await upstream.ConnectAsync(TargetUri(context, socketScheme), context.RequestAborted).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is WebSocketException or HttpRequestException)
        {
            await WriteViteDownAsync(context, exception.Message).ConfigureAwait(false);
            return;
        }

        MarkViteUp();
        using var downstream = await context.WebSockets.AcceptWebSocketAsync(upstream.SubProtocol).ConfigureAwait(false);
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        var toVite = PumpAsync(downstream, upstream, stop.Token);
        var toBrowser = PumpAsync(upstream, downstream, stop.Token);

        // When one side closes, give the close handshake a moment to finish, then stop both pumps.
        await Task.WhenAny(toVite, toBrowser).ConfigureAwait(false);
        stop.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            await Task.WhenAll(toVite, toBrowser).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is OperationCanceledException or WebSocketException)
        {
            // One side went away without a close handshake; nothing left to forward.
        }
    }

    /// <summary>Copies messages from <paramref name="source"/> to <paramref name="destination"/> until a close, keeping the frame type and the close status.</summary>
    private static async Task PumpAsync(WebSocket source, WebSocket destination, CancellationToken cancellationToken)
    {
        var buffer = new byte[16 * 1024];
        while (true)
        {
            var result = await source.ReceiveAsync(buffer, cancellationToken).ConfigureAwait(false);
            if (result.MessageType == WebSocketMessageType.Close)
            {
                if (destination.State is WebSocketState.Open or WebSocketState.CloseReceived)
                {
                    await destination.CloseOutputAsync(
                        source.CloseStatus ?? WebSocketCloseStatus.NormalClosure,
                        source.CloseStatusDescription,
                        cancellationToken).ConfigureAwait(false);
                }

                return;
            }

            await destination.SendAsync(buffer.AsMemory(0, result.Count), result.MessageType, result.EndOfMessage, cancellationToken).ConfigureAwait(false);
        }
    }

    private Uri TargetUri(HttpContext context, string scheme)
    {
        var builder = new UriBuilder(_viteUrl) { Scheme = scheme, Port = _viteUrl.Port };
        builder.Path = context.Request.PathBase.Add(context.Request.Path).ToUriComponent();
        builder.Query = context.Request.QueryString.HasValue ? context.Request.QueryString.Value![1..] : string.Empty;
        return builder.Uri;
    }

    private static bool HasBody(HttpRequest request) =>
        request.ContentLength > 0 || request.Headers.TransferEncoding.Count > 0;

    private static void CopyResponseHeaders(System.Net.Http.Headers.HttpHeaders headers, HttpResponse response)
    {
        foreach (var (name, values) in headers)
        {
            if (!IsHopByHop(name))
            {
                response.Headers[name] = values.ToArray();
            }
        }
    }

    private async Task WriteViteDownAsync(HttpContext context, string reason)
    {
        var error = ServerErrors.ViteUnreachable(_viteUrlText);
        if (Interlocked.Exchange(ref _viteDown, 1) == 0)
        {
            LogViteDown(_logger, error.Code, _viteUrlText, reason);
        }

        if (context.Response.HasStarted)
        {
            return;
        }

        context.Response.StatusCode = StatusCodes.Status502BadGateway;
        context.Response.ContentType = "text/html; charset=utf-8";
        context.Response.Headers.CacheControl = "no-store";
        var page =
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta http-equiv=\"refresh\" content=\"1\">"
            + "<title>Waiting for Vite</title></head><body><h1>Waiting for Vite</h1><pre>"
            + WebUtility.HtmlEncode(error.Message) + "</pre></body></html>";
        await context.Response.WriteAsync(page, context.RequestAborted).ConfigureAwait(false);
    }

    private void MarkViteUp()
    {
        if (Interlocked.Exchange(ref _viteDown, 0) == 1)
        {
            LogViteBack(_logger, _viteUrlText);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} Vite unreachable at {ViteUrl}: {Reason}")]
    private static partial void LogViteDown(ILogger logger, string code, string viteUrl, string reason);

    [LoggerMessage(Level = LogLevel.Information, Message = "Vite answers again at {ViteUrl}")]
    private static partial void LogViteBack(ILogger logger, string viteUrl);
}
