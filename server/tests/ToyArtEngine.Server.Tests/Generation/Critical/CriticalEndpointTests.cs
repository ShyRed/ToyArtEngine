using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.Tests.Accounts;
using ToyArtEngine.Server.Tests.Auth;
using ToyArtEngine.Server.Tests.Projects;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>A test host with an admin ("chief") and two fake Critical Generators registered by the Game.</summary>
public sealed class CriticalCatalogHost() : ToyArtTestHost(new Dictionary<string, string?> { ["ToyArt:Auth:Admins:0"] = "Chief" })
{
    /// <inheritdoc/>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(services =>
        {
            services.AddCriticalGenerator<ZetaGenerator>();
            services.AddCriticalGenerator<AlphaGenerator>();
        });
    }

    private sealed class AlphaGenerator() : FakeGenerator("alpha");

    private sealed class ZetaGenerator() : FakeGenerator("zeta", version: 3);
}

/// <summary>M12 contract §9.2: <c>GET /api/critical-generators</c> behind the Project viewer policy, and the catalog document.</summary>
public sealed class CriticalEndpointTests(CriticalCatalogHost host) : IClassFixture<CriticalCatalogHost>
{
    [Fact]
    public async Task AProjectViewerReadsTheCatalogSortedByName()
    {
        var admin = await host.RegisterAsync("chief", AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(admin.AccessToken);

        using var response = await AuthApi.GetAsync(client, CriticalCatalogEndpoint.Route);
        var text = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);

        Assert.Equal(200, (int)response.StatusCode);
        using var json = JsonDocument.Parse(text);
        var generators = json.RootElement.GetProperty("generators").EnumerateArray().ToList();
        Assert.Equal(["alpha", "zeta"], generators.Select(generator => generator.GetProperty("name").GetString()).Where(name => name is "alpha" or "zeta"));
        var zeta = generators.Single(generator => generator.GetProperty("name").GetString() == "zeta");
        Assert.Equal(3, zeta.GetProperty("version").GetInt32());
        Assert.Equal("game", zeta.GetProperty("output").GetString());
        Assert.Equal(CriticalTestKit.FakeTag, zeta.GetProperty("dataTag").GetInt32());
    }

    [Fact]
    public async Task AGuestWithoutMembershipAndNoTokenAreRefused()
    {
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(guest.AccessToken);
        using var anonymous = host.CreateClient();

        using var forbidden = await AuthApi.GetAsync(client, CriticalCatalogEndpoint.Route);
        using var unauthorized = await AuthApi.GetAsync(anonymous, CriticalCatalogEndpoint.Route);

        await ContentHttp.AssertProblemAsync(forbidden, 403, "TAE8607");
        await ContentHttp.AssertProblemAsync(unauthorized, 401, "TAE8606");
    }
}

/// <summary>M12 contract §9.2: the catalog document's shape.</summary>
public sealed class CriticalCatalogDocumentTests
{
    [Fact]
    public void ParamsCarryKindsDefaultsAndOnlyThePresentOptionalFields()
    {
        var text = CriticalCatalog.ToJson([new FakeGenerator("ground", version: 2)]);

        Assert.EndsWith("}\n", text, StringComparison.Ordinal);
        Assert.DoesNotContain("\r", text, StringComparison.Ordinal);
        using var json = JsonDocument.Parse(text);
        var generator = json.RootElement.GetProperty("generators")[0];
        var parameters = generator.GetProperty("params").EnumerateArray().ToList();
        Assert.Equal(["size", "height", "mode"], parameters.Select(spec => spec.GetProperty("name").GetString()));
        Assert.Equal(["integer", "number", "enum"], parameters.Select(spec => spec.GetProperty("kind").GetString()));
        Assert.Equal(4, parameters[0].GetProperty("default").GetInt32());
        Assert.Equal(100, parameters[0].GetProperty("max").GetInt32());
        Assert.False(parameters[0].TryGetProperty("unit", out _));
        Assert.False(parameters[0].TryGetProperty("values", out _));
        Assert.Equal("m", parameters[1].GetProperty("unit").GetString());
        Assert.Equal(1.5, parameters[1].GetProperty("default").GetDouble());
        Assert.Equal("flat", parameters[2].GetProperty("default").GetString());
        Assert.Equal(["flat", "hilly"], parameters[2].GetProperty("values").EnumerateArray().Select(value => value.GetString()));
        Assert.False(parameters[2].TryGetProperty("min", out _));
    }

    [Theory]
    [InlineData(200, "terrain")]
    [InlineData(201, "layout")]
    [InlineData(202, "placements")]
    [InlineData(10000, "game")]
    public void OutputsNameTheBuiltInTags(int tag, string output) =>
        Assert.Equal(output, CriticalCatalog.OutputOf(tag));
}
