using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Rooms;

/// <summary>Owned updates: ownership, sanity checks, Corrections and storing the accepted state (M09 contract §9.6, §9.8).</summary>
internal sealed partial class Room
{
    /// <summary>TAE8906 and TAE8907 are logged at most once per connection, Net Id and code in this window.</summary>
    public const long RejectLogIntervalMs = 10_000;

    private void ApplyOwnedUpdate(OwnedUpdateCommand command, long nowMs)
    {
        // The connection already checked that the update's playerId is its Player (step 1).
        if (!_members.TryGetValue(command.Player.PlayerId, out var member))
        {
            return;
        }

        var update = command.Update;
        foreach (var state in update.Entities)
        {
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

            var verdict = SanityChecks.Check(entity, state, nowMs, _settings.Checks);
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

            Store(command, entity, state, nowMs);
        }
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

    private void Store(OwnedUpdateCommand command, ServerEntity entity, OwnedEntityState state, long nowMs)
    {
        var transform = TransformState.From(state.Transform);
        if (entity.Transform != transform)
        {
            entity.Transform = transform;
            entity.TransformChangedTick = ServerTick;
        }

        entity.Velocity = VelocityState.From(state.Velocity);
        if (state.Level is { } level && !string.Equals(level, entity.Level, StringComparison.Ordinal))
        {
            entity.Level = level;
            entity.LevelChangedTick = ServerTick;
        }

        if (entity.Prefab.Length == 0 && state.Prefab is { Length: > 0 } prefab)
        {
            entity.Prefab = prefab;
        }

        foreach (var blob in state.Components)
        {
            StoreBlob(command, entity, blob);
        }

        foreach (var componentId in state.RemovedComponents)
        {
            entity.Components.Remove(componentId);
        }

        entity.LastAcceptedTimeMs = nowMs;
    }

    private void StoreBlob(OwnedUpdateCommand command, ServerEntity entity, ComponentBlob blob)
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

        if (problem is not null)
        {
            RoomsLog.ComponentRejected(
                _logger, ToyArtErrorCodes.ComponentBlobRejected, Id, command.Player.PlayerId, entity.NetId, blob.ComponentId, blob.Data.Length, problem);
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
