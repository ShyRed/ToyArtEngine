using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// What a Room needs from a Realtime Connection: send, enqueue a Snapshot, close. Every member is
/// safe to call from a Room's tick loop and never blocks it. The realtime endpoint's connection
/// implements it; Room tests use an in-memory fake.
/// </summary>
internal interface IRoomClient
{
    /// <summary>The connection id ("c" + 12 base32 characters), for logs.</summary>
    string ConnectionId { get; }

    /// <summary>Messages waiting in the send queue (Snapshots and control messages); the Room drops droppable messages past a limit.</summary>
    int PendingMessages { get; }

    /// <summary>Queues a control message (RoomJoined, RoomLeft, Correction, …); never dropped.</summary>
    /// <param name="message">The message.</param>
    void Send(IProtocolMessage message);

    /// <summary>Queues a Snapshot unless the send queue is past half full.</summary>
    /// <param name="snapshot">The Snapshot.</param>
    /// <returns>False when the Snapshot was skipped (the Room keeps its baseline).</returns>
    bool TryEnqueueSnapshot(Snapshot snapshot);

    /// <summary>Queues <c>Disconnect</c> and closes the connection after it.</summary>
    /// <param name="reason">Why the server closes.</param>
    /// <param name="error">The error whose code and text the message carries.</param>
    void Disconnect(DisconnectReason reason, Diagnostics.ToyArtException error);
}
