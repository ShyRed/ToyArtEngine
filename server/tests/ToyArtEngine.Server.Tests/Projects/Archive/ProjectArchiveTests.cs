using System.IO.Compression;
using System.Text.Json;
using ToyArtEngine.Server.Tests.Assets;
using ToyArtEngine.Server.Tests.Backups;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects.Archive;

/// <summary>
/// The M17 exit criterion for Project Archives (contract §17.1): a Project exported from one server and
/// imported into another opens identically in the editor.
/// </summary>
public sealed class ProjectArchiveTests
{
    [Fact]
    public async Task AnExportedProjectImportsIntoAnEmptyServerIdentically()
    {
        await using var source = new OperationsTestHost();
        var baseRoom = ContentHttp.NewId("level");
        var baseCrate = ContentHttp.NewId("prefab");
        WriteBaseFile(source, "levels/base-room.level.json", ArchiveFiles.CanonicalLevel(baseRoom, 1));
        WriteBaseFile(source, "prefabs/base-crate.prefab.json", CanonicalPrefab(baseCrate));
        using var editor = await source.SignedInClientAsync();

        // Saved revisions over a base file, a new document, and uploads.
        using (var get = await editor.Client.GetAsync(new Uri(ContentHttp.DocumentsRoute + "/" + baseRoom, UriKind.Relative), TestContext.Current.CancellationToken))
        {
            using var update = await ContentHttp.PutDocumentAsync(editor.Client, baseRoom, ContentHttp.LevelBody(baseRoom, 2), ifMatch: get.Headers.ETag!.Tag.Trim('"'));
            Assert.Equal(200, (int)update.StatusCode);
        }

        await ContentHttp.CreateAsync(editor.Client, ContentHttp.NewId("data"), 3);
        foreach (var bytes in new[] { TestFiles.Png(8, 8), TestFiles.Png(32, 16) })
        {
            using var upload = await TestFiles.UploadAsync(editor.Client, TestFiles.NewFileName("png"), bytes);
            Assert.Equal(201, (int)upload.StatusCode);
        }

        var zip = await ArchiveFiles.ExportAsync(editor.Client);
        var names = EntryNames(zip); // Manifest, 3 documents (sorted), assets.json, 2 blobs (sorted).
        Assert.Equal(7, names.Count);
        Assert.Equal("toyart-project.json", names[0]);
        Assert.Equal(names.Skip(1).Take(3).Order(StringComparer.Ordinal), names.Skip(1).Take(3));
        Assert.All(names.Skip(1).Take(3), name => Assert.StartsWith("documents/", name, StringComparison.Ordinal));
        Assert.Equal("assets.json", names[4]);
        Assert.All(names.Skip(5), name => Assert.StartsWith("blobs/", name, StringComparison.Ordinal));

        await using var target = new OperationsTestHost();
        using var admin = await target.SignedInClientAsync();
        using var import = await ArchiveFiles.ImportAsync(admin.Client, zip);
        var result = await ContentHttp.JsonAsync(import);
        Assert.Equal(200, (int)import.StatusCode);
        Assert.Equal(3, result.GetProperty("documents").GetProperty("created").GetInt32());
        Assert.Equal(2, result.GetProperty("assets").GetProperty("added").GetInt32());

        Assert.Equal(await EditorViewAsync(editor.Client), await EditorViewAsync(admin.Client));
    }

    [Fact]
    public async Task ImportingTheSameArchiveAgainChangesNothing()
    {
        await using var host = new OperationsTestHost();
        using var admin = await host.SignedInClientAsync();
        var level = ContentHttp.NewId("level");
        var zip = ArchiveFiles.Zip(ArchiveFiles.Entries(
            new Dictionary<string, byte[]> { [level] = ArchiveFiles.CanonicalLevel(level, 1) },
            new Dictionary<string, byte[]> { ["texture.crate"] = ArchiveFiles.Png(8) }));

        using (var first = await ArchiveFiles.ImportAsync(admin.Client, zip))
        {
            Assert.Equal(200, (int)first.StatusCode);
        }

        using var second = await ArchiveFiles.ImportAsync(admin.Client, zip, "merge");
        var result = await ContentHttp.JsonAsync(second);
        Assert.Equal(1, result.GetProperty("documents").GetProperty("unchanged").GetInt32());
        Assert.Equal(0, result.GetProperty("documents").GetProperty("updated").GetInt32());
        Assert.Equal(1, result.GetProperty("assets").GetProperty("unchanged").GetInt32());
        var history = await ContentHttp.JsonAsync(await admin.Client.GetAsync(
            new Uri(ContentHttp.DocumentsRoute + "/" + level + "/history", UriKind.Relative), TestContext.Current.CancellationToken));
        Assert.Single(history.GetProperty("revisions").EnumerateArray().ToArray());
    }

    [Fact]
    public async Task ReplaceModeDeletesWhatTheArchiveLacks()
    {
        await using var host = new OperationsTestHost();
        using var admin = await host.SignedInClientAsync();
        var kept = ContentHttp.NewId("level");
        var dropped = ContentHttp.NewId("level");
        var added = ContentHttp.NewId("data");
        await ContentHttp.CreateAsync(admin.Client, kept, 1);
        await ContentHttp.CreateAsync(admin.Client, dropped, 1);
        using (var upload = await TestFiles.UploadAsync(admin.Client, "old-crate.png", ArchiveFiles.Png(4)))
        {
            Assert.Equal(201, (int)upload.StatusCode);
        }

        var zip = ArchiveFiles.Zip(ArchiveFiles.Entries(
            new Dictionary<string, byte[]> { [kept] = ArchiveFiles.CanonicalLevel(kept, 2), [added] = CanonicalData(added) },
            new Dictionary<string, byte[]> { ["texture.new-crate"] = ArchiveFiles.Png(6) }));
        using var import = await ArchiveFiles.ImportAsync(admin.Client, zip, "replace");
        var result = await ContentHttp.JsonAsync(import);

        Assert.Equal(200, (int)import.StatusCode);
        Assert.Equal(
            (1, 1, 1, 0),
            (result.GetProperty("documents").GetProperty("created").GetInt32(), result.GetProperty("documents").GetProperty("updated").GetInt32(),
             result.GetProperty("documents").GetProperty("deleted").GetInt32(), result.GetProperty("documents").GetProperty("unchanged").GetInt32()));
        var documents = await ContentHttp.JsonAsync(await admin.Client.GetAsync(new Uri(ContentHttp.DocumentsRoute, UriKind.Relative), TestContext.Current.CancellationToken));
        Assert.Equal(
            new[] { added, kept }.Order(StringComparer.Ordinal),
            documents.GetProperty("documents").EnumerateArray().Select(document => document.GetProperty("id").GetString()));
        var assets = await ContentHttp.JsonAsync(await admin.Client.GetAsync(new Uri(ContentHttp.AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken));
        Assert.Equal(["texture.new-crate"], assets.GetProperty("assets").EnumerateArray().Select(asset => asset.GetProperty("id").GetString()));
    }

    [Fact]
    public async Task FilesModeImportsWriteTheContentFolder()
    {
        await using var host = new OperationsTestHost(new Dictionary<string, string?> { ["ToyArt:Project:Storage"] = "files" });
        using var admin = await host.SignedInClientAsync();
        var level = ContentHttp.NewId("level");
        var png = ArchiveFiles.Png(8);
        var zip = ArchiveFiles.Zip(ArchiveFiles.Entries(
            new Dictionary<string, byte[]> { [level] = ArchiveFiles.CanonicalLevel(level, 1) },
            new Dictionary<string, byte[]> { ["texture.crate"] = png }));

        using var import = await ArchiveFiles.ImportAsync(admin.Client, zip);

        Assert.Equal(200, (int)import.StatusCode);
        var levelFile = Path.Combine(host.ContentRoot, "levels", level["level.".Length..] + ".level.json");
        Assert.Equal(ArchiveFiles.CanonicalLevel(level, 1), await File.ReadAllBytesAsync(levelFile, TestContext.Current.CancellationToken));
        Assert.Equal(png, await File.ReadAllBytesAsync(Path.Combine(host.ContentRoot, "source", "uploads", "crate.png"), TestContext.Current.CancellationToken));
    }

    /// <summary>What the editor reads: document ids and types, every document text, the Asset list and manifest, and every Asset's bytes.</summary>
    private static async Task<List<string>> EditorViewAsync(HttpClient client)
    {
        var view = new List<string>();
        var list = await ContentHttp.JsonAsync(await client.GetAsync(new Uri(ContentHttp.DocumentsRoute, UriKind.Relative), TestContext.Current.CancellationToken));
        foreach (var document in list.GetProperty("documents").EnumerateArray())
        {
            var id = document.GetProperty("id").GetString();
            view.Add(id + " " + document.GetProperty("type").GetString());
            view.Add(await client.GetStringAsync(new Uri(ContentHttp.DocumentsRoute + "/" + id, UriKind.Relative), TestContext.Current.CancellationToken));
        }

        var assets = await client.GetStringAsync(new Uri(ContentHttp.AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        view.Add(assets);
        view.Add(await client.GetStringAsync(new Uri(ContentHttp.AssetsRoute + "/manifest", UriKind.Relative), TestContext.Current.CancellationToken));
        using var assetList = JsonDocument.Parse(assets);
        foreach (var asset in assetList.RootElement.GetProperty("assets").EnumerateArray())
        {
            view.Add(Convert.ToHexString(await client.GetByteArrayAsync(
                new Uri(ContentHttp.AssetsRoute + "/" + asset.GetProperty("id").GetString(), UriKind.Relative), TestContext.Current.CancellationToken)));
        }

        Assert.Equal(3 * 2 + 2 + 2, view.Count);
        return view;
    }

    private static IReadOnlyList<string> EntryNames(byte[] zip)
    {
        using var archive = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read);
        return [.. archive.Entries.Select(entry => entry.FullName)];
    }

    private static void WriteBaseFile(OperationsTestHost host, string relativePath, byte[] bytes)
    {
        var path = Path.Combine(host.ContentRoot, relativePath);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, bytes);
    }

    private static byte[] CanonicalPrefab(string id) => Canonical(id, "{\"type\":\"prefab\",\"formatVersion\":1,\"id\":\"" + id + "\",\"entities\":[]}");

    private static byte[] CanonicalData(string id) => Canonical(id, "{\"type\":\"data\",\"formatVersion\":1,\"id\":\"" + id + "\",\"rows\":[]}");

    private static byte[] Canonical(string id, string json)
    {
        var validation = ToyArtEngine.Server.Projects.DocumentValidation.Validate(
            System.Text.Encoding.UTF8.GetBytes(json), id, ToyArtEngine.Server.Documents.DocumentLimits.Default);
        Assert.Empty(validation.Problems);
        return System.Text.Encoding.UTF8.GetBytes(validation.Document!.Text);
    }
}
