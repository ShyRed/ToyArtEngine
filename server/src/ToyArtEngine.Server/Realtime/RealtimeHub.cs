using System.Collections.Concurrent;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The open Realtime Connections and the services they share (a DI singleton): options and decode
/// limits, the clock, Players, Rooms, token validation, metrics and the logger. It counts connections
/// for <c>Realtime:MaxConnections</c> and sends every connection <c>Disconnect{ serverShutdown }</c>
/// when the host stops.
/// </summary>
internal sealed class RealtimeHub(
    IOptions<ToyArtOptions> options,
    IHostEnvironment environment,
    TimeProvider time,
    PlayerRegistry players,
    RoomManager rooms,
    AccessTokens accessTokens,
    AccountRepository accounts,
    RefreshTokenRepository sessions,
    ToyArtMetrics metrics,
    ILoggerFactory loggers,
    CriticalPreviewPermission criticalPreview)
{
    private readonly ConcurrentDictionary<RealtimeConnection, Task> _open = new();
    private int _count;
    private volatile bool _shuttingDown;

    /// <summary>The root options.</summary>
    public ToyArtOptions Options { get; } = options.Value;

    /// <summary>The <c>ToyArt:Realtime</c> options.</summary>
    public RealtimeOptions Realtime => Options.Realtime;

    /// <summary>The decode limits of client messages (SEC-03).</summary>
    public ProtocolLimits Limits { get; } = new(options.Value.Realtime.MaxMessageBytes, options.Value.Realtime.MaxMessageDepth);

    /// <summary>True when the <c>toyart-json</c> subprotocol is allowed (<c>AllowJsonDebug</c>, null = Development only).</summary>
    public bool JsonDebugAllowed { get; } = options.Value.Realtime.AllowJsonDebug ?? environment.IsDevelopment();

    /// <summary>True in Development (the Vite origin is also allowed).</summary>
    public bool IsDevelopment { get; } = environment.IsDevelopment();

    /// <summary>The server clock.</summary>
    public TimeProvider Time => time;

    /// <summary>The Players and their Resume Tokens.</summary>
    public PlayerRegistry Players => players;

    /// <summary>The Rooms.</summary>
    public RoomManager Rooms => rooms;

    /// <summary>Access Token validation.</summary>
    public AccessTokens AccessTokens => accessTokens;

    /// <summary>Account lookup (the Account must still exist).</summary>
    public AccountRepository Accounts => accounts;

    /// <summary>Session lookup (a revoked Session's tokens are refused, as over HTTP).</summary>
    public RefreshTokenRepository Sessions => sessions;

    /// <summary>Who may send <c>CriticalParams</c> (M12 §10.4).</summary>
    public CriticalPreviewPermission CriticalPreview => criticalPreview;

    /// <summary>The engine's instruments.</summary>
    public ToyArtMetrics Metrics => metrics;

    /// <summary>The <c>ToyArtEngine.Realtime</c> logger.</summary>
    public ILogger Logger { get; } = loggers.CreateLogger(ToyArtLogCategories.Realtime);

    /// <summary>True once the host started stopping: new connections and Hellos are refused (TAE8917, M10 §10.7).</summary>
    public bool IsShuttingDown => _shuttingDown;

    /// <summary>Starts refusing new connections and Hellos (M10 §10.7 step 1).</summary>
    public void BeginShutdown() => _shuttingDown = true;

    /// <summary>The number of open connections.</summary>
    public int Count => Volatile.Read(ref _count);

    /// <summary>Counts a new connection.</summary>
    /// <param name="connection">The connection.</param>
    /// <param name="run">Its running task (awaited on shutdown).</param>
    /// <returns>False when the server is over <c>MaxConnections</c> (the connection is refused, still counted until it ends).</returns>
    public bool Register(RealtimeConnection connection, Task run)
    {
        _open[connection] = run;
        metrics.RecordRealtimeConnections(1);
        return Interlocked.Increment(ref _count) <= Realtime.MaxConnections;
    }

    /// <summary>Forgets a connection that ended.</summary>
    /// <param name="connection">The connection.</param>
    public void Unregister(RealtimeConnection connection)
    {
        if (_open.TryRemove(connection, out _))
        {
            Interlocked.Decrement(ref _count);
            metrics.RecordRealtimeConnections(-1);
        }
    }

    /// <summary>
    /// Queues a <c>ServerNotice</c> (M17 §5.2) to every Welcomed connection through the normal send
    /// path; connections that have not finished their handshake get none.
    /// </summary>
    /// <param name="text">The notice text (1–512 characters, checked by the caller).</param>
    /// <returns>The connections it was queued to.</returns>
    public int Broadcast(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        var delivered = 0;
        foreach (var connection in _open.Keys)
        {
            if (connection.Player is not null)
            {
                connection.Send(new ServerNotice { Text = text });
                delivered++;
            }
        }

        return delivered;
    }

    /// <summary>The Players with a live connection: one per Welcomed connection plus its guest seats (the <c>toyart.players.online</c> gauge).</summary>
    /// <returns>The count.</returns>
    public int CountPlayersOnline()
    {
        var players = 0;
        foreach (var connection in _open.Keys)
        {
            if (connection.Player is { } player)
            {
                players += 1 + player.Guests.Count;
            }
        }

        return players;
    }

    /// <summary>Sends every connection <c>Disconnect{ serverShutdown }</c> and waits up to <paramref name="timeout"/> for them to close.</summary>
    /// <param name="timeout">The best-effort wait (2 s on host stop).</param>
    /// <returns>The wait.</returns>
    public async Task ShutdownAsync(TimeSpan timeout)
    {
        foreach (var connection in _open.Keys)
        {
            connection.Close(
                new Disconnect { Reason = DisconnectReason.ServerShutdown, Code = "", Message = "The server is stopping." },
                System.Net.WebSockets.WebSocketCloseStatus.EndpointUnavailable);
        }

        try
        {
            await Task.WhenAll(_open.Values).WaitAsync(timeout, time).ConfigureAwait(false);
        }
        catch (TimeoutException)
        {
            // Best effort: the host stops anyway.
        }
    }
}
