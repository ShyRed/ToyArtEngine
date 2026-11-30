using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Tests.Projects;
using Xunit;
using static ToyArtEngine.Server.Tests.Assets.TestFiles;
using static ToyArtEngine.Server.Tests.Projects.ContentHttp;

namespace ToyArtEngine.Server.Tests.Assets;

/// <summary>
/// SRV-31 for uploads (§11.3): in files mode a stored upload is also written to
/// <c>content/source/uploads/</c> with its Asset Sidecar (canonical <c>assetSidecar</c> v1), an
/// existing file of that name with other bytes is 409 TAE8812, and delete removes both files.
/// </summary>
public sealed class ContentUploadWriterTests(FilesModeTestHost host) : IClassFixture<FilesModeTestHost>
{
    [Fact]
    public void TheSidecarIsTheImportersCanonicalAssetSidecar() =>
        Assert.Equal(
            "{\n  \"type\": \"assetSidecar\",\n  \"formatVersion\": 1,\n  \"asset\": \"texture.wood-crate\"\n}\n",
            ContentUploadWriter.SidecarText("texture.wood-crate"));

    [Fact]
    public async Task AnUploadLandsInContentWithItsSidecar()
    {
        using var session = await host.SignedInClientAsync();
        var fileName = NewFileName("glb");
        var bytes = Glb(GltfJson(null), new byte[12]);
        using var upload = await UploadAsync(session.Client, fileName, bytes);
        Assert.Equal(201, (int)upload.StatusCode);
        var id = (await JsonAsync(upload)).GetProperty("id").GetString()!;
        Assert.StartsWith("mesh.", id, StringComparison.Ordinal);

        var source = Path.Combine(host.ContentRoot, "source", "uploads", fileName);
        Assert.Equal(bytes, await File.ReadAllBytesAsync(source, TestContext.Current.CancellationToken));
        Assert.Equal(ContentUploadWriter.SidecarText(id), await File.ReadAllTextAsync(source + ".asset.json", TestContext.Current.CancellationToken));
        Assert.Empty(Directory.EnumerateFiles(Path.GetDirectoryName(source)!, "*.tmp-*"));

        using var delete = await session.Client.DeleteAsync(new Uri(AssetsRoute + "/" + id, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(204, (int)delete.StatusCode);
        Assert.False(File.Exists(source));
        Assert.False(File.Exists(source + ".asset.json"));
    }

    [Fact]
    public async Task AnExistingSourceWithOtherBytesIs409AndStaysUntouched()
    {
        using var session = await host.SignedInClientAsync();
        var fileName = NewFileName("png");
        var source = Path.Combine(host.ContentRoot, "source", "uploads", fileName);
        Directory.CreateDirectory(Path.GetDirectoryName(source)!);
        var artist = Png(2, 2);
        await File.WriteAllBytesAsync(source, artist, TestContext.Current.CancellationToken);

        using var upload = await UploadAsync(session.Client, fileName, Png(4, 4));
        await AssertProblemAsync(upload, 409, "TAE8812");
        Assert.Equal(artist, await File.ReadAllBytesAsync(source, TestContext.Current.CancellationToken));
        Assert.False(File.Exists(source + ".asset.json"));

        // The same bytes are no conflict: the server adopts the artist's file.
        using var same = await UploadAsync(session.Client, fileName, artist);
        Assert.Equal(201, (int)same.StatusCode);
    }

    [Fact]
    public async Task ASidecarForAnotherAssetIs409()
    {
        using var session = await host.SignedInClientAsync();
        var fileName = NewFileName("png");
        var sidecar = Path.Combine(host.ContentRoot, "source", "uploads", fileName + ".asset.json");
        Directory.CreateDirectory(Path.GetDirectoryName(sidecar)!);
        await File.WriteAllTextAsync(sidecar, ContentUploadWriter.SidecarText("texture.someone-else"), TestContext.Current.CancellationToken);
        using var upload = await UploadAsync(session.Client, fileName, Png(4, 4));
        await AssertProblemAsync(upload, 409, "TAE8812");
    }
}
