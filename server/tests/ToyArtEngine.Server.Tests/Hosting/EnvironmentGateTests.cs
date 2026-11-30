using System.Net;
using System.Net.Sockets;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Dev;
using ToyArtEngine.Server.Diagnostics;
using Xunit;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>S10: the dev proxy, the Vite child process and the generated signing key exist only in Development (and Testing for the key).</summary>
public sealed class EnvironmentGateTests
{
    [Theory]
    [InlineData("Testing")]
    [InlineData("Staging")]
    [InlineData("Production")]
    public async Task OutsideDevelopmentThereIsNoDevProxyAndNoViteProcess(string environment)
    {
        await using var app = await EngineApp.StartAsync(environment);
        using var client = app.CreateClient();

        Assert.Null(app.App.Services.GetService<ViteDevProxy>());
        Assert.Null(app.App.Services.GetService<ViteProcess>());
        using var response = await client.GetAsync(new Uri("/", UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Contains(app.Logs.Lines, line => line.Message.StartsWith(ToyArtErrorCodes.NoClientFiles, StringComparison.Ordinal));
    }

    [Fact]
    public async Task DevelopmentProxiesUnroutedRequestsToVite()
    {
        await using var app = await EngineApp.StartAsync("Development", new Dictionary<string, string?>
        {
            ["ToyArt:Dev:ViteUrl"] = "http://127.0.0.1:" + UnusedPort(),
            ["ToyArt:Dev:ViteCommand"] = "",
        });
        using var client = app.CreateClient();

        Assert.NotNull(app.App.Services.GetService<ViteDevProxy>());
        Assert.False(app.Service<ViteProcess>().Started);
        using var response = await client.GetAsync(new Uri("/", UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        Assert.DoesNotContain(app.Logs.Lines, line => line.Message.StartsWith(ToyArtErrorCodes.NoClientFiles, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("Staging")]
    [InlineData("Production")]
    public async Task OnlyDevelopmentAndTestingGenerateASigningKey(string environment)
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() => EngineApp.StartAsync(
            environment,
            new Dictionary<string, string?> { ["ToyArt:Auth:SigningKey"] = null }));

        Assert.Equal(ToyArtErrorCodes.MissingSigningKey, error.Code);
    }

    [Fact]
    public async Task TestingGeneratesAKeyButNoDevelopmentServices()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Auth:SigningKey"] = null });

        Assert.True(app.Service<SigningKeyResolver>().IsEphemeral);
        Assert.Null(app.App.Services.GetService<ViteDevProxy>());
    }

    /// <summary>A loopback port nothing listens on (bound, read, released).</summary>
    internal static int UnusedPort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }
}
