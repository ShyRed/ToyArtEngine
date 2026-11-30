using ToyArtEngine.Server.Tests.Accounts;
using ToyArtEngine.Server.Tests.Auth;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects;

/// <summary>
/// SEC-06 end to end: the Project routes behind the real <c>ToyArt</c> scheme and the
/// ProjectViewer/ProjectEditor policies (no test scheme). A Player without membership gets 403
/// TAE8607, another Project 404 TAE8809, no token 401 TAE8606; membership roles open reading and
/// writing.
/// </summary>
public sealed class ProjectAuthorizationTests(AdminHost host) : IClassFixture<AdminHost>
{
    [Fact]
    public async Task AGuestWithoutMembershipIsForbiddenAndAnotherProjectIsUnknown()
    {
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(guest.AccessToken);
        using var anonymous = host.CreateClient();

        using var list = await AuthApi.GetAsync(client, ContentHttp.DocumentsRoute);
        using var other = await AuthApi.GetAsync(client, "/api/projects/other/documents");
        using var noToken = await AuthApi.GetAsync(anonymous, ContentHttp.DocumentsRoute);

        await ContentHttp.AssertProblemAsync(list, 403, "TAE8607");
        await ContentHttp.AssertProblemAsync(other, 404, "TAE8809");
        await ContentHttp.AssertProblemAsync(noToken, 401, "TAE8606");
    }

    [Fact]
    public async Task AViewerMemberReadsButOnlyAnEditorMemberWrites()
    {
        var admin = await host.AdminAsync();
        var member = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var adminClient = host.AuthorizedClient(admin.AccessToken);
        using var client = host.AuthorizedClient(member.AccessToken);
        var membership = $"/api/admin/projects/{ToyArtTestHost.ProjectId}/members/{member.AccountId}";
        var id = ContentHttp.NewId("level");

        using var asViewer = await AuthApi.PutAsync(adminClient, membership, new { role = "viewer" });
        using var read = await AuthApi.GetAsync(client, ContentHttp.DocumentsRoute);
        using var refused = await ContentHttp.PutDocumentAsync(client, id, ContentHttp.LevelBody(id, 1), create: true);
        using var asEditor = await AuthApi.PutAsync(adminClient, membership, new { role = "editor" });
        using var written = await ContentHttp.PutDocumentAsync(client, id, ContentHttp.LevelBody(id, 1), create: true);

        Assert.Equal(204, (int)asViewer.StatusCode);
        Assert.Equal(200, (int)read.StatusCode);
        await ContentHttp.AssertProblemAsync(refused, 403, "TAE8607");
        Assert.Equal(204, (int)asEditor.StatusCode);
        Assert.Equal(201, (int)written.StatusCode);
    }
}
