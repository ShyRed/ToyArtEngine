using System.Security.Cryptography;
using ToyArtEngine.Server.Tests.Projects;
using Xunit;
using static ToyArtEngine.Server.Tests.Assets.TestFiles;
using static ToyArtEngine.Server.Tests.Projects.ContentHttp;

namespace ToyArtEngine.Server.Tests.Assets;

/// <summary>
/// The Asset routes (§11.1): listing, download with its caching headers, the content-addressed blob
/// route, 409 TAE8812 for an existing id, and delete with blob garbage collection.
/// </summary>
public sealed class AssetEndpointsTests(ContentTestHost host) : IClassFixture<ContentTestHost>
{
    [Fact]
    public async Task AnUploadIsListedAndDownloadable()
    {
        using var session = await host.SignedInClientAsync();
        var fileName = NewFileName("png");
        var bytes = Png(64, 32);
        using var upload = await UploadAsync(session.Client, fileName, bytes);
        Assert.Equal(201, (int)upload.StatusCode);
        var asset = await JsonAsync(upload);
        var id = asset.GetProperty("id").GetString()!;
        var sha = Convert.ToHexStringLower(SHA256.HashData(bytes));
        Assert.Equal(sha, asset.GetProperty("sha256").GetString());
        Assert.Equal(32, asset.GetProperty("height").GetInt32());
        Assert.Equal(AssetsRoute + "/" + id, upload.Headers.Location?.OriginalString);

        using var list = await session.Client.GetAsync(new Uri(AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        var ids = (await JsonAsync(list)).GetProperty("assets").EnumerateArray().Select(a => a.GetProperty("id").GetString()!).ToArray();
        Assert.Contains(id, ids);
        Assert.Equal(ids.Order(StringComparer.Ordinal), ids);

        using var download = await session.Client.GetAsync(new Uri(AssetsRoute + "/" + id, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(200, (int)download.StatusCode);
        Assert.Equal(bytes, await download.Content.ReadAsByteArrayAsync(TestContext.Current.CancellationToken));
        Assert.Equal("image/png", download.Content.Headers.ContentType?.MediaType);
        Assert.Equal("\"sha256-" + sha + "\"", download.Headers.ETag?.Tag);
        Assert.Equal("private, no-cache", download.Headers.NonValidated["Cache-Control"].ToString());
        Assert.Equal("attachment; filename=\"" + fileName + "\"", download.Content.Headers.ContentDisposition?.ToString());

        using var request = new HttpRequestMessage(HttpMethod.Get, AssetsRoute + "/" + id);
        request.Headers.TryAddWithoutValidation("If-None-Match", "\"sha256-" + sha + "\"");
        using var notModified = await session.Client.SendAsync(request, TestContext.Current.CancellationToken);
        Assert.Equal(304, (int)notModified.StatusCode);
    }

    [Fact]
    public async Task BlobsAreImmutableAndContentAddressed()
    {
        using var session = await host.SignedInClientAsync();
        var bytes = Png(8, 8);
        using var upload = await UploadAsync(session.Client, NewFileName("png"), bytes);
        var sha = (await JsonAsync(upload)).GetProperty("sha256").GetString()!;
        using var blob = await session.Client.GetAsync(new Uri("/api/projects/test/blobs/sha256-" + sha, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(200, (int)blob.StatusCode);
        Assert.Equal(bytes, await blob.Content.ReadAsByteArrayAsync(TestContext.Current.CancellationToken));
        Assert.Equal("private, max-age=31536000, immutable", blob.Headers.NonValidated["Cache-Control"].ToString());

        using var unknown = await session.Client.GetAsync(new Uri("/api/projects/test/blobs/sha256-" + new string('0', 64), UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(unknown, 404, "TAE8811");
        using var malformed = await session.Client.GetAsync(new Uri("/api/projects/test/blobs/sha256-xyz", UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(malformed, 404, "TAE8811");
    }

    [Fact]
    public async Task AnExistingIdIs409()
    {
        using var session = await host.SignedInClientAsync();
        var fileName = NewFileName("png");
        using var first = await UploadAsync(session.Client, fileName, Png(8, 8));
        Assert.Equal(201, (int)first.StatusCode);
        using var second = await UploadAsync(session.Client, fileName, Png(16, 16));
        await AssertProblemAsync(second, 409, "TAE8812");
    }

    [Fact]
    public async Task DeleteRemovesTheBlobOnceNoAssetReferencesIt()
    {
        using var session = await host.SignedInClientAsync();
        var bytes = Png(4096, 7);
        using var a = await UploadAsync(session.Client, NewFileName("png"), bytes);
        using var b = await UploadAsync(session.Client, NewFileName("png"), bytes);
        var first = await JsonAsync(a);
        var second = await JsonAsync(b);
        var sha = first.GetProperty("sha256").GetString()!;
        var blob = Path.Combine(host.DataRoot, "blobs", sha[..2], sha);
        Assert.True(File.Exists(blob));

        using var deleteFirst = await session.Client.DeleteAsync(new Uri(AssetsRoute + "/" + first.GetProperty("id").GetString(), UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(204, (int)deleteFirst.StatusCode);
        Assert.True(File.Exists(blob), "the second Asset still references the blob");

        using var deleteSecond = await session.Client.DeleteAsync(new Uri(AssetsRoute + "/" + second.GetProperty("id").GetString(), UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(204, (int)deleteSecond.StatusCode);
        Assert.False(File.Exists(blob));

        using var gone = await session.Client.GetAsync(new Uri(AssetsRoute + "/" + second.GetProperty("id").GetString(), UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(gone, 404, "TAE8811");
        using var again = await session.Client.DeleteAsync(new Uri(AssetsRoute + "/" + second.GetProperty("id").GetString(), UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(again, 404, "TAE8811");
    }

    [Fact]
    public async Task ADeleteRacingAnUploadOfTheSameBytesKeepsTheNewAssetsBlob()
    {
        using var session = await host.SignedInClientAsync();
        for (var round = 0; round < 25; round++)
        {
            var bytes = Png(1024, (uint)(300 + round));
            using var existing = await UploadAsync(session.Client, NewFileName("png"), bytes);
            Assert.Equal(201, (int)existing.StatusCode);
            var existingId = (await JsonAsync(existing)).GetProperty("id").GetString();

            var upload = UploadAsync(session.Client, NewFileName("png"), bytes);
            var delete = session.Client.DeleteAsync(new Uri(AssetsRoute + "/" + existingId, UriKind.Relative), TestContext.Current.CancellationToken);
            using var uploaded = await upload;
            using var deleted = await delete;
            Assert.Equal(201, (int)uploaded.StatusCode);
            Assert.Equal(204, (int)deleted.StatusCode);

            var body = await JsonAsync(uploaded);
            var sha = body.GetProperty("sha256").GetString()!;
            Assert.True(File.Exists(Path.Combine(host.DataRoot, "blobs", sha[..2], sha)), $"round {round}: the new Asset's blob was deleted");
            using var download = await session.Client.GetAsync(
                new Uri(AssetsRoute + "/" + body.GetProperty("id").GetString(), UriKind.Relative), TestContext.Current.CancellationToken);
            Assert.Equal(200, (int)download.StatusCode);
        }
    }

    [Fact]
    public async Task RoutesCheckTheProjectAndTheSignIn()
    {
        using var session = await host.SignedInClientAsync();
        using var other = await session.Client.GetAsync(new Uri("/api/projects/other/assets", UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(other, 404, "TAE8809");
        using var invalid = await session.Client.GetAsync(new Uri(AssetsRoute + "/Not_An_Id", UriKind.Relative), TestContext.Current.CancellationToken);
        await AssertProblemAsync(invalid, 422, "TAE8808");

        using var anonymous = host.CreateClient();
        using var upload = await UploadAsync(anonymous, NewFileName("png"), Png(4, 4));
        Assert.Equal(401, (int)upload.StatusCode);
    }
}
