using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Admin;
using ToyArtEngine.Server.Tests.Assets;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Projects;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;
using static ToyArtEngine.Server.Tests.Admin.AdminTestKit;

namespace ToyArtEngine.Server.Tests.Audit;

/// <summary>SEC-16, M17 contract §9: one Audit Log entry per audited action, none for refused requests.</summary>
public sealed class AuditLogTests
{
    private static readonly string[] EditorRoles = ["editor"];
    private static readonly string[] AdminRoles = ["admin"];
    private static readonly string[] InvalidRoles = ["god"];

    [Fact]
    public async Task AdminActionsAndSavesWriteOneEntryEach()
    {
        await using var app = await StartAsync();
        var (adminToken, adminId) = await RegisterAsync(app, AdminUsername);
        var (_, memberId) = await RegisterAsync(app);
        using var admin = Bearer(app, adminToken);
        var (player, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var __ = player;
        var joined = await player.QuickJoinAsync();

        (await admin.PutAsJsonAsync(Url($"/api/admin/accounts/{memberId}/roles"), new { roles = EditorRoles }, Token)).EnsureSuccessStatusCode();
        (await admin.PutAsJsonAsync(Url($"/api/admin/projects/test/members/{memberId}"), new { role = "viewer" }, Token)).EnsureSuccessStatusCode();
        (await admin.DeleteAsync(Url($"/api/admin/projects/test/members/{memberId}"), Token)).EnsureSuccessStatusCode();
        var documentId = ContentHttp.NewId("level");
        var revision = await ContentHttp.CreateAsync(admin, documentId, 1);
        using (var updated = await ContentHttp.PutDocumentAsync(admin, documentId, ContentHttp.LevelBody(documentId, 2), ifMatch: revision))
        {
            revision = (await ContentHttp.JsonAsync(updated)).GetProperty("revision").GetString()!;
        }

        (await ContentHttp.DeleteDocumentAsync(admin, documentId, revision)).EnsureSuccessStatusCode();
        var assetId = await UploadAsync(admin);
        (await admin.DeleteAsync(Url(ContentHttp.AssetsRoute + "/" + assetId), Token)).EnsureSuccessStatusCode();
        (await PostAsync(admin, "/api/admin/broadcast", new { text = "hello" })).EnsureSuccessStatusCode();
        (await PostAsync(admin, $"/api/admin/rooms/{joined.Room.RoomId}/players/{joined.PlayerId}/kick")).EnsureSuccessStatusCode();

        var entries = await EntriesAsync(admin);

        Assert.Equal(
            [
                "room.kick", "broadcast", "project.asset.delete", "project.asset.upload", "project.document.delete",
                "project.document.save", "project.document.save", "project.member.remove", "project.member.set",
                "account.roles.set", "account.roles.bootstrap",
            ],
            entries.Select(entry => entry.GetProperty("action").GetString()));
        var bootstrap = entries[^1];
        Assert.Equal("system", bootstrap.GetProperty("actorName").GetString());
        Assert.Equal(JsonValueKind.Null, bootstrap.GetProperty("actorId").ValueKind);
        Assert.Equal(JsonValueKind.Null, bootstrap.GetProperty("ip").ValueKind);
        Assert.Equal(adminId, bootstrap.GetProperty("target").GetString());
        var rolesSet = entries[^2];
        Assert.Equal(adminId, rolesSet.GetProperty("actorId").GetString());
        Assert.Equal(AdminUsername, rolesSet.GetProperty("actorName").GetString());
        Assert.Equal("""{"previous":["player"],"roles":["editor","player"]}""", rolesSet.GetProperty("details").GetRawText());
        var created = entries[^5];
        Assert.Equal(documentId, created.GetProperty("target").GetString());
        Assert.True(created.GetProperty("details").GetProperty("created").GetBoolean());
        var kick = entries[0];
        Assert.Equal(joined.Room.RoomId, kick.GetProperty("target").GetString());
        Assert.Equal(joined.PlayerId, kick.GetProperty("details").GetProperty("playerId").GetInt32());
        Assert.Equal(1, entries[1].GetProperty("details").GetProperty("delivered").GetInt32());
    }

    [Fact]
    public async Task RefusedRequestsWriteNoEntry()
    {
        await using var app = await StartAsync();
        var (adminToken, _) = await RegisterAsync(app, AdminUsername);
        var (playerToken, playerId) = await RegisterAsync(app);
        using var admin = Bearer(app, adminToken);
        using var player = Bearer(app, playerToken);
        var before = (await EntriesAsync(admin)).Count;

        await player.PutAsJsonAsync(Url($"/api/admin/accounts/{playerId}/roles"), new { roles = AdminRoles }, Token); // 403
        await admin.PutAsJsonAsync(Url($"/api/admin/accounts/{playerId}/roles"), new { roles = InvalidRoles }, Token); // 422
        await admin.PutAsJsonAsync(Url("/api/admin/accounts/nobody/roles"), new { roles = EditorRoles }, Token); // 404
        await PostAsync(admin, "/api/admin/broadcast", new { text = "" }); // 422
        var documentId = ContentHttp.NewId("level");
        await ContentHttp.CreateAsync(admin, documentId, 1);
        using var conflict = await ContentHttp.PutDocumentAsync(admin, documentId, ContentHttp.LevelBody(documentId, 3), ifMatch: "stale");

        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        Assert.Equal(before + 1, (await EntriesAsync(admin)).Count); // Only the create.
    }

    [Fact]
    public async Task AnAdminApiKeyIsTheActorAndPagesFollowBeforeAndAction()
    {
        await using var app = await StartAsync();
        using var key = WithKey(app);
        for (var index = 0; index < 3; index++)
        {
            (await PostAsync(key, "/api/admin/broadcast", new { text = "n" + index })).EnsureSuccessStatusCode();
        }

        using var first = await GetAsync(key, "/api/admin/audit?limit=2&action=broadcast");
        var page = await JsonAsync(first);
        var next = page.GetProperty("next").GetInt64();
        using var second = await GetAsync(key, $"/api/admin/audit?limit=2&action=broadcast&before={next}");
        var rest = await JsonAsync(second);
        using var prefix = await GetAsync(key, "/api/admin/audit?action=project.");
        using var badLimit = await GetAsync(key, "/api/admin/audit?limit=501");

        var entries = page.GetProperty("entries");
        Assert.Equal(2, entries.GetArrayLength());
        Assert.Equal("key:ops", entries[0].GetProperty("actorName").GetString());
        Assert.Equal(JsonValueKind.Null, entries[0].GetProperty("actorId").ValueKind);
        Assert.Equal("n2", entries[0].GetProperty("details").GetProperty("text").GetString());
        Assert.Equal(1, rest.GetProperty("entries").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, rest.GetProperty("next").ValueKind);
        Assert.Equal(0, (await JsonAsync(prefix)).GetProperty("entries").GetArrayLength());
        Assert.Equal(HttpStatusCode.UnprocessableEntity, badLimit.StatusCode);
        Assert.Equal("limit", (await JsonAsync(badLimit)).GetProperty("problems")[0].GetProperty("path").GetString());
        Assert.DoesNotContain(Key, await (await GetAsync(key, "/api/admin/audit")).Content.ReadAsStringAsync(Token), StringComparison.Ordinal);
    }

    [Fact]
    public async Task BackupsAndProjectArchivesAreAuditedAndTheNewestBackupIsInTheStatus()
    {
        await using var app = await StartAsync();
        using var key = WithKey(app);

        using var backup = await PostAsync(key, "/api/admin/backups");
        Assert.Equal(HttpStatusCode.Created, backup.StatusCode);
        var backupName = (await JsonAsync(backup)).GetProperty("name").GetString();
        using var status = await GetAsync(key, "/api/admin/status");
        var lastBackup = (await JsonAsync(status)).GetProperty("lastBackup");
        using var export = await GetAsync(key, "/api/admin/projects/test/export");
        Assert.Equal(HttpStatusCode.OK, export.StatusCode);
        using var archive = new ByteArrayContent(await export.Content.ReadAsByteArrayAsync(Token));
        archive.Headers.ContentType = new MediaTypeHeaderValue("application/zip");
        using var import = await key.PostAsync(Url("/api/admin/projects/test/import"), archive, Token);
        Assert.Equal(HttpStatusCode.OK, import.StatusCode);

        var entries = await EntriesAsync(key);

        Assert.Equal(backupName, lastBackup.GetProperty("name").GetString());
        Assert.Equal("admin", lastBackup.GetProperty("trigger").GetString());
        Assert.Equal(["project.import", "project.export", "backup.create"], entries.Select(entry => entry.GetProperty("action").GetString()));
        Assert.All(entries, entry => Assert.Equal("key:" + KeyName, entry.GetProperty("actorName").GetString()));
        Assert.Equal(backupName, entries[2].GetProperty("target").GetString());
        Assert.Equal("test", entries[1].GetProperty("target").GetString());
    }

    [Fact]
    public async Task EntriesOlderThanTheRetentionArePruned()
    {
        await using var app = await StartAsync(new Dictionary<string, string?> { ["ToyArt:Audit:RetentionDays"] = "30" });
        var repository = app.Service<AuditRepository>();
        await repository.InsertAsync(new AuditRecord(0, "2000-01-01T00:00:00.0000000Z", null, "system", "broadcast", "", "{}", null), Token);
        await repository.InsertAsync(new AuditRecord(0, "2999-01-01T00:00:00.0000000Z", null, "system", "broadcast", "", "{}", null), Token);

        // The startup prune may still be running and take the old entry first; either way it is gone.
        await app.App.Services.GetRequiredService<AuditPruning>().PruneOnceAsync(Token);

        var left = Assert.Single(await repository.ListAsync(10, null, null, Token));
        Assert.StartsWith("2999", left.At, StringComparison.Ordinal);
    }

    [Fact]
    public void DetailsAreCanonical() =>
        Assert.Equal(
            """{"a":[2,1],"b":{"c":null,"d":"x"}}""",
            AuditDetails.Canonical(new System.Text.Json.Nodes.JsonObject
            {
                ["b"] = new System.Text.Json.Nodes.JsonObject { ["d"] = "x", ["c"] = null },
                ["a"] = new System.Text.Json.Nodes.JsonArray(2, 1),
            }));

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static Uri Url(string path) => new(path, UriKind.Relative);

    private static async Task<IReadOnlyList<JsonElement>> EntriesAsync(HttpClient admin)
    {
        using var response = await GetAsync(admin, "/api/admin/audit?limit=500");
        response.EnsureSuccessStatusCode();
        return [.. (await JsonAsync(response)).GetProperty("entries").EnumerateArray()];
    }

    private static async Task<string> UploadAsync(HttpClient client)
    {
        using var content = new ByteArrayContent(TestFiles.Png(4, 4));
        content.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        using var request = new HttpRequestMessage(HttpMethod.Post, ContentHttp.AssetsRoute) { Content = content };
        request.Headers.Add("X-ToyArt-File-Name", TestFiles.NewFileName("png"));
        using var response = await client.SendAsync(request, Token);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await ContentHttp.JsonAsync(response)).GetProperty("id").GetString()!;
    }
}
