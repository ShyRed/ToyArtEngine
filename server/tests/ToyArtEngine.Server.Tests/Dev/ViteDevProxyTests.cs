using System.Net;
using System.Net.WebSockets;
using System.Text;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Dev;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Dev;

/// <summary>SRV-03, DEV-07: the Development Dev Proxy against a fake Vite on a real Kestrel socket.</summary>
public sealed class ViteDevProxyTests
{
    [Fact]
    public async Task HttpRequestsRoundTripWithoutHopByHopHeaders()
    {
        await using var vite = await FakeVite.StartAsync();
        await using var app = await StartDevelopmentAsync(vite.Url);
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri("/echo?file=main.ts", UriKind.Relative))
        {
            Content = new StringContent("hello vite", Encoding.UTF8, "text/plain"),
        };
        request.Headers.Add("X-Custom", "kept");
        request.Headers.TryAddWithoutValidation("Keep-Alive", "timeout=1");
        request.Headers.TryAddWithoutValidation("Proxy-Foo", "dropped");
        using var response = await client.SendAsync(request, cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var upstreamAuthority = new Uri(vite.Url).Authority;
        Assert.Contains("method=POST", body, StringComparison.Ordinal);
        Assert.Contains("path=/echo?file=main.ts", body, StringComparison.Ordinal);
        Assert.Contains("host=" + upstreamAuthority, body, StringComparison.Ordinal);
        Assert.Contains("x-forwarded-host=localhost", body, StringComparison.Ordinal);
        Assert.Contains("x-forwarded-proto=https", body, StringComparison.Ordinal);
        Assert.Contains("x-custom=kept", body, StringComparison.Ordinal);
        Assert.Contains("keep-alive=\n", body.ReplaceLineEndings("\n"), StringComparison.Ordinal);
        Assert.Contains("proxy-foo=\n", body.ReplaceLineEndings("\n"), StringComparison.Ordinal);
        Assert.Contains("body=hello vite", body, StringComparison.Ordinal);
        Assert.Equal("fake-vite", Assert.Single(response.Headers.GetValues("X-Upstream")));
        Assert.False(response.Headers.Contains("Keep-Alive"));
        Assert.False(response.Headers.Contains("Proxy-Agent"));
        Assert.Equal("nosniff", Assert.Single(response.Headers.GetValues("X-Content-Type-Options")));
    }

    [Fact]
    public async Task WebSocketsAreBridgedWithTheSubprotocolFrameTypesAndCloseStatus()
    {
        await using var vite = await FakeVite.StartAsync();
        await using var app = await StartDevelopmentAsync(vite.Url);
        var cancellationToken = TestContext.Current.CancellationToken;
        var sockets = app.Server.CreateWebSocketClient();
        sockets.SubProtocols.Add("vite-hmr");

        using var socket = await sockets.ConnectAsync(new Uri("ws://localhost/hmr?token=abc"), cancellationToken);

        Assert.Equal("vite-hmr", socket.SubProtocol);
        await socket.SendAsync(Encoding.UTF8.GetBytes("{\"type\":\"ping\"}"), WebSocketMessageType.Text, true, cancellationToken);
        var (textType, text) = await ReceiveAsync(socket, cancellationToken);
        Assert.Equal(WebSocketMessageType.Text, textType);
        Assert.Equal("{\"type\":\"ping\"}", Encoding.UTF8.GetString(text));

        await socket.SendAsync(new byte[] { 1, 2, 3 }, WebSocketMessageType.Binary, true, cancellationToken);
        var (binaryType, binary) = await ReceiveAsync(socket, cancellationToken);
        Assert.Equal(WebSocketMessageType.Binary, binaryType);
        Assert.Equal(new byte[] { 1, 2, 3 }, binary);

        await socket.CloseAsync((WebSocketCloseStatus)4001, "bye", cancellationToken);
        Assert.Equal((WebSocketCloseStatus)4001, socket.CloseStatus);
        Assert.Equal("bye", socket.CloseStatusDescription);
    }

    [Fact]
    public async Task ViteDownAnswersAWaitingPageAndWarnsOncePerOutage()
    {
        await using var app = await StartDevelopmentAsync("http://127.0.0.1:" + EnvironmentGateTests.UnusedPort());
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var first = await client.GetAsync(new Uri("/", UriKind.Relative), cancellationToken);
        using var second = await client.GetAsync(new Uri("/src/main.ts", UriKind.Relative), cancellationToken);
        var page = await first.Content.ReadAsStringAsync(cancellationToken);

        Assert.Equal(HttpStatusCode.BadGateway, first.StatusCode);
        Assert.Equal(HttpStatusCode.BadGateway, second.StatusCode);
        Assert.Equal("text/html", first.Content.Headers.ContentType?.MediaType);
        Assert.Contains("TAE8507", page, StringComparison.Ordinal);
        Assert.Contains("<meta http-equiv=\"refresh\" content=\"1\">", page, StringComparison.Ordinal);
        Assert.Single(app.Logs.Lines, line => line.Level == LogLevel.Warning && line.Message.StartsWith("TAE8507", StringComparison.Ordinal));
    }

    [Fact]
    public async Task UnknownApiRoutesAreNeverProxied()
    {
        await using var vite = await FakeVite.StartAsync();
        await using var app = await StartDevelopmentAsync(vite.Url);
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri("/api/echo", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Contains("TAE8505", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Connection", true)]
    [InlineData("Transfer-Encoding", true)]
    [InlineData("Upgrade", true)]
    [InlineData("Proxy-Authorization", true)]
    [InlineData("Proxy-Anything", true)]
    [InlineData("TE", true)]
    [InlineData("Trailer", true)]
    [InlineData("Keep-Alive", true)]
    [InlineData("Content-Type", false)]
    [InlineData("Cookie", false)]
    public void HopByHopHeadersAreKnown(string name, bool hopByHop)
    {
        Assert.Equal(hopByHop, ViteDevProxy.IsHopByHop(name));
    }

    private static Task<EngineApp> StartDevelopmentAsync(string viteUrl) =>
        EngineApp.StartAsync("Development", new Dictionary<string, string?>
        {
            ["ToyArt:Dev:ViteUrl"] = viteUrl,
            ["ToyArt:Dev:ViteCommand"] = "",
        });

    private static async Task<(WebSocketMessageType Type, byte[] Bytes)> ReceiveAsync(WebSocket socket, CancellationToken cancellationToken)
    {
        var buffer = new byte[4096];
        using var message = new MemoryStream();
        WebSocketReceiveResult result;
        do
        {
            result = await socket.ReceiveAsync(buffer, cancellationToken);
            message.Write(buffer, 0, result.Count);
        }
        while (!result.EndOfMessage);

        return (result.MessageType, message.ToArray());
    }
}
