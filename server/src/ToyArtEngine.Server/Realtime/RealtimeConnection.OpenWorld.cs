using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// The connection side of Chunk requests (M13 contract §12.1, SEC-17): a <c>ChunkRequest</c> or
/// <c>ChunkRelease</c> goes to the Player's Room, which checks every want against the member's
/// server-known centre; outside a Room every want is refused at once with
/// <c>ChunkRefused{notOpenWorld}</c> (TAE8950) and a release is dropped.
/// </summary>
internal sealed partial class RealtimeConnection
{
    partial void DispatchChunkRequest(Player player, ChunkRequest message)
    {
        if (RoomManager.PostToRoom(player, new ChunkRequestCommand(player, this, message)))
        {
            return;
        }

        var error = ServerErrors.NotOpenWorld("No Room");
        foreach (var want in message.Wants)
        {
            Send(new ChunkRefused { ChunkX = want.ChunkX, ChunkZ = want.ChunkZ, Detail = want.Detail, Reason = ChunkRefusalReason.NotOpenWorld, Code = error.Code });
        }
    }

    partial void DispatchChunkRelease(Player player, ChunkRelease message)
    {
        if (!RoomManager.PostToRoom(player, new ChunkReleaseCommand(player, message)))
        {
            _hub.Metrics.RecordOpenWorldRequest("releasedOutsideRoom"); // Nothing to release: dropped.
        }
    }
}
