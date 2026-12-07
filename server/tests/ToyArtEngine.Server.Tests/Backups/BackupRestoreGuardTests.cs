using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Backups;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Backups;

/// <summary>M17 contract §10.3: a restore never overwrites a database, and a broken backup leaves no database behind.</summary>
public sealed class BackupRestoreGuardTests : IDisposable
{
    private readonly BackupFixture _source = new();
    private readonly string _target = Path.Combine(Path.GetTempPath(), "toyart-tests", Guid.NewGuid().ToString("N"));
    private readonly CapturingLoggerProvider _logs = new();

    public BackupRestoreGuardTests()
    {
        Directory.CreateDirectory(_target);
    }

    private string DatabasePath => Path.Combine(_target, "db", "toyart.db");

    public void Dispose()
    {
        _source.Dispose();
        try
        {
            Directory.Delete(_target, recursive: true);
        }
        catch (IOException)
        {
            // Left for the OS temp cleanup.
        }
    }

    [Fact]
    public async Task AnExistingDatabaseIsNeverOverwritten()
    {
        var manifest = await _source.BackupAsync();
        Directory.CreateDirectory(Path.GetDirectoryName(DatabasePath)!);
        await File.WriteAllTextAsync(DatabasePath, "the live database", TestContext.Current.CancellationToken);

        var restored = await RestoreAsync(manifest.Name);

        Assert.False(restored);
        Assert.Equal("the live database", await File.ReadAllTextAsync(DatabasePath, TestContext.Current.CancellationToken));
        var warning = Assert.Single(_logs.Lines, line => line.Level == LogLevel.Warning);
        Assert.StartsWith(ToyArtErrorCodes.RestoreSkipped, warning.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ABackupRestoresIntoAServerWithoutADatabase()
    {
        var blob = _source.AddBlob("texture bytes"u8.ToArray());
        var manifest = await _source.BackupAsync();

        Assert.True(await RestoreAsync(manifest.Name));

        Assert.Equal(manifest.DatabaseSha256, await VerifiedFileCopy.HashAsync(DatabasePath, TestContext.Current.CancellationToken));
        Assert.Equal("texture bytes", await File.ReadAllTextAsync(TargetBlobs().PathOf(blob), TestContext.Current.CancellationToken));
        Assert.Contains(_logs.Lines, line => line.Message == $"restored backup {manifest.Name} (1 blobs)");
    }

    [Fact]
    public async Task AMissingManifestIsTAE8517()
    {
        var manifest = await _source.BackupAsync();
        File.Delete(Path.Combine(_source.Store.Root, manifest.Name, BackupManifest.FileName));

        await AssertFailsAsync(manifest.Name, "backup.json is missing or unreadable");
    }

    [Fact]
    public async Task ACorruptDatabaseIsTAE8517AndNoDatabaseIsLeft()
    {
        var manifest = await _source.BackupAsync();
        await File.AppendAllTextAsync(Path.Combine(_source.Store.Root, manifest.Name, BackupManifest.DatabaseFileName), "garbage", TestContext.Current.CancellationToken);

        await AssertFailsAsync(manifest.Name, "does not match databaseSha256");
    }

    [Fact]
    public async Task AMissingBlobIsTAE8517AndTheCopiedDatabaseIsRemovedAgain()
    {
        var blob = _source.AddBlob("gone"u8.ToArray());
        var manifest = await _source.BackupAsync();
        File.Delete(BackupStore.BlobPath(_source.Store.BlobFolder, blob));

        await AssertFailsAsync(manifest.Name, "is missing");
    }

    [Theory]
    [InlineData("-wal")]
    [InlineData("-shm")]
    public async Task ALeftoverWalOrShmFileIsTAE8517AndNothingIsRestored(string suffix)
    {
        var manifest = await _source.BackupAsync();
        Directory.CreateDirectory(Path.GetDirectoryName(DatabasePath)!);
        await File.WriteAllTextAsync(DatabasePath + suffix, "frames of an earlier database", TestContext.Current.CancellationToken);

        await AssertFailsAsync(manifest.Name, "toyart.db" + suffix);
        Assert.True(File.Exists(DatabasePath + suffix));
    }

    [Fact]
    public async Task ATamperedBlobIsTAE8517()
    {
        var blob = _source.AddBlob("original"u8.ToArray());
        var manifest = await _source.BackupAsync();
        await File.WriteAllTextAsync(BackupStore.BlobPath(_source.Store.BlobFolder, blob), "tampered", TestContext.Current.CancellationToken);

        await AssertFailsAsync(manifest.Name, "does not match its hash");
        Assert.False(File.Exists(TargetBlobs().PathOf(blob)));
    }

    private async Task AssertFailsAsync(string backupName, string problem)
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() => RestoreAsync(backupName));
        Assert.Equal(ToyArtErrorCodes.RestoreFailed, error.Code);
        Assert.Contains(problem, error.What, StringComparison.Ordinal);
        Assert.False(File.Exists(DatabasePath));
        Assert.Contains(_logs.Lines, line => line.Level == LogLevel.Error && line.Message.StartsWith(ToyArtErrorCodes.RestoreFailed, StringComparison.Ordinal));
    }

    private Task<bool> RestoreAsync(string backupName) =>
        BackupRestore.RestoreAsync(
            Path.Combine(_source.Store.Root, backupName), DatabasePath, TargetBlobs(), _logs.CreateLogger("test"), TestContext.Current.CancellationToken);

    private BlobStore TargetBlobs() => new(new SqliteDatabase(DatabasePath, Path.Combine(_target, "data")));
}
