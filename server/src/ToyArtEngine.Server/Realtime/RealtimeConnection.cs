using System.Buffers;
using System.Net.WebSockets;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// One Realtime Connection: a WebSocket at <c>/ws</c> (M09 contract §9.2). The receive loop
/// accumulates frames up to <c>MaxMessageBytes</c> (TAE8904, close 1009), decodes and validates with
/// the decode limits (TAE8905, close 1008), applies the rate limit (TAE8913) and dispatches: <c>Hello</c>
/// to the handshake (refused with <c>shuttingDown</c>, TAE8917, while the server stops), <c>Ping</c>
/// answered at once (its RTT goes to the Room), Room requests to the Room manager, owned updates, Game
/// Actions, Entity messages, ownership requests and <c>LevelReady</c> to the Player's Room (M10). The send loop (<c>RealtimeConnection.Send.cs</c>) drains one queue in order. A
/// watchdog refuses a missing <c>Hello</c>, closes silent connections and aborts a close that
/// outlives <see cref="CloseDeadline"/>.
/// </summary>
internal sealed partial class RealtimeConnection : IRoomClient
{
    private readonly WebSocket _socket;
    private readonly RealtimeHub _hub;
    private readonly CancellationTokenSource _abort;
    private readonly MessageRateLimiter _limiter;
    private readonly long _origin;
    private long _lastReceivedMs;
    private volatile Player? _player;

    /// <summary>Wraps an accepted WebSocket.</summary>
    /// <param name="socket">The accepted socket.</param>
    /// <param name="encoding">The encoding of its subprotocol.</param>
    /// <param name="hub">The shared realtime services.</param>
    /// <param name="requestAborted">The request's abort token.</param>
    public RealtimeConnection(WebSocket socket, RealtimeEncoding encoding, RealtimeHub hub, CancellationToken requestAborted)
    {
        ArgumentNullException.ThrowIfNull(socket);
        ArgumentNullException.ThrowIfNull(hub);
        _socket = socket;
        _hub = hub;
        Encoding = encoding;
        _abort = CancellationTokenSource.CreateLinkedTokenSource(requestAborted);
        _origin = hub.Time.GetTimestamp();
        _limiter = new MessageRateLimiter(hub.Realtime.MaxMessagesPerSecond, 0);
    }

    /// <inheritdoc/>
    public string ConnectionId { get; } = RoomIds.NewConnectionId();

    /// <summary>The connection's encoding.</summary>
    public RealtimeEncoding Encoding { get; }

    /// <summary>The Player after a successful <c>Hello</c>, else null.</summary>
    public Player? Player => _player;

    /// <summary>Runs the connection until it closes; never throws for network failures.</summary>
    /// <param name="refusal">A <c>Refused</c> to send at once before closing (JSON debug disabled), or null.</param>
    /// <returns>The run.</returns>
    public async Task RunAsync(Refused? refusal)
    {
        var finished = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var admitted = _hub.Register(this, finished.Task);
        RealtimeLog.Opened(_hub.Logger, ConnectionId, Encoding == RealtimeEncoding.MessagePack ? RealtimeCodec.MessagePackSubprotocol : RealtimeCodec.JsonSubprotocol);
        if (refusal is null && _hub.IsShuttingDown)
        {
            var error = ServerErrors.ShuttingDown();
            refusal = new Refused { Reason = RefusalReason.ShuttingDown, Code = error.Code, ServerProtocolVersion = ProtocolInfo.Version, Message = error.What };
        }

        if (refusal is null && !admitted)
        {
            var error = ServerErrors.RealtimeHandshakeFailed("the server has the most realtime connections it accepts");
            refusal = new Refused { Reason = RefusalReason.ServerFull, Code = error.Code, ServerProtocolVersion = ProtocolInfo.Version, Message = error.What };
        }

        if (refusal is not null)
        {
            RealtimeLog.Refused(_hub.Logger, refusal.Code, ConnectionId, refusal.Reason);
            Close(refusal, WebSocketCloseStatus.PolicyViolation);
        }

        var sending = SendLoopAsync();
        var watching = WatchdogAsync();
        try
        {
            await ReceiveLoopAsync().ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is OperationCanceledException or WebSocketException or ObjectDisposedException)
        {
            // The peer vanished or the close handshake timed out.
        }
        finally
        {
            OnClosed();
            _outgoing.Writer.TryComplete();
            await WaitQuietly(sending, CloseHandshakeTimeout).ConfigureAwait(false);
            CancelQuietly();
            await WaitQuietly(watching, CloseHandshakeTimeout).ConfigureAwait(false);
            _hub.Unregister(this);
            RealtimeLog.Closed(_hub.Logger, ConnectionId);
            _abort.Dispose();
            finished.TrySetResult();
        }
    }

    /// <summary>Attaches the Player of a successful handshake.</summary>
    /// <param name="player">The Player.</param>
    internal void Welcomed(Player player) => _player = player;

    /// <summary>Closes the socket at once without a message (a resume took this Player to another connection).</summary>
    internal void Abort() => CancelQuietly();

    /// <summary>Monotonic milliseconds since the connection opened.</summary>
    private long NowMs() => (long)_hub.Time.GetElapsedTime(_origin).TotalMilliseconds;

    private async Task ReceiveLoopAsync()
    {
        var maxBytes = _hub.Realtime.MaxMessageBytes;
        var rented = ArrayPool<byte>.Shared.Rent(maxBytes + 1);
        try
        {
            var buffer = rented.AsMemory(0, maxBytes + 1);
            var count = 0;
            while (!_abort.IsCancellationRequested)
            {
                var result = await _socket.ReceiveAsync(buffer[count..], _abort.Token).ConfigureAwait(false);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    Close(null, WebSocketCloseStatus.NormalClosure);
                    return;
                }

                if (_closeQueued)
                {
                    count = 0; // Closing: read and discard until the peer's close frame.
                    continue;
                }

                count += result.Count;
                if (count > maxBytes)
                {
                    RejectTooLarge(maxBytes);
                    count = 0;
                    continue;
                }

                if (result.EndOfMessage)
                {
                    await HandleAsync(buffer[..count]).ConfigureAwait(false);
                    count = 0;
                }
            }
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(rented);
        }
    }

    private async Task HandleAsync(ReadOnlyMemory<byte> bytes)
    {
        var now = NowMs();
        IProtocolMessage message;
        try
        {
            message = RealtimeCodec.Decode(Encoding, bytes, _hub.Limits);
        }
        catch (ProtocolMessageException exception)
        {
            Reject(exception.Path, exception.Rule);
            return;
        }

        Volatile.Write(ref _lastReceivedMs, now);
        _hub.Metrics.RecordRealtimeMessage("in", ProtocolInfo.NameOf(message.MessageId)!, bytes.Length);
        if (!_limiter.TryTake(now))
        {
            _hub.Metrics.RecordRealtimeRejected("rateLimited");
            if (_limiter.ShouldDisconnect(now))
            {
                var error = ServerErrors.MessageRateLimited(_hub.Realtime.MaxMessagesPerSecond);
                RealtimeLog.RateLimited(_hub.Logger, error.Code, ConnectionId, _hub.Realtime.MaxMessagesPerSecond);
                Disconnect(DisconnectReason.RateLimited, error);
            }

            return;
        }

        await DispatchAsync(message).ConfigureAwait(false);
    }

    private async Task DispatchAsync(IProtocolMessage message)
    {
        var player = _player;
        if (player is null)
        {
            if (message is Hello && _hub.IsShuttingDown)
            {
                var error = ServerErrors.ShuttingDown();
                RealtimeLog.Refused(_hub.Logger, error.Code, ConnectionId, RefusalReason.ShuttingDown);
                Close(
                    new Refused { Reason = RefusalReason.ShuttingDown, Code = error.Code, ServerProtocolVersion = ProtocolInfo.Version, Message = error.What },
                    WebSocketCloseStatus.EndpointUnavailable);
            }
            else if (message is Hello hello)
            {
                await RealtimeHandshake.RunAsync(this, hello, _hub, _abort.Token).ConfigureAwait(false);
            }
            else
            {
                Reject(ProtocolInfo.NameOf(message.MessageId)!, "the first message must be Hello");
            }

            return;
        }

        var rooms = _hub.Rooms;
        switch (message)
        {
            case Ping ping:
                Send(new Pong { ClientTimeMs = ping.ClientTimeMs, ServerTimeMs = _hub.Time.GetUtcNow().ToUnixTimeMilliseconds() });
                RoomManager.PostToRoom(player, new PingCommand(player, ping.RttMs));
                break;
            case ListRooms list:
                Send(rooms.List(list));
                break;
            case CreateRoom create:
                SendIfAny(rooms.Create(player, this, create));
                break;
            case JoinRoom join:
                SendIfAny(rooms.Join(player, this, join));
                break;
            case QuickJoin quick:
                SendIfAny(rooms.QuickJoin(player, this, quick));
                break;
            case LeaveRoom leave:
                SendIfAny(rooms.Leave(player, leave));
                break;
            case OwnedUpdate update:
                if (ActingPlayer(player, update.PlayerId, "OwnedUpdate.playerId") is { } owner)
                {
                    RoomManager.PostOwnedUpdate(owner, this, update);
                }

                break;
            case GameAction action:
                if (ActingPlayer(player, action.PlayerId, "GameAction.playerId") is { } caller)
                {
                    DispatchGameAction(caller, action);
                }

                break;
            case EntityMessage entityMessage:
                if (ActingPlayer(player, entityMessage.PlayerId, "EntityMessage.playerId") is { } sender)
                {
                    RoomManager.PostToRoom(sender, new EntityMessageCommand(sender, this, entityMessage));
                }

                break;
            case RequestOwnership request:
                if (ActingPlayer(player, request.PlayerId, "RequestOwnership.playerId") is { } asking)
                {
                    DispatchOwnership(asking, request.RequestId, request.NetId, release: false);
                }

                break;
            case ReleaseOwnership release:
                if (ActingPlayer(player, release.PlayerId, "ReleaseOwnership.playerId") is { } releasing)
                {
                    DispatchOwnership(releasing, release.RequestId, release.NetId, release: true);
                }

                break;
            case AddLocalPlayer addLocalPlayer:
                DispatchAddLocalPlayer(player, addLocalPlayer);
                break;
            case RemoveLocalPlayer removeLocalPlayer:
                _hub.Rooms.RemoveLocalPlayer(player, removeLocalPlayer.Slot);
                break;
            case LevelReady ready:
                RoomManager.PostToRoom(player, new LevelReadyCommand(player, this, ready.ChangeId, ready.Level));
                break;
            case CriticalParams criticalParams:
                await DispatchCriticalParamsAsync(player, criticalParams).ConfigureAwait(false);
                break;
            case ChunkRequest chunkRequest:
                DispatchChunkRequest(player, chunkRequest);
                break;
            case ChunkRelease chunkRelease:
                DispatchChunkRelease(player, chunkRelease);
                break;
            default:
                Reject(ProtocolInfo.NameOf(message.MessageId)!, "Hello was already accepted on this connection");
                break;
        }
    }

    /// <summary>M13 seam, stream A (<c>RealtimeConnection.OpenWorld.cs</c>): posts a <c>ChunkRequest</c> to the Player's Room or refuses it (§12.1).</summary>
    partial void DispatchChunkRequest(Player player, ChunkRequest message);

    /// <summary>M13 seam, stream A (<c>RealtimeConnection.OpenWorld.cs</c>): posts a <c>ChunkRelease</c> to the Player's Room.</summary>
    partial void DispatchChunkRelease(Player player, ChunkRelease message);

    /// <summary>Posts a Game Action to the Player's Room; outside a Room it fails at once (TAE8919, M10 §8.1 step 2).</summary>
    private void DispatchGameAction(Player player, GameAction action)
    {
        if (RoomManager.PostToRoom(player, new GameActionCommand(player, this, action)))
        {
            return;
        }

        Send(new GameActionResult
        {
            RequestId = action.RequestId,
            ActionTag = action.ActionTag,
            Ok = false,
            Payload = [],
            Error = EngineGameErrors.ToWire(EngineGameErrors.NotInRoom),
        });
    }

    /// <summary>Posts an ownership request or release; outside a Room it is denied at once (TAE8926).</summary>
    private void DispatchOwnership(Player player, uint requestId, uint netId, bool release)
    {
        if (RoomManager.PostToRoom(player, new OwnershipCommand(player, this, requestId, netId, release)))
        {
            return;
        }

        Send(new OwnershipChanged
        {
            RequestId = requestId,
            NetId = netId,
            OwnerPlayerId = 0,
            Granted = false,
            Reason = OwnershipReason.Denied,
            Code = release ? ToyArtErrorCodes.ReleaseNotOwner : ToyArtErrorCodes.NotTransferable,
        });
    }

    private void SendIfAny(IProtocolMessage? message)
    {
        if (message is not null)
        {
            Send(message);
        }
    }

    private void RejectTooLarge(int maxBytes)
    {
        var error = ServerErrors.MessageTooLarge(maxBytes);
        RealtimeLog.TooLarge(_hub.Logger, error.Code, ConnectionId, maxBytes);
        _hub.Metrics.RecordRealtimeRejected("tooLarge");
        Close(null, WebSocketCloseStatus.MessageTooBig);
    }

    private void Reject(string path, string rule)
    {
        var error = ServerErrors.MessageRejected(path.Length == 0 ? rule : path + ": " + rule);
        RealtimeLog.Rejected(_hub.Logger, error.Code, ConnectionId, path, rule);
        _hub.Metrics.RecordRealtimeRejected("malformed");
        Disconnect(DisconnectReason.MalformedMessage, error);
    }

    private async Task WatchdogAsync()
    {
        var realtime = _hub.Realtime;
        var shortest = realtime.HelloTimeout < realtime.Timeout ? realtime.HelloTimeout : realtime.Timeout;
        var interval = TimeSpan.FromMilliseconds(Math.Clamp(shortest.TotalMilliseconds / 5, 10, 1000));
        try
        {
            while (!_abort.IsCancellationRequested)
            {
                await Task.Delay(interval, _hub.Time, _abort.Token).ConfigureAwait(false);
                var now = NowMs();
                if (_closeQueued)
                {
                    // Closing: enforce the close deadline here too, so the abort timer is not the only way out.
                    if (now - Volatile.Read(ref _closeQueuedMs) >= CloseDeadline.TotalMilliseconds)
                    {
                        CancelQuietly();
                    }
                }
                else if (_player is null && now >= realtime.HelloTimeout.TotalMilliseconds)
                {
                    var error = ServerErrors.RealtimeHandshakeFailed("no Hello within the Hello timeout");
                    RealtimeLog.Refused(_hub.Logger, error.Code, ConnectionId, RefusalReason.HelloTimeout);
                    Close(
                        new Refused { Reason = RefusalReason.HelloTimeout, Code = error.Code, ServerProtocolVersion = ProtocolInfo.Version, Message = error.What },
                        WebSocketCloseStatus.PolicyViolation);
                }
                else if (_player is not null && now - Volatile.Read(ref _lastReceivedMs) is var silentMs && silentMs >= realtime.Timeout.TotalMilliseconds)
                {
                    RealtimeLog.TimedOut(_hub.Logger, ConnectionId, silentMs);
                    Close(
                        new Disconnect { Reason = DisconnectReason.Timeout, Code = "", Message = "No message arrived within the timeout." },
                        WebSocketCloseStatus.NormalClosure);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // The connection ended.
        }
    }

    private void OnClosed()
    {
        if (_player is { } player && player.TryDetach(this, _hub.Time.GetUtcNow().ToUnixTimeMilliseconds()))
        {
            RoomManager.OnDisconnected(player, this);
        }
    }

    private void CancelQuietly()
    {
        try
        {
            _abort.Cancel();
        }
        catch (ObjectDisposedException)
        {
            // Already finished.
        }
    }

    private static async Task WaitQuietly(Task task, TimeSpan timeout)
    {
        try
        {
            await task.WaitAsync(timeout).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is TimeoutException or OperationCanceledException or WebSocketException or ObjectDisposedException)
        {
            // Best effort: the request ends and ASP.NET aborts the socket.
        }
    }
}
