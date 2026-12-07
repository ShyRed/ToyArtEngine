using System.IO.Compression;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Tests.Assets;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects.Archive;

/// <summary>Builds Project Archives entry by entry, so tests can produce valid ones and break exactly one rule.</summary>
internal static class ArchiveFiles
{
    /// <summary>The admin export route of the test Project.</summary>
    public const string ExportRoute = "/api/admin/projects/test/export";

    /// <summary>The admin import route of the test Project.</summary>
    public const string ImportRoute = "/api/admin/projects/test/import";

    /// <summary>The canonical text of a small Level, as UTF-8.</summary>
    public static byte[] CanonicalLevel(string id, int value)
    {
        var validation = DocumentValidation.Validate(Encoding.UTF8.GetBytes(ContentHttp.LevelBody(id, value)), id, DocumentLimits.Default);
        return Encoding.UTF8.GetBytes(validation.Document!.Text);
    }

    /// <summary>Lower-case hex SHA-256.</summary>
    public static string Sha256(byte[] bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes));

    /// <summary>A valid archive's entries: the given documents and PNG Assets (record id → bytes), manifest first.</summary>
    public static List<(string Name, byte[] Bytes)> Entries(IReadOnlyDictionary<string, byte[]> documents, IReadOnlyDictionary<string, byte[]> pngs)
    {
        var entries = new List<(string Name, byte[] Bytes)> { ("toyart-project.json", Manifest(documents, pngs.Values)) };
        entries.AddRange(documents.OrderBy(pair => pair.Key, StringComparer.Ordinal).Select(pair => ("documents/" + pair.Key + ".json", pair.Value)));
        entries.Add(("assets.json", AssetsJson(pngs)));
        entries.AddRange(pngs.Values.DistinctBy(Sha256).Select(bytes => ("blobs/" + Sha256(bytes), bytes)));
        return entries;
    }

    /// <summary><c>toyart-project.json</c> listing these documents and blobs.</summary>
    public static byte[] Manifest(IReadOnlyDictionary<string, byte[]> documents, IEnumerable<byte[]> blobs)
    {
        var manifest = new JsonObject
        {
            ["formatVersion"] = 1,
            ["projectId"] = "test",
            ["engineVersion"] = "0.1.0",
            ["exportedAt"] = "2026-12-07T00:00:00+00:00",
            ["documents"] = new JsonArray([.. documents.Select(pair => (JsonNode)new JsonObject { ["assetId"] = pair.Key, ["sha256"] = Sha256(pair.Value) })]),
            ["blobs"] = new JsonArray([.. blobs.DistinctBy(Sha256).Select(bytes => (JsonNode)new JsonObject { ["sha256"] = Sha256(bytes), ["size"] = bytes.Length })]),
        };
        return Encoding.UTF8.GetBytes(manifest.ToJsonString());
    }

    /// <summary><c>assets.json</c> with one PNG texture record per entry.</summary>
    public static byte[] AssetsJson(IReadOnlyDictionary<string, byte[]> pngs) =>
        AssetsJson(pngs.OrderBy(pair => pair.Key, StringComparer.Ordinal).Select(pair => PngRecord(pair.Key, pair.Value)));

    /// <summary><c>assets.json</c> with these records.</summary>
    public static byte[] AssetsJson(IEnumerable<JsonObject> records) =>
        Encoding.UTF8.GetBytes(new JsonObject { ["assets"] = new JsonArray([.. records]) }.ToJsonString());

    /// <summary>The record of a PNG texture as an export writes it (file name from the id, size from the PNG header).</summary>
    public static JsonObject PngRecord(string id, byte[] bytes, string? fileName = null) => new()
    {
        ["id"] = id,
        ["kind"] = "texture",
        ["mediaType"] = "image/png",
        ["fileName"] = fileName ?? id["texture.".Length..] + ".png",
        ["sha256"] = Sha256(bytes),
        ["size"] = bytes.Length,
        ["width"] = System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(bytes.AsSpan(16)),
        ["height"] = System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(bytes.AsSpan(20)),
        ["createdAt"] = "2026-12-07T00:00:00+00:00",
    };

    /// <summary>A zip of these entries, in order.</summary>
    public static byte[] Zip(IEnumerable<(string Name, byte[] Bytes)> entries)
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, bytes) in entries)
            {
                using var stream = zip.CreateEntry(name, CompressionLevel.Optimal).Open();
                stream.Write(bytes);
            }
        }

        return buffer.ToArray();
    }

    /// <summary><c>POST</c> an archive to the import route.</summary>
    public static async Task<HttpResponseMessage> ImportAsync(HttpClient client, byte[] zip, string? mode = null)
    {
        using var content = new ByteArrayContent(zip);
        content.Headers.ContentType = new MediaTypeHeaderValue("application/zip");
        var route = mode is null ? ImportRoute : ImportRoute + "?mode=" + mode;
        return await client.PostAsync(new Uri(route, UriKind.Relative), content, TestContext.Current.CancellationToken);
    }

    /// <summary><c>GET</c> the export of the test Project.</summary>
    public static async Task<byte[]> ExportAsync(HttpClient client)
    {
        using var response = await client.GetAsync(new Uri(ExportRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        Assert.Equal(200, (int)response.StatusCode);
        Assert.Equal("application/zip", response.Content.Headers.ContentType?.MediaType);
        return await response.Content.ReadAsByteArrayAsync(TestContext.Current.CancellationToken);
    }

    /// <summary>A PNG Asset's bytes that differ per call.</summary>
    public static byte[] Png(uint width) => TestFiles.Png(width, 8);
}
