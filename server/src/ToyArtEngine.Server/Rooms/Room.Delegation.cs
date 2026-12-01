using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Delegated simulation (M10 contract §6.3, NET-25, ADR 0074): every Tick, each delegated Entity whose
/// Owner is 0 or not a connected member goes to the connected, synced member with a placed Player
/// Character and the lowest reported RTT (0 = unknown ranks after every known value; ties: lowest
/// Player id). Assignments stay when a better member joins; with no candidate the Entity is dormant
/// (Owner 0, no message). A drop is reassigned in the Tick its <c>DisconnectedCommand</c> is applied.
/// </summary>
internal sealed partial class Room
{
    private void AssignDelegates(long nowMs)
    {
        RoomMember? best = null;
        var searched = false;
        foreach (var entity in _entities.Values)
        {
            if (!entity.Delegated || entity.IsPlayerCharacter || IsConnectedMember(entity.OwnerPlayerId))
            {
                continue;
            }

            if (!searched)
            {
                best = BestDelegate();
                searched = true;
            }

            if (best is null)
            {
                if (entity.OwnerPlayerId != 0)
                {
                    ChangeOwner(entity, 0, nowMs); // Dormant until a Player can take it.
                }

                continue;
            }

            var reason = entity.OwnerPlayerId != 0 ? OwnershipReason.OwnerLeft : entity.AssignReason;
            ChangeOwner(entity, best.Player.PlayerId, nowMs);
            entity.AssignReason = OwnershipReason.Delegated;
            SendAssignment(best, entity, reason);
            _metrics.RecordDelegation();
            AuthorityLog.Delegated(_logger, Id, entity.NetId, best.Player.PlayerId, reason == OwnershipReason.OwnerLeft ? "ownerLeft" : "delegated");
        }
    }

    /// <summary>The member a delegated Entity goes to now, or null when no member qualifies.</summary>
    private RoomMember? BestDelegate()
    {
        RoomMember? best = null;
        foreach (var member in _members.Values)
        {
            if (member.Client is null || !member.Synced || member.AwaitingLevelStart || !ReferenceEquals(member.Player.Room, this)
                || !_entities.TryGetValue(member.NetId, out var character) || character.Transform is null)
            {
                continue;
            }

            if (best is null || Ranks(member, best))
            {
                best = member;
            }
        }

        return best;
    }

    /// <summary>True when <paramref name="candidate"/> ranks before <paramref name="current"/>: known lower RTT, then lower Player id.</summary>
    private static bool Ranks(RoomMember candidate, RoomMember current)
    {
        var a = candidate.RttMs <= 0 ? int.MaxValue : candidate.RttMs;
        var b = current.RttMs <= 0 ? int.MaxValue : current.RttMs;
        return a != b ? a < b : candidate.Player.PlayerId < current.Player.PlayerId;
    }

    private bool IsConnectedMember(int playerId) =>
        playerId != 0 && _members.TryGetValue(playerId, out var member) && member.Client is not null;
}
