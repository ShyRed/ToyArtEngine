using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Realtime;

/// <summary>
/// Several Players on one connection (M20 §11.2, §11.3): <c>AddLocalPlayer</c> seats a guest seat
/// through the Room manager, and every message that acts for a Player names it in <c>playerId</c>
/// (0 = the primary Player). A <c>playerId</c> that is not a Player of this connection makes the
/// message malformed (TAE8905, M09 §9.8 step 1), as <c>OwnedUpdate.playerId</c> always did.
/// </summary>
internal sealed partial class RealtimeConnection
{
    /// <summary>The Player of this connection <paramref name="playerId"/> names, or null after rejecting the message.</summary>
    /// <param name="primary">The connection's primary Player.</param>
    /// <param name="playerId">The message's <c>playerId</c>.</param>
    /// <param name="path">The field, for the log line.</param>
    /// <returns>The acting Player, or null (the connection is closing).</returns>
    private Player? ActingPlayer(Player primary, int playerId, string path)
    {
        if (primary.ConnectionPlayer(playerId) is { } player)
        {
            return player;
        }

        Reject(path, "not a Player of this connection");
        return null;
    }

    /// <summary>Seats a Local Player: answers a refusal at once, or closes the connection for a malformed request (TAE8965).</summary>
    private void DispatchAddLocalPlayer(Player primary, AddLocalPlayer request)
    {
        var answer = _hub.Rooms.AddLocalPlayer(primary, this, request, _hub.Players.CreateGuest);
        if (answer.Refusal is { } refusal)
        {
            Send(refusal);
        }
        else if (answer.Malformed is { } error)
        {
            RealtimeLog.Rejected(_hub.Logger, error.Code, ConnectionId, "AddLocalPlayer.slot", error.What);
            _hub.Metrics.RecordRealtimeRejected("malformed");
            Disconnect(DisconnectReason.MalformedMessage, error);
        }
    }
}
