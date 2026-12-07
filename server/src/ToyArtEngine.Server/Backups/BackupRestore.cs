using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Backups;

/// <summary>
/// Restores <c>ToyArt:Backups:RestoreFrom</c> at startup, before migrations (M17 contract §10.3, ADR 0113):
/// only into a server without a database file. It copies the snapshot after checking its hash, then
/// every blob the manifest names into the blob store, each verified; any failure removes the copied
/// database again, so the next start can retry. Migrations then bring an older backup forward.
/// </summary>
internal static partial class BackupRestore
{
    /// <summary>Runs the restore when <c>Backups:RestoreFrom</c> is set. Called by MapToyArtEngine before migrations.</summary>
    /// <param name="services">The application's services.</param>
    /// <exception cref="ToyArtException">TAE8517 when the backup cannot be restored (startup stops).</exception>
    public static void RunBeforeMigrations(IServiceProvider services)
    {
        ArgumentNullException.ThrowIfNull(services);
        var options = services.GetRequiredService<IOptions<ToyArtOptions>>().Value.Backups;
        if (string.IsNullOrWhiteSpace(options.RestoreFrom))
        {
            return;
        }

        var environment = services.GetRequiredService<IHostEnvironment>();
        var source = Path.GetFullPath(Path.Combine(environment.ContentRootPath, options.RestoreFrom));
        var database = services.GetRequiredService<SqliteDatabase>();
        var blobs = services.GetRequiredService<BlobStore>();
        var logger = services.GetRequiredService<ILoggerFactory>().CreateLogger(ToyArtLogCategories.Storage);
        RestoreAsync(source, database.DatabasePath, blobs, logger, CancellationToken.None).GetAwaiter().GetResult();
    }

    /// <summary>Restores the backup folder <paramref name="source"/> into <paramref name="databasePath"/> and the blob store.</summary>
    /// <param name="source">The absolute backup folder (with <c>backup.json</c>).</param>
    /// <param name="databasePath">The server's database file; when it exists nothing is restored (TAE8518 is logged).</param>
    /// <param name="blobs">The server's blob store.</param>
    /// <param name="logger">The storage logger.</param>
    /// <param name="cancellationToken">Aborts the restore.</param>
    /// <returns>True when the backup was restored, false when the database existed.</returns>
    /// <exception cref="ToyArtException">TAE8517 when the backup is incomplete or does not match its manifest, or a <c>-wal</c>/<c>-shm</c> file of an earlier database is left next to <paramref name="databasePath"/>.</exception>
    public static async Task<bool> RestoreAsync(
        string source, string databasePath, BlobStore blobs, ILogger logger, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(blobs);
        if (File.Exists(databasePath))
        {
            var skipped = ServerErrors.RestoreSkipped(source, databasePath);
            LogRestoreSkipped(logger, skipped.Code, skipped.What);
            return false;
        }

        // SQLite replays a leftover -wal onto any database opened at that path, and its header does not
        // say which database it belongs to: restoring next to one would mix the old data into the snapshot.
        foreach (var suffix in (string[])["-wal", "-shm"])
        {
            if (File.Exists(databasePath + suffix))
            {
                throw Failed(logger, source, $"{Path.GetFileName(databasePath)}{suffix} of an earlier database is still next to {databasePath}; move it aside");
            }
        }

        var manifest = BackupStore.ReadManifest(source)
            ?? throw Failed(logger, source, $"{BackupManifest.FileName} is missing or unreadable");
        var snapshot = Path.Combine(source, BackupManifest.DatabaseFileName);
        if (!File.Exists(snapshot))
        {
            throw Failed(logger, source, $"{BackupManifest.DatabaseFileName} is missing");
        }

        Directory.CreateDirectory(Path.GetDirectoryName(databasePath)!);
        if (!await VerifiedFileCopy.CopyAsync(snapshot, databasePath, manifest.DatabaseSha256, cancellationToken).ConfigureAwait(false))
        {
            throw Failed(logger, source, $"{BackupManifest.DatabaseFileName} does not match databaseSha256 of {BackupManifest.FileName}");
        }

        try
        {
            var sharedBlobs = Path.GetFullPath(Path.Combine(source, "..", BackupStore.BlobFolderName));
            foreach (var sha256 in manifest.Blobs)
            {
                await RestoreBlobAsync(sharedBlobs, sha256, blobs, cancellationToken).ConfigureAwait(false);
            }
        }
        catch (Exception exception) when (exception is RestoreProblemException or IOException or UnauthorizedAccessException or ArgumentException)
        {
            File.Delete(databasePath); // Nothing half-restored stays: the next start can retry.
            throw Failed(logger, source, exception.Message);
        }

        LogRestored(logger, manifest.Name, manifest.Blobs.Count);
        return true;
    }

    private static async Task RestoreBlobAsync(string sharedBlobs, string sha256, BlobStore blobs, CancellationToken cancellationToken)
    {
        if (!BlobStore.IsSha256Hex(sha256))
        {
            throw new RestoreProblemException($"the manifest names an invalid blob \"{sha256}\"");
        }

        var copy = BackupStore.BlobPath(sharedBlobs, sha256);
        if (!File.Exists(copy))
        {
            throw new RestoreProblemException($"the blob {sha256} is missing from {sharedBlobs}");
        }

        if (!await VerifiedFileCopy.CopyAsync(copy, blobs.PathOf(sha256), sha256, cancellationToken).ConfigureAwait(false))
        {
            throw new RestoreProblemException($"the blob {sha256} does not match its hash");
        }
    }

    private static ToyArtException Failed(ILogger logger, string source, string problem)
    {
        var error = ServerErrors.RestoreFailed(source, problem);
        LogRestoreFailed(logger, error.Code, error.What);
        return error;
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "restored backup {Name} ({Blobs} blobs)")]
    private static partial void LogRestored(ILogger logger, string name, int blobs);

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Code} {What}")]
    private static partial void LogRestoreSkipped(ILogger logger, string code, string what);

    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} {What}")]
    private static partial void LogRestoreFailed(ILogger logger, string code, string what);

    /// <summary>A missing or mismatched blob; becomes TAE8517.</summary>
    private sealed class RestoreProblemException(string message) : Exception(message);
}
