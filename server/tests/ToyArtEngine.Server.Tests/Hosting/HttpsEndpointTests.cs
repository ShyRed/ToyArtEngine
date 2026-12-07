using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>
/// SRV-26, M17 contract §6 and §0.1: a slim-builder Game server on real Kestrel serves HTTPS from a
/// PEM pair named in <c>Kestrel:Endpoints</c>, and the HTTPS redirect skips the probes.
/// </summary>
public sealed class HttpsEndpointTests : IDisposable
{
    private readonly string _tempRoot = Path.Combine(Path.GetTempPath(), "toyart-tests", Guid.NewGuid().ToString("N"));
    private readonly string _certificatePath;
    private readonly string _keyPath;
    private readonly string _thumbprint;

    public HttpsEndpointTests()
    {
        Directory.CreateDirectory(Path.Combine(_tempRoot, "content"));
        _certificatePath = Path.Combine(_tempRoot, "server.crt");
        _keyPath = Path.Combine(_tempRoot, "server.key");
        _thumbprint = WriteSelfSignedPemPair(_certificatePath, _keyPath);
    }

    [Fact]
    public async Task KestrelEndpointConfigurationServesHealthOverHttps()
    {
        await using var app = await StartAsync(new());
        using var client = CreateClient();

        using var response = await client.GetAsync(new Uri(Address(app, "https") + "/healthz"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("{\"status\":\"ok\"}", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task TheRedirectSendsPagesToHttpsButLeavesTheProbesOnHttp()
    {
        await using var app = await StartAsync(new() { ["ToyArt:Hosting:HttpsRedirect"] = "true" });
        using var client = CreateClient();
        var http = Address(app, "http");
        var httpsPort = new Uri(Address(app, "https")).Port;

        using var page = await client.GetAsync(new Uri(http + "/api/game/ping"), TestContext.Current.CancellationToken);
        using var health = await client.GetAsync(new Uri(http + "/healthz"), TestContext.Current.CancellationToken);
        using var ready = await client.GetAsync(new Uri(http + "/readyz"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.TemporaryRedirect, page.StatusCode);
        Assert.Equal("https", page.Headers.Location?.Scheme);
        Assert.Equal(httpsPort, page.Headers.Location?.Port);
        Assert.Equal(HttpStatusCode.OK, health.StatusCode);
        Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
    }

    [Fact]
    public async Task TheRedirectLeavesThePlainHttpAdminPortAlone()
    {
        // The single-binary guide's setup: public HTTP and HTTPS, plus a loopback HTTP admin port.
        var adminPort = FreePort();
        var settings = Admin.AdminTestKit.Settings();
        settings["ToyArt:Hosting:HttpsRedirect"] = "true";
        settings["ToyArt:Admin:Port"] = adminPort.ToString(System.Globalization.CultureInfo.InvariantCulture);
        settings["Kestrel:Endpoints:Admin:Url"] = $"http://127.0.0.1:{adminPort}";
        await using var app = await StartAsync(settings);
        using var client = CreateClient();
        client.DefaultRequestHeaders.Add(ToyArtEngine.Server.Admin.AdminApiKeyHandler.HeaderName, Admin.AdminTestKit.Key);

        using var status = await client.GetAsync(new Uri($"http://127.0.0.1:{adminPort}/api/admin/status"), TestContext.Current.CancellationToken);
        using var metrics = await client.GetAsync(new Uri($"http://127.0.0.1:{adminPort}/api/admin/metrics"), TestContext.Current.CancellationToken);
        using var page = await client.GetAsync(new Uri(PublicHttpAddress(app, adminPort) + "/api/game/ping"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, status.StatusCode);
        Assert.Equal(HttpStatusCode.OK, metrics.StatusCode);
        Assert.Equal(HttpStatusCode.TemporaryRedirect, page.StatusCode); // The public HTTP port still redirects.
    }

    [Fact]
    public async Task WithoutTheRedirectOptionHttpIsServed()
    {
        await using var app = await StartAsync(new());
        using var client = CreateClient();

        using var response = await client.GetAsync(new Uri(Address(app, "http") + "/api/game/ping"), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task ASlimBuilderWithoutTheEngineRejectsTheHttpsEndpoint()
    {
        // The check §0.1 rests on: the slim builder ignores certificate configuration until
        // UseKestrelHttpsConfiguration is called, so AddToyArtEngine has to call it.
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { EnvironmentName = "Testing", ContentRootPath = _tempRoot });
        builder.Configuration.AddInMemoryCollection(KestrelSettings());
        builder.Logging.ClearProviders();
        await using var app = builder.Build();

        await Assert.ThrowsAsync<InvalidOperationException>(() => app.StartAsync(TestContext.Current.CancellationToken));
    }

    /// <inheritdoc/>
    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try
        {
            Directory.Delete(_tempRoot, recursive: true);
        }
        catch (IOException)
        {
            // A file still open elsewhere: leave it to the OS temp cleanup.
        }
    }

    private Dictionary<string, string?> KestrelSettings() => new()
    {
        ["Kestrel:Endpoints:Http:Url"] = "http://127.0.0.1:0",
        ["Kestrel:Endpoints:Https:Url"] = "https://127.0.0.1:0",
        ["Kestrel:Endpoints:Https:Certificate:Path"] = _certificatePath,
        ["Kestrel:Endpoints:Https:Certificate:KeyPath"] = _keyPath,
    };

    private async Task<WebApplication> StartAsync(Dictionary<string, string?> settings)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { EnvironmentName = "Testing", ContentRootPath = _tempRoot });
        var values = EngineApp.DefaultSettings(_tempRoot);
        foreach (var (key, value) in KestrelSettings().Concat(settings))
        {
            values[key] = value;
        }

        builder.Configuration.AddInMemoryCollection(values);
        builder.AddToyArtEngine();
        builder.Logging.ClearProviders();
        var app = builder.Build();
        app.MapToyArtEngine();
        app.MapGet("/api/game/ping", () => "pong").AllowAnonymous();
        await app.StartAsync(TestContext.Current.CancellationToken);
        return app;
    }

    /// <summary>The bound address with <paramref name="scheme"/>, e.g. <c>https://127.0.0.1:49731</c>.</summary>
    private static string Address(WebApplication app, string scheme)
    {
        var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses;
        return Assert.Single(addresses, address => address.StartsWith(scheme + "://", StringComparison.Ordinal)).TrimEnd('/');
    }

    /// <summary>The bound plain-HTTP address that is not the admin port.</summary>
    private static string PublicHttpAddress(WebApplication app, int adminPort)
    {
        var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses;
        return Assert.Single(addresses, address => address.StartsWith("http://", StringComparison.Ordinal) && new Uri(address).Port != adminPort).TrimEnd('/');
    }

    private static int FreePort()
    {
        using var listener = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    /// <summary>A client that trusts exactly the generated certificate and never follows redirects.</summary>
    private HttpClient CreateClient()
    {
        var thumbprint = _thumbprint;
#pragma warning disable CA5359 // The callback pins the one generated test certificate instead of trusting everything.
        var handler = new HttpClientHandler
        {
            AllowAutoRedirect = false,
            ServerCertificateCustomValidationCallback = (_, certificate, _, _) =>
                certificate is not null && string.Equals(certificate.GetCertHashString(), thumbprint, StringComparison.OrdinalIgnoreCase),
        };
#pragma warning restore CA5359
        return new HttpClient(handler, disposeHandler: true);
    }

    /// <summary>Writes a self-signed certificate for 127.0.0.1 and localhost as a PEM pair; returns its thumbprint.</summary>
    private static string WriteSelfSignedPemPair(string certificatePath, string keyPath)
    {
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("CN=localhost", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var names = new SubjectAlternativeNameBuilder();
        names.AddDnsName("localhost");
        names.AddIpAddress(IPAddress.Loopback);
        request.CertificateExtensions.Add(names.Build());
        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension([new Oid("1.3.6.1.5.5.7.3.1")], critical: false));
        using var certificate = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-5), DateTimeOffset.UtcNow.AddDays(1));
        File.WriteAllText(certificatePath, certificate.ExportCertificatePem());
        File.WriteAllText(keyPath, key.ExportPkcs8PrivateKeyPem());
        return certificate.Thumbprint;
    }
}
