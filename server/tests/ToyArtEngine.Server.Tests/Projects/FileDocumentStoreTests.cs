using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Projects;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects;

/// <summary>
/// SRV-31, exit criterion "a Level saved through the API lands in content/" (§10.2): new documents go
/// to their folder as canonical JSON, existing files are found by id wherever they are, excluded
/// folders and sidecars are ignored, duplicate ids are TAE8810, and nothing is written outside the
/// content root or left behind as a temp file.
/// </summary>
public sealed class FileDocumentStoreTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "toyart-tests", Guid.NewGuid().ToString("N"), "content");
    private readonly ContentFolderIndex _index;
    private readonly FileDocumentStore _store;

    public FileDocumentStoreTests()
    {
        Directory.CreateDirectory(_root);
        _index = new ContentFolderIndex(_root, NullLogger.Instance);
        _store = new FileDocumentStore(_index);
    }

    [Theory]
    [InlineData("level.toy-room", "levels/toy-room.level.json")]
    [InlineData("prefab.toy-car", "prefabs/toy-car.prefab.json")]
    [InlineData("anim.wind-up", "anim/wind-up.animgraph.json")]
    [InlineData("data.tuning", "data/tuning.json")]
    public async Task NewDocumentsLandInTheirFolderAsCanonicalJson(string id, string path)
    {
        var document = Canonical(id, 1);
        var result = await _store.SaveAsync(id, document, null, "author", TestContext.Current.CancellationToken);
        Assert.Equal(SaveStatus.Created, result.Status);
        var file = Path.Combine(_root, path);
        var bytes = await File.ReadAllBytesAsync(file, TestContext.Current.CancellationToken);
        Assert.Equal(document.Text, Encoding.UTF8.GetString(bytes));
        Assert.EndsWith("\n", document.Text, StringComparison.Ordinal);
        Assert.Equal(CanonicalMessagePack.HashOf(bytes), result.Revision);
        Assert.Empty(Directory.EnumerateFiles(_root, "*.tmp-*", SearchOption.AllDirectories));
    }

    [Fact]
    public async Task ExistingFilesAreFoundByIdAndUpdatedInPlace()
    {
        var custom = Path.Combine(_root, "rooms", "shelf.level.json");
        Directory.CreateDirectory(Path.GetDirectoryName(custom)!);
        await File.WriteAllTextAsync(custom, "{\"type\":\"level\",\"formatVersion\":2,\"id\":\"level.shelf\"}", TestContext.Current.CancellationToken);
        var current = await _store.GetAsync("level.shelf", TestContext.Current.CancellationToken);
        Assert.NotNull(current);
        Assert.Equal(DocumentSources.Files, current.Source);

        var result = await _store.SaveAsync("level.shelf", Canonical("level.shelf", 2), current.Revision, "author", TestContext.Current.CancellationToken);
        Assert.Equal(SaveStatus.Updated, result.Status);
        Assert.Equal(Canonical("level.shelf", 2).Text, await File.ReadAllTextAsync(custom, TestContext.Current.CancellationToken));
        Assert.False(File.Exists(Path.Combine(_root, "levels", "shelf.level.json")));
    }

    [Fact]
    public async Task AHandEditChangesTheRevision()
    {
        var created = await _store.SaveAsync("level.edited", Canonical("level.edited", 1), null, "author", TestContext.Current.CancellationToken);
        var file = Path.Combine(_root, "levels", "edited.level.json");
        await File.AppendAllTextAsync(file, " ", TestContext.Current.CancellationToken);
        var stale = await _store.SaveAsync("level.edited", Canonical("level.edited", 2), created.Revision, "author", TestContext.Current.CancellationToken);
        Assert.Equal(SaveStatus.Conflict, stale.Status);
        Assert.NotEqual(created.Revision, stale.Revision);
    }

    [Fact]
    public async Task ExcludedFoldersAndSidecarsAreNotDocuments()
    {
        foreach (var path in new[] { "imported/x.json", "schemas/x.json", "node_modules/pkg/x.json", "source/x.png.asset.json", "assets.manifest.json" })
        {
            var file = Path.Combine(_root, path);
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            await File.WriteAllTextAsync(file, "{\"type\":\"level\",\"formatVersion\":1,\"id\":\"level.hidden\"}", TestContext.Current.CancellationToken);
        }

        Assert.Null(await _store.GetAsync("level.hidden", TestContext.Current.CancellationToken));
        Assert.Empty(await _store.ListAsync(null, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task TwoFilesWithOneIdAreTae8810()
    {
        foreach (var path in new[] { "a/one.level.json", "b/two.level.json" })
        {
            var file = Path.Combine(_root, path);
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            await File.WriteAllTextAsync(file, "{\"type\":\"level\",\"formatVersion\":1,\"id\":\"level.twice\"}", TestContext.Current.CancellationToken);
        }

        var error = await Assert.ThrowsAsync<ToyArtException>(async () => await _store.GetAsync("level.twice", TestContext.Current.CancellationToken));
        Assert.Equal(ToyArtErrorCodes.DuplicateDocumentId, error.Code);
        Assert.Contains("a/one.level.json", error.Message, StringComparison.Ordinal);
        Assert.Contains("b/two.level.json", error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain(_root, error.Message, StringComparison.Ordinal);
        await Assert.ThrowsAsync<ToyArtException>(async () => await _store.ListAsync(null, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task DeleteRemovesTheFile()
    {
        var created = await _store.SaveAsync("prefab.gone", Canonical("prefab.gone", 1), null, "author", TestContext.Current.CancellationToken);
        var deleted = await _store.DeleteAsync("prefab.gone", created.Revision!, "author", TestContext.Current.CancellationToken);
        Assert.Equal(SaveStatus.Deleted, deleted.Status);
        Assert.False(File.Exists(Path.Combine(_root, "prefabs", "gone.prefab.json")));
    }

    [Fact]
    public async Task ANewDocumentNeverReplacesAnotherFileAtItsPath()
    {
        var path = Path.Combine(_root, "levels", "taken.level.json");
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await File.WriteAllTextAsync(path, "not a document", TestContext.Current.CancellationToken);
        var result = await _store.SaveAsync("level.taken", Canonical("level.taken", 1), null, "author", TestContext.Current.CancellationToken);
        Assert.Equal(SaveStatus.Conflict, result.Status);
        Assert.Equal("not a document", await File.ReadAllTextAsync(path, TestContext.Current.CancellationToken));
    }

    [Fact]
    public void PathsNeverResolveOutsideTheContentRoot()
    {
        Assert.Throws<InvalidOperationException>(() => _index.Resolve("../outside.json"));
        Assert.Throws<InvalidOperationException>(() => _index.Resolve("levels/../../outside.json"));
        Assert.StartsWith(_index.Root, _index.Resolve("levels/inside.level.json"), StringComparison.Ordinal);
        Assert.Throws<ArgumentException>(() => DocumentIds.NewDocumentPath("texture.wood"));
    }

    [Fact]
    public async Task AFileDeletedAfterTheIndexListedItReadsAsMissing()
    {
        var path = Path.Combine(_root, "levels", "gone.level.json");
        Assert.Null(await FileDocumentStore.ReadIfPresentAsync(path, TestContext.Current.CancellationToken));
        Assert.Null(await FileDocumentStore.ReadIfPresentAsync(Path.Combine(_root, "no-folder", "gone.json"), TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task AFileDeletedDuringAScanIsSkipped()
    {
        await _store.SaveAsync("level.brief", Canonical("level.brief", 1), null, "author", TestContext.Current.CancellationToken);
        var file = _index.Find("level.brief")!;
        var scanned = _index.ScanFile(file.FullPath, null);
        Assert.Equal("level.brief", scanned?.File?.Id);

        File.Delete(file.FullPath);
        Assert.Null(_index.ScanFile(file.FullPath, scanned));
        Assert.Null(_index.ScanFile(file.FullPath, null));
        Assert.Null(_index.Find("level.brief"));
        Assert.Null(await _store.GetAsync("level.brief", TestContext.Current.CancellationToken));
    }

    public void Dispose()
    {
        _store.Dispose();
        try
        {
            Directory.Delete(Path.GetDirectoryName(_root)!, recursive: true);
        }
        catch (IOException)
        {
            // Left for the OS temp cleanup.
        }
    }

    private static CanonicalDocument Canonical(string id, int value)
    {
        var body = "{\"type\":\"level\",\"formatVersion\":2,\"id\":\"" + id + "\",\"value\":" + value + "}";
        return DocumentValidation.Validate(Encoding.UTF8.GetBytes(body), id, DocumentLimits.Default).Document!;
    }
}
