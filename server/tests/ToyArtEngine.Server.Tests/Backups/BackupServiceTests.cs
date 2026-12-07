using System.Security.Cryptography;
using System.Text;
using Microsoft.Data.Sqlite;
using ToyArtEngine.Server.Backups;
using ToyArtEngine.Server.Diagnostics;
using Xunit;

namespace ToyArtEngine.Server.Tests.Backups;

/// <summary>M17 contract §10.2: the schedule, single flight, the snapshot, shared blobs, pruning and failure cleanup.</summary>
public sealed class BackupServiceTests : IDisposable
{
    private readonly BackupFixture _fixture = new(keep: 2);

    public void Dispose() => _fixture.Dispose();

    [Fact]
    public async Task ABackupHoldsASnapshotTheBlobsAndAManifestWrittenLast()
    {
        var blob = _fixture.AddBlob("first blob"u8.ToArray());
        _fixture.Temp.Execute("INSERT INTO world_flags (world_id, name, value, updated_at) VALUES ('level.yard', 'gate.open', 1, '2026-12-07T00:00:00Z');");

        var manifest = await _fixture.BackupAsync();

        var folder = Path.Combine(_fixture.Store.Root, manifest.Name);
        Assert.Equal(BackupStore.NameOf(_fixture.Clock.GetUtcNow()), manifest.Name);
        Assert.Equal(BackupTriggers.Admin, manifest.Trigger);
        Assert.Equal(7, manifest.SchemaVersion);
        Assert.Equal(EngineVersion.Current, manifest.EngineVersion);
        Assert.Equal([blob], manifest.Blobs);
        var snapshot = Path.Combine(folder, BackupManifest.DatabaseFileName);
        Assert.Equal(new FileInfo(snapshot).Length, manifest.DatabaseBytes);
        Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(snapshot))), manifest.DatabaseSha256);
        Assert.Equal("first blob", Encoding.UTF8.GetString(File.ReadAllBytes(BackupStore.BlobPath(_fixture.Store.BlobFolder, blob))));
        Assert.Equal(["1"], Query(snapshot, "SELECT value FROM world_flags WHERE name = 'gate.open';"));
        Assert.Equal(manifest.ToInfo(), Assert.Single(_fixture.Store.List()).ToInfo());
        var audit = Assert.Single(_fixture.Audit.Entries);
        Assert.Equal(("backup.create", manifest.Name), (audit.Action, audit.Target));
        Assert.Contains("\"trigger\":\"admin\"", audit.Details, StringComparison.Ordinal);
        Assert.Contains("\"blobsCopied\":1", audit.Details, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheSchedulerWaitsOneIntervalAfterStartThenRunsEveryInterval()
    {
        using var scheduler = _fixture.Scheduler();
        await scheduler.StartAsync(TestContext.Current.CancellationToken);
        try
        {
            await Eventually.TrueAsync(() => _fixture.Clock.PendingTimers > 0, "the scheduler waits");
            _fixture.Clock.Advance(TimeSpan.FromHours(5));
            await Task.Delay(100, TestContext.Current.CancellationToken);
            Assert.Empty(_fixture.Store.List()); // No backup on every restart.

            _fixture.Clock.Advance(TimeSpan.FromHours(1));
            await Eventually.TrueAsync(() => _fixture.Store.List().Count == 1, "the first scheduled backup");
            Assert.Equal(BackupTriggers.Scheduled, _fixture.Store.List()[0].Trigger);

            await Eventually.TrueAsync(() => _fixture.Clock.PendingTimers > 0, "the scheduler waits again");
            _fixture.Clock.Advance(TimeSpan.FromHours(6));
            await Eventually.TrueAsync(() => _fixture.Store.List().Count == 2, "the second scheduled backup");
        }
        finally
        {
            await scheduler.StopAsync(TestContext.Current.CancellationToken);
        }
    }

    [Fact]
    public async Task TheSchedulerIsOffInDevelopmentUnlessEnabled()
    {
        Assert.False(BackupScheduler.IsEnabled(new BackupOptions(), new TestEnvironment("Development")));
        Assert.True(BackupScheduler.IsEnabled(new BackupOptions { Enabled = true }, new TestEnvironment("Development")));
        Assert.True(BackupScheduler.IsEnabled(new BackupOptions(), new TestEnvironment("Production")));
        Assert.False(BackupScheduler.IsEnabled(new BackupOptions { Enabled = false }, new TestEnvironment("Production")));

        _fixture.Options.Backups.Enabled = false;
        using var scheduler = _fixture.Scheduler();
        await scheduler.StartAsync(TestContext.Current.CancellationToken);
        _fixture.Clock.Advance(TimeSpan.FromHours(7));
        await Task.Delay(100, TestContext.Current.CancellationToken);
        await scheduler.StopAsync(TestContext.Current.CancellationToken);
        Assert.Empty(_fixture.Store.List());
    }

    [Fact]
    public async Task ASecondBackupWhileOneRunsIsRefused()
    {
        var release = new TaskCompletionSource();
        var started = new TaskCompletionSource();
        _fixture.Service.BackupStarting = () =>
        {
            started.TrySetResult();
            return release.Task;
        };

        var first = _fixture.BackupAsync();
        await started.Task.WaitAsync(TimeSpan.FromSeconds(10), TestContext.Current.CancellationToken);
        var refused = await Assert.ThrowsAsync<ToyArtException>(() => _fixture.BackupAsync());
        Assert.Equal(ToyArtErrorCodes.BackupAlreadyRunning, refused.Code);

        release.SetResult();
        await first;
        _fixture.Service.BackupStarting = null;
        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        await _fixture.BackupAsync(); // The lock is free again.
        Assert.Equal(2, _fixture.Store.List().Count);
    }

    [Fact]
    public async Task PruneKeepsTheNewestBackupsAndOnlyTheBlobsTheyName()
    {
        var a = _fixture.AddBlob("a"u8.ToArray());
        var first = await _fixture.BackupAsync();

        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        _fixture.RemoveBlob(a);
        var b = _fixture.AddBlob("b"u8.ToArray());
        var second = await _fixture.BackupAsync();

        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        _fixture.RemoveBlob(b);
        var c = _fixture.AddBlob("c"u8.ToArray());
        var third = await _fixture.BackupAsync();

        Assert.Equal([third.Name, second.Name], _fixture.Store.List().Select(manifest => manifest.Name));
        Assert.False(Directory.Exists(Path.Combine(_fixture.Store.Root, first.Name)));
        Assert.False(File.Exists(BackupStore.BlobPath(_fixture.Store.BlobFolder, a)));
        Assert.True(File.Exists(BackupStore.BlobPath(_fixture.Store.BlobFolder, b)));
        Assert.True(File.Exists(BackupStore.BlobPath(_fixture.Store.BlobFolder, c)));
    }

    [Fact]
    public async Task TwoBackupsInOneSecondGetASuffixAndShareTheirBlobs()
    {
        _fixture.AddBlob("shared"u8.ToArray());
        var first = await _fixture.BackupAsync();
        var second = await _fixture.BackupAsync();

        Assert.Equal(first.Name + "-2", second.Name);
        Assert.Equal(first.Blobs, second.Blobs);
        Assert.Contains("\"blobsCopied\":0", _fixture.Audit.Entries[1].Details, StringComparison.Ordinal);
    }

    [Fact]
    public async Task IncompleteFoldersAreNeverListedAndOldOnesArePruned()
    {
        var now = _fixture.Clock.GetUtcNow();
        var old = Path.Combine(_fixture.Store.Root, BackupStore.NameOf(now - TimeSpan.FromHours(2)));
        var recent = Path.Combine(_fixture.Store.Root, BackupStore.NameOf(now - TimeSpan.FromMinutes(10)));
        var notes = Path.Combine(_fixture.Store.Root, "operator-notes");
        foreach (var folder in new[] { old, recent, notes })
        {
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, "toyart.db"), "partial");
        }

        Assert.Empty(_fixture.Store.List());
        await _fixture.BackupAsync();

        Assert.False(Directory.Exists(old));
        Assert.True(Directory.Exists(recent));
        Assert.True(Directory.Exists(notes));
        Assert.Single(_fixture.Store.List());
    }

    [Fact]
    public async Task ASnapshotIsConsistentWhileAnotherConnectionWrites()
    {
        using var stop = new CancellationTokenSource();
        var writes = 0;
        var writer = Task.Run(
            () =>
            {
                using var connection = _fixture.Temp.Database.Open();
                while (!stop.IsCancellationRequested)
                {
                    using var insert = connection.CreateCommand();
                    insert.CommandText = "INSERT INTO world_flags (world_id, name, value, updated_at) VALUES ('w', $name, 1, 'now');";
                    insert.Parameters.AddWithValue("$name", "flag-" + Volatile.Read(ref writes));
                    insert.ExecuteNonQuery();
                    Interlocked.Increment(ref writes);
                }
            },
            TestContext.Current.CancellationToken);
        await Eventually.TrueAsync(() => Volatile.Read(ref writes) > 50, "the writer runs");

        var manifest = await _fixture.BackupAsync();
        await stop.CancelAsync();
        await writer;

        var snapshot = Path.Combine(_fixture.Store.Root, manifest.Name, BackupManifest.DatabaseFileName);
        Assert.Equal(["ok"], Query(snapshot, "PRAGMA integrity_check;"));
        var count = int.Parse(Query(snapshot, "SELECT COUNT(*) FROM world_flags;")[0], System.Globalization.CultureInfo.InvariantCulture);
        Assert.InRange(count, 50, writes);
    }

    [Fact]
    public async Task AFailedBackupLeavesNoFolderAndTheNextOneWorks()
    {
        var sha256 = _fixture.AddBlob("good"u8.ToArray());
        File.WriteAllText(_fixture.Blobs.PathOf(sha256), "tampered"); // The bytes no longer match the name.

        var error = await Assert.ThrowsAsync<ToyArtException>(() => _fixture.BackupAsync());

        Assert.Equal(ToyArtErrorCodes.BackupFailed, error.Code);
        Assert.Equal([BackupStore.BlobFolderName], Directory.EnumerateDirectories(_fixture.Store.Root).Select(Path.GetFileName));
        Assert.Empty(_fixture.Audit.Entries);

        _fixture.RemoveBlob(sha256);
        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        Assert.Empty((await _fixture.BackupAsync()).Blobs);
    }

    [Fact]
    public async Task AnUncreatableBackupFolderIsTAE8515AndTheSchedulerKeepsRunning()
    {
        // A file where the backup folder should be: CreateDirectory throws an IOException, as it does
        // for a read-only mount or a folder the server's user cannot write.
        Directory.CreateDirectory(Path.GetDirectoryName(_fixture.Store.Root)!);
        File.WriteAllText(_fixture.Store.Root, "not a folder");

        var error = await Assert.ThrowsAsync<ToyArtException>(() => _fixture.BackupAsync());
        Assert.Equal(ToyArtErrorCodes.BackupFailed, error.Code);

        using var scheduler = _fixture.Scheduler();
        await scheduler.StartAsync(TestContext.Current.CancellationToken);
        try
        {
            await Eventually.TrueAsync(() => _fixture.Clock.PendingTimers > 0, "the scheduler waits");
            _fixture.Clock.Advance(TimeSpan.FromHours(6));
            await Eventually.TrueAsync(() => _fixture.Clock.PendingTimers > 0 && scheduler.ExecuteTask is { IsCompleted: false }, "the scheduler waits again");

            File.Delete(_fixture.Store.Root);
            _fixture.Clock.Advance(TimeSpan.FromHours(6));
            await Eventually.TrueAsync(() => _fixture.Store.List().Count == 1, "the next scheduled backup");
        }
        finally
        {
            await scheduler.StopAsync(TestContext.Current.CancellationToken);
        }
    }

    [Fact]
    public async Task TheSchedulerSurvivesAnExceptionThatIsNotABackupFailure()
    {
        var calls = 0;
        _fixture.Service.BackupStarting = () =>
        {
            if (Interlocked.Increment(ref calls) == 1)
            {
                throw new InvalidOperationException("unexpected");
            }

            return Task.CompletedTask;
        };
        using var scheduler = _fixture.Scheduler();
        await scheduler.StartAsync(TestContext.Current.CancellationToken);
        try
        {
            await Eventually.TrueAsync(() => _fixture.Clock.PendingTimers > 0, "the scheduler waits");
            _fixture.Clock.Advance(TimeSpan.FromHours(6));
            await Eventually.TrueAsync(() => Volatile.Read(ref calls) == 1 && _fixture.Clock.PendingTimers > 0, "the scheduler waits again");
            Assert.False(scheduler.ExecuteTask!.IsCompleted);

            _fixture.Clock.Advance(TimeSpan.FromHours(6));
            await Eventually.TrueAsync(() => _fixture.Store.List().Count == 1, "the next scheduled backup");
        }
        finally
        {
            await scheduler.StopAsync(TestContext.Current.CancellationToken);
        }
    }

    [Fact]
    public async Task ABlobDeletedAfterTheSnapshotFailsTheBackupInsteadOfLeavingItOut()
    {
        var blob = _fixture.AddBlob("deleted during the backup"u8.ToArray());
        _fixture.Service.SnapshotTaken = () =>
        {
            _fixture.RemoveBlob(blob); // The Asset delete route, between the snapshot and the blob copy.
            return Task.CompletedTask;
        };

        var error = await Assert.ThrowsAsync<ToyArtException>(() => _fixture.BackupAsync());

        Assert.Equal(ToyArtErrorCodes.BackupFailed, error.Code);
        Assert.Contains(blob, error.What, StringComparison.Ordinal);
        Assert.Empty(_fixture.Store.List());
        _fixture.Service.SnapshotTaken = null;
        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        Assert.Empty((await _fixture.BackupAsync()).Blobs); // The next snapshot no longer names it.
    }

    [Fact]
    public async Task ABackupHoldsOnlyTheBlobsItsSnapshotNames()
    {
        var named = _fixture.AddBlob("named"u8.ToArray());
        var orphan = Convert.ToHexStringLower(SHA256.HashData("orphan"u8.ToArray()));
        Directory.CreateDirectory(Path.GetDirectoryName(_fixture.Blobs.PathOf(orphan))!);
        File.WriteAllBytes(_fixture.Blobs.PathOf(orphan), "orphan"u8.ToArray()); // A blob no Asset record names.

        var manifest = await _fixture.BackupAsync();

        Assert.Equal([named], manifest.Blobs);
        Assert.False(File.Exists(BackupStore.BlobPath(_fixture.Store.BlobFolder, orphan)));
    }

    [Fact]
    public async Task PruneKeepsEveryBlobWhileAManifestCannotBeRead()
    {
        var a = _fixture.AddBlob("a"u8.ToArray());
        var first = await _fixture.BackupAsync();
        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        _fixture.RemoveBlob(a);
        await _fixture.BackupAsync();
        Assert.True(File.Exists(BackupStore.BlobPath(_fixture.Store.BlobFolder, a))); // Kept: the first backup names it.

        // The first backup's manifest cannot be read for a moment (another format version, a locked file).
        var manifestPath = Path.Combine(_fixture.Store.Root, first.Name, BackupManifest.FileName);
        var original = File.ReadAllText(manifestPath);
        File.WriteAllText(manifestPath, original.Replace("\"formatVersion\": 1", "\"formatVersion\": 2", StringComparison.Ordinal));
        Assert.Null(BackupStore.ReadManifest(Path.GetDirectoryName(manifestPath)!));
        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        await _fixture.BackupAsync();

        Assert.True(Directory.Exists(Path.Combine(_fixture.Store.Root, first.Name)));
        Assert.True(File.Exists(BackupStore.BlobPath(_fixture.Store.BlobFolder, a)));
        File.WriteAllText(manifestPath, original);
        Assert.Equal(3, _fixture.Store.List().Count); // Listed again once readable; the next prune applies Keep.
    }

    [Fact]
    public async Task PruneDeletesTheFolderItListedNotTheOneItsManifestNames()
    {
        var first = await _fixture.BackupAsync();
        var firstFolder = Path.Combine(_fixture.Store.Root, first.Name);
        var copy = firstFolder + "-2";
        Directory.CreateDirectory(copy);
        foreach (var file in Directory.EnumerateFiles(firstFolder))
        {
            File.Copy(file, Path.Combine(copy, Path.GetFileName(file)));
        }

        var outside = Path.Combine(_fixture.Temp.Folder, "outside");
        Directory.CreateDirectory(outside);
        var foreign = Path.Combine(_fixture.Store.Root, BackupStore.NameOf(_fixture.Clock.GetUtcNow() - TimeSpan.FromDays(1)));
        Directory.CreateDirectory(foreign);
        var manifest = File.ReadAllText(Path.Combine(firstFolder, BackupManifest.FileName));
        File.WriteAllText(Path.Combine(foreign, BackupManifest.FileName), manifest.Replace("\"" + first.Name + "\"", "\"../outside\"", StringComparison.Ordinal));

        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        await _fixture.BackupAsync();
        _fixture.Clock.Advance(TimeSpan.FromSeconds(1));
        await _fixture.BackupAsync(); // Keep = 2: the first backup drops out.

        Assert.False(Directory.Exists(firstFolder));
        Assert.True(Directory.Exists(copy)); // Its manifest names another folder: never listed, never deleted.
        Assert.True(Directory.Exists(foreign));
        Assert.True(Directory.Exists(outside)); // A manifest name never becomes a path.
        Assert.Equal(2, _fixture.Store.List().Count);
    }

    private static List<string> Query(string databasePath, string sql)
    {
        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = databasePath, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        using var reader = command.ExecuteReader();
        var values = new List<string>();
        while (reader.Read())
        {
            values.Add(Convert.ToString(reader.GetValue(0), System.Globalization.CultureInfo.InvariantCulture)!);
        }

        return values;
    }
}
