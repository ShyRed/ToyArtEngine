using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Ownership Transfer (M10 contract §6.2, NET-09): requests and releases in inbox order, the held
/// idle timeout, and releases when a Player leaves or drops. A grant makes the requester the Owner
/// and holder and hands it the last accepted state; the delegate that lost the Entity hears
/// <c>revoked</c>; everyone else sees <c>EntityUpdate.owner</c> in the next Snapshot. The first valid
/// request in a Tick wins: later ones meet the held check.
/// </summary>
internal sealed partial class Room
{
    /// <summary>B1: idle releases, then delegation (released Entities find a delegate in the same Tick), then the Level flow.</summary>
    partial void TickAuthority(long nowMs)
    {
        ReleaseIdleHolds(nowMs);
        AssignDelegates(nowMs);
        TickLevelFlow(nowMs);
    }

    partial void ApplyOwnershipRequest(OwnershipCommand command, long nowMs)
    {
        var playerId = command.Player.PlayerId;
        _entities.TryGetValue(command.NetId, out var entity);
        if (!_members.TryGetValue(playerId, out var member) || !ReferenceEquals(command.Player.Room, this))
        {
            Deny(command, entity, command.Release ? ToyArtErrorCodes.ReleaseNotOwner : ToyArtErrorCodes.NotTransferable);
            return;
        }

        if (command.Release)
        {
            ApplyRelease(command, member, entity, nowMs);
            return;
        }

        var denial = entity is null || entity.IsPlayerCharacter || !entity.Transferable ? ToyArtErrorCodes.NotTransferable
            : entity.HeldByPlayerId != 0 && entity.HeldByPlayerId != playerId ? ToyArtErrorCodes.OwnershipHeld
            : !InReach(member, entity) ? ToyArtErrorCodes.OwnershipTooFar
            : entity.OwnerPlayerId != playerId && WithinCooldown(entity, nowMs) ? ToyArtErrorCodes.OwnershipCooldown
            : null;
        if (denial is not null)
        {
            Deny(command, entity, denial);
            return;
        }

        var previous = entity!.OwnerPlayerId;
        if (previous != playerId)
        {
            ChangeOwner(entity, playerId, nowMs);
            if (_members.TryGetValue(previous, out var loser))
            {
                loser.Client?.Send(new OwnershipChanged
                {
                    RequestId = 0,
                    NetId = entity.NetId,
                    OwnerPlayerId = playerId,
                    Granted = false,
                    Reason = OwnershipReason.Revoked,
                    Code = "",
                });
            }
        }

        entity.HeldByPlayerId = playerId;
        entity.LastOwnedUpdateMs = nowMs;
        command.Client.Send(new OwnershipChanged
        {
            RequestId = command.RequestId,
            NetId = entity.NetId,
            OwnerPlayerId = playerId,
            Granted = true,
            Reason = OwnershipReason.Requested,
            Code = "",
            State = entity.State(),
        });
        _metrics.RecordOwnership("granted");
        AuthorityLog.Ownership(_logger, Id, playerId, "requested", entity.NetId, "granted");
    }

    /// <summary>
    /// Moves ownership as a Rule Handler decides (<c>IRoomEntities.SetOwner</c>, §8.2): no request
    /// checks, the hold is cleared; the new Owner gets the state (<c>delegated</c>), the old one hears
    /// <c>revoked</c>. Owner 0 of a delegated Entity is reassigned by the next delegation pass.
    /// </summary>
    /// <param name="netId">The Entity.</param>
    /// <param name="ownerPlayerId">The new Owner (0 = the server), a member or 0.</param>
    /// <param name="nowMs">The server time.</param>
    /// <returns>False when the Entity is unknown, a Player Character, or the Owner is not a member.</returns>
    internal bool SetOwnerByRule(uint netId, int ownerPlayerId, long nowMs)
    {
        if (!_entities.TryGetValue(netId, out var entity) || entity.IsPlayerCharacter || (ownerPlayerId != 0 && !_members.ContainsKey(ownerPlayerId)))
        {
            return false;
        }

        entity.HeldByPlayerId = 0;
        var previous = entity.OwnerPlayerId;
        if (previous == ownerPlayerId)
        {
            return true;
        }

        ChangeOwner(entity, ownerPlayerId, nowMs);
        if (_members.TryGetValue(previous, out var loser))
        {
            loser.Client?.Send(new OwnershipChanged
            {
                RequestId = 0,
                NetId = netId,
                OwnerPlayerId = ownerPlayerId,
                Granted = false,
                Reason = OwnershipReason.Revoked,
                Code = "",
            });
        }

        if (_members.TryGetValue(ownerPlayerId, out var winner))
        {
            SendAssignment(winner, entity, OwnershipReason.Delegated);
        }

        return true;
    }

    private void ApplyRelease(OwnershipCommand command, RoomMember member, ServerEntity? entity, long nowMs)
    {
        var playerId = member.Player.PlayerId;
        if (entity is null || entity.IsPlayerCharacter || entity.OwnerPlayerId != playerId)
        {
            Deny(command, entity, ToyArtErrorCodes.ReleaseNotOwner);
            return;
        }

        var next = ReturnToDefaultAuthority(entity, playerId, nowMs);
        command.Client.Send(new OwnershipChanged
        {
            RequestId = command.RequestId,
            NetId = entity.NetId,
            OwnerPlayerId = next,
            Granted = true,
            Reason = OwnershipReason.Released,
            Code = "",
        });
        _metrics.RecordOwnership("released");
        AuthorityLog.Ownership(_logger, Id, playerId, "released", entity.NetId, "granted");
    }

    /// <summary>
    /// Clears the hold and gives the Entity to its default authority: a delegated one to the delegate
    /// §6.3 picks now (which may be <paramref name="holder"/>, who then keeps it), a server one to Owner 0.
    /// </summary>
    /// <returns>The Owner afterwards.</returns>
    private int ReturnToDefaultAuthority(ServerEntity entity, int holder, long nowMs)
    {
        entity.HeldByPlayerId = 0;
        var next = entity.Delegated ? BestDelegate()?.Player.PlayerId ?? 0 : 0;
        if (next == entity.OwnerPlayerId)
        {
            return next;
        }

        ChangeOwner(entity, next, nowMs);
        if (next != 0 && next != holder && _members.TryGetValue(next, out var assignee))
        {
            SendAssignment(assignee, entity, OwnershipReason.Delegated);
            _metrics.RecordDelegation();
        }

        return next;
    }

    /// <summary>A held Entity whose Owner sent no state for it for <c>HeldIdleTimeout</c> is released (<c>idle</c>).</summary>
    private void ReleaseIdleHolds(long nowMs)
    {
        foreach (var entity in _entities.Values)
        {
            if (entity.HeldByPlayerId == 0 || nowMs - Math.Max(entity.LastOwnedUpdateMs, entity.LastOwnerChangeMs) < _settings.HeldIdleTimeoutMs)
            {
                continue;
            }

            var holder = entity.HeldByPlayerId;
            var next = ReturnToDefaultAuthority(entity, holder, nowMs);
            if (_members.TryGetValue(holder, out var member))
            {
                member.Client?.Send(new OwnershipChanged
                {
                    RequestId = 0,
                    NetId = entity.NetId,
                    OwnerPlayerId = next,
                    Granted = next == holder,
                    Reason = OwnershipReason.Idle,
                    Code = "",
                });
            }

            AuthorityLog.Ownership(_logger, Id, holder, "idle", entity.NetId, "released");
        }
    }

    /// <summary>A leaving member gives up everything it holds or owns at once (<c>ownerLeft</c>): the delegation pass reassigns.</summary>
    partial void OnMemberLeavingAuthority(RoomMember member, long nowMs)
    {
        var playerId = member.Player.PlayerId;
        foreach (var entity in _entities.Values)
        {
            if (entity.IsPlayerCharacter)
            {
                continue;
            }

            if (entity.HeldByPlayerId == playerId)
            {
                entity.HeldByPlayerId = 0;
            }

            if (entity.OwnerPlayerId == playerId && entity.IsLevelBound)
            {
                ChangeOwner(entity, 0, nowMs);
                entity.AssignReason = OwnershipReason.OwnerLeft;
            }
        }

        UpdateHost(excludePlayerId: playerId);
    }

    /// <summary>
    /// A dropped member releases what it holds at once (<c>ownerLeft</c>); its delegated Entities are
    /// reassigned by this Tick's delegation pass (its Owner is no longer connected), server ones go to Owner 0.
    /// </summary>
    partial void OnMemberDisconnected(RoomMember member, long nowMs)
    {
        var playerId = member.Player.PlayerId;
        foreach (var entity in _entities.Values)
        {
            if (entity.IsPlayerCharacter || entity.OwnerPlayerId != playerId)
            {
                continue;
            }

            entity.HeldByPlayerId = 0;
            entity.AssignReason = OwnershipReason.OwnerLeft;
            if (!entity.Delegated)
            {
                ChangeOwner(entity, 0, nowMs);
            }
        }
    }

    /// <summary>The one place an Owner changes: records the Tick and time (cooldown, idle) and restarts the speed check's step.</summary>
    private void ChangeOwner(ServerEntity entity, int ownerPlayerId, long nowMs)
    {
        entity.OwnerPlayerId = ownerPlayerId;
        entity.OwnerChangedTick = ServerTick;
        entity.LastOwnerChangeMs = nowMs;
        entity.LastOwnedUpdateMs = nowMs;
        entity.StepTick = null;
    }

    /// <summary>Tells <paramref name="member"/> it now simulates <paramref name="entity"/>, with the last accepted state.</summary>
    private static void SendAssignment(RoomMember member, ServerEntity entity, OwnershipReason reason) =>
        member.Client?.Send(new OwnershipChanged
        {
            RequestId = 0,
            NetId = entity.NetId,
            OwnerPlayerId = member.Player.PlayerId,
            Granted = true,
            Reason = reason,
            Code = "",
            State = entity.State(),
        });

    private void Deny(OwnershipCommand command, ServerEntity? entity, string code)
    {
        command.Client.Send(new OwnershipChanged
        {
            RequestId = command.RequestId,
            NetId = command.NetId,
            OwnerPlayerId = entity?.OwnerPlayerId ?? 0,
            Granted = false,
            Reason = OwnershipReason.Denied,
            Code = code,
        });
        _metrics.RecordOwnership(code);
        AuthorityLog.Ownership(_logger, Id, command.Player.PlayerId, command.Release ? "released" : "requested", command.NetId, code);
    }

    private bool WithinCooldown(ServerEntity entity, long nowMs) =>
        entity.LastOwnerChangeMs != long.MinValue && nowMs - entity.LastOwnerChangeMs < _settings.OwnershipCooldownMs;

    /// <summary>True when the member's placed Player Character is within <c>MaxOwnershipDistance</c> of the Entity.</summary>
    private bool InReach(RoomMember member, ServerEntity entity) =>
        !member.AwaitingLevelStart
        && PositionOf(member.NetId) is { } character
        && PositionOf(entity.NetId) is { } target
        && character.DistanceTo(target) <= _settings.MaxOwnershipDistance;

    /// <summary>The stored position of an Entity in metres, or null when unknown or unplaced.</summary>
    internal Gameplay.Vector3d? PositionOf(uint netId)
    {
        if (!_entities.TryGetValue(netId, out var entity) || entity.Transform is not { } transform)
        {
            return null;
        }

        var (x, y, z) = Quantization.DequantizePosition(transform.ToNet(), _settings.ChunkSizeMeters);
        return new Gameplay.Vector3d(x, y, z);
    }
}
