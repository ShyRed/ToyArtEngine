using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The connection of a guest seat's <see cref="RoomMember"/> (M20 §11.3): its primary Player's
/// connection, seen through a filter. Messages that answer or address this Player alone
/// (<c>Correction</c>, <c>OwnershipChanged</c>, <c>EntityMessageDelivery</c>, <c>GameActionResult</c>,
/// <c>LocalPlayerAdded</c>, <c>LocalPlayerRefused</c>) go through; everything the connection already
/// gets once through its primary member (Snapshots, <c>RoomJoined</c>, <c>RoomLeft</c>, Level flow,
/// Critical Data, Edit ops, Chunk replies, Game events) is dropped, so the connection never receives
/// the same Room state twice. Game events carry no Player id, so an event sent to a guest seat alone
/// (its session-only inventory, for one) does not reach the client.
/// </summary>
/// <param name="connection">The primary Player's connection.</param>
internal sealed class GuestSeatClient(IRoomClient connection) : IRoomClient
{
    /// <summary>The primary Player's connection this seat shares.</summary>
    public IRoomClient Connection { get; } = connection ?? throw new ArgumentNullException(nameof(connection));

    /// <inheritdoc/>
    public string ConnectionId => Connection.ConnectionId;

    /// <inheritdoc/>
    public int PendingMessages => Connection.PendingMessages;

    /// <summary>True for the messages a guest seat's member passes to the shared connection.</summary>
    /// <param name="message">A message the Room sends to the member.</param>
    /// <returns>True when it addresses this Player alone.</returns>
    public static bool Forwards(IProtocolMessage message) =>
        message is Correction or OwnershipChanged or EntityMessageDelivery or GameActionResult or LocalPlayerAdded or LocalPlayerRefused;

    /// <inheritdoc/>
    public void Send(IProtocolMessage message)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (Forwards(message))
        {
            Connection.Send(message);
        }
    }

    /// <summary>Accepts and drops the Snapshot: the primary member's Snapshot covers every Player of the connection.</summary>
    /// <param name="snapshot">The Snapshot.</param>
    /// <returns>Always true.</returns>
    public bool TryEnqueueSnapshot(Snapshot snapshot) => true;

    /// <inheritdoc/>
    public void Disconnect(DisconnectReason reason, Diagnostics.ToyArtException error) => Connection.Disconnect(reason, error);
}
