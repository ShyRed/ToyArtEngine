using System.Text;
using ToyArtEngine.Server.Tests.Backups;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects.Archive;

/// <summary>An <see cref="OperationsTestHost"/> that accepts imports of at most 1 MiB (the smallest allowed limit).</summary>
public sealed class SmallImportHost : OperationsTestHost
{
    /// <summary>The host; <c>Admin:MaxImportBytes</c> = 1 MiB.</summary>
    public SmallImportHost()
        : base(new Dictionary<string, string?> { ["ToyArt:Admin:MaxImportBytes"] = "1048576" })
    {
    }
}

/// <summary>
/// M17 contract §11.3: every rule of an import (422 TAE8519 with the entry as path, 413 TAE8520), and an
/// invalid archive changes nothing (invariant I5).
/// </summary>
public sealed class ProjectArchiveValidationTests(SmallImportHost host) : IClassFixture<SmallImportHost>
{
    private const string Level = "level.archive-test";

    [Fact]
    public Task NotAZipIsRejected() => AssertRejectedAsync(Encoding.UTF8.GetBytes("plain text"), "", "is not a zip archive");

    [Fact]
    public Task AMissingManifestIsRejected() =>
        AssertRejectedAsync(Valid().Where(entry => entry.Name != "toyart-project.json"), "toyart-project.json", "is missing");

    [Fact]
    public Task AnotherFormatVersionIsRejected() =>
        AssertRejectedAsync(
            Replace(Valid(), "toyart-project.json", Encoding.UTF8.GetString(Find(Valid(), "toyart-project.json")).Replace("\"formatVersion\":1", "\"formatVersion\":2", StringComparison.Ordinal)),
            "toyart-project.json",
            "format version 1");

    [Fact]
    public Task AMissingAssetsFileIsRejected() =>
        AssertRejectedAsync(Valid().Where(entry => entry.Name != "assets.json"), "assets.json", "is missing");

    [Theory]
    [InlineData("notes.txt")]
    [InlineData("documents/../../evil.json")]
    [InlineData("/etc/evil.json")]
    [InlineData("blobs/../toyart.db")]
    [InlineData("documents/levels/level.nested.json")]
    public Task AnEntryOutsideTheFourFormsIsRejected(string name) =>
        AssertRejectedAsync([.. Valid(), (name, "x"u8.ToArray())], name, "is not an entry of a Project Archive");

    [Fact]
    public Task ADuplicateEntryIsRejected() =>
        AssertRejectedAsync([.. Valid(), ("assets.json", Find(Valid(), "assets.json"))], "assets.json", "appears more than once");

    [Fact]
    public Task AnUnlistedDocumentIsRejected()
    {
        var other = "level.not-listed";
        return AssertRejectedAsync([.. Valid(), ("documents/" + other + ".json", ArchiveFiles.CanonicalLevel(other, 1))], "documents/" + other + ".json", "is not listed");
    }

    [Fact]
    public Task AListedButMissingDocumentIsRejected() =>
        AssertRejectedAsync(Valid().Where(entry => !entry.Name.StartsWith("documents/", StringComparison.Ordinal)), "documents/" + Level + ".json", "is listed in toyart-project.json but missing");

    [Fact]
    public Task ADocumentWithAnotherHashIsRejected() =>
        AssertRejectedAsync(Replace(Valid(), "documents/" + Level + ".json", Encoding.UTF8.GetString(ArchiveFiles.CanonicalLevel(Level, 99))), "documents/" + Level + ".json", "does not match its sha256");

    [Fact]
    public Task ADocumentThatIsNotCanonicalIsRejected()
    {
        var compact = Encoding.UTF8.GetBytes(ContentHttp.LevelBody(Level, 1));
        var entries = Archive(new Dictionary<string, byte[]> { [Level] = compact });
        return AssertRejectedAsync(entries, "documents/" + Level + ".json", "is not in canonical form");
    }

    [Fact]
    public Task ADocumentThatFailsNormalizationIsRejected()
    {
        var wrongId = ArchiveFiles.CanonicalLevel("level.someone-else", 1);
        return AssertRejectedAsync(Archive(new Dictionary<string, byte[]> { [Level] = wrongId }), "documents/" + Level + ".json", "id: must equal the Asset ID");
    }

    [Fact]
    public Task ADocumentWithoutADocumentPrefixIsRejected()
    {
        const string Id = "texture.not-a-document";
        return AssertRejectedAsync(Archive(new Dictionary<string, byte[]> { [Id] = "{}"u8.ToArray() }), "documents/" + Id + ".json", "is not a Project Document id");
    }

    [Fact]
    public Task ABlobWhoseBytesDoNotMatchItsNameIsRejected()
    {
        var png = ArchiveFiles.Png(8);
        var name = "blobs/" + ArchiveFiles.Sha256(png);
        var tampered = (byte[])png.Clone();
        tampered[^1] ^= 0xFF;
        return AssertRejectedAsync(Replace(Valid(), name, tampered), name, "does not match its name");
    }

    [Fact]
    public Task AnUnlistedBlobIsRejected()
    {
        var extra = "extra blob"u8.ToArray();
        var name = "blobs/" + ArchiveFiles.Sha256(extra);
        return AssertRejectedAsync([.. Valid(), (name, extra)], name, "is not listed");
    }

    [Fact]
    public Task AnAssetRecordWithoutItsBlobIsRejected() =>
        AssertRejectedAsync(Valid().Where(entry => !entry.Name.StartsWith("blobs/", StringComparison.Ordinal)), "assets.json", "neither in the archive nor on this server");

    [Fact]
    public Task AnAssetRecordWithABadFileNameIsRejected() =>
        AssertRejectedAsync(
            Replace(Valid(), "assets.json", Encoding.UTF8.GetString(Find(Valid(), "assets.json")).Replace("crate.png", "../crate.png", StringComparison.Ordinal)),
            "assets.json",
            "assets[0].fileName");

    [Fact]
    public Task AnArchiveThatUnpacksToMoreThanFourTimesTheLimitIsRejected()
    {
        var zeros = new byte[5 * 1024 * 1024]; // Compresses to a few KB.
        return AssertRejectedAsync([.. Valid(), ("blobs/" + ArchiveFiles.Sha256(zeros), zeros)], "", "unpacks to more than");
    }

    [Fact]
    public async Task AnArchiveLargerThanTheLimitIs413()
    {
        using var admin = await host.SignedInClientAsync();
        using var response = await ArchiveFiles.ImportAsync(admin.Client, new byte[(1024 * 1024) + 1]);
        await ContentHttp.AssertProblemAsync(response, 413, "TAE8520");
    }

    [Fact]
    public async Task AnUnknownModeIs422TAE8512()
    {
        using var admin = await host.SignedInClientAsync();
        using var response = await ArchiveFiles.ImportAsync(admin.Client, ArchiveFiles.Zip(Valid()), "overwrite");
        var problem = await ContentHttp.AssertProblemAsync(response, 422, "TAE8512");
        Assert.Contains(ContentHttp.Problems(problem), line => line.StartsWith("mode:", StringComparison.Ordinal));
    }

    [Fact]
    public async Task AnotherProjectIs404TAE8809()
    {
        using var admin = await host.SignedInClientAsync();
        using var export = await admin.Client.GetAsync(new Uri("/api/admin/projects/other/export", UriKind.Relative), TestContext.Current.CancellationToken);
        await ContentHttp.AssertProblemAsync(export, 404, "TAE8809");
        using var content = new ByteArrayContent(ArchiveFiles.Zip(Valid()));
        using var import = await admin.Client.PostAsync(new Uri("/api/admin/projects/other/import", UriKind.Relative), content, TestContext.Current.CancellationToken);
        await ContentHttp.AssertProblemAsync(import, 404, "TAE8809");
    }

    [Fact]
    public async Task AdminRoutesNeedASignIn()
    {
        using var anonymous = host.CreateClient();
        using var response = await anonymous.GetAsync(new Uri(ArchiveFiles.ExportRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(401, (int)response.StatusCode);
    }

    private static List<(string Name, byte[] Bytes)> Valid() => Archive(new Dictionary<string, byte[]> { [Level] = ArchiveFiles.CanonicalLevel(Level, 1) });

    private static List<(string Name, byte[] Bytes)> Archive(Dictionary<string, byte[]> documents) =>
        ArchiveFiles.Entries(documents, new Dictionary<string, byte[]> { ["texture.crate"] = ArchiveFiles.Png(8) });

    private static byte[] Find(IEnumerable<(string Name, byte[] Bytes)> entries, string name) => entries.Single(entry => entry.Name == name).Bytes;

    private static List<(string Name, byte[] Bytes)> Replace(IEnumerable<(string Name, byte[] Bytes)> entries, string name, string text) =>
        Replace(entries, name, Encoding.UTF8.GetBytes(text));

    private static List<(string Name, byte[] Bytes)> Replace(IEnumerable<(string Name, byte[] Bytes)> entries, string name, byte[] bytes) =>
        [.. entries.Select(entry => entry.Name == name ? (name, bytes) : entry)];

    private Task AssertRejectedAsync(IEnumerable<(string Name, byte[] Bytes)> entries, string path, string message) =>
        AssertRejectedAsync(ArchiveFiles.Zip(entries), path, message);

    /// <summary>Imports <paramref name="zip"/> in replace mode: 422 TAE8519 with the problem, and the Project is unchanged.</summary>
    private async Task AssertRejectedAsync(byte[] zip, string path, string message)
    {
        using var admin = await host.SignedInClientAsync();
        var before = await admin.Client.GetStringAsync(new Uri(ContentHttp.DocumentsRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        var assetsBefore = await admin.Client.GetStringAsync(new Uri(ContentHttp.AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken);

        using var response = await ArchiveFiles.ImportAsync(admin.Client, zip, "replace");

        var problem = await ContentHttp.AssertProblemAsync(response, 422, "TAE8519");
        Assert.Contains(ContentHttp.Problems(problem), line => line.StartsWith(path + ": ", StringComparison.Ordinal) && line.Contains(message, StringComparison.Ordinal));
        Assert.Equal(before, await admin.Client.GetStringAsync(new Uri(ContentHttp.DocumentsRoute, UriKind.Relative), TestContext.Current.CancellationToken));
        Assert.Equal(assetsBefore, await admin.Client.GetStringAsync(new Uri(ContentHttp.AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken));
        Assert.False(File.Exists(Path.Combine(host.TempRoot, "evil.json")));
        Assert.Empty(Directory.Exists(Path.Combine(host.DataRoot, "blobs")) ? Directory.EnumerateFiles(Path.Combine(host.DataRoot, "blobs"), "*", SearchOption.AllDirectories) : []);
    }
}
