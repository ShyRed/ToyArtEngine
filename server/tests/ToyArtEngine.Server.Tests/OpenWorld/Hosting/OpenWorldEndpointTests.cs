using System.Text;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Tests.Accounts;
using ToyArtEngine.Server.Tests.Auth;
using ToyArtEngine.Server.Tests.Projects;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>
/// M13 contract §11.4, §14.3 end to end: <c>GET /api/worlds/{worldId}/chunks</c> and
/// <c>POST /api/worlds/{worldId}/upgrade</c> behind the real <c>ToyArt</c> scheme and the ProjectEditor
/// policy: no token 401, a Player without membership 403, an editor member reaches the routes; an
/// unknown world answers 404 TAE8950; a malformed or oversized upgrade body is refused with TAE8960
/// before any Chunk is touched.
/// </summary>
public sealed class OpenWorldEndpointTests(AdminHost host) : IClassFixture<AdminHost>
{
    private const string Chunks = "/api/worlds/world-unknown/chunks";
    private const string Upgrade = "/api/worlds/world-unknown/upgrade";

    [Fact]
    public async Task OnlyProjectEditorsReachTheWorldRoutes()
    {
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(guest.AccessToken);
        using var anonymous = host.CreateClient();

        using var noToken = await AuthApi.GetAsync(anonymous, Chunks);
        using var noTokenUpgrade = await AuthApi.PostAsync(anonymous, Upgrade);
        using var player = await AuthApi.GetAsync(client, Chunks);
        using var playerUpgrade = await AuthApi.PostAsync(client, Upgrade);

        await ContentHttp.AssertProblemAsync(noToken, 401, ToyArtErrorCodes.NotAuthenticated);
        await ContentHttp.AssertProblemAsync(noTokenUpgrade, 401, ToyArtErrorCodes.NotAuthenticated);
        await ContentHttp.AssertProblemAsync(player, 403, ToyArtErrorCodes.Forbidden);
        await ContentHttp.AssertProblemAsync(playerUpgrade, 403, ToyArtErrorCodes.Forbidden);
    }

    [Fact]
    public async Task AnEditorGetsNotOpenWorldForAnUnknownWorldAndBadBodiesAreRefused()
    {
        using var client = await EditorClientAsync();

        using var chunks = await AuthApi.GetAsync(client, Chunks);
        using var upgrade = await AuthApi.PostAsync(client, Upgrade, new { chunks = new[] { new { x = 1, z = 2 } } });
        using var malformed = await PostRawAsync(client, """{"chunks":[{"x":"one"}]}""");
        using var oversized = await PostRawAsync(client, "{\"chunks\":[" + new string(' ', OpenWorldUpgradeEndpoint.MaxBodyBytes) + "]}");

        await ContentHttp.AssertProblemAsync(chunks, 404, ToyArtErrorCodes.NotOpenWorld);
        await ContentHttp.AssertProblemAsync(upgrade, 404, ToyArtErrorCodes.NotOpenWorld);
        Assert.Contains("integer", (await ContentHttp.AssertProblemAsync(malformed, 500, ToyArtErrorCodes.ChunkUpgradeFailed)).ToString(), StringComparison.Ordinal);
        Assert.Contains("larger than", (await ContentHttp.AssertProblemAsync(oversized, 500, ToyArtErrorCodes.ChunkUpgradeFailed)).ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public void TheUpgradeBodyParsesChunksOrEveryChunk()
    {
        Assert.Null(OpenWorldUpgradeEndpoint.ParseChunks([]));
        Assert.Null(OpenWorldUpgradeEndpoint.ParseChunks("""{"chunks":null}"""u8));
        Assert.Equal([new ToyArtEngine.Server.World.ChunkKey(-1, 3)], OpenWorldUpgradeEndpoint.ParseChunks("""{"chunks":[{"x":-1,"z":3}]}"""u8));
        Assert.Throws<FormatException>(() => OpenWorldUpgradeEndpoint.ParseChunks("[]"u8));
        Assert.Throws<FormatException>(() => OpenWorldUpgradeEndpoint.ParseChunks("""{"chunks":{}}"""u8));
    }

    private async Task<HttpClient> EditorClientAsync()
    {
        var admin = await host.AdminAsync();
        var member = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var adminClient = host.AuthorizedClient(admin.AccessToken);
        using var granted = await AuthApi.PutAsync(adminClient, $"/api/admin/projects/{ToyArtTestHost.ProjectId}/members/{member.AccountId}", new { role = "editor" });
        Assert.Equal(204, (int)granted.StatusCode);
        return host.AuthorizedClient(member.AccessToken);
    }

    private static Task<HttpResponseMessage> PostRawAsync(HttpClient client, string body) =>
        client.PostAsync(Upgrade, new StringContent(body, Encoding.UTF8, "application/json"), TestContext.Current.CancellationToken);
}
