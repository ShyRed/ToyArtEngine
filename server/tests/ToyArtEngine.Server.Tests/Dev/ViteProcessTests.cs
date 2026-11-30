using System.Net;
using System.Net.Sockets;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Dev;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Dev;

/// <summary>DEV-07: the Vite child process starts only in Development, only when set, only when nothing answers.</summary>
public sealed class ViteProcessTests
{
    [Fact]
    public async Task NothingStartsWhenThePortAlreadyAnswers()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        using var vite = Create("Development", $"http://127.0.0.1:{port}", "a-command-that-does-not-exist");

        await vite.StartAsync(TestContext.Current.CancellationToken);

        Assert.False(vite.Started);
    }

    [Fact]
    public async Task TheCommandStartsWhenNothingAnswers()
    {
        using var vite = Create("Development", $"http://127.0.0.1:{EnvironmentGateTests.UnusedPort()}", "dotnet", "--version");

        await vite.StartAsync(TestContext.Current.CancellationToken);
        await vite.StopAsync(TestContext.Current.CancellationToken);

        Assert.True(vite.Started);
    }

    [Theory]
    [InlineData("Testing", "dotnet")]
    [InlineData("Production", "dotnet")]
    [InlineData("Development", null)]
    [InlineData("Development", " ")]
    public async Task NothingStartsOutsideDevelopmentOrWithoutACommand(string environment, string? command)
    {
        using var vite = Create(environment, $"http://127.0.0.1:{EnvironmentGateTests.UnusedPort()}", command, "--version");

        await vite.StartAsync(TestContext.Current.CancellationToken);

        Assert.False(vite.Started);
    }

    [Fact]
    public async Task TheProbeSeesAListenerAndAClosedPort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var open = new Uri($"http://127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}");
        var closed = new Uri($"http://127.0.0.1:{EnvironmentGateTests.UnusedPort()}");

        Assert.True(await ViteProcess.AnswersAsync(open, TestContext.Current.CancellationToken));
        Assert.False(await ViteProcess.AnswersAsync(closed, TestContext.Current.CancellationToken));
    }

    private static ViteProcess Create(string environment, string viteUrl, string? command, params string[] arguments)
    {
        var options = Options.Create(new ToyArtOptions
        {
            Dev = { ViteUrl = viteUrl, ViteCommand = command, ViteArguments = [.. arguments] },
        });
        return new ViteProcess(options, new Environment(environment), new Lifetime(), NullLoggerFactory.Instance);
    }

    private sealed class Environment(string name) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = name;

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = Path.GetTempPath();

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private sealed class Lifetime : IHostApplicationLifetime
    {
        public CancellationToken ApplicationStarted => CancellationToken.None;

        public CancellationToken ApplicationStopping => CancellationToken.None;

        public CancellationToken ApplicationStopped => CancellationToken.None;

        public void StopApplication()
        {
        }
    }
}
