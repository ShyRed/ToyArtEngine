using System.Text.Json;

namespace ToyArtEngine.Server.Admin;

/// <summary><c>GET /api/admin/status</c> (M17 contract §7.2).</summary>
/// <param name="EngineVersion">The server's engine version.</param>
/// <param name="ProtocolVersion">The realtime protocol version.</param>
/// <param name="Environment">The host environment name.</param>
/// <param name="ProjectId">The server's Project id.</param>
/// <param name="StartedAt">When the server started.</param>
/// <param name="UptimeSeconds">Whole seconds since then.</param>
/// <param name="Connections">Open realtime connections.</param>
/// <param name="Rooms">Open Rooms.</param>
/// <param name="Players">Players with a live connection, guest seats included.</param>
/// <param name="DatabaseBytes">The size of the database file (and its WAL file).</param>
/// <param name="LastBackup">The newest complete backup, or null.</param>
/// <param name="Process">The server process's memory and garbage collections (M18 §5.4).</param>
internal sealed record AdminStatusDto(
    string EngineVersion,
    int ProtocolVersion,
    string Environment,
    string ProjectId,
    DateTimeOffset StartedAt,
    long UptimeSeconds,
    int Connections,
    int Rooms,
    int Players,
    long DatabaseBytes,
    AdminBackupInfoDto? LastBackup,
    AdminProcessDto Process);

/// <summary>The server process in <c>GET /api/admin/status</c> (M18 contract §5.4).</summary>
/// <param name="WorkingSetBytes">The physical memory mapped to the process (<c>Environment.WorkingSet</c>).</param>
/// <param name="GcHeapBytes">The managed heap size after the last garbage collection (<c>GCMemoryInfo.HeapSizeBytes</c>).</param>
/// <param name="GcCollections">Garbage collections since the process started (every generation counts generation 0).</param>
internal sealed record AdminProcessDto(long WorkingSetBytes, long GcHeapBytes, long GcCollections)
{
    /// <summary>The current process.</summary>
    /// <returns>Its memory now.</returns>
    public static AdminProcessDto Current() =>
        new(System.Environment.WorkingSet, GC.GetGCMemoryInfo().HeapSizeBytes, GC.CollectionCount(0));

    /// <summary>
    /// The current process after a full, blocking, compacting collection (finalizers run, then a
    /// second collection frees what they released), so <c>GcHeapBytes</c> is the live heap.
    /// </summary>
    /// <returns>Its memory after the collection.</returns>
    public static AdminProcessDto AfterFullCollection()
    {
        GC.Collect(GC.MaxGeneration, GCCollectionMode.Forced, blocking: true, compacting: true);
        GC.WaitForPendingFinalizers();
        GC.Collect(GC.MaxGeneration, GCCollectionMode.Forced, blocking: true, compacting: true);
        return Current();
    }
}

/// <summary>Mean, p95 and max of a duration over a Room's last Ticks, in ms (M18 contract §5.4).</summary>
/// <param name="MeanMs">The mean.</param>
/// <param name="P95Ms">The 95th percentile.</param>
/// <param name="MaxMs">The maximum.</param>
internal sealed record AdminTickStatsDto(double MeanMs, double P95Ms, double MaxMs);

/// <summary>A backup as the status route shows it; the same shape as the backup routes' <c>BackupInfoDto</c> (M17 §10.1).</summary>
/// <param name="Name">The backup folder name.</param>
/// <param name="CreatedAt">When it was taken.</param>
/// <param name="Trigger"><c>scheduled</c> or <c>admin</c>.</param>
/// <param name="DatabaseBytes">The size of its database snapshot.</param>
/// <param name="BlobCount">The blobs its manifest names.</param>
internal sealed record AdminBackupInfoDto(string Name, DateTimeOffset CreatedAt, string Trigger, long DatabaseBytes, int BlobCount);

/// <summary>One Room in <c>GET /api/admin/rooms</c>.</summary>
/// <param name="RoomId">The Room id.</param>
/// <param name="Kind"><c>room</c> or <c>openWorld</c>.</param>
/// <param name="Level">The Level key it runs.</param>
/// <param name="IsPrivate">True for a private Room.</param>
/// <param name="JoinCode">The Join Code.</param>
/// <param name="Players">Its Players (guest seats included).</param>
/// <param name="MaxPlayers">Its seats.</param>
/// <param name="CreatedAt">When it opened.</param>
/// <param name="Responding">False when the Room did not answer within 2 s (then <paramref name="Players"/> is the reserved seat count).</param>
internal sealed record AdminRoomDto(
    string RoomId, string Kind, string Level, bool IsPrivate, string? JoinCode, int Players, int MaxPlayers, DateTimeOffset CreatedAt, bool Responding);

/// <summary><c>GET /api/admin/rooms</c>.</summary>
/// <param name="Rooms">The open Rooms, sorted by creation time.</param>
internal sealed record AdminRoomListDto(IReadOnlyList<AdminRoomDto> Rooms);

/// <summary><c>GET /api/admin/rooms/{roomId}</c>: <see cref="AdminRoomDto"/> with the Player list instead of the count.</summary>
/// <param name="RoomId">The Room id.</param>
/// <param name="Kind"><c>room</c> or <c>openWorld</c>.</param>
/// <param name="Level">The Level key it runs.</param>
/// <param name="IsPrivate">True for a private Room.</param>
/// <param name="JoinCode">The Join Code.</param>
/// <param name="Players">Its primary Players (empty when the Room did not answer).</param>
/// <param name="MaxPlayers">Its seats.</param>
/// <param name="CreatedAt">When it opened.</param>
/// <param name="Responding">False when the Room did not answer within 2 s.</param>
/// <param name="TickProfile">Each Tick phase over the Room's last 600 Ticks, by phase name (M18 §5.4); null when the Room did not answer.</param>
/// <param name="Tick">The whole Tick over the same Ticks; null when the Room did not answer.</param>
internal sealed record AdminRoomDetailDto(
    string RoomId,
    string Kind,
    string Level,
    bool IsPrivate,
    string? JoinCode,
    IReadOnlyList<AdminPlayerDto> Players,
    int MaxPlayers,
    DateTimeOffset CreatedAt,
    bool Responding,
    IReadOnlyDictionary<string, AdminTickStatsDto>? TickProfile,
    AdminTickStatsDto? Tick);

/// <summary>One Player of a Room.</summary>
/// <param name="PlayerId">The per-process Player id (what the kick route takes).</param>
/// <param name="AccountId">Its Account.</param>
/// <param name="DisplayName">Its display name.</param>
/// <param name="Guest">True when the Account is a guest Account (no username).</param>
/// <param name="GuestSeats">The guest seats of Local Players its connection carries in this Room.</param>
/// <param name="ConnectionId">Its connection, or null while it is in its grace window.</param>
/// <param name="JoinedAt">When it joined the Room.</param>
/// <param name="RttMs">Its reported round-trip time, or null when unknown.</param>
internal sealed record AdminPlayerDto(
    int PlayerId, string AccountId, string DisplayName, bool Guest, int GuestSeats, string? ConnectionId, DateTimeOffset JoinedAt, int? RttMs);

/// <summary>The body of <c>POST /api/admin/rooms/{roomId}/players/{playerId}/kick</c>.</summary>
/// <param name="Reason">Shown to the Player (at most 200 characters), or null for the default text.</param>
internal sealed record AdminKickRequest(string? Reason);

/// <summary>The body of <c>POST /api/admin/broadcast</c>.</summary>
/// <param name="Text">The Server Notice, 1–512 characters.</param>
/// <param name="RoomId">Only this Room's members, or null for every connection.</param>
internal sealed record AdminBroadcastRequest(string? Text, string? RoomId);

/// <summary>The answer of <c>POST /api/admin/broadcast</c>.</summary>
/// <param name="Delivered">The connections the notice was queued to.</param>
internal sealed record AdminBroadcastResponse(int Delivered);

/// <summary>One Audit Log entry (M17 contract §9.3).</summary>
/// <param name="Id">The entry id.</param>
/// <param name="At">When (ISO 8601 UTC).</param>
/// <param name="ActorId">The Account id, or null for <c>system</c> and Admin API Keys.</param>
/// <param name="ActorName">Username or display name, <c>system</c>, or <c>key:&lt;name&gt;</c>.</param>
/// <param name="Action">The action.</param>
/// <param name="Target">The target, or <c>''</c>.</param>
/// <param name="Details">The details object.</param>
/// <param name="Ip">The remote IP, or null.</param>
internal sealed record AuditEntryDto(long Id, string At, string? ActorId, string ActorName, string Action, string Target, JsonElement Details, string? Ip);

/// <summary><c>GET /api/admin/audit</c>.</summary>
/// <param name="Entries">The page, newest first.</param>
/// <param name="Next">The <c>before</c> of the next page (the smallest id of this one) when more exist, else null.</param>
internal sealed record AuditPageDto(IReadOnlyList<AuditEntryDto> Entries, long? Next);
