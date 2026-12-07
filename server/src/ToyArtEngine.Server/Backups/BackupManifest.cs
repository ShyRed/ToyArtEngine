using System.Text.Json;
using System.Text.Json.Serialization;

namespace ToyArtEngine.Server.Backups;

/// <summary>
/// <c>backup.json</c>, the manifest of one backup (M17 contract §10.1). It is written last, so a
/// backup folder without it is incomplete.
/// </summary>
/// <param name="FormatVersion">Always <see cref="CurrentFormatVersion"/>.</param>
/// <param name="Name">The folder name, e.g. <c>2026-12-07T06-00-00Z</c>.</param>
/// <param name="CreatedAt">When the backup started (UTC).</param>
/// <param name="Trigger"><see cref="BackupTriggers.Scheduled"/> or <see cref="BackupTriggers.Admin"/>.</param>
/// <param name="EngineVersion">The engine version that wrote it.</param>
/// <param name="SchemaVersion">The newest migration applied to the snapshot.</param>
/// <param name="DatabaseBytes">The size of <c>toyart.db</c>.</param>
/// <param name="DatabaseSha256">Lower-case hex SHA-256 of <c>toyart.db</c>.</param>
/// <param name="Blobs">The SHA-256 of every blob present at backup time, sorted.</param>
internal sealed record BackupManifest(
    int FormatVersion,
    string Name,
    DateTimeOffset CreatedAt,
    string Trigger,
    string EngineVersion,
    int SchemaVersion,
    long DatabaseBytes,
    string DatabaseSha256,
    IReadOnlyList<string> Blobs)
{
    /// <summary>The only manifest format this server writes and reads.</summary>
    public const int CurrentFormatVersion = 1;

    /// <summary>The manifest's file name inside a backup folder.</summary>
    public const string FileName = "backup.json";

    /// <summary>The snapshot's file name inside a backup folder.</summary>
    public const string DatabaseFileName = "toyart.db";

    /// <summary>The HTTP form of this backup.</summary>
    /// <returns>The DTO of <c>GET /api/admin/backups</c>.</returns>
    public BackupInfoDto ToInfo() => new(Name, CreatedAt, Trigger, DatabaseBytes, Blobs.Count);
}

/// <summary>The <c>trigger</c> values of a backup.</summary>
internal static class BackupTriggers
{
    /// <summary>Started by the scheduler every <c>Backups:Interval</c>.</summary>
    public const string Scheduled = "scheduled";

    /// <summary>Started by <c>POST /api/admin/backups</c>.</summary>
    public const string Admin = "admin";
}

/// <summary>One backup in admin answers (M17 contract §10.1).</summary>
/// <param name="Name">The folder name.</param>
/// <param name="CreatedAt">When it was taken.</param>
/// <param name="Trigger"><c>scheduled</c> or <c>admin</c>.</param>
/// <param name="DatabaseBytes">The snapshot size.</param>
/// <param name="BlobCount">How many blobs it names.</param>
internal sealed record BackupInfoDto(string Name, DateTimeOffset CreatedAt, string Trigger, long DatabaseBytes, int BlobCount);

/// <summary>Answer of <c>GET /api/admin/backups</c>, newest first.</summary>
/// <param name="Backups">The complete backups.</param>
internal sealed record BackupListResponse(IReadOnlyList<BackupInfoDto> Backups);

/// <summary>Source-generated JSON metadata of the backup files and answers (camelCase, Native AOT safe).</summary>
[JsonSourceGenerationOptions(JsonSerializerDefaults.Web, WriteIndented = true, IndentSize = 2, NewLine = "\n")]
[JsonSerializable(typeof(BackupManifest))]
[JsonSerializable(typeof(BackupInfoDto))]
[JsonSerializable(typeof(BackupListResponse))]
internal sealed partial class BackupJsonContext : JsonSerializerContext;
