namespace ToyArtEngine.Server.Admin;

/// <summary>
/// The seam through which <c>GET /api/admin/status</c> reads the newest complete backup (M17 §7.2,
/// §10). The backup services register an implementation; without one, <c>lastBackup</c> is null.
/// </summary>
internal interface IAdminBackupStatus
{
    /// <summary>The newest complete backup, or null when there is none.</summary>
    /// <param name="cancellationToken">Aborts the read.</param>
    /// <returns>The backup in the shape of <c>BackupInfoDto</c>, or null.</returns>
    Task<AdminBackupInfoDto?> LastBackupAsync(CancellationToken cancellationToken);
}
