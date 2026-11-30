using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Projects;

namespace ToyArtEngine.Server.Assets;

/// <summary>
/// Files mode for uploads (§11.3, SRV-31): a stored upload is also written to
/// <c>&lt;ContentRoot&gt;/source/uploads/&lt;file name&gt;</c> with its Asset Sidecar
/// <c>&lt;file name&gt;.asset.json</c> (<c>assetSidecar</c> v1 as canonical JSON), so
/// <c>deno task assets:import</c> imports it like any artist file and it lands in git.
/// Does nothing in database mode.
/// </summary>
internal sealed class ContentUploadWriter
{
    /// <summary>The content-relative folder of uploaded sources.</summary>
    public const string UploadsFolder = "source/uploads";

    private readonly string? _folder;

    /// <summary>A writer for the server's Project.</summary>
    /// <param name="project">The Project (files mode and its content root).</param>
    public ContentUploadWriter(ProjectContent project)
    {
        ArgumentNullException.ThrowIfNull(project);
        _folder = project.IsFilesMode && project.ContentRoot is not null
            ? Path.Combine(project.ContentRoot, UploadsFolder.Replace('/', Path.DirectorySeparatorChar))
            : null;
    }

    /// <summary>True in files mode.</summary>
    public bool Enabled => _folder is not null;

    /// <summary>
    /// The canonical text of a new Asset Sidecar, as the importer writes one
    /// (<c>{ "type": "assetSidecar", "formatVersion": 1, "asset": … }</c>, no <c>$schema</c>).
    /// </summary>
    /// <param name="assetId">The upload's Asset ID.</param>
    /// <returns>Canonical JSON with the final newline.</returns>
    public static string SidecarText(string assetId) => CanonicalJson.Format(new NormalizedDocument(new Dictionary<string, object?>
    {
        ["type"] = "assetSidecar",
        ["formatVersion"] = 1d,
        ["asset"] = assetId,
    }));

    /// <summary>
    /// False when the upload cannot be written without replacing something: a source file of that name
    /// with other bytes, or a sidecar of that name for another Asset ID (TAE8812).
    /// </summary>
    /// <param name="fileName">The validated file name.</param>
    /// <param name="sha256">Hex SHA-256 of the upload.</param>
    /// <param name="assetId">The upload's Asset ID.</param>
    /// <param name="cancellationToken">Aborts the reads.</param>
    /// <returns>Whether <see cref="WriteAsync"/> may run.</returns>
    public async Task<bool> CanWriteAsync(string fileName, string sha256, string assetId, CancellationToken cancellationToken)
    {
        if (_folder is null)
        {
            return true;
        }

        var source = SourcePath(fileName);
        if (File.Exists(source))
        {
            var bytes = await File.ReadAllBytesAsync(source, cancellationToken).ConfigureAwait(false);
            if (Convert.ToHexStringLower(SHA256.HashData(bytes)) != sha256)
            {
                return false;
            }
        }

        var sidecar = source + ".asset.json";
        if (File.Exists(sidecar))
        {
            try
            {
                using var json = JsonDocument.Parse(await File.ReadAllBytesAsync(sidecar, cancellationToken).ConfigureAwait(false));
                return json.RootElement.ValueKind == JsonValueKind.Object
                    && json.RootElement.TryGetProperty("asset", out var asset)
                    && asset.ValueKind == JsonValueKind.String
                    && asset.GetString() == assetId;
            }
            catch (JsonException)
            {
                return false;
            }
        }

        return true;
    }

    /// <summary>Writes the source file (copied from the stored blob) and its sidecar, atomically each.</summary>
    /// <param name="fileName">The validated file name.</param>
    /// <param name="blobPath">The stored blob to copy.</param>
    /// <param name="assetId">The upload's Asset ID.</param>
    /// <param name="cancellationToken">Aborts the writes.</param>
    /// <returns>A task that completes when both files are in place.</returns>
    public async Task WriteAsync(string fileName, string blobPath, string assetId, CancellationToken cancellationToken)
    {
        if (_folder is null)
        {
            return;
        }

        var source = SourcePath(fileName);
        var bytes = await File.ReadAllBytesAsync(blobPath, cancellationToken).ConfigureAwait(false);
        await FileDocumentStore.WriteAtomicAsync(source, bytes, cancellationToken).ConfigureAwait(false);
        await FileDocumentStore.WriteAtomicAsync(source + ".asset.json", Encoding.UTF8.GetBytes(SidecarText(assetId)), cancellationToken)
            .ConfigureAwait(false);
    }

    /// <summary>Deletes the source file and its sidecar, if present.</summary>
    /// <param name="fileName">The upload's file name.</param>
    public void Delete(string fileName)
    {
        if (_folder is null)
        {
            return;
        }

        var source = SourcePath(fileName);
        File.Delete(source);
        File.Delete(source + ".asset.json");
    }

    /// <summary>The source path of a validated file name (the name rule keeps it inside the folder).</summary>
    private string SourcePath(string fileName)
    {
        if (!UploadValidator.IsValidFileName(fileName))
        {
            throw new ArgumentException("Not a valid upload file name.", nameof(fileName));
        }

        return Path.Combine(_folder!, fileName);
    }
}
