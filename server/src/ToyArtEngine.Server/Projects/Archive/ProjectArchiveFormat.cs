using System.Text.Json;
using System.Text.Json.Serialization;
using ToyArtEngine.Server.Assets;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>
/// The Project Archive zip, format version 1 (M17 contract §11.1, ADR 0115): <c>toyart-project.json</c>,
/// <c>documents/&lt;assetId&gt;.json</c>, <c>assets.json</c> and <c>blobs/&lt;sha256&gt;</c>, written in that
/// order with sorted names and one fixed timestamp.
/// </summary>
internal static class ProjectArchiveFormat
{
    /// <summary>The only format version this server writes and reads.</summary>
    public const int FormatVersion = 1;

    /// <summary>The manifest entry.</summary>
    public const string ManifestEntry = "toyart-project.json";

    /// <summary>The Asset records entry.</summary>
    public const string AssetsEntry = "assets.json";

    /// <summary>The folder of document entries, with its slash.</summary>
    public const string DocumentsFolder = "documents/";

    /// <summary>The folder of blob entries, with its slash.</summary>
    public const string BlobsFolder = "blobs/";

    /// <summary>The file name suffix of a document entry.</summary>
    public const string DocumentSuffix = ".json";

    /// <summary>Most entries an import reads (TUNED).</summary>
    public const int MaxEntries = 100_000;

    /// <summary>Total uncompressed size an import reads, as a multiple of <c>Admin:MaxImportBytes</c> (zip bomb guard, TUNED).</summary>
    public const int MaxExpansion = 4;

    /// <summary>
    /// Largest <c>toyart-project.json</c> and <c>assets.json</c> an import reads into memory, whatever
    /// <c>Admin:MaxImportBytes</c> is: 64 MiB holds the index of <see cref="MaxEntries"/> entries many times over (TUNED).
    /// </summary>
    public const long MaxIndexBytes = 64L << 20;

    /// <summary>The media type of an archive.</summary>
    public const string MediaType = "application/zip";

    /// <summary>The entry name of a document.</summary>
    /// <param name="assetId">The document's Asset ID.</param>
    /// <returns><c>documents/&lt;assetId&gt;.json</c>.</returns>
    public static string DocumentEntry(string assetId) => DocumentsFolder + assetId + DocumentSuffix;

    /// <summary>The entry name of a blob.</summary>
    /// <param name="sha256">Lower-case hex SHA-256.</param>
    /// <returns><c>blobs/&lt;sha256&gt;</c>.</returns>
    public static string BlobEntry(string sha256) => BlobsFolder + sha256;

    /// <summary>The download file name: <c>&lt;projectId&gt;-&lt;yyyyMMdd-HHmmss&gt;.toyart.zip</c>.</summary>
    /// <param name="projectId">The Project id.</param>
    /// <param name="exportedAt">The export time.</param>
    /// <returns>The file name.</returns>
    public static string FileName(string projectId, DateTimeOffset exportedAt) =>
        projectId + "-" + exportedAt.UtcDateTime.ToString("yyyyMMdd-HHmmss", System.Globalization.CultureInfo.InvariantCulture) + ".toyart.zip";
}

/// <summary><c>toyart-project.json</c>: what the archive holds, with hashes.</summary>
/// <param name="FormatVersion">Always <see cref="ProjectArchiveFormat.FormatVersion"/>.</param>
/// <param name="ProjectId">The exported Project.</param>
/// <param name="EngineVersion">The exporting engine's version.</param>
/// <param name="ExportedAt">The export time (also every entry's timestamp).</param>
/// <param name="Documents">Every document entry, sorted by Asset ID.</param>
/// <param name="Blobs">Every blob entry, sorted by hash.</param>
internal sealed record ProjectArchiveManifest(
    int FormatVersion,
    string ProjectId,
    string EngineVersion,
    DateTimeOffset ExportedAt,
    IReadOnlyList<ArchivedDocument> Documents,
    IReadOnlyList<ArchivedBlob> Blobs);

/// <summary>A document of the manifest.</summary>
/// <param name="AssetId">The Asset ID (<c>documents/&lt;assetId&gt;.json</c>).</param>
/// <param name="Sha256">Lower-case hex SHA-256 of the entry's bytes.</param>
internal sealed record ArchivedDocument(string AssetId, string Sha256);

/// <summary>A blob of the manifest.</summary>
/// <param name="Sha256">Lower-case hex SHA-256 (the entry name).</param>
/// <param name="Size">The entry's size in bytes.</param>
internal sealed record ArchivedBlob(string Sha256, long Size);

/// <summary>What an import did (M17 contract §11.3).</summary>
/// <param name="Documents">Document counts.</param>
/// <param name="Assets">Asset record counts.</param>
internal sealed record ImportResultDto(ImportedDocuments Documents, ImportedAssets Assets);

/// <summary>Documents an import created, updated, deleted (replace mode) or left unchanged.</summary>
/// <param name="Created">New documents.</param>
/// <param name="Updated">Documents with new text.</param>
/// <param name="Deleted">Documents the archive lacks (replace mode).</param>
/// <param name="Unchanged">Documents whose canonical text was already current.</param>
internal sealed record ImportedDocuments(int Created, int Updated, int Deleted, int Unchanged);

/// <summary>Asset records an import added, updated or left unchanged (records deleted in replace mode are not counted).</summary>
/// <param name="Added">New Asset records.</param>
/// <param name="Updated">Changed Asset records.</param>
/// <param name="Unchanged">Equal Asset records.</param>
internal sealed record ImportedAssets(int Added, int Updated, int Unchanged);

/// <summary>Source-generated JSON metadata of the archive files and answers (camelCase, 2-space indent, Native AOT safe).</summary>
[JsonSourceGenerationOptions(JsonSerializerDefaults.Web, WriteIndented = true, IndentSize = 2, NewLine = "\n")]
[JsonSerializable(typeof(ProjectArchiveManifest))]
[JsonSerializable(typeof(AssetListResponse))]
[JsonSerializable(typeof(ImportResultDto))]
internal sealed partial class ProjectArchiveJsonContext : JsonSerializerContext;
