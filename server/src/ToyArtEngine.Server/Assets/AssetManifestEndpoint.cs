using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Assets;

/// <summary>
/// <c>GET /api/projects/{projectId}/assets/manifest</c> (M08 §14.2): an <c>assetManifest</c> Data
/// Document of the uploaded textures and meshes, so a Game loads uploads after a reload without
/// <c>assets:import</c>. Each entry's <c>file</c> is <c>blobs/sha256-&lt;hex&gt;</c>, relative to
/// <c>/api/projects/{projectId}/</c> (the content-addressed blob route). The ETag is the SHA-256 of
/// the answer; a matching <c>If-None-Match</c> answers 304.
/// </summary>
internal static class AssetManifestEndpoint
{
    /// <summary>The route below the Project prefix.</summary>
    public const string Route = ProjectRequests.RoutePrefix + "/assets/manifest";

    /// <summary>The importer version written into the manifest (uploads are not imported).</summary>
    private const int Importer = 0;

    /// <summary>Maps the route (ProjectViewer). Called by MapToyArtEngine before the Asset routes.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        endpoints.MapGet(Route, ProjectRequests.Handle(GetAsync)).RequireAuthorization(ToyArtPolicies.ProjectViewer);
    }

    /// <summary>The manifest bytes of these Assets: canonical JSON (2-space indent, sorted ids, trailing newline).</summary>
    /// <param name="assets">The uploaded Assets of the Project.</param>
    /// <returns>UTF-8 JSON.</returns>
    public static byte[] ManifestJson(IEnumerable<AssetRecord> assets)
    {
        ArgumentNullException.ThrowIfNull(assets);
        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer, new JsonWriterOptions { Indented = true, IndentSize = 2, NewLine = "\n" }))
        {
            writer.WriteStartObject();
            writer.WriteString("type", "assetManifest");
            writer.WriteNumber("formatVersion", 1);
            writer.WriteNumber("importer", Importer);
            writer.WriteStartObject("assets");
            foreach (var asset in assets.OrderBy(asset => asset.AssetId, StringComparer.Ordinal))
            {
                WriteEntry(writer, asset);
            }

            writer.WriteEndObject();
            writer.WriteEndObject();
        }

        buffer.WriteByte((byte)'\n');
        return buffer.ToArray();
    }

    private static async Task GetAsync(HttpContext context, ProjectContent project)
    {
        var assets = await context.RequestServices.GetRequiredService<AssetRepository>()
            .ListAsync(project.ProjectId, context.RequestAborted).ConfigureAwait(false);
        var bytes = ManifestJson(assets);
        var tag = "sha256-" + Convert.ToHexStringLower(SHA256.HashData(bytes));
        context.Response.Headers.ETag = ProjectRequests.Quote(tag);
        context.Response.Headers.CacheControl = "private, no-cache";
        if (ProjectRequests.Unquote(context.Request.Headers.IfNoneMatch) == tag)
        {
            context.Response.StatusCode = StatusCodes.Status304NotModified;
            return;
        }

        context.Response.ContentType = "application/json; charset=utf-8";
        context.Response.ContentLength = bytes.Length;
        await context.Response.Body.WriteAsync(bytes, context.RequestAborted).ConfigureAwait(false);
    }

    /// <summary>One entry, keys in canonical (sorted) order.</summary>
    private static void WriteEntry(Utf8JsonWriter writer, AssetRecord asset)
    {
        writer.WriteStartObject(asset.AssetId);
        writer.WriteStartArray("deps");
        writer.WriteEndArray();
        writer.WriteString("file", "blobs/sha256-" + asset.Sha256);
        writer.WriteString("hash", "sha256-" + asset.Sha256);
        var textureFormat = TextureFormatOf(asset.MediaType);
        if (asset.Kind == UploadFormatInfo.Texture && textureFormat is not null)
        {
            writer.WriteStartObject("meta");
            writer.WriteString("colorSpace", "srgb");
            writer.WriteString("format", textureFormat);
            writer.WriteNumber("height", asset.Height ?? 1);
            writer.WriteBoolean("mipmaps", true);
            writer.WriteNumber("width", asset.Width ?? 1);
            writer.WriteEndObject();
        }

        writer.WriteNumber("size", asset.Size);
        writer.WriteString("type", asset.Kind);
        writer.WriteEndObject();
    }

    /// <summary>The manifest's <c>meta.format</c> of a stored texture media type, or null.</summary>
    private static string? TextureFormatOf(string mediaType) => mediaType switch
    {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        "image/ktx2" => "ktx2-uastc",
        _ => null,
    };
}
