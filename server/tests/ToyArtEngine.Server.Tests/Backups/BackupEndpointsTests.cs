using ToyArtEngine.Server.Tests.Projects;
using Xunit;

namespace ToyArtEngine.Server.Tests.Backups;

/// <summary>M17 contract §7.2: <c>GET</c> and <c>POST /api/admin/backups</c>.</summary>
public sealed class BackupEndpointsTests(OperationsTestHost host) : IClassFixture<OperationsTestHost>
{
    private const string Route = "/api/admin/backups";

    [Fact]
    public async Task AnAdminTakesABackupAndListsTheBackupsNewestFirst()
    {
        using var admin = await host.SignedInClientAsync();

        using var created = await admin.Client.PostAsync(new Uri(Route, UriKind.Relative), null, TestContext.Current.CancellationToken);
        var info = await ContentHttp.JsonAsync(created);
        Assert.Equal(201, (int)created.StatusCode);
        Assert.Equal("no-store", created.Headers.CacheControl?.ToString());
        Assert.Equal("admin", info.GetProperty("trigger").GetString());
        Assert.True(info.GetProperty("databaseBytes").GetInt64() > 0);
        Assert.Equal(0, info.GetProperty("blobCount").GetInt32());

        using var second = await admin.Client.PostAsync(new Uri(Route, UriKind.Relative), null, TestContext.Current.CancellationToken);
        var secondName = (await ContentHttp.JsonAsync(second)).GetProperty("name").GetString();

        using var listed = await admin.Client.GetAsync(new Uri(Route, UriKind.Relative), TestContext.Current.CancellationToken);
        var names = (await ContentHttp.JsonAsync(listed)).GetProperty("backups").EnumerateArray().Select(backup => backup.GetProperty("name").GetString()).ToArray();
        Assert.Equal("no-store", listed.Headers.CacheControl?.ToString());
        Assert.Equal(secondName, names[0]);
        Assert.Contains(info.GetProperty("name").GetString(), names);
    }

    [Fact]
    public async Task BackupRoutesNeedAnAdmin()
    {
        using var anonymous = host.CreateClient();
        using var response = await anonymous.PostAsync(new Uri(Route, UriKind.Relative), null, TestContext.Current.CancellationToken);
        Assert.Equal(401, (int)response.StatusCode);
    }
}
