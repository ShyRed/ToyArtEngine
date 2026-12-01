using System.Net.WebSockets;
using System.Threading.Channels;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The send side of a Realtime Connection: one queue drained in order by one loop, encoded with the
/// connection's encoding. Snapshots are refused once <see cref="SnapshotQueueLimit"/> messages wait
/// (the Room keeps its baseline and skips); control messages are never dropped and never block the
/// Room's tick loop. A close entry sends its message, then the close frame, then gives the peer
/// <see cref="CloseHandshakeTimeout"/> to answer before the socket is aborted; a connection whose
/// sends are blocked (a peer that stops reading) is aborted <see cref="CloseDeadline"/> after the
/// close was queued.
/// </summary>
internal sealed partial class RealtimeConnection
{
    /// <summary>The send queue size the contract names (TUNED 64); Snapshots stop at half of it.</summary>
    public const int SendQueueCapacity = 64;

    /// <summary>Queued messages at which <see cref="TryEnqueueSnapshot"/> refuses.</summary>
    public const int SnapshotQueueLimit = SendQueueCapacity / 2;

    /// <summary>How long the peer gets to answer the close frame.</summary>
    public static readonly TimeSpan CloseHandshakeTimeout = TimeSpan.FromSeconds(2);

    /// <summary>The longest a connection lives after its close was queued: flushing the queue, then the close handshake.</summary>
    public static readonly TimeSpan CloseDeadline = CloseHandshakeTimeout + CloseHandshakeTimeout;

    private readonly Channel<Outgoing> _outgoing = Channel.CreateUnbounded<Outgoing>(new UnboundedChannelOptions { SingleReader = true });
    private int _pending;
    private volatile bool _closeQueued;
    private long _closeQueuedMs;

    /// <summary>Messages waiting in the send queue.</summary>
    public int PendingMessages => Volatile.Read(ref _pending);

    /// <inheritdoc/>
    public void Send(IProtocolMessage message)
    {
        ArgumentNullException.ThrowIfNull(message);
        Enqueue(new Outgoing(message, null));
    }

    /// <inheritdoc/>
    public bool TryEnqueueSnapshot(Snapshot snapshot)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        if (_closeQueued)
        {
            return true; // Closing: nothing more goes out, and the Room must not count this as slow.
        }

        if (Volatile.Read(ref _pending) >= SnapshotQueueLimit)
        {
            return false;
        }

        Enqueue(new Outgoing(snapshot, null));
        return true;
    }

    /// <inheritdoc/>
    public void Disconnect(DisconnectReason reason, ToyArtException error)
    {
        ArgumentNullException.ThrowIfNull(error);
        var status = reason switch
        {
            DisconnectReason.MalformedMessage or DisconnectReason.RateLimited or DisconnectReason.SlowConsumer => WebSocketCloseStatus.PolicyViolation,
            DisconnectReason.ServerShutdown => WebSocketCloseStatus.EndpointUnavailable,
            _ => WebSocketCloseStatus.NormalClosure,
        };
        Close(new Disconnect { Reason = reason, Code = error.Code, Message = error.What }, status);
    }

    /// <summary>Queues <paramref name="last"/> (when given) and the close frame; later messages are ignored.</summary>
    /// <param name="last">The final message (<c>Refused</c> or <c>Disconnect</c>), or null.</param>
    /// <param name="status">The WebSocket close status.</param>
    internal void Close(IProtocolMessage? last, WebSocketCloseStatus status)
    {
        if (_closeQueued)
        {
            return;
        }

        _closeQueued = true;
        Volatile.Write(ref _closeQueuedMs, NowMs());

        // Arm the abort now: a send blocked on a peer that stops reading would otherwise keep the
        // close entry (and the 2 s handshake timer behind it) waiting forever. The budget covers
        // flushing the queue plus the handshake; the send loop shortens it once the close frame is out.
        try
        {
            _abort.CancelAfter(CloseDeadline);
        }
        catch (ObjectDisposedException)
        {
            // Already finished.
        }

        Interlocked.Increment(ref _pending);
        _outgoing.Writer.TryWrite(new Outgoing(last, status));
    }

    private void Enqueue(Outgoing item)
    {
        if (_closeQueued)
        {
            return;
        }

        Interlocked.Increment(ref _pending);
        if (!_outgoing.Writer.TryWrite(item))
        {
            Interlocked.Decrement(ref _pending);
        }
    }

    private async Task SendLoopAsync()
    {
        try
        {
            await foreach (var item in _outgoing.Reader.ReadAllAsync(_abort.Token).ConfigureAwait(false))
            {
                Interlocked.Decrement(ref _pending);
                if (item.Message is { } message)
                {
                    await SendNowAsync(message).ConfigureAwait(false);
                }

                if (item.CloseStatus is { } status)
                {
                    if (_socket.State is WebSocketState.Open or WebSocketState.CloseReceived)
                    {
                        await _socket.CloseOutputAsync(status, null, _abort.Token).ConfigureAwait(false);
                    }

                    // The receive loop waits for the peer's close frame; abort if it never comes.
                    _abort.CancelAfter(CloseHandshakeTimeout);
                    return;
                }
            }
        }
        catch (Exception exception) when (exception is OperationCanceledException or WebSocketException or ObjectDisposedException or ChannelClosedException)
        {
            CancelQuietly();
        }
    }

    private async Task SendNowAsync(IProtocolMessage message)
    {
        byte[] bytes;
        try
        {
            bytes = RealtimeCodec.Encode(Encoding, message);
        }
        catch (ProtocolMessageException exception)
        {
            RealtimeLog.EncodeFailed(_hub.Logger, exception, ConnectionId, ProtocolInfo.NameOf(message.MessageId) ?? "?");
            return;
        }

        var type = Encoding == RealtimeEncoding.MessagePack ? WebSocketMessageType.Binary : WebSocketMessageType.Text;
        await _socket.SendAsync(bytes, type, endOfMessage: true, _abort.Token).ConfigureAwait(false);
        _hub.Metrics.RecordRealtimeMessage("out", ProtocolInfo.NameOf(message.MessageId)!, bytes.Length);
    }

    /// <summary>One queue entry: a message, a close, or a final message followed by the close.</summary>
    private readonly record struct Outgoing(IProtocolMessage? Message, WebSocketCloseStatus? CloseStatus);
}
