using System.Text;
using Xunit;
using static ToyArtEngine.Server.Tests.Projects.ContentHttp;

namespace ToyArtEngine.Server.Tests.Projects;

/// <summary>
/// SRV-14, exit criterion "stale revision → 409" (§10.5), run against both stores: create with
/// <c>If-None-Match: *</c>, update with <c>If-Match</c>, stale Revision → 409 TAE8805 with the current
/// Revision, no precondition → 428 TAE8813, delete, history, listing, ids and the Project check.
/// </summary>
/// <typeparam name="THost">The host of one storage mode.</typeparam>
public abstract class DocumentEndpointsTests<THost>(THost host)
    where THost : ContentTestHost
{
    /// <summary>The shared host of the test class.</summary>
    protected THost Host { get; } = host;

    [Fact]
    public async Task CreateThenUpdateReturnsNewRevisionsAndCanonicalText()
    {
        using var session = await Host.SignedInClientAsync();
        var client = session.Client;
        var id = NewId("level");
        using var created = await PutDocumentAsync(client, id, LevelBody(id, 1), create: true);
        Assert.Equal(201, (int)created.StatusCode);
        var first = (await JsonAsync(created)).GetProperty("revision").GetString()!;
        Assert.Equal("\"" + first + "\"", created.Headers.ETag?.Tag);

        using var updated = await PutDocumentAsync(client, id, LevelBody(id, 2), ifMatch: first);
        Assert.Equal(200, (int)updated.StatusCode);
        var second = (await JsonAsync(updated)).GetProperty("revision").GetString()!;
        Assert.NotEqual(first, second);

        using var read = await client.GetAsync(new Uri(DocumentsRoute + "/" + id, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(200, (int)read.StatusCode);
        Assert.Equal("\"" + second + "\"", read.Headers.ETag?.Tag);
        Assert.Equal("no-cache", read.Headers.NonValidated["Cache-Control"].ToString());
        var text = await read.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Equal($"{{\n  \"type\": \"level\",\n  \"formatVersion\": 2,\n  \"id\": \"{id}\",\n  \"value\": 2\n}}\n", text);
    }

    [Fact]
    public async Task AStaleRevisionIsAConflictNamingTheCurrentRevision()
    {
        using var session = await Host.SignedInClientAsync();
        var client = session.Client;
        var id = NewId("level");
        var first = await CreateAsync(client, id, 1);
        using var updated = await PutDocumentAsync(client, id, LevelBody(id, 2), ifMatch: first);
        var current = (await JsonAsync(updated)).GetProperty("revision").GetString()!;

        using var stale = await PutDocumentAsync(client, id, LevelBody(id, 3), ifMatch: first);
        var problem = await AssertProblemAsync(stale, 409, "TAE8805");
        Assert.Equal(["currentRevision: " + current], Problems(problem));

        using var again = await PutDocumentAsync(client, id, LevelBody(id, 3), create: true);
        await AssertProblemAsync(again, 409, "TAE8805");
    }

    [Fact]
    public async Task WritesWithoutAPreconditionAre428()
    {
        using var session = await Host.SignedInClientAsync();
        var client = session.Client;
        var id = NewId("level");
        using var put = await PutDocumentAsync(client, id, LevelBody(id, 1));
        await AssertProblemAsync(put, 428, "TAE8813");
        await CreateAsync(client, id, 1);
        using var delete = await DeleteDocumentAsync(client, id, ifMatch: null);
        await AssertProblemAsync(delete, 428, "TAE8813");
    }

    [Fact]
    public async Task SavingAnUnchangedDocumentKeepsItsRevision()
    {
        using var session = await Host.SignedInClientAsync();
        var client = session.Client;
        var id = NewId("data");
        var revision = await CreateAsync(client, id, 7);
        using var same = await PutDocumentAsync(client, id, LevelBody(id, 7), ifMatch: revision);
        Assert.Equal(200, (int)same.StatusCode);
        Assert.Equal(revision, (await JsonAsync(same)).GetProperty("revision").GetString());
    }

    [Fact]
    public async Task DeleteNeedsTheCurrentRevisionAndRemovesTheDocument()
    {
        using var session = await Host.SignedInClientAsync();
        var client = session.Client;
        var id = NewId("prefab");
        var revision = await CreateAsync(client, id, 1);
        using var stale = await DeleteDocumentAsync(client, id, "sha256-0000");
        await AssertProblemAsync(stale, 409, "TAE8805");
        using var deleted = await DeleteDocumentAsync(client, id, revision);
        Assert.Equal(204, (int)deleted.StatusCode);
        using var read = await client.GetAsync(new Uri(DocumentsRoute + "/" + id, UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(read, 404, "TAE8807");
        using var again = await DeleteDocumentAsync(client, id, revision);
        await AssertProblemAsync(again, 404, "TAE8807");
    }

    [Fact]
    public async Task ListingIsSortedByIdAndFilteredByPrefix()
    {
        using var session = await Host.SignedInClientAsync();
        var client = session.Client;
        var prefix = "anim.l" + Guid.NewGuid().ToString("N")[..8];
        await CreateAsync(client, prefix + "-b", 1);
        await CreateAsync(client, prefix + "-a", 1);
        using var response = await client.GetAsync(new Uri(DocumentsRoute + "?prefix=" + prefix, UriKind.Relative), TestContext.Current.CancellationToken);
        var documents = (await JsonAsync(response)).GetProperty("documents").EnumerateArray().ToArray();
        Assert.Equal([prefix + "-a", prefix + "-b"], documents.Select(d => d.GetProperty("id").GetString()));
        Assert.All(documents, d => Assert.Equal("level", d.GetProperty("type").GetString()));
        Assert.All(documents, d => Assert.StartsWith(Mode == "files" ? "sha256-" : "r", d.GetProperty("revision").GetString(), StringComparison.Ordinal));
        Assert.All(documents, d => Assert.Equal(Mode, d.GetProperty("source").GetString()));
    }

    [Fact]
    public async Task HistoryNamesItsSource()
    {
        using var session = await Host.SignedInClientAsync();
        var (client, accountId) = (session.Client, session.AccountId);
        var id = NewId("level");
        var first = await CreateAsync(client, id, 1);
        using var updated = await PutDocumentAsync(client, id, LevelBody(id, 2), ifMatch: first);
        using var response = await client.GetAsync(new Uri(DocumentsRoute + "/" + id + "/history", UriKind.Relative), TestContext.Current.CancellationToken);
        var history = await JsonAsync(response);
        Assert.Equal(200, (int)response.StatusCode);
        var revisions = history.GetProperty("revisions").EnumerateArray().ToArray();
        if (Mode == "files")
        {
            Assert.Equal("git", history.GetProperty("source").GetString());
            Assert.Empty(revisions);
            return;
        }

        Assert.Equal("database", history.GetProperty("source").GetString());
        Assert.Equal(["r2", "r1"], revisions.Select(r => r.GetProperty("revision").GetString()));
        Assert.All(revisions, r => Assert.Equal(accountId, r.GetProperty("authorId").GetString()));
        Assert.All(revisions, r => Assert.StartsWith("sha256-", r.GetProperty("contentHash").GetString(), StringComparison.Ordinal));
        Assert.All(revisions, r => Assert.False(r.GetProperty("deleted").GetBoolean()));
    }

    [Fact]
    public async Task IdsAndProjectsAreChecked()
    {
        using var session = await Host.SignedInClientAsync();
        var client = session.Client;
        using var texture = await PutDocumentAsync(client, "texture.wood", "{}", create: true);
        await AssertProblemAsync(texture, 422, "TAE8808");
        using var invalid = await client.GetAsync(new Uri(DocumentsRoute + "/level.Bad_Id", UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(invalid, 422, "TAE8808");
        using var missing = await client.GetAsync(new Uri(DocumentsRoute + "/level.missing-one", UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(missing, 404, "TAE8807");
        using var history = await client.GetAsync(new Uri(DocumentsRoute + "/level.missing-one/history", UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(history, 404, "TAE8807");
        using var other = await client.GetAsync(new Uri("/api/projects/other/documents", UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(other, 404, "TAE8809");
    }

    [Fact]
    public async Task AnonymousRequestsAreRejected()
    {
        using var client = Host.CreateClient();
        using var response = await client.GetAsync(new Uri(DocumentsRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(401, (int)response.StatusCode);
        using var put = await PutDocumentAsync(client, "level.anonymous", LevelBody("level.anonymous", 1), create: true);
        Assert.Equal(401, (int)put.StatusCode);
    }

    [Fact]
    public async Task ANotModifiedAnswerForTheCurrentRevision()
    {
        using var session = await Host.SignedInClientAsync();
        var client = session.Client;
        var id = NewId("level");
        var revision = await CreateAsync(client, id, 1);
        using var request = new HttpRequestMessage(HttpMethod.Get, DocumentsRoute + "/" + id);
        request.Headers.TryAddWithoutValidation("If-None-Match", "\"" + revision + "\"");
        using var response = await client.SendAsync(request, TestContext.Current.CancellationToken);
        Assert.Equal(304, (int)response.StatusCode);
        Assert.Empty(Encoding.UTF8.GetString(await response.Content.ReadAsByteArrayAsync(TestContext.Current.CancellationToken)));
    }

    /// <summary>"files" or "database".</summary>
    protected abstract string Mode { get; }
}

/// <summary>The document routes in files mode.</summary>
public sealed class FilesModeDocumentEndpointsTests(FilesModeTestHost host)
    : DocumentEndpointsTests<FilesModeTestHost>(host), IClassFixture<FilesModeTestHost>
{
    protected override string Mode => "files";
}

/// <summary>The document routes in database mode.</summary>
public sealed class DatabaseModeDocumentEndpointsTests(DatabaseModeTestHost host)
    : DocumentEndpointsTests<DatabaseModeTestHost>(host), IClassFixture<DatabaseModeTestHost>
{
    protected override string Mode => "database";
}
