using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Backups;

/// <summary>
/// Takes backups (M17 contract §10.2, ADR 0113): a <c>VACUUM INTO</c> snapshot of the database, copies
/// of the blobs the shared blob folder lacks, then <c>backup.json</c>, then a prune. One backup runs
/// at a time; a failed backup leaves no folder behind. Used by the scheduler and the admin route.
/// </summary>
internal sealed partial class BackupService : IDisposable
{
    private readonly SemaphoreSlim _singleFlight = new(1, 1);
    private readonly SqliteDatabase _database;
    private readonly BlobStore _blobs;
    private readonly BackupStore _store;
    private readonly IOptions<ToyArtOptions> _options;
    private readonly TimeProvider _time;
    private readonly ToyArtMetrics _metrics;
    private readonly IAuditRecorder _audit;
    private readonly ILogger _logger;

    /// <summary>A service over the server's database, blob store and backup folder.</summary>
    public BackupService(
        SqliteDatabase database,
        BlobStore blobs,
        BackupStore store,
        IOptions<ToyArtOptions> options,
        TimeProvider time,
        ToyArtMetrics metrics,
        IAuditRecorder audit,
        ILoggerFactory loggerFactory)
    {
        ArgumentNullException.ThrowIfNull(loggerFactory);
        _database = database;
        _blobs = blobs;
        _store = store;
        _options = options;
        _time = time;
        _metrics = metrics;
        _audit = audit;
        _logger = loggerFactory.CreateLogger(ToyArtLogCategories.Storage);
    }

    /// <summary>The backup folder.</summary>
    public BackupStore Store => _store;

    /// <summary>Test seam: awaited after the single-flight lock is taken, before the snapshot.</summary>
    internal Func<Task>? BackupStarting { get; set; }

    /// <summary>Test seam: awaited after the snapshot, before the blobs are copied.</summary>
    internal Func<Task>? SnapshotTaken { get; set; }

    /// <summary>Takes one backup now.</summary>
    /// <param name="trigger"><see cref="BackupTriggers.Scheduled"/> or <see cref="BackupTriggers.Admin"/>.</param>
    /// <param name="context">The admin request (audited as its principal), or null for the scheduler ("system").</param>
    /// <param name="cancellationToken">Aborts the backup (its folder is removed).</param>
    /// <returns>The new backup.</returns>
    /// <exception cref="ToyArtException">TAE8516 while another backup runs; TAE8515 when the backup failed.</exception>
    public async Task<BackupManifest> CreateAsync(string trigger, HttpContext? context, CancellationToken cancellationToken)
    {
        if (!await _singleFlight.WaitAsync(0, cancellationToken).ConfigureAwait(false))
        {
            throw ServerErrors.BackupAlreadyRunning();
        }

        try
        {
            if (BackupStarting is { } starting)
            {
                await starting().ConfigureAwait(false);
            }

            return await CreateLockedAsync(trigger, context, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            _singleFlight.Release();
        }
    }

    /// <inheritdoc/>
    public void Dispose() => _singleFlight.Dispose();

    private async Task<BackupManifest> CreateLockedAsync(string trigger, HttpContext? context, CancellationToken cancellationToken)
    {
        var started = _time.GetTimestamp();
        var createdAt = _time.GetUtcNow();
        var name = BackupStore.NameOf(createdAt);
        string? folder = null;
        BackupManifest manifest;
        int blobsCopied;
        try
        {
            // Inside the try: an uncreatable backup folder (permissions, read-only mount, full disk)
            // is a failed backup (TAE8515), never an exception that stops the scheduler's host.
            (name, folder) = _store.CreateFolder(createdAt);
            var (schemaVersion, databaseBytes, databaseSha256, referenced) = await SnapshotAsync(folder, cancellationToken).ConfigureAwait(false);
            if (SnapshotTaken is { } snapshotTaken)
            {
                await snapshotTaken().ConfigureAwait(false);
            }

            (var blobs, blobsCopied) = await CopyBlobsAsync(name, referenced, cancellationToken).ConfigureAwait(false);
            manifest = new BackupManifest(
                BackupManifest.CurrentFormatVersion, name, createdAt, trigger, EngineVersion.Current, schemaVersion, databaseBytes, databaseSha256, blobs);
            await BackupStore.WriteManifestAsync(folder, manifest, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is not ToyArtException)
        {
            DeleteFolder(folder);
            _metrics.RecordBackup(success: false, trigger, _time.GetElapsedTime(started).TotalMilliseconds);
            if (exception is OperationCanceledException)
            {
                throw;
            }

            var error = ServerErrors.BackupFailed(name, exception.Message.TrimEnd('.'));
            LogBackupFailed(_logger, error.Code, error.What, exception);
            throw error;
        }
        catch (ToyArtException error)
        {
            DeleteFolder(folder);
            _metrics.RecordBackup(success: false, trigger, _time.GetElapsedTime(started).TotalMilliseconds);
            LogBackupFailed(_logger, error.Code, error.What, null);
            throw;
        }

        PruneAfterBackup();
        var elapsed = _time.GetElapsedTime(started);
        _metrics.RecordBackup(success: true, trigger, elapsed.TotalMilliseconds);
        var details = new JsonObject
        {
            ["trigger"] = trigger,
            ["databaseBytes"] = manifest.DatabaseBytes,
            ["blobsCopied"] = blobsCopied,
        };
        await _audit.RecordAsync(context, AuditActions.BackupCreate, name, details, CancellationToken.None).ConfigureAwait(false);
        LogBackupTaken(_logger, name, manifest.DatabaseBytes, manifest.Blobs.Count, blobsCopied, (long)elapsed.TotalMilliseconds);
        return manifest;
    }

    /// <summary>Step 2: <c>VACUUM INTO</c> a temp file, rename it, hash it, and read the blob hashes its Asset records name.</summary>
    private async Task<(int SchemaVersion, long Bytes, string Sha256, IReadOnlyList<string> Blobs)> SnapshotAsync(
        string folder, CancellationToken cancellationToken)
    {
        var path = Path.Combine(folder, BackupManifest.DatabaseFileName);
        var temp = path + ".tmp";
        var schemaVersion = await DatabaseSnapshot.WriteAsync(_database, temp, cancellationToken).ConfigureAwait(false);
        File.Move(temp, path, overwrite: false);
        var sha256 = await VerifiedFileCopy.HashAsync(path, cancellationToken).ConfigureAwait(false);
        var blobs = await DatabaseSnapshot.ReadAssetBlobsAsync(path, cancellationToken).ConfigureAwait(false);
        return (schemaVersion, new FileInfo(path).Length, sha256, blobs);
    }

    /// <summary>
    /// Step 3: makes sure the shared folder holds every blob the snapshot's Asset records name, copying
    /// each missing one and verifying its hash; returns those blobs and how many were copied. The list
    /// comes from the snapshot, not the live blob folder, so a blob deleted after the snapshot (its Asset
    /// was deleted) fails the backup instead of leaving a snapshot row without its blob.
    /// </summary>
    private async Task<(IReadOnlyList<string> Blobs, int Copied)> CopyBlobsAsync(
        string name, IReadOnlyList<string> referenced, CancellationToken cancellationToken)
    {
        var present = new List<string>();
        var copied = 0;
        foreach (var sha256 in referenced)
        {
            if (!BlobStore.IsSha256Hex(sha256))
            {
                throw ServerErrors.BackupFailed(name, $"an Asset record names the invalid blob hash \"{sha256}\"");
            }

            var shared = BackupStore.BlobPath(_store.BlobFolder, sha256);
            if (!File.Exists(shared))
            {
                bool matches;
                try
                {
                    matches = await VerifiedFileCopy.CopyAsync(_blobs.PathOf(sha256), shared, sha256, cancellationToken).ConfigureAwait(false);
                }
                catch (Exception exception) when (exception is FileNotFoundException or DirectoryNotFoundException)
                {
                    throw ServerErrors.BackupFailed(name, $"the blob {sha256} that the snapshot's Asset records name is missing (deleted during the backup?)");
                }

                if (!matches)
                {
                    throw ServerErrors.BackupFailed(name, $"the blob {sha256} does not match its hash");
                }

                copied++;
            }

            present.Add(sha256);
        }

        return (present, copied);
    }

    /// <summary>Step 5: a prune failure is logged; the backup itself is complete.</summary>
    private void PruneAfterBackup()
    {
        try
        {
            var removed = _store.Prune(_options.Value.Backups.Keep, _time.GetUtcNow());
            LogPruned(_logger, removed.Backups, removed.Incomplete, removed.Blobs);
            if (removed.Unreadable > 0)
            {
                LogUnreadableBackups(_logger, removed.Unreadable, _store.Root);
            }
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            LogPruneFailed(_logger, exception);
        }
    }

    private void DeleteFolder(string? folder)
    {
        if (folder is null)
        {
            return;
        }

        try
        {
            Directory.Delete(folder, recursive: true);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            LogPruneFailed(_logger, exception); // The next prune removes it (an incomplete folder).
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Backup {Name} taken: {DatabaseBytes} database bytes, {Blobs} blobs ({BlobsCopied} copied) in {Milliseconds} ms")]
    private static partial void LogBackupTaken(ILogger logger, string name, long databaseBytes, int blobs, int blobsCopied, long milliseconds);

    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} {What}")]
    private static partial void LogBackupFailed(ILogger logger, string code, string what, Exception? exception);

    [LoggerMessage(Level = LogLevel.Debug, Message = "Backups pruned: {Backups} backups, {Incomplete} incomplete folders, {Blobs} blobs")]
    private static partial void LogPruned(ILogger logger, int backups, int incomplete, int blobs);

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Count} backup folders in {Root} have a backup.json that cannot be read or names another folder; shared blobs are not pruned until they are fixed or removed")]
    private static partial void LogUnreadableBackups(ILogger logger, int count, string root);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Backup cleanup failed; the next prune retries")]
    private static partial void LogPruneFailed(ILogger logger, Exception exception);
}
