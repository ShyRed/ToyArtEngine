using System.Net;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>DIST-13, M17 contract §6: the LAN URL log with a fake interface list.</summary>
public sealed class LanUrlLoggerTests
{
    private static readonly InterfaceAddress[] Interfaces =
    [
        new(IPAddress.Parse("192.168.1.20"), InterfaceUp: true, LoopbackInterface: false),
        new(IPAddress.Parse("10.0.0.5"), InterfaceUp: true, LoopbackInterface: false),
        new(IPAddress.Loopback, InterfaceUp: true, LoopbackInterface: true),
        new(IPAddress.Parse("172.20.0.9"), InterfaceUp: false, LoopbackInterface: false),
        new(IPAddress.Parse("169.254.3.4"), InterfaceUp: true, LoopbackInterface: false),
        new(IPAddress.Parse("fe80::1"), InterfaceUp: true, LoopbackInterface: false),
        new(IPAddress.Parse("2001:db8::5"), InterfaceUp: true, LoopbackInterface: false),
    ];

    [Theory]
    [InlineData("http://0.0.0.0:5000", "http", 5000)]
    [InlineData("http://[::]:5000", "http", 5000)]
    [InlineData("https://+:443", "https", 443)]
    [InlineData("HTTP://*:8080/", "http", 8080)]
    [InlineData("http://*:8080/base", "http", 8080)]
    public void WildcardAddressesParse(string address, string scheme, int port)
    {
        Assert.True(LanUrls.TryParseWildcard(address, out var parsedScheme, out var parsedPort));
        Assert.Equal(scheme, parsedScheme);
        Assert.Equal(port, parsedPort);
    }

    [Theory]
    [InlineData("http://127.0.0.1:5000")]
    [InlineData("http://localhost:5000")]
    [InlineData("http://[::1]:5000")]
    [InlineData("http://192.168.1.20:5000")]
    [InlineData("http://0.0.0.0")]
    [InlineData("http://0.0.0.0:notaport")]
    [InlineData("0.0.0.0:5000")]
    [InlineData("")]
    public void OtherAddressesAreNotWildcards(string address) =>
        Assert.False(LanUrls.TryParseWildcard(address, out _, out _));

    [Fact]
    public void UrlsUseEveryUpNonLoopbackIpv4AddressWithTheSchemeAndPort()
    {
        var urls = LanUrls.For(["http://[::]:5000", "https://0.0.0.0:5001", "http://127.0.0.1:5002"], Interfaces);

        Assert.Equal(
            ["http://192.168.1.20:5000", "http://10.0.0.5:5000", "https://192.168.1.20:5001", "https://10.0.0.5:5001"],
            urls);
    }

    [Fact]
    public void DuplicateAddressesMakeOneUrl()
    {
        var twice = new InterfaceAddress(IPAddress.Parse("192.168.1.20"), true, false);

        var urls = LanUrls.For(["http://0.0.0.0:5000", "http://[::]:5000"], [twice, twice]);

        Assert.Equal(["http://192.168.1.20:5000"], urls);
    }

    [Fact]
    public void NoLanAddressMeansNoUrl() =>
        Assert.Empty(LanUrls.For(["http://0.0.0.0:5000"], [new(IPAddress.Loopback, true, true)]));

    [Fact]
    public async Task TheLoggerWritesOneLinePerUrlAfterStart()
    {
        var (logger, logs, lifetime) = Create("Production", logLanUrls: true, "http://0.0.0.0:5000");

        await logger.StartAsync(TestContext.Current.CancellationToken);
        Assert.Empty(logs.Lines);
        lifetime.Start();

        Assert.Equal(
            ["LAN URL: http://192.168.1.20:5000", "LAN URL: http://10.0.0.5:5000"],
            logs.Lines.Where(line => line.Level == LogLevel.Information).Select(line => line.Message));
    }

    [Theory]
    [InlineData("Testing", true)]
    [InlineData("Production", false)]
    public async Task TheLoggerIsSilentInTestingOrWhenOff(string environment, bool logLanUrls)
    {
        var (logger, logs, lifetime) = Create(environment, logLanUrls, "http://0.0.0.0:5000");

        await logger.StartAsync(TestContext.Current.CancellationToken);
        lifetime.Start();

        Assert.Empty(logs.Lines);
    }

    [Fact]
    public async Task TheLoggerIsSilentWithoutAWildcardAddress()
    {
        var (logger, logs, lifetime) = Create("Production", logLanUrls: true, "http://127.0.0.1:5000");

        await logger.StartAsync(TestContext.Current.CancellationToken);
        lifetime.Start();

        Assert.Empty(logs.Lines);
    }

    private static (LanUrlLogger Logger, CapturingLoggerProvider Logs, FakeLifetime Lifetime) Create(
        string environment,
        bool logLanUrls,
        params string[] addresses)
    {
        var logs = new CapturingLoggerProvider();
        var factory = LoggerFactory.Create(logging => logging.AddProvider(logs));
        var lifetime = new FakeLifetime();
        var options = Options.Create(new ToyArtOptions { Hosting = new HostingOptions { LogLanUrls = logLanUrls } });
        var logger = new LanUrlLogger(
            new FakeServer(addresses),
            lifetime,
            new FakeEnvironment(environment),
            options,
            factory,
            () => Interfaces);
        return (logger, logs, lifetime);
    }

    private sealed class FakeServer : IServer
    {
        public FakeServer(IEnumerable<string> addresses)
        {
            var feature = new ServerAddressesFeature();
            foreach (var address in addresses)
            {
                feature.Addresses.Add(address);
            }

            Features.Set<IServerAddressesFeature>(feature);
        }

        public IFeatureCollection Features { get; } = new FeatureCollection();

        public void Dispose()
        {
        }

        public Task StartAsync<TContext>(IHttpApplication<TContext> application, CancellationToken cancellationToken)
            where TContext : notnull => Task.CompletedTask;

        public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
    }

    private sealed class ServerAddressesFeature : IServerAddressesFeature
    {
        public ICollection<string> Addresses { get; } = [];

        public bool PreferHostingUrls { get; set; }
    }

    private sealed class FakeLifetime : IHostApplicationLifetime, IDisposable
    {
        private readonly CancellationTokenSource _started = new();

        public CancellationToken ApplicationStarted => _started.Token;

        public CancellationToken ApplicationStopping => CancellationToken.None;

        public CancellationToken ApplicationStopped => CancellationToken.None;

        public void Start() => _started.Cancel();

        public void StopApplication()
        {
        }

        public void Dispose() => _started.Dispose();
    }

    private sealed class FakeEnvironment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } =
            new Microsoft.Extensions.FileProviders.NullFileProvider();
    }
}
