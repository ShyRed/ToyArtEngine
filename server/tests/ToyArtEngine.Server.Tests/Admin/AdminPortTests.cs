using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Console;
using ToyArtEngine.Server.Admin;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Admin;

/// <summary>SEC-14, M17 contract §7.1, ADR 0112: <c>Admin:Port</c> on a real Kestrel bound to two loopback ports.</summary>
public sealed class AdminPortTests
{
    [Fact]
    public async Task AdminRoutesAnswerOnlyOnTheAdminPort()
    {
        var (publicPort, adminPort) = (FreePort(), FreePort());
        await using var server = await KestrelApp.StartAsync(
            $"http://127.0.0.1:{publicPort};http://127.0.0.1:{adminPort}", adminPort);
        using var client = new HttpClient();
        client.DefaultRequestHeaders.Add(AdminApiKeyHandler.HeaderName, AdminTestKit.Key);

        using var onAdmin = await client.GetAsync(new Uri($"http://127.0.0.1:{adminPort}/api/admin/status"), TestContext.Current.CancellationToken);
        using var onPublic = await client.GetAsync(new Uri($"http://127.0.0.1:{publicPort}/api/admin/status"), TestContext.Current.CancellationToken);
        using var anonymousOnPublic = await new HttpClient().GetAsync(new Uri($"http://127.0.0.1:{publicPort}/api/admin/rooms"), TestContext.Current.CancellationToken);
        using var healthOnPublic = await client.GetAsync(new Uri($"http://127.0.0.1:{publicPort}/healthz"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, onAdmin.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, onPublic.StatusCode);
        Assert.Equal("TAE8505", await CodeAsync(onPublic));
        Assert.Equal(HttpStatusCode.NotFound, anonymousOnPublic.StatusCode); // Not 401: indistinguishable from an unknown path (I3).
        Assert.Equal(HttpStatusCode.OK, healthOnPublic.StatusCode);
        Assert.DoesNotContain(server.Logs.Lines, line => line.Message.StartsWith("TAE8510", StringComparison.Ordinal));
    }

    [Fact]
    public async Task AWrongMethodOnAnAdminRouteLooksLikeAnUnknownPathOnEveryPort()
    {
        var (publicPort, adminPort) = (FreePort(), FreePort());
        await using var server = await KestrelApp.StartAsync(
            $"http://127.0.0.1:{publicPort};http://127.0.0.1:{adminPort}", adminPort);
        using var client = new HttpClient();

        foreach (var port in new[] { publicPort, adminPort })
        {
            using var wrongMethod = await client.DeleteAsync(new Uri($"http://127.0.0.1:{port}/api/admin/status"), TestContext.Current.CancellationToken);
            using var unknownPath = await client.GetAsync(new Uri($"http://127.0.0.1:{port}/api/admin/nope"), TestContext.Current.CancellationToken);

            Assert.Equal(HttpStatusCode.NotFound, wrongMethod.StatusCode); // Not 405 with an Allow header (I3).
            Assert.Empty(wrongMethod.Content.Headers.Allow);
            Assert.Equal("TAE8505", await CodeAsync(wrongMethod));
            Assert.Equal(HttpStatusCode.NotFound, unknownPath.StatusCode);
            Assert.Equal("TAE8505", await CodeAsync(unknownPath));
        }
    }

    [Fact]
    public async Task AnAdminPortThatIsNotBoundLogsTae8510()
    {
        var (publicPort, adminPort) = (FreePort(), FreePort());
        await using var server = await KestrelApp.StartAsync($"http://127.0.0.1:{publicPort}", adminPort);

        Assert.Contains(server.Logs.Lines, line => line.Level == LogLevel.Error && line.Message.StartsWith("TAE8510", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("http://127.0.0.1:5081", 5081, true)]
    [InlineData("http://+:5081", 5081, true)]
    [InlineData("http://[::]:5000", 5081, false)]
    public void AddressesAreMatchedByPort(string address, int port, bool bound) =>
        Assert.Equal(bound, AdminStartup.IsBound([address], port));

    private static int FreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private static async Task<string?> CodeAsync(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        return json.RootElement.GetProperty("code").GetString();
    }

    /// <summary>A Game server on Kestrel (not the test server), so connections have real local ports.</summary>
    private sealed class KestrelApp : IAsyncDisposable
    {
        private readonly WebApplication _app;
        private readonly string _tempRoot;

        private KestrelApp(WebApplication app, string tempRoot, CapturingLoggerProvider logs)
        {
            _app = app;
            _tempRoot = tempRoot;
            Logs = logs;
        }

        public CapturingLoggerProvider Logs { get; }

        public static async Task<KestrelApp> StartAsync(string urls, int adminPort)
        {
            var tempRoot = Path.Combine(Path.GetTempPath(), "toyart-tests", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(Path.Combine(tempRoot, "content"));
            var settings = EngineApp.DefaultSettings(tempRoot);
            foreach (var (key, value) in AdminTestKit.Settings())
            {
                settings[key] = value;
            }

            settings["ToyArt:Admin:Port"] = adminPort.ToString(System.Globalization.CultureInfo.InvariantCulture);
            settings["urls"] = urls;
            var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { EnvironmentName = "Testing", ContentRootPath = tempRoot });
            builder.Configuration.AddInMemoryCollection(settings);
            var logs = new CapturingLoggerProvider();
            builder.Logging.AddProvider(logs);
            builder.AddToyArtEngine();
            var console = builder.Services.Where(service => service.ImplementationType == typeof(ConsoleLoggerProvider)).ToList();
            console.ForEach(service => builder.Services.Remove(service));
            var app = builder.Build();
            app.MapToyArtEngine();
            await app.StartAsync(TestContext.Current.CancellationToken);
            return new KestrelApp(app, tempRoot, logs);
        }

        public async ValueTask DisposeAsync()
        {
            await _app.StopAsync();
            await _app.DisposeAsync();
            SqliteConnection.ClearAllPools();
            try
            {
                Directory.Delete(_tempRoot, recursive: true);
            }
            catch (IOException)
            {
                // Left to the OS temp cleanup.
            }
        }
    }
}
