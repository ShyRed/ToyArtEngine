using System.Globalization;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// The operations routes of the admin API (M17 contract §7.2): status, metrics, Rooms, kick,
/// broadcast, the audit log and the full collection that measures the live heap (M18 contract
/// §16.3). Mapped on the admin route group by MapToyArtEngine. Room state is read on each Room's
/// own thread; kick, broadcast and the collection write one audit entry each.
/// </summary>
internal static class AdminOperationEndpoints
{
    /// <summary>The longest kick reason.</summary>
    public const int MaxKickReasonLength = 200;

    /// <summary>The longest Server Notice (the protocol's limit of <c>ServerNotice.text</c>).</summary>
    public const int MaxNoticeLength = 512;

    /// <summary>Maps the operations routes on the admin route group.</summary>
    /// <param name="admin">The <c>/api/admin</c> group from <see cref="AdminRouteGroup.Create"/>.</param>
    public static void MapOperations(IEndpointRouteBuilder admin)
    {
        ArgumentNullException.ThrowIfNull(admin);
        admin.MapGet("/status", StatusAsync);
        admin.MapGet("/metrics", MetricsAsync);
        admin.MapGet("/rooms", RoomsAsync);
        admin.MapGet("/rooms/{roomId}", RoomAsync);
        admin.MapPost("/rooms/{roomId}/players/{playerId}/kick", KickAsync);
        admin.MapPost("/broadcast", BroadcastAsync);
        admin.MapPost("/gc", CollectAsync);
        AuditEndpoints.Map(admin);
    }

    private static async Task StatusAsync(HttpContext context)
    {
        var services = context.RequestServices;
        var hub = services.GetRequiredService<RealtimeHub>();
        var uptime = services.GetRequiredService<ServerUptime>();
        var backups = services.GetService<IAdminBackupStatus>();
        var lastBackup = backups is null ? null : await backups.LastBackupAsync(context.RequestAborted).ConfigureAwait(false);
        var status = new AdminStatusDto(
            EngineVersion.Current,
            ProtocolInfo.Version,
            services.GetRequiredService<IHostEnvironment>().EnvironmentName,
            services.GetRequiredService<IOptions<ToyArtOptions>>().Value.Project.Id,
            uptime.StartedAt,
            (long)uptime.Uptime.TotalSeconds,
            hub.Count,
            hub.Rooms.Rooms.Count,
            hub.CountPlayersOnline(),
            DatabaseBytes(services.GetRequiredService<SqliteDatabase>().DatabasePath),
            lastBackup,
            AdminProcessDto.Current());
        await context.Response.WriteAsJsonAsync(status, AdminJsonContext.Default.AdminStatusDto, cancellationToken: context.RequestAborted).ConfigureAwait(false);
    }

    private static Task MetricsAsync(HttpContext context)
    {
        var text = context.RequestServices.GetRequiredService<MetricsText>().Render();
        context.Response.ContentType = PrometheusText.ContentType;
        return context.Response.WriteAsync(text, context.RequestAborted);
    }

    private static async Task RoomsAsync(HttpContext context)
    {
        var snapshots = await context.RequestServices.GetRequiredService<RoomManager>().SnapshotAsync(context.RequestAborted).ConfigureAwait(false);
        var rooms = snapshots.Select(snapshot => new AdminRoomDto(
            snapshot.RoomId,
            RoomManager.KindName(snapshot.OpenWorld),
            snapshot.Level,
            snapshot.IsPrivate,
            snapshot.JoinCode,
            snapshot.PlayerCount,
            snapshot.MaxPlayers,
            snapshot.CreatedAt,
            snapshot.Responding)).ToArray();
        await context.Response.WriteAsJsonAsync(new AdminRoomListDto(rooms), AdminJsonContext.Default.AdminRoomListDto, cancellationToken: context.RequestAborted)
            .ConfigureAwait(false);
    }

    private static async Task RoomAsync(HttpContext context)
    {
        var roomId = RouteValue(context, "roomId");
        var services = context.RequestServices;
        if (await services.GetRequiredService<RoomManager>().SnapshotAsync(roomId, context.RequestAborted).ConfigureAwait(false) is not { } snapshot)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.RoomOrPlayerNotFound(roomId)).ConfigureAwait(false);
            return;
        }

        var accounts = services.GetRequiredService<AccountRepository>();
        var players = new List<AdminPlayerDto>(snapshot.Members.Count);
        foreach (var member in snapshot.Members)
        {
            var account = await accounts.FindByIdAsync(member.AccountId, context.RequestAborted).ConfigureAwait(false);
            players.Add(new AdminPlayerDto(
                member.PlayerId,
                member.AccountId,
                member.DisplayName,
                account is not null && account.Username is null,
                member.GuestSeats,
                member.ConnectionId,
                DateTimeOffset.FromUnixTimeMilliseconds(member.JoinedAtMs),
                member.RttMs > 0 ? member.RttMs : null));
        }

        var detail = new AdminRoomDetailDto(
            snapshot.RoomId,
            RoomManager.KindName(snapshot.OpenWorld),
            snapshot.Level,
            snapshot.IsPrivate,
            snapshot.JoinCode,
            players,
            snapshot.MaxPlayers,
            snapshot.CreatedAt,
            snapshot.Responding,
            TickProfileOf(snapshot.TickProfile),
            snapshot.TickProfile is { } profile ? StatsOf(profile.Tick) : null);
        await context.Response.WriteAsJsonAsync(detail, AdminJsonContext.Default.AdminRoomDetailDto, cancellationToken: context.RequestAborted).ConfigureAwait(false);
    }

    /// <summary>The Tick phases by name, in phase order; null when the Room did not answer.</summary>
    internal static Dictionary<string, AdminTickStatsDto>? TickProfileOf(RoomTickProfile? profile)
    {
        if (profile is null)
        {
            return null;
        }

        var phases = new Dictionary<string, AdminTickStatsDto>(RoomTickProfiler.PhaseCount, StringComparer.Ordinal);
        for (var phase = 0; phase < RoomTickProfiler.PhaseCount; phase++)
        {
            phases[RoomTickProfiler.PhaseNames[phase]] = StatsOf(profile.Phases[phase]);
        }

        return phases;
    }

    private static AdminTickStatsDto StatsOf(RoomTickStats stats) => new(stats.MeanMs, stats.P95Ms, stats.MaxMs);

    private static async Task KickAsync(HttpContext context)
    {
        var roomId = RouteValue(context, "roomId");
        if (!int.TryParse(RouteValue(context, "playerId"), NumberStyles.None, CultureInfo.InvariantCulture, out var playerId))
        {
            await InvalidAsync(context, "playerId", "must be a Player id (a positive integer)").ConfigureAwait(false);
            return;
        }

        var body = await RequestBodies.ReadAsync(context.Request, AdminJsonContext.Default.AdminKickRequest).ConfigureAwait(false);
        var reason = string.IsNullOrWhiteSpace(body?.Reason) ? null : body.Reason;
        if (reason is { Length: > MaxKickReasonLength })
        {
            await InvalidAsync(context, "reason", $"must be at most {MaxKickReasonLength} characters").ConfigureAwait(false);
            return;
        }

        var services = context.RequestServices;
        var kicked = await services.GetRequiredService<RoomManager>().KickAsync(roomId, playerId, reason, context.RequestAborted).ConfigureAwait(false);
        if (kicked is null)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.RoomOrPlayerNotFound(roomId, playerId)).ConfigureAwait(false);
            return;
        }

        var details = new JsonObject { ["playerId"] = kicked.PlayerId, ["accountId"] = kicked.AccountId, ["reason"] = reason };
        await services.GetRequiredService<AuditLog>().RecordAsync(context, AuditActions.RoomKick, roomId, details, CancellationToken.None).ConfigureAwait(false);
        context.Response.StatusCode = StatusCodes.Status204NoContent;
    }

    private static async Task BroadcastAsync(HttpContext context)
    {
        var body = await RequestBodies.ReadAsync(context.Request, AdminJsonContext.Default.AdminBroadcastRequest).ConfigureAwait(false);
        if (body?.Text is not { Length: > 0 and <= MaxNoticeLength } text)
        {
            await InvalidAsync(context, "text", $"must be 1 to {MaxNoticeLength} characters").ConfigureAwait(false);
            return;
        }

        var services = context.RequestServices;
        var roomId = string.IsNullOrEmpty(body.RoomId) ? null : body.RoomId;
        int delivered;
        if (roomId is null)
        {
            delivered = services.GetRequiredService<RealtimeHub>().Broadcast(text);
        }
        else if (services.GetRequiredService<RoomManager>().Broadcast(roomId, text) is { } count)
        {
            delivered = count;
        }
        else
        {
            await ProblemResults.WriteAsync(context, ServerErrors.RoomOrPlayerNotFound(roomId)).ConfigureAwait(false);
            return;
        }

        var details = new JsonObject { ["text"] = text, ["delivered"] = delivered };
        await services.GetRequiredService<AuditLog>().RecordAsync(context, AuditActions.Broadcast, roomId ?? "", details, CancellationToken.None).ConfigureAwait(false);
        await context.Response.WriteAsJsonAsync(new AdminBroadcastResponse(delivered), AdminJsonContext.Default.AdminBroadcastResponse, cancellationToken: context.RequestAborted)
            .ConfigureAwait(false);
    }

    /// <summary>
    /// <c>POST /api/admin/gc</c> (M18 contract §16.3): a full, blocking, compacting collection, then
    /// the process memory, whose <c>gcHeapBytes</c> is then the live heap. A soak compares two of
    /// these instead of heap sizes after whichever collection ran last, which in a short run still
    /// hold garbage no full collection has reclaimed yet.
    /// </summary>
    private static async Task CollectAsync(HttpContext context)
    {
        var process = AdminProcessDto.AfterFullCollection();
        var details = new JsonObject { ["gcHeapBytes"] = process.GcHeapBytes };
        await context.RequestServices.GetRequiredService<AuditLog>().RecordAsync(context, AuditActions.ServerGc, "", details, CancellationToken.None).ConfigureAwait(false);
        await context.Response.WriteAsJsonAsync(process, AdminJsonContext.Default.AdminProcessDto, cancellationToken: context.RequestAborted).ConfigureAwait(false);
    }

    /// <summary>Answers 422 TAE8512 naming one field.</summary>
    /// <param name="context">The request.</param>
    /// <param name="path">The field path.</param>
    /// <param name="message">What is wrong with it.</param>
    /// <returns>The written answer.</returns>
    internal static Task InvalidAsync(HttpContext context, string path, string message) =>
        ProblemResults.WriteAsync(context, ServerErrors.InvalidAdminRequest(), [new ToyArtProblemItem(path, message)]);

    /// <summary>The size of the database file plus its WAL file, 0 when missing.</summary>
    private static long DatabaseBytes(string databasePath)
    {
        static long SizeOf(string path) => File.Exists(path) ? new FileInfo(path).Length : 0;
        return SizeOf(databasePath) + SizeOf(databasePath + "-wal");
    }

    private static string RouteValue(HttpContext context, string name) => context.Request.RouteValues[name] as string ?? "";
}
