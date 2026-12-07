using ToyArtEngine.Server.Admin;

namespace ToyArtEngine.Server.Backups;

/// <summary>
/// Fills <c>lastBackup</c> of <c>GET /api/admin/status</c> (M17 contract §7.2) from the newest
/// complete backup in the <see cref="BackupStore"/>.
/// </summary>
/// <param name="store">The backup folder.</param>
internal sealed class BackupAdminStatus(BackupStore store) : IAdminBackupStatus
{
    /// <inheritdoc/>
    public Task<AdminBackupInfoDto?> LastBackupAsync(CancellationToken cancellationToken)
    {
        var newest = store.List() is [var first, ..] ? first.ToInfo() : null;
        var info = newest is null
            ? null
            : new AdminBackupInfoDto(newest.Name, newest.CreatedAt, newest.Trigger, newest.DatabaseBytes, newest.BlobCount);
        return Task.FromResult(info);
    }
}
