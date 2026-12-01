using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>Owned updates: ownership, sanity checks, Corrections and storing the accepted state (M09 contract §9.6, §9.8).</summary>
internal sealed partial class Room
{
    /// <summary>TAE8906, TAE8907 and TAE8912 are logged at most once per connection, Net Id and code in this window.</summary>
    public const long RejectLogIntervalMs = 10_000;

    /// <summary>The most Components one Entity holds: the schema's item limit of <c>EntitySpawn.components</c>.</summary>
    public const int MaxComponentsPerEntity = 64;

    private readonly HashSet<uint> _seenNetIds = [];

    private void ApplyOwnedUpdate(OwnedUpdateCommand command, long nowMs)
    {
        // The connection already checked that the update's playerId is its Player (step 1).
        if (!_members.TryGetValue(command.Player.PlayerId, out var member) || !ReferenceEquals(command.Player.Room, this))
        {
            return; // Not a member, or already reserved elsewhere: no Correction may reach the new Room.
        }

        var update = command.Update;
        if (!member.Synced)
        {
            if (!NamesThisRoom(update, member))
            {
                return; // Sent for the previous Room before RoomJoined arrived: drop it quietly.
            }

            member.Synced = true;
        }

        _seenNetIds.Clear();
        foreach (var state in update.Entities)
        {
            if (!_seenNetIds.Add(state.NetId))
            {
                continue; // A Net Id repeated in one message is applied once.
            }

            if (!_entities.TryGetValue(state.NetId, out var entity))
            {
                continue; // Step 2: unknown, maybe just despawned.
            }

            if (entity.OwnerPlayerId != command.Player.PlayerId)
            {
                _metrics.RecordRealtimeRejected("notOwner");
                if (ShouldLog(member, ToyArtErrorCodes.NotOwner, state.NetId, nowMs))
                {
                    RoomsLog.NotOwner(_logger, ToyArtErrorCodes.NotOwner, command.Client.ConnectionId, command.Player.PlayerId, state.NetId, entity.OwnerPlayerId);
                }

                continue;
            }

            var verdict = SanityChecks.Check(entity, state, nowMs, ServerTick, _settings.Checks);
            if (verdict is SanityVerdict.OutOfBounds or SanityVerdict.Teleport or SanityVerdict.Speed)
            {
                Correct(command, member, entity, SanityChecks.ReasonOf(verdict), nowMs);
                continue;
            }

            if (verdict == SanityVerdict.AcceptTeleport)
            {
                entity.LastTeleportTimeMs = nowMs;
                RoomsLog.Teleported(_logger, command.Player.PlayerId, entity.NetId);
            }

            SanityChecks.BeginStep(entity, verdict, TransformState.From(state.Transform), nowMs, ServerTick);
            Store(command, member, entity, state, nowMs);
        }
    }

    /// <summary>
    /// True when the update was sent after the client learned of this Room: it carries the member's
    /// Net Id with this Room's Level. The first update after <c>RoomJoined</c> always reports the Level;
    /// updates meant for the previous Room carry its Net Id and its Level, or no Level at all.
    /// </summary>
    private bool NamesThisRoom(OwnedUpdate update, RoomMember member)
    {
        foreach (var state in update.Entities)
        {
            if (state.NetId == member.NetId && string.Equals(state.Level, Level, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    private void Correct(OwnedUpdateCommand command, RoomMember member, ServerEntity entity, CorrectionReason reason, long nowMs)
    {
        var name = SanityChecks.NameOf(reason);
        command.Client.Send(new Correction
        {
            NetId = entity.NetId,
            ClientSeq = command.Update.ClientSeq,
            Reason = reason,
            Transform = entity.Transform!.Value.ToNet(),
            Velocity = entity.Velocity.ToNet(),
        });
        _metrics.RecordCorrection(name);
        if (ShouldLog(member, ToyArtErrorCodes.OwnedUpdateCorrected, entity.NetId, nowMs))
        {
            RoomsLog.Corrected(_logger, ToyArtErrorCodes.OwnedUpdateCorrected, command.Client.ConnectionId, command.Player.PlayerId, entity.NetId, name);
        }
    }

    private void Store(OwnedUpdateCommand command, RoomMember member, ServerEntity entity, OwnedEntityState state, long nowMs)
    {
        var transform = TransformState.From(state.Transform);
        if (entity.Transform != transform)
        {
            entity.Transform = transform;
            entity.TransformChangedTick = ServerTick;
        }

        entity.Velocity = VelocityState.From(state.Velocity);
        if (!entity.IsLevelBound && state.Level is { } level && !string.Equals(level, entity.Level, StringComparison.Ordinal))
        {
            entity.Level = level;
            entity.LevelChangedTick = ServerTick;
        }

        if (!entity.IsLevelBound && entity.Prefab.Length == 0 && state.Prefab is { Length: > 0 } prefab)
        {
            entity.Prefab = prefab;
        }

        foreach (var blob in state.Components)
        {
            StoreBlob(command, member, entity, blob, nowMs);
        }

        foreach (var componentId in state.RemovedComponents)
        {
            entity.Components.Remove(componentId);
        }

        entity.LastAcceptedTimeMs = nowMs;
        entity.LastOwnedUpdateMs = nowMs; // The held idle timeout (M10 §6.2).
    }

    private void StoreBlob(OwnedUpdateCommand command, RoomMember member, ServerEntity entity, ComponentBlob blob, long nowMs)
    {
        string? problem = null;
        if (blob.Data.Length > _settings.MaxComponentBytes)
        {
            problem = $"larger than {_settings.MaxComponentBytes} bytes";
            _metrics.RecordRealtimeRejected("componentTooLarge");
        }
        else if (!_names.Contains(blob.ComponentId))
        {
            problem = "the id is not in the Room's Component name table";
        }
        else if (entity.Components.Count >= MaxComponentsPerEntity && !entity.Components.ContainsKey(blob.ComponentId))
        {
            problem = $"the Entity already holds {MaxComponentsPerEntity} Components";
            _metrics.RecordRealtimeRejected("tooManyComponents");
        }

        if (problem is not null)
        {
            if (ShouldLog(member, ToyArtErrorCodes.ComponentBlobRejected, entity.NetId, nowMs))
            {
                RoomsLog.ComponentRejected(
                    _logger, ToyArtErrorCodes.ComponentBlobRejected, Id, command.Player.PlayerId, entity.NetId, blob.ComponentId, blob.Data.Length, problem);
            }

            return;
        }

        if (entity.Components.TryGetValue(blob.ComponentId, out var stored) && stored.Data.AsSpan().SequenceEqual(blob.Data))
        {
            return;
        }

        entity.Components[blob.ComponentId] = new ComponentState(blob.Data, ServerTick);
    }

    private static bool ShouldLog(RoomMember member, string code, uint netId, long nowMs)
    {
        if (member.LastLogMs.TryGetValue((code, netId), out var last) && nowMs - last < RejectLogIntervalMs)
        {
            return false;
        }

        member.LastLogMs[(code, netId)] = nowMs;
        return true;
    }
}
