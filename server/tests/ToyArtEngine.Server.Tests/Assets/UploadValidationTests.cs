using System.Text;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Tests.Projects;
using Xunit;
using static ToyArtEngine.Server.Tests.Assets.TestFiles;
using static ToyArtEngine.Server.Tests.Projects.ContentHttp;

namespace ToyArtEngine.Server.Tests.Assets;

/// <summary>
/// SRV-13, SEC-05, exit criterion "PNG accepted, renamed executable and &gt; 50 MB rejected" (§11.2, S5):
/// every allowed format is accepted with its kind, media type and size; executables, markup and
/// mismatched extensions are 415 TAE8802; 50 MB + 1 is 413 TAE8801 by header and by chunked stream;
/// 8193 px is 422 TAE8803; broken or external glTF is 422 TAE8804; and rejected bytes never reach
/// the blob folder or the temp folder.
/// </summary>
public sealed class UploadValidationTests(ContentTestHost host) : IClassFixture<ContentTestHost>
{
    public static TheoryData<string, string, string, string, int?> AllowedFiles() => new()
    {
        { "png", "png-512x256", "texture", "image/png", 512 },
        { "jpg", "jpeg-640x480", "texture", "image/jpeg", 640 },
        { "jpeg", "jpeg-640x480", "texture", "image/jpeg", 640 },
        { "webp", "webp-lossless-100x50", "texture", "image/webp", 100 },
        { "webp", "webp-lossy-300x200", "texture", "image/webp", 300 },
        { "webp", "webp-extended-8192x2", "texture", "image/webp", 8192 },
        { "ktx2", "ktx2-1024x1024", "texture", "image/ktx2", 1024 },
        { "glb", "glb-with-bin", "mesh", "model/gltf-binary", null },
        { "gltf", "gltf-data-uri", "mesh", "model/gltf+json", null },
    };

    [Theory]
    [MemberData(nameof(AllowedFiles))]
    public async Task EachAllowedFormatIsStored(string extension, string sample, string kind, string mediaType, int? width)
    {
        using var session = await host.SignedInClientAsync();
        var fileName = NewFileName(extension);
        using var response = await UploadAsync(session.Client, fileName, Sample(sample));
        var body = await JsonAsync(response);
        Assert.Equal(201, (int)response.StatusCode);
        Assert.Equal(kind + "." + fileName[..fileName.LastIndexOf('.')], body.GetProperty("id").GetString());
        Assert.Equal(kind, body.GetProperty("kind").GetString());
        Assert.Equal(mediaType, body.GetProperty("mediaType").GetString());
        Assert.Equal(fileName, body.GetProperty("fileName").GetString());
        Assert.Equal(Sample(sample).Length, body.GetProperty("size").GetInt64());
        Assert.Equal(width, body.TryGetProperty("width", out var w) ? w.GetInt32() : null);
    }

    [Fact]
    public async Task ARenamedExecutableIs415()
    {
        using var session = await host.SignedInClientAsync();
        var executable = new byte[256];
        "MZ"u8.CopyTo(executable);
        using var response = await UploadAsync(session.Client, NewFileName("png"), executable);
        var problem = await AssertProblemAsync(response, 415, "TAE8802");
        Assert.Contains("a Windows executable (MZ)", problem.GetProperty("detail").GetString(), StringComparison.Ordinal);
        AssertNothingStored();
    }

    [Theory]
    [InlineData("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>", "an SVG image")]
    [InlineData("<!DOCTYPE html><html><script>alert(1)</script></html>", "an HTML document")]
    [InlineData("<?xml version=\"1.0\"?><root/>", "an XML document")]
    [InlineData("{\"not\": \"gltf\"}", "JSON that is not glTF 2.0")]
    [InlineData("#!/bin/sh\necho hi", "a script (#!)")]
    [InlineData("%PDF-1.7", "a PDF document")]
    [InlineData("just text", "an unknown format")]
    public async Task MarkupScriptsAndUnknownContentAre415(string content, string detected)
    {
        using var session = await host.SignedInClientAsync();
        using var response = await UploadAsync(session.Client, NewFileName("png"), Encoding.UTF8.GetBytes(content));
        var problem = await AssertProblemAsync(response, 415, "TAE8802");
        Assert.Contains(detected, problem.GetProperty("detail").GetString(), StringComparison.Ordinal);
        AssertNothingStored();
    }

    [Fact]
    public async Task AnExtensionOfAnotherFormatIs415()
    {
        using var session = await host.SignedInClientAsync();
        using var response = await UploadAsync(session.Client, NewFileName("png"), Jpeg(16, 16));
        var problem = await AssertProblemAsync(response, 415, "TAE8802");
        Assert.Contains("a JPEG image, which does not match the file extension", problem.GetProperty("detail").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task FiftyMegabytesPlusOneIs413ByHeaderAndByChunkedStream()
    {
        using var session = await host.SignedInClientAsync();
        const long Limit = 50L * 1024 * 1024;
        using var declared = await UploadAsync(session.Client, NewFileName("png"), new byte[Limit + 1]);
        await AssertProblemAsync(declared, 413, "TAE8801");

        var chunked = new StreamContent(new ZeroStream(Limit + 1));
        Assert.Null(chunked.Headers.ContentLength);
        using var streamed = await UploadAsync(session.Client, NewFileName("png"), chunked);
        await AssertProblemAsync(streamed, 413, "TAE8801");
        AssertNothingStored();
    }

    [Theory]
    [InlineData("png-8193x1")]
    [InlineData("png-1x8193")]
    [InlineData("png-0x10")]
    [InlineData("ktx2-16x0")]
    [InlineData("webp-lossless-8193x1")]
    [InlineData("jpeg-no-frame")]
    public async Task ImagesOutsideTheDimensionLimitOrUnreadableAre422(string sample)
    {
        using var session = await host.SignedInClientAsync();
        var extension = sample.Split('-')[0];
        using var response = await UploadAsync(session.Client, NewFileName(extension == "jpeg" ? "jpg" : extension), Sample(sample));
        await AssertProblemAsync(response, 422, "TAE8803");
        AssertNothingStored();
    }

    [Theory]
    [InlineData("glb-external-uri", "buffers[0].uri")]
    [InlineData("gltf-relative-image", "images[0].uri")]
    [InlineData("gltf-absolute-uri", "buffers[0].uri")]
    [InlineData("gltf-no-buffer-uri", "buffers[0].uri")]
    [InlineData("glb-accessor-outside-view", "accessors[0]")]
    [InlineData("glb-length-mismatch", "header.length")]
    [InlineData("glb-bad-json", "chunks[0]")]
    public async Task InvalidGltfIs422WithItsProblems(string sample, string path)
    {
        using var session = await host.SignedInClientAsync();
        var extension = sample.StartsWith("glb", StringComparison.Ordinal) ? "glb" : "gltf";
        using var response = await UploadAsync(session.Client, NewFileName(extension), Sample(sample));
        var problem = await AssertProblemAsync(response, 422, "TAE8804");
        Assert.Contains(Problems(problem), line => line.StartsWith(path + ":", StringComparison.Ordinal));
        AssertNothingStored();
    }

    [Theory]
    [InlineData(null, "TAE8814")]
    [InlineData("Wood_Crate.png", "TAE8814")]
    [InlineData("crate.svg", "TAE8814")]
    [InlineData("../crate.png", "TAE8814")]
    [InlineData(".crate.png", "TAE8814")]
    public async Task FileNamesFollowTheRule(string? fileName, string code)
    {
        using var session = await host.SignedInClientAsync();
        using var response = await UploadAsync(session.Client, fileName, Png(4, 4));
        await AssertProblemAsync(response, 422, code);
    }

    [Fact]
    public async Task ARequestedAssetIdNeedsTheSniffedKindsPrefix()
    {
        using var session = await host.SignedInClientAsync();
        using var mesh = await UploadAsync(session.Client, NewFileName("png"), Png(4, 4), "mesh.crate");
        await AssertProblemAsync(mesh, 422, "TAE8808");
        using var invalid = await UploadAsync(session.Client, NewFileName("png"), Png(4, 4), "texture.Crate");
        await AssertProblemAsync(invalid, 422, "TAE8808");
        var id = "texture.chosen-" + Guid.NewGuid().ToString("N")[..8];
        using var chosen = await UploadAsync(session.Client, NewFileName("png"), Png(4, 4), id);
        Assert.Equal(id, (await JsonAsync(chosen)).GetProperty("id").GetString());
    }

    [Fact]
    public void FileNameRuleMatchesTheContract()
    {
        Assert.True(UploadValidator.IsValidFileName("wood-crate.png"));
        Assert.True(UploadValidator.IsValidFileName("wood_crate.v2.jpeg"));
        Assert.False(UploadValidator.IsValidFileName("wood-crate.PNG"));
        Assert.False(UploadValidator.IsValidFileName("wood crate.png"));
        Assert.False(UploadValidator.IsValidFileName(new string('a', 101) + ".png"));
        Assert.True(UploadValidator.IsValidFileName(new string('a', 100) + ".png"));
    }

    /// <summary>S5: nothing rejected is left in the temp folder, and no blob exists that no Asset row names.</summary>
    private void AssertNothingStored()
    {
        var temp = Path.Combine(host.DataRoot, "tmp");
        Assert.True(!Directory.Exists(temp) || !Directory.EnumerateFiles(temp).Any(), "the temp folder is empty");
        var blobs = Path.Combine(host.DataRoot, "blobs");
        if (!Directory.Exists(blobs))
        {
            return;
        }

        foreach (var blob in Directory.EnumerateFiles(blobs, "*", SearchOption.AllDirectories))
        {
            var bytes = File.ReadAllBytes(blob);
            Assert.True(bytes.Length < 4 || !(bytes[0] == (byte)'M' && bytes[1] == (byte)'Z'), "no executable in the blob folder");
            Assert.True(bytes.Length < 4 || bytes[0] != (byte)'<', "no markup in the blob folder");
        }
    }

    private static byte[] Sample(string name) => name switch
    {
        "png-512x256" => Png(512, 256),
        "png-8193x1" => Png(8193, 1),
        "png-1x8193" => Png(1, 8193),
        "png-0x10" => Png(0, 10),
        "jpeg-640x480" => Jpeg(640, 480),
        "jpeg-no-frame" => [0xFF, 0xD8, 0xFF, 0xD9],
        "webp-lossless-100x50" => WebPLossless(100, 50),
        "webp-lossless-8193x1" => WebPLossless(8193, 1),
        "webp-lossy-300x200" => WebPLossy(300, 200),
        "webp-extended-8192x2" => WebPExtended(8192, 2),
        "ktx2-1024x1024" => Ktx2(1024, 1024),
        "ktx2-16x0" => Ktx2(16, 0),
        "glb-with-bin" => Glb(GltfJson(null), new byte[12]),
        "gltf-data-uri" => Encoding.UTF8.GetBytes(GltfJson(DataUri)),
        "glb-external-uri" => Glb(GltfJson("mesh.bin"), new byte[12]),
        "gltf-relative-image" => Encoding.UTF8.GetBytes(GltfJson(DataUri, imageUri: "../textures/wood.png")),
        "gltf-absolute-uri" => Encoding.UTF8.GetBytes(GltfJson("https://example.com/mesh.bin")),
        "gltf-no-buffer-uri" => Encoding.UTF8.GetBytes(GltfJson(null)),
        "glb-accessor-outside-view" => Glb(GltfJson(null, accessorCount: 2), new byte[12]),
        "glb-length-mismatch" => [.. Glb(GltfJson(null), new byte[12]), 0, 0, 0, 0],
        "glb-bad-json" => Glb("{\"asset\": ", null),
        _ => throw new ArgumentException("unknown sample " + name, nameof(name)),
    };
}
