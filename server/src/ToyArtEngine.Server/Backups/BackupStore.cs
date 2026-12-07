using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Assets;

namespace ToyArtEngine.Server.Backups;

/// <summary>What one prune removed.</summary>
/// <param name="Backups">Complete backups beyond <c>Keep</c>.</param>
/// <param name="Incomplete">Folders without a manifest, older than <see cref="BackupStore.IncompleteAge"/>.</param>
/// <param name="Blobs">Shared blobs no kept manifest names.</param>
/// <param name="Unreadable">Backup folders whose manifest exists but cannot be read or names another folder; while any exists no blob is pruned.</param>
internal sealed record PruneResult(int Backups, int Incomplete, int Blobs, int Unreadable);

/// <summary>
/// The backup folder (M17 contract §10.1, ADR 0113): one folder per backup named by its UTC start
/// time, and the shared, content-addressed <c>blobs/</c> folder next to them. Lists, names and prunes
/// backups; it never writes over an existing file and never deletes one of the newest <c>Keep</c>
/// backups (invariant I4).
/// </summary>
internal sealed partial class BackupStore
{
    /// <summary>The shared blob folder's name inside the backup folder.</summary>
    public const string BlobFolderName = "blobs";

    /// <summary>How old a folder without a manifest must be before a prune deletes it.</summary>
    public static readonly TimeSpan IncompleteAge = TimeSpan.FromHours(1);

    private const string NameFormat = "yyyy-MM-dd'T'HH-mm-ss'Z'";

    /// <summary>The store at <c>ToyArt:Backups:Directory</c>, resolved against the content root.</summary>
    /// <param name="options">The engine options.</param>
    /// <param name="environment">The host environment (content root).</param>
    public BackupStore(IOptions<ToyArtOptions> options, IHostEnvironment environment)
        : this(Path.Combine(environment.ContentRootPath, options.Value.Backups.Directory))
    {
    }

    /// <summary>A store at an explicit folder (tests and tools).</summary>
    /// <param name="root">The backup folder; it is created on the first backup.</param>
    public BackupStore(string root)
    {
        Root = Path.GetFullPath(root);
    }

    /// <summary>The absolute backup folder.</summary>
    public string Root { get; }

    /// <summary>The absolute shared blob folder.</summary>
    public string BlobFolder => Path.Combine(Root, BlobFolderName);

    /// <summary>The folder name of a backup started at <paramref name="time"/>: UTC, colons replaced.</summary>
    /// <param name="time">The start time.</param>
    /// <returns>E.g. <c>2026-12-07T06-00-00Z</c>.</returns>
    public static string NameOf(DateTimeOffset time) => time.UtcDateTime.ToString(NameFormat, CultureInfo.InvariantCulture);

    /// <summary>The shared copy of a blob in a backup folder layout rooted at <paramref name="blobFolder"/>.</summary>
    /// <param name="blobFolder">A shared blob folder.</param>
    /// <param name="sha256">Lower-case hex SHA-256.</param>
    /// <returns><c>&lt;blobFolder&gt;/&lt;sha256[0..2]&gt;/&lt;sha256&gt;</c>.</returns>
    public static string BlobPath(string blobFolder, string sha256)
    {
        if (!BlobStore.IsSha256Hex(sha256))
        {
            throw new ArgumentException("Not a lower-case hex SHA-256.", nameof(sha256));
        }

        return Path.Combine(blobFolder, sha256[..2], sha256);
    }

    /// <summary>Creates the folder of a new backup, with a suffix <c>-2</c>, <c>-3</c>, … when the name is taken.</summary>
    /// <param name="time">The start time.</param>
    /// <returns>The folder name and its absolute path.</returns>
    public (string Name, string Folder) CreateFolder(DateTimeOffset time)
    {
        Directory.CreateDirectory(Root);
        var baseName = NameOf(time);
        for (var attempt = 1; ; attempt++)
        {
            var name = attempt == 1 ? baseName : baseName + "-" + attempt.ToString(CultureInfo.InvariantCulture);
            var folder = Path.Combine(Root, name);
            if (!Directory.Exists(folder))
            {
                Directory.CreateDirectory(folder);
                return (name, folder);
            }
        }
    }

    /// <summary>Every complete backup (a folder with a readable manifest), newest first.</summary>
    /// <returns>The manifests.</returns>
    public IReadOnlyList<BackupManifest> List() => ListFolders().Complete.Select(backup => backup.Manifest).ToArray();

    /// <summary>The manifest of a backup folder, or null when it is missing, unreadable or of another format.</summary>
    /// <param name="folder">A backup folder.</param>
    /// <returns>The manifest, or null (an incomplete backup).</returns>
    public static BackupManifest? ReadManifest(string folder)
    {
        try
        {
            var bytes = File.ReadAllBytes(Path.Combine(folder, BackupManifest.FileName));
            var manifest = JsonSerializer.Deserialize(bytes, BackupJsonContext.Default.BackupManifest);
            return manifest is { FormatVersion: BackupManifest.CurrentFormatVersion, Name: not null, DatabaseSha256: not null, Blobs: not null }
                ? manifest
                : null;
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException)
        {
            return null;
        }
    }

    /// <summary>Writes the manifest of a backup folder through a temp file and a rename (the last step of a backup).</summary>
    /// <param name="folder">The backup folder.</param>
    /// <param name="manifest">The manifest.</param>
    /// <param name="cancellationToken">Aborts the write.</param>
    /// <returns>A task that completes when the manifest is in place.</returns>
    public static async Task WriteManifestAsync(string folder, BackupManifest manifest, CancellationToken cancellationToken)
    {
        var path = Path.Combine(folder, BackupManifest.FileName);
        var temp = path + ".tmp";
        var bytes = JsonSerializer.SerializeToUtf8Bytes(manifest, BackupJsonContext.Default.BackupManifest);
        await File.WriteAllBytesAsync(temp, [.. bytes, (byte)'\n'], cancellationToken).ConfigureAwait(false);
        File.Move(temp, path, overwrite: false);
    }

    /// <summary>
    /// Deletes complete backups beyond the newest <paramref name="keep"/>, incomplete folders older than
    /// <see cref="IncompleteAge"/>, and then every shared blob that no kept manifest names (skipped while a
    /// backup folder has a manifest that cannot be read). Folders whose names are not backup names are left alone.
    /// </summary>
    /// <param name="keep">How many complete backups stay (at least 1).</param>
    /// <param name="now">The current time (the age of incomplete folders comes from their names).</param>
    /// <returns>What was removed.</returns>
    public PruneResult Prune(int keep, DateTimeOffset now)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(keep, 1);
        var (complete, unreadable) = ListFolders();
        var kept = complete.Take(keep).ToArray();
        foreach (var backup in complete.Skip(keep))
        {
            Directory.Delete(backup.Folder, recursive: true); // The folder that was listed, never a path from its manifest.
        }

        var incomplete = 0;
        var completeFolders = complete.Select(backup => backup.Folder).ToHashSet(StringComparer.Ordinal);
        foreach (var folder in Directory.Exists(Root) ? Directory.EnumerateDirectories(Root).ToArray() : [])
        {
            var name = Path.GetFileName(folder);
            if (!completeFolders.Contains(folder) && TimeOf(name) is { } started && now - started > IncompleteAge
                && !File.Exists(Path.Combine(folder, BackupManifest.FileName)))
            {
                Directory.Delete(folder, recursive: true);
                incomplete++;
            }
        }

        // A folder whose manifest exists but cannot be read now (a sharing violation, another format
        // version) may be a backup among the newest Keep: its blobs are unknown, so none are pruned (I4).
        var blobs = unreadable == 0 ? PruneBlobs(kept.Select(backup => backup.Manifest).ToArray()) : 0;
        return new PruneResult(complete.Count - kept.Length, incomplete, blobs, unreadable);
    }

    /// <summary>True for a folder name this store writes.</summary>
    /// <param name="name">A folder name.</param>
    /// <returns>Whether it is a backup name (with an optional collision suffix).</returns>
    public static bool IsBackupName(string name) => TimeOf(name) is not null;

    /// <summary>The start time encoded in a backup folder name, or null when it is not one.</summary>
    private static DateTimeOffset? TimeOf(string name)
    {
        var match = BackupNamePattern().Match(name);
        return match.Success && DateTimeOffset.TryParseExact(
            match.Groups["time"].Value, NameFormat, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var time)
            ? time
            : null;
    }

    /// <summary>
    /// The backup-named folders: those with a readable manifest whose <c>name</c> is the folder's own
    /// name (newest first), and the number whose manifest file exists but cannot be read or names
    /// another folder (a copied or foreign folder is never listed, so never deleted through its name).
    /// </summary>
    private (IReadOnlyList<(string Folder, BackupManifest Manifest)> Complete, int Unreadable) ListFolders()
    {
        if (!Directory.Exists(Root))
        {
            return ([], 0);
        }

        var complete = new List<(string Folder, BackupManifest Manifest)>();
        var unreadable = 0;
        foreach (var folder in Directory.EnumerateDirectories(Root).Where(folder => IsBackupName(Path.GetFileName(folder))))
        {
            if (ReadManifest(folder) is { } manifest && string.Equals(manifest.Name, Path.GetFileName(folder), StringComparison.Ordinal))
            {
                complete.Add((folder, manifest));
            }
            else if (File.Exists(Path.Combine(folder, BackupManifest.FileName)))
            {
                unreadable++;
            }
        }

        return (complete
            .OrderByDescending(backup => backup.Manifest.CreatedAt)
            .ThenByDescending(backup => backup.Manifest.Name, StringComparer.Ordinal)
            .ToArray(), unreadable);
    }

    private int PruneBlobs(IReadOnlyList<BackupManifest> kept)
    {
        if (!Directory.Exists(BlobFolder))
        {
            return 0;
        }

        var named = kept.SelectMany(manifest => manifest.Blobs).ToHashSet(StringComparer.Ordinal);
        var removed = 0;
        foreach (var file in Directory.EnumerateFiles(BlobFolder, "*", SearchOption.AllDirectories).ToArray())
        {
            if (!named.Contains(Path.GetFileName(file)))
            {
                File.Delete(file);
                removed++;
            }
        }

        foreach (var folder in Directory.EnumerateDirectories(BlobFolder).ToArray())
        {
            if (!Directory.EnumerateFileSystemEntries(folder).Any())
            {
                Directory.Delete(folder);
            }
        }

        return removed;
    }

    [GeneratedRegex("^(?<time>[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z)(-[0-9]+)?$")]
    private static partial Regex BackupNamePattern();
}
