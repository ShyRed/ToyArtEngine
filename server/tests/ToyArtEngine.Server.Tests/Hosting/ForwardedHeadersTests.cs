using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>SRV-26, M17 contract §6: forwarded headers by option, trusted from loopback and the configured proxies only.</summary>
public sealed class ForwardedHeadersTests
{
    private const string EchoPath = "/api/game/edge";

    [Fact]
    public async Task OptionOnAppliesForwardedHeadersFromLoopback()
    {
        await using var app = await StartAsync(new() { ["ToyArt:Hosting:ForwardedHeaders"] = "true" });

        var echo = await SendAsync(app, IPAddress.Loopback, forwardedFor: "203.0.113.7", forwardedProto: "https", forwardedHost: "evil.example");

        Assert.Equal("True|203.0.113.7|localhost", echo);
        Assert.Contains(app.Logs.Lines, line => line.Level == LogLevel.Warning && line.Message == ForwardedHeaderSetup.LoopbackOnlyWarning);
    }

    [Fact]
    public async Task OptionOffIgnoresForwardedHeaders()
    {
        await using var app = await StartAsync(new() { ["ToyArt:Hosting:ForwardedHeaders"] = "false" });

        var echo = await SendAsync(app, IPAddress.Loopback, forwardedFor: "203.0.113.7", forwardedProto: "https");

        Assert.Equal("False|127.0.0.1|localhost", echo);
        Assert.DoesNotContain(app.Logs.Lines, line => line.Message == ForwardedHeaderSetup.LoopbackOnlyWarning);
    }

    [Fact]
    public async Task AnUnknownProxyIsNotTrusted()
    {
        await using var app = await StartAsync(new() { ["ToyArt:Hosting:ForwardedHeaders"] = "true" });

        var echo = await SendAsync(app, IPAddress.Parse("172.18.0.5"), forwardedFor: "203.0.113.7", forwardedProto: "https");

        Assert.Equal("False|172.18.0.5|localhost", echo);
    }

    [Fact]
    public async Task AKnownNetworkIsTrustedAndSilencesTheWarning()
    {
        await using var app = await StartAsync(new()
        {
            ["ToyArt:Hosting:ForwardedHeaders"] = "true",
            ["ToyArt:Hosting:KnownNetworks:0"] = "172.16.0.0/12",
        });

        var echo = await SendAsync(app, IPAddress.Parse("172.18.0.5"), forwardedFor: "203.0.113.7", forwardedProto: "https");

        Assert.Equal("True|203.0.113.7|localhost", echo);
        Assert.DoesNotContain(app.Logs.Lines, line => line.Message == ForwardedHeaderSetup.LoopbackOnlyWarning);
    }

    [Fact]
    public async Task AKnownProxyIsTrusted()
    {
        await using var app = await StartAsync(new()
        {
            ["ToyArt:Hosting:ForwardedHeaders"] = "true",
            ["ToyArt:Hosting:KnownProxies:0"] = "10.0.0.2",
        });

        var trusted = await SendAsync(app, IPAddress.Parse("10.0.0.2"), forwardedFor: "203.0.113.7", forwardedProto: "https");
        var other = await SendAsync(app, IPAddress.Parse("10.0.0.3"), forwardedFor: "203.0.113.7", forwardedProto: "https");

        Assert.Equal("True|203.0.113.7|localhost", trusted);
        Assert.Equal("False|10.0.0.3|localhost", other);
    }

    [Fact]
    public async Task OnlyTheLastHopIsApplied()
    {
        await using var app = await StartAsync(new() { ["ToyArt:Hosting:ForwardedHeaders"] = "true" });

        var echo = await SendAsync(app, IPAddress.Loopback, forwardedFor: "198.51.100.1, 203.0.113.7", forwardedProto: "https");

        Assert.Equal("True|203.0.113.7|localhost", echo);
    }

    [Fact]
    public void TheOptionOutranksTheEnvironmentSwitch()
    {
        var environmentOn = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ASPNETCORE_FORWARDEDHEADERS_ENABLED"] = "true" })
            .Build();
        var environmentOff = new ConfigurationBuilder().Build();

        Assert.True(ForwardedHeaderSetup.IsEnabled(new HostingOptions(), environmentOn));
        Assert.False(ForwardedHeaderSetup.IsEnabled(new HostingOptions(), environmentOff));
        Assert.False(ForwardedHeaderSetup.IsEnabled(new HostingOptions { ForwardedHeaders = false }, environmentOn));
        Assert.True(ForwardedHeaderSetup.IsEnabled(new HostingOptions { ForwardedHeaders = true }, environmentOff));
    }

    [Fact]
    public void ApplyRebuildsTheTrustListsFromLoopbackAndTheOptions()
    {
        var forwarded = new ForwardedHeadersOptions();
        forwarded.KnownProxies.Clear();
        forwarded.KnownIPNetworks.Clear();
        forwarded.KnownProxies.Add(IPAddress.Parse("192.0.2.1"));

        ForwardedHeaderSetup.Apply(forwarded, new HostingOptions { KnownProxies = ["10.0.0.2"], KnownNetworks = ["172.16.0.0/12"] });

        Assert.Equal(ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto, forwarded.ForwardedHeaders);
        Assert.Equal(1, forwarded.ForwardLimit);
        Assert.Equal([IPAddress.IPv6Loopback, IPAddress.Parse("10.0.0.2")], forwarded.KnownProxies);
        Assert.Equal([System.Net.IPNetwork.Parse("127.0.0.0/8"), System.Net.IPNetwork.Parse("172.16.0.0/12")], forwarded.KnownIPNetworks);
    }

    private static Task<EngineApp> StartAsync(Dictionary<string, string?> settings) =>
        EngineApp.StartAsync(settings: settings, configureApp: game =>
            game.MapGet(EchoPath, (HttpContext context) =>
                $"{context.Request.IsHttps}|{context.Connection.RemoteIpAddress}|{context.Request.Host.Host}").AllowAnonymous());

    private static async Task<string> SendAsync(
        EngineApp app,
        IPAddress remote,
        string forwardedFor,
        string forwardedProto,
        string? forwardedHost = null)
    {
        var context = await app.Server.SendAsync(
            context =>
            {
                context.Request.Method = HttpMethods.Get;
                context.Request.Scheme = "http";
                context.Request.Host = new HostString("localhost");
                context.Request.Path = EchoPath;
                context.Connection.RemoteIpAddress = remote;
                context.Request.Headers["X-Forwarded-For"] = forwardedFor;
                context.Request.Headers["X-Forwarded-Proto"] = forwardedProto;
                if (forwardedHost is not null)
                {
                    context.Request.Headers["X-Forwarded-Host"] = forwardedHost;
                }
            },
            TestContext.Current.CancellationToken);
        Assert.Equal(StatusCodes.Status200OK, context.Response.StatusCode);
        using var reader = new StreamReader(context.Response.Body);
        return await reader.ReadToEndAsync(TestContext.Current.CancellationToken);
    }
}
