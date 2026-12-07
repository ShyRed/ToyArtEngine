using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Bench;

/// <summary>
/// An in-process connection of a bench member: accepts every Snapshot like a fast client and keeps
/// only the RoomJoined answer, so 64 members over 800 Ticks do not fill memory the way the test
/// kit's recording clients would.
/// </summary>
internal sealed class BenchClient : IRoomClient
{
    private volatile RoomJoined? _joined;
    private volatile bool _disconnected;

    /// <inheritdoc/>
    public string ConnectionId { get; } = RoomIds.NewConnectionId();

    /// <inheritdoc/>
    public int PendingMessages => 0;

    /// <summary>The Room's answer to the join, once it arrived.</summary>
    public RoomJoined? Joined => _joined;

    /// <summary>True once the Room disconnected this client.</summary>
    public bool Disconnected => _disconnected;

    /// <inheritdoc/>
    public void Send(IProtocolMessage message)
    {
        if (message is RoomJoined joined)
        {
            _joined = joined;
        }
    }

    /// <inheritdoc/>
    public bool TryEnqueueSnapshot(Snapshot snapshot) => true;

    /// <inheritdoc/>
    public void Disconnect(DisconnectReason reason, ToyArtException error) => _disconnected = true;
}
