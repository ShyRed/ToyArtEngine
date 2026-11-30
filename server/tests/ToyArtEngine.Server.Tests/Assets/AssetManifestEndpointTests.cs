using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Projects;
using Xunit;
using static ToyArtEngine.Server.Tests.Assets.TestFiles;
using static ToyArtEngine.Server.Tests.Projects.ContentHttp;

namespace ToyArtEngine.Server.Tests.Assets;

/// <summary>
/// The uploads manifest (M08 §14.2): an <c>assetManifest</c> document of the uploaded textures and
/// meshes with blob files relative to the Project route, ETag and 304, viewer access only.
/// </summary>
public sealed class AssetManifestEndpointTests(ContentTestHost host) : IClassFixture<ContentTestHost>
{
    private const string ManifestRoute = AssetsRoute + "/manifest";

    [Fact]
    public async Task UploadsAppearAsManifestEntries()
    {
        using var session = await host.SignedInClientAsync();
        var png = Png(64, 32);
        using var texture = await UploadAsync(session.Client, NewFileName("png"), png);
        var textureId = (await JsonAsync(texture)).GetProperty("id").GetString()!;
        var glb = Glb(GltfJson(null), new byte[12]);
        using var mesh = await UploadAsync(session.Client, NewFileName("glb"), glb);
        Assert.Equal(201, (int)mesh.StatusCode);
        var meshId = (await JsonAsync(mesh)).GetProperty("id").GetString()!;

        using var answer = await session.Client.GetAsync(new Uri(ManifestRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(200, (int)answer.StatusCode);
        Assert.Equal("application/json", answer.Content.Headers.ContentType?.MediaType);
        var manifest = await JsonAsync(answer);
        Assert.Equal("assetManifest", manifest.GetProperty("type").GetString());
        Assert.Equal(1, manifest.GetProperty("formatVersion").GetInt32());

        var sha = Convert.ToHexStringLower(SHA256.HashData(png));
        var entry = manifest.GetProperty("assets").GetProperty(textureId);
        Assert.Equal("texture", entry.GetProperty("type").GetString());
        Assert.Equal("blobs/sha256-" + sha, entry.GetProperty("file").GetString());
        Assert.Equal("sha256-" + sha, entry.GetProperty("hash").GetString());
        Assert.Equal(png.Length, entry.GetProperty("size").GetInt64());
        Assert.Equal(0, entry.GetProperty("deps").GetArrayLength());
        var meta = entry.GetProperty("meta");
        Assert.Equal("png", meta.GetProperty("format").GetString());
        Assert.Equal(64, meta.GetProperty("width").GetInt32());
        Assert.Equal(32, meta.GetProperty("height").GetInt32());

        var meshEntry = manifest.GetProperty("assets").GetProperty(meshId);
        Assert.Equal("mesh", meshEntry.GetProperty("type").GetString());
        Assert.False(meshEntry.TryGetProperty("meta", out _));

        // The blob route serves the file the entry names, relative to /api/projects/test/.
        using var blob = await session.Client.GetAsync(
            new Uri("/api/projects/test/" + entry.GetProperty("file").GetString(), UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(png, await blob.Content.ReadAsByteArrayAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task TheETagIsTheAnswersHashAnd304WhenItMatches()
    {
        using var session = await host.SignedInClientAsync();
        using var first = await session.Client.GetAsync(new Uri(ManifestRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        var bytes = await first.Content.ReadAsByteArrayAsync(TestContext.Current.CancellationToken);
        var tag = "\"sha256-" + Convert.ToHexStringLower(SHA256.HashData(bytes)) + "\"";
        Assert.Equal(tag, first.Headers.ETag?.Tag);

        using var request = new HttpRequestMessage(HttpMethod.Get, ManifestRoute);
        request.Headers.TryAddWithoutValidation("If-None-Match", tag);
        using var notModified = await session.Client.SendAsync(request, TestContext.Current.CancellationToken);
        Assert.Equal(304, (int)notModified.StatusCode);

        using var upload = await UploadAsync(session.Client, NewFileName("png"), Png(8, 8));
        using var after = await session.Client.GetAsync(new Uri(ManifestRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.NotEqual(tag, after.Headers.ETag?.Tag);
    }

    [Fact]
    public async Task AnonymousRequestsAreRejected()
    {
        using var client = host.CreateClient();
        using var answer = await client.GetAsync(new Uri(ManifestRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(401, (int)answer.StatusCode);
    }

    [Fact]
    public void TheManifestIsCanonicalJsonSortedById()
    {
        var created = DateTimeOffset.UnixEpoch;
        var records = new[]
        {
            new AssetRecord("test", "texture.b", "texture", "image/jpeg", "b.jpg", "bb", 2, 4, 3, null, created),
            new AssetRecord("test", "mesh.a", "mesh", "model/gltf-binary", "a.glb", "aa", 1, null, null, null, created),
        };
        var text = Encoding.UTF8.GetString(AssetManifestEndpoint.ManifestJson(records));
        const string Expected = """
            {
              "type": "assetManifest",
              "formatVersion": 1,
              "importer": 0,
              "assets": {
                "mesh.a": {
                  "deps": [],
                  "file": "blobs/sha256-aa",
                  "hash": "sha256-aa",
                  "size": 1,
                  "type": "mesh"
                },
                "texture.b": {
                  "deps": [],
                  "file": "blobs/sha256-bb",
                  "hash": "sha256-bb",
                  "meta": {
                    "colorSpace": "srgb",
                    "format": "jpg",
                    "height": 3,
                    "mipmaps": true,
                    "width": 4
                  },
                  "size": 2,
                  "type": "texture"
                }
              }
            }

            """;
        Assert.Equal(Expected.ReplaceLineEndings("\n"), text);
        using var parsed = JsonDocument.Parse(text);
        Assert.Equal(JsonValueKind.Object, parsed.RootElement.GetProperty("assets").ValueKind);
    }
}
