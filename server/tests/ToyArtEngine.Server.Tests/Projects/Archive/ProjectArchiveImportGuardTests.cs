using System.Buffers.Binary;
using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using ToyArtEngine.Server.Projects.Archive;
using ToyArtEngine.Server.Tests.Assets;
using ToyArtEngine.Server.Tests.Backups;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects.Archive;

/// <summary>
/// M17 contract §11.3 and invariant I5, the review guards of an import: damaged entry data, the memory
/// bounds of the index entries and the central directory, upload checks on imported blobs, files-mode
/// file names, and canonical comparison of stored documents.
/// </summary>
public sealed class ProjectArchiveImportGuardTests(SmallImportHost host) : IClassFixture<SmallImportHost>
{
    private const string Level = "level.guard-test";

    [Theory]
    [InlineData("assets.json")]
    [InlineData("blob")]
    public async Task AnEntryThatCannotBeUnpackedIs422NamingTheEntry(string entry)
    {
        var png = ArchiveFiles.Png(8);
        var name = entry == "blob" ? "blobs/" + ArchiveFiles.Sha256(png) : entry;
        var zip = SetCompressionMethod(ArchiveFiles.Zip(Entries(PngRecords(("texture.crate", png)), png)), name, method: 14); // LZMA: unsupported.

        await AssertRejectedAsync(zip, name, "cannot be unpacked");
    }

    [Fact]
    public Task ARecordWhoseSizeIsNotItsBlobsIsRejected()
    {
        var png = TestFiles.Png(8, 8);
        var record = ArchiveFiles.PngRecord("texture.crate", png);
        record["width"] = 4096;
        return AssertRejectedAsync(ArchiveFiles.Zip(Entries([record], png)), "assets.json", "assets[0].width: width and height must be 8 x 8");
    }

    [Fact]
    public Task ARecordWithAnotherMediaTypeIsRejected()
    {
        var png = TestFiles.Png(8, 8);
        var record = ArchiveFiles.PngRecord("texture.crate", png);
        record["mediaType"] = "text/html";
        return AssertRejectedAsync(ArchiveFiles.Zip(Entries([record], png)), "assets.json", "assets[0].mediaType: must be \"image/png\"");
    }

    [Fact]
    public Task ABlobThatIsNotItsFormatIsRejected()
    {
        var html = "<html><script>alert(1)</script></html>"u8.ToArray();
        var record = ArchiveFiles.PngRecord("texture.crate", TestFiles.Png(8, 8));
        record["sha256"] = ArchiveFiles.Sha256(html);
        record["size"] = html.Length;
        return AssertRejectedAsync(ArchiveFiles.Zip(Entries([record], html)), "assets.json", "assets[0].sha256: names a blob that an upload would refuse");
    }

    [Fact]
    public Task AnImageLargerThanMaxImageDimensionIsRejected()
    {
        var huge = TestFiles.Png(60_000, 60_000);
        return AssertRejectedAsync(ArchiveFiles.Zip(Entries(PngRecords(("texture.crate", huge)), huge)), "assets.json", "an upload would refuse");
    }

    [Fact]
    public void TheCentralDirectoryIsCountedBeforeItIsRead()
    {
        var three = ArchiveFiles.Zip([("a", "1"u8.ToArray()), ("b", "2"u8.ToArray()), ("c", "3"u8.ToArray())]);
        Assert.Null(ZipDirectoryGuard.Check(new MemoryStream(three), 3));
        Assert.Equal("has more than 2 entries", ZipDirectoryGuard.Check(new MemoryStream(three), 2));

        // The end record claims one entry; ZipArchive would still read all three records first.
        var lying = (byte[])three.Clone();
        var end = LastIndexOf(lying, [0x50, 0x4B, 0x05, 0x06]);
        BinaryPrimitives.WriteUInt16LittleEndian(lying.AsSpan(end + 8), 1);
        BinaryPrimitives.WriteUInt16LittleEndian(lying.AsSpan(end + 10), 1);
        Assert.Equal("has more than 2 entries", ZipDirectoryGuard.Check(new MemoryStream(lying), 2));

        Assert.Equal("is not a zip archive", ZipDirectoryGuard.Check(new MemoryStream("plain text"u8.ToArray()), 2));
    }

    [Fact]
    public async Task AnIndexEntryLargerThanTheFixedLimitIsRejectedWhateverMaxImportBytesIs()
    {
        await using var defaults = new OperationsTestHost(); // Admin:MaxImportBytes = 1 GiB.
        using var admin = await defaults.SignedInClientAsync();
        var png = ArchiveFiles.Png(8);
        var padded = new byte[ProjectArchiveFormat.MaxIndexBytes + 1];
        Array.Fill(padded, (byte)' ');
        var entries = Entries(PngRecords(("texture.crate", png)), png);
        entries = [.. entries.Select(entry => entry.Name == "assets.json" ? (entry.Name, padded) : entry)];

        using var response = await ArchiveFiles.ImportAsync(admin.Client, ArchiveFiles.Zip(entries));

        var problem = await ContentHttp.AssertProblemAsync(response, 422, "TAE8519");
        Assert.Contains(ContentHttp.Problems(problem), line => line.StartsWith("assets.json: is larger than 67108864 bytes", StringComparison.Ordinal));
    }

    [Fact]
    public async Task FilesModeRejectsTwoRecordsWithOneFileName()
    {
        await using var files = new OperationsTestHost(new Dictionary<string, string?> { ["ToyArt:Project:Storage"] = "files" });
        using var admin = await files.SignedInClientAsync();
        var (a, b) = (TestFiles.Png(8, 8), TestFiles.Png(16, 8));
        var zip = ArchiveFiles.Zip(Entries(
            [ArchiveFiles.PngRecord("texture.first", a, "a.png"), ArchiveFiles.PngRecord("texture.second", b, "a.png")], a, b));

        using var response = await ArchiveFiles.ImportAsync(admin.Client, zip);

        var problem = await ContentHttp.AssertProblemAsync(response, 422, "TAE8519");
        Assert.Contains(ContentHttp.Problems(problem), line => line.Contains("the file name a.png is also used by texture.first", StringComparison.Ordinal));
        Assert.False(File.Exists(Path.Combine(files.ContentRoot, "source", "uploads", "a.png")));
    }

    [Fact]
    public async Task FilesModeRejectsAnUpdatedRecordThatTakesAnotherAssetsFile()
    {
        await using var files = new OperationsTestHost(new Dictionary<string, string?> { ["ToyArt:Project:Storage"] = "files" });
        using var admin = await files.SignedInClientAsync();
        var (a, b) = (TestFiles.Png(8, 8), TestFiles.Png(16, 8));
        foreach (var (fileName, bytes) in new[] { ("a.png", a), ("b.png", b) })
        {
            using var upload = await TestFiles.UploadAsync(admin.Client, fileName, bytes);
            Assert.Equal(201, (int)upload.StatusCode);
        }

        var assets = await ContentHttp.JsonAsync(await admin.Client.GetAsync(new Uri(ContentHttp.AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken));
        var idOfA = assets.GetProperty("assets").EnumerateArray().Single(asset => asset.GetProperty("fileName").GetString() == "a.png").GetProperty("id").GetString()!;
        var zip = ArchiveFiles.Zip(Entries([ArchiveFiles.PngRecord(idOfA, a, "b.png")], a)); // Asset a renamed onto b's file.

        using var response = await ArchiveFiles.ImportAsync(admin.Client, zip, "merge");

        var problem = await ContentHttp.AssertProblemAsync(response, 422, "TAE8519");
        Assert.Contains(ContentHttp.Problems(problem), line => line.Contains("source/uploads/b.png exists with other content", StringComparison.Ordinal));
        Assert.Equal(b, await File.ReadAllBytesAsync(Path.Combine(files.ContentRoot, "source", "uploads", "b.png"), TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task ReimportingAnExportOfANonCanonicalBaseFileChangesNothing()
    {
        await using var source = new OperationsTestHost();
        var level = ContentHttp.NewId("level");
        var baseFile = Path.Combine(source.ContentRoot, "levels", level["level.".Length..] + ".level.json");
        Directory.CreateDirectory(Path.GetDirectoryName(baseFile)!);
        var compact = Encoding.UTF8.GetBytes(ContentHttp.LevelBody(level, 1)); // Valid, but not in canonical form.
        await File.WriteAllBytesAsync(baseFile, compact, TestContext.Current.CancellationToken);
        using var admin = await source.SignedInClientAsync();

        var zip = await ArchiveFiles.ExportAsync(admin.Client);
        using var import = await ArchiveFiles.ImportAsync(admin.Client, zip, "merge");

        var result = await ContentHttp.JsonAsync(import);
        Assert.Equal(200, (int)import.StatusCode);
        Assert.Equal(0, result.GetProperty("documents").GetProperty("updated").GetInt32());
        Assert.Equal(1, result.GetProperty("documents").GetProperty("unchanged").GetInt32());
        Assert.Equal(compact, await File.ReadAllBytesAsync(baseFile, TestContext.Current.CancellationToken));
    }

    private static List<JsonObject> PngRecords(params (string Id, byte[] Bytes)[] pngs) =>
        [.. pngs.Select(png => ArchiveFiles.PngRecord(png.Id, png.Bytes))];

    /// <summary>A valid archive with one Level, these records and these blobs.</summary>
    private static List<(string Name, byte[] Bytes)> Entries(IEnumerable<JsonObject> records, params byte[][] blobs)
    {
        var documents = new Dictionary<string, byte[]> { [Level] = ArchiveFiles.CanonicalLevel(Level, 1) };
        var entries = new List<(string Name, byte[] Bytes)> { ("toyart-project.json", ArchiveFiles.Manifest(documents, blobs)) };
        entries.Add(("documents/" + Level + ".json", documents[Level]));
        entries.Add(("assets.json", ArchiveFiles.AssetsJson(records)));
        entries.AddRange(blobs.DistinctBy(ArchiveFiles.Sha256).Select(bytes => ("blobs/" + ArchiveFiles.Sha256(bytes), bytes)));
        return entries;
    }

    /// <summary>Rewrites the compression method of one entry in its local header and its central directory record.</summary>
    private static byte[] SetCompressionMethod(byte[] zip, string entryName, ushort method)
    {
        var name = Encoding.UTF8.GetBytes(entryName);
        var patched = 0;
        for (var at = 0; at + 46 <= zip.Length; at++)
        {
            var signature = BinaryPrimitives.ReadUInt32LittleEndian(zip.AsSpan(at));
            var (nameLengthAt, nameAt, methodAt) = signature switch
            {
                0x04034b50 => (at + 26, at + 30, at + 8),
                0x02014b50 => (at + 28, at + 46, at + 10),
                _ => (-1, -1, -1),
            };
            if (nameAt < 0 || BinaryPrimitives.ReadUInt16LittleEndian(zip.AsSpan(nameLengthAt)) != name.Length
                || nameAt + name.Length > zip.Length || !zip.AsSpan(nameAt, name.Length).SequenceEqual(name))
            {
                continue;
            }

            BinaryPrimitives.WriteUInt16LittleEndian(zip.AsSpan(methodAt), method);
            patched++;
        }

        Assert.Equal(2, patched);
        using var check = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read);
        Assert.Contains(check.Entries, entry => entry.FullName == entryName);
        return zip;
    }

    private static int LastIndexOf(byte[] bytes, byte[] pattern) => bytes.AsSpan().LastIndexOf(pattern);

    /// <summary>Imports in replace mode: 422 TAE8519 with the problem, and the Project is unchanged.</summary>
    private async Task AssertRejectedAsync(byte[] zip, string path, string message)
    {
        using var admin = await host.SignedInClientAsync();
        var assetsBefore = await admin.Client.GetStringAsync(new Uri(ContentHttp.AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken);

        using var response = await ArchiveFiles.ImportAsync(admin.Client, zip, "replace");

        var problem = await ContentHttp.AssertProblemAsync(response, 422, "TAE8519");
        Assert.Contains(ContentHttp.Problems(problem), line => line.StartsWith(path + ": ", StringComparison.Ordinal) && line.Contains(message, StringComparison.Ordinal));
        Assert.Equal(assetsBefore, await admin.Client.GetStringAsync(new Uri(ContentHttp.AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken));
    }
}
