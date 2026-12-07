using System.Net.WebSockets;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// Answers the first <c>Hello</c> of a connection (M09 contract §9.3, NET-05, ADR 0069): the protocol
/// version must match (else <c>Refused versionMismatch</c>, TAE8902), then the engine version when the
/// client sends one (else TAE8978 with <c>serverEngineVersion</c>, M17 §4.3); a live Resume Token resumes its
/// Player, otherwise the Access Token must be valid, its Session not revoked and its Account present
/// (else <c>Refused unauthorized</c>, TAE8903). The <c>Welcome</c> carries a fresh Resume Token and,
/// after a resume into a Room, the Room and the Player Character's Net Id; the Room then sends a full
/// Snapshot.
/// </summary>
internal static class RealtimeHandshake
{
    /// <summary>Handles <paramref name="hello"/> on <paramref name="connection"/>.</summary>
    /// <param name="connection">The connection that has no Player yet.</param>
    /// <param name="hello">The decoded Hello.</param>
    /// <param name="hub">The shared realtime services.</param>
    /// <param name="cancellationToken">The connection's abort token.</param>
    /// <returns>The handshake.</returns>
    public static async Task RunAsync(RealtimeConnection connection, Hello hello, RealtimeHub hub, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(connection);
        ArgumentNullException.ThrowIfNull(hello);
        ArgumentNullException.ThrowIfNull(hub);
        if (hello.ProtocolVersion != ProtocolInfo.Version)
        {
            var mismatch = ServerErrors.ProtocolVersionMismatch(hello.ProtocolVersion, ProtocolInfo.Version);
            RealtimeLog.VersionMismatch(hub.Logger, mismatch.Code, connection.ConnectionId, hello.ProtocolVersion, ProtocolInfo.Version);
            Refuse(connection, RefusalReason.VersionMismatch, mismatch);
            return;
        }

        if (!CheckEngineVersion(connection, hello, hub))
        {
            return;
        }

        var (player, resumed, previous) = TryResume(connection, hello, hub);
        if (player is null)
        {
            var account = await AuthenticateAsync(hello.AccessToken, hub, cancellationToken).ConfigureAwait(false);
            if (account is null)
            {
                var refused = ServerErrors.RealtimeHandshakeFailed("no valid Access Token or Resume Token");
                RealtimeLog.Refused(hub.Logger, refused.Code, connection.ConnectionId, RefusalReason.Unauthorized);
                Refuse(connection, RefusalReason.Unauthorized, refused);
                return;
            }

            player = hub.Players.Create(account.Id, account.DisplayName);
            player.TryAttach(connection, out _);
        }

        connection.Welcomed(player);
        if (previous is RealtimeConnection old && !ReferenceEquals(old, connection))
        {
            old.Abort(); // A half-open socket of the same Player: the resume wins.
        }

        var room = resumed ? player.Room : null;
        connection.Send(Welcome(connection, player, hub, resumed, room));
        if (room is not null)
        {
            RoomManager.OnResumed(player, connection);
        }

        RealtimeLog.Welcomed(hub.Logger, connection.ConnectionId, player.PlayerId, player.AccountId, resumed, hello.EngineVersion, hello.SchemaHash);
    }

    /// <summary>
    /// The engine version check (M17 §4.3, ADR 0111): a client that sends an engine version other than
    /// the server's (build metadata ignored) is refused with TAE8978; an empty version skips the check.
    /// </summary>
    /// <returns>False when the connection was refused.</returns>
    private static bool CheckEngineVersion(RealtimeConnection connection, Hello hello, RealtimeHub hub)
    {
        var client = StripBuild(hello.EngineVersion ?? "");
        if (client.Length == 0)
        {
            RealtimeLog.EngineVersionNotSent(hub.Logger, connection.ConnectionId);
            return true;
        }

        var server = EngineVersion.Current;
        if (string.Equals(client, server, StringComparison.Ordinal))
        {
            return true;
        }

        var shownClient = Truncate(client);
        var shownServer = Truncate(server);
        var mismatch = ServerErrors.EngineVersionMismatch(shownClient, shownServer);
        RealtimeLog.EngineVersionMismatch(hub.Logger, mismatch.Code, connection.ConnectionId, shownClient, shownServer);
        connection.Close(
            new Refused
            {
                Reason = RefusalReason.VersionMismatch,
                Code = mismatch.Code,
                ServerProtocolVersion = ProtocolInfo.Version,
                Message = mismatch.What + " " + mismatch.Fix,
                ServerEngineVersion = shownServer,
            },
            WebSocketCloseStatus.PolicyViolation);
        return false;
    }

    /// <summary>Removes SemVer build metadata: everything from the first <c>+</c>.</summary>
    /// <param name="version">A version such as <c>0.1.0+abc123</c>.</param>
    /// <returns>The version without build metadata.</returns>
    internal static string StripBuild(string version)
    {
        ArgumentNullException.ThrowIfNull(version);
        var plus = version.IndexOf('+', StringComparison.Ordinal);
        return plus < 0 ? version : version[..plus];
    }

    /// <summary>A version cut to the 64 characters <c>Refused.serverEngineVersion</c> and the message allow.</summary>
    private static string Truncate(string version) => version.Length <= MaxVersionLength ? version : version[..MaxVersionLength];

    /// <summary>The longest engine version a Refused carries (the protocol's limit).</summary>
    private const int MaxVersionLength = 64;

    private static (Player? Player, bool Resumed, IRoomClient? Previous) TryResume(RealtimeConnection connection, Hello hello, RealtimeHub hub)
    {
        if (hello.ResumeToken.Length == 0 || hub.Players.TryResume(hello.ResumeToken) is not { } candidate)
        {
            return (null, false, null);
        }

        return candidate.TryAttach(connection, out var previous) ? (candidate, true, previous) : (null, false, null);
    }

    private static async Task<AccountRecord?> AuthenticateAsync(string accessToken, RealtimeHub hub, CancellationToken cancellationToken)
    {
        if (accessToken.Length == 0 || hub.AccessTokens.Validate(accessToken, hub.Time.GetUtcNow()) is not { } claims)
        {
            return null;
        }

        var session = await hub.Sessions.FindSessionAsync(claims.SessionId, cancellationToken).ConfigureAwait(false);
        if (session is null || session.RevokedAt is not null || session.AccountId != claims.AccountId)
        {
            return null;
        }

        return await hub.Accounts.FindByIdAsync(claims.AccountId, cancellationToken).ConfigureAwait(false);
    }

    private static Welcome Welcome(RealtimeConnection connection, Player player, RealtimeHub hub, bool resumed, Room? room)
    {
        var options = hub.Options;
        var realtime = hub.Realtime;
        return new Welcome
        {
            ConnectionId = connection.ConnectionId,
            PlayerId = player.PlayerId,
            AccountId = player.AccountId,
            DisplayName = player.DisplayName,
            Mode = hub.Rooms.Settings.SinglePlayer ? ServerMode.SinglePlayer : ServerMode.Rooms,
            ProtocolVersion = ProtocolInfo.Version,
            EngineVersion = EngineVersion.Current,
            ServerTimeMs = hub.Time.GetUtcNow().ToUnixTimeMilliseconds(),
            TickRateHz = options.TickRateHz,
            ChunkSizeMeters = (int)options.ChunkSizeMeters,
            HeartbeatMs = (int)realtime.HeartbeatInterval.TotalMilliseconds,
            TimeoutMs = (int)realtime.Timeout.TotalMilliseconds,
            ResumeToken = hub.Players.IssueResumeToken(player),
            ResumeGraceMs = (int)Math.Min(int.MaxValue, realtime.ResumeGrace.TotalMilliseconds),
            Resumed = resumed,
            Room = room?.ToInfo(room.Seats.Count),
            PlayerNetId = room is null ? 0 : player.NetId,
            MaxMessageBytes = realtime.MaxMessageBytes,
            MaxComponentBytes = hub.Rooms.Settings.MaxComponentBytes,
            LocalPlayers = room is null ? [] : SeatsIn(player, room),
        };
    }

    /// <summary>The guest seats a resumed connection keeps in <paramref name="room"/> (M20 §11.2); seats still being applied are left out.</summary>
    private static LocalPlayerSeat[] SeatsIn(Player player, Room room) =>
    [
        .. player.Guests
            .Where(guest => ReferenceEquals(guest.Room, room) && guest.NetId != 0)
            .Select(guest => new LocalPlayerSeat { Slot = guest.Seat, PlayerId = guest.PlayerId, PlayerNetId = guest.NetId }),
    ];

    private static void Refuse(RealtimeConnection connection, RefusalReason reason, ToyArtException error) =>
        connection.Close(
            new Refused { Reason = reason, Code = error.Code, ServerProtocolVersion = ProtocolInfo.Version, Message = error.What },
            WebSocketCloseStatus.PolicyViolation);
}
