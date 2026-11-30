using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects;

/// <summary>
/// Database mode (§10.3): stored Revisions win over the read-only base folder, saves append
/// <c>r1</c>, <c>r2</c> … with their content hash, an unchanged save appends nothing, a deletion appends
/// a Revision without text (which also hides the base file), and the base file is never written.
/// </summary>
public sealed class DatabaseDocumentStoreTests : IDisposable
{
    private readonly TempDatabase _database = new();
    private readonly string _base;
    private readonly DatabaseDocumentStore _store;
    private readonly string _author = Guid.CreateVersion7().ToString("D");

    public DatabaseDocumentStoreTests()
    {
        _database.Runner().Run();
        var now = DateTimeOffset.UtcNow;
        Assert.True(new AccountRepository(_database.Database)
            .InsertAsync(new AccountRecord(_author, null, "Author", null, ["player"], now, now), CancellationToken.None).GetAwaiter().GetResult());
        _base = Path.Combine(_database.Folder, "content");
        Directory.CreateDirectory(Path.Combine(_base, "levels"));
        File.WriteAllText(Path.Combine(_base, "levels", "shipped.level.json"), "{\"type\":\"level\",\"formatVersion\":2,\"id\":\"level.shipped\"}\n");
        _store = new DatabaseDocumentStore(
            "game", new DocumentRepository(_database.Database), new ContentFolderIndex(_base, NullLogger.Instance), TimeProvider.System);
    }

    [Fact]
    public async Task TheBaseFileIsServedUntilARevisionIsStored()
    {
        var shipped = await _store.GetAsync("level.shipped", TestContext.Current.CancellationToken);
        Assert.NotNull(shipped);
        Assert.Equal(DocumentSources.Base, shipped.Source);
        Assert.StartsWith("sha256-", shipped.Revision, StringComparison.Ordinal);

        var create = await _store.SaveAsync("level.shipped", Canonical("level.shipped", 1), null, _author, TestContext.Current.CancellationToken);
        Assert.Equal(SaveStatus.Conflict, create.Status);
        Assert.Equal(shipped.Revision, create.Revision);

        var saved = await _store.SaveAsync("level.shipped", Canonical("level.shipped", 1), shipped.Revision, _author, TestContext.Current.CancellationToken);
        Assert.Equal(new SaveResult(SaveStatus.Updated, "r1"), saved);
        var current = await _store.GetAsync("level.shipped", TestContext.Current.CancellationToken);
        Assert.Equal(DocumentSources.Database, current!.Source);
        Assert.Equal(Canonical("level.shipped", 1).Text, current.Text);
        Assert.Equal("{\"type\":\"level\",\"formatVersion\":2,\"id\":\"level.shipped\"}\n", await File.ReadAllTextAsync(Path.Combine(_base, "levels", "shipped.level.json"), TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task SavesAppendRevisionsAndUnchangedSavesAppendNothing()
    {
        var first = await _store.SaveAsync("data.tuning", Canonical("data.tuning", 1), null, _author, TestContext.Current.CancellationToken);
        Assert.Equal(new SaveResult(SaveStatus.Created, "r1"), first);
        var same = await _store.SaveAsync("data.tuning", Canonical("data.tuning", 1), "r1", _author, TestContext.Current.CancellationToken);
        Assert.Equal(new SaveResult(SaveStatus.Updated, "r1"), same);
        var second = await _store.SaveAsync("data.tuning", Canonical("data.tuning", 2), "r1", _author, TestContext.Current.CancellationToken);
        Assert.Equal(new SaveResult(SaveStatus.Updated, "r2"), second);
        var stale = await _store.SaveAsync("data.tuning", Canonical("data.tuning", 3), "r1", _author, TestContext.Current.CancellationToken);
        Assert.Equal(new SaveResult(SaveStatus.Conflict, "r2"), stale);

        var history = await _store.HistoryAsync("data.tuning", TestContext.Current.CancellationToken);
        Assert.Equal(["r2", "r1"], history.Select(revision => revision.Revision));
        Assert.Equal(Canonical("data.tuning", 2).ContentHash, history[0].ContentHash);
        Assert.All(history, revision => Assert.Equal(_author, revision.AuthorId));
    }

    [Fact]
    public async Task ADeletionIsARevisionAndHidesTheBaseFile()
    {
        var shipped = await _store.GetAsync("level.shipped", TestContext.Current.CancellationToken);
        var deleted = await _store.DeleteAsync("level.shipped", shipped!.Revision, _author, TestContext.Current.CancellationToken);
        Assert.Equal(SaveStatus.Deleted, deleted.Status);
        Assert.Null(await _store.GetAsync("level.shipped", TestContext.Current.CancellationToken));
        Assert.DoesNotContain(await _store.ListAsync(null, TestContext.Current.CancellationToken), document => document.Id == "level.shipped");
        var history = Assert.Single(await _store.HistoryAsync("level.shipped", TestContext.Current.CancellationToken));
        Assert.True(history.Deleted);
        Assert.Equal(DatabaseDocumentStore.DeletedContentHash, history.ContentHash);

        var recreated = await _store.SaveAsync("level.shipped", Canonical("level.shipped", 5), null, _author, TestContext.Current.CancellationToken);
        Assert.Equal(new SaveResult(SaveStatus.Created, "r2"), recreated);
    }

    [Fact]
    public async Task TheListingMergesStoredAndBaseDocuments()
    {
        await _store.SaveAsync("level.added", Canonical("level.added", 1), null, _author, TestContext.Current.CancellationToken);
        var listing = await _store.ListAsync("level.", TestContext.Current.CancellationToken);
        Assert.Equal(
            [("level.added", DocumentSources.Database, "r1"), ("level.shipped", DocumentSources.Base, (await _store.GetAsync("level.shipped", TestContext.Current.CancellationToken))!.Revision)],
            listing.Select(document => (document.Id, document.Source, document.Revision)));
        Assert.Empty(await _store.ListAsync("prefab.", TestContext.Current.CancellationToken));
    }

    public void Dispose() => _database.Dispose();

    private static CanonicalDocument Canonical(string id, int value)
    {
        var body = "{\"type\":\"level\",\"formatVersion\":2,\"id\":\"" + id + "\",\"value\":" + value + "}";
        return DocumentValidation.Validate(Encoding.UTF8.GetBytes(body), id, DocumentLimits.Default).Document!;
    }
}
