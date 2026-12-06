using System.Diagnostics.CodeAnalysis;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>The Room's Entity store as Rule Handlers see it (<see cref="IRoomEntities"/>): read-only views plus <see cref="SetOwner"/>, <see cref="Spawn"/> and <see cref="Despawn"/>.</summary>
/// <param name="room">The Room.</param>
internal sealed class RoomEntitiesView(Room room) : IRoomEntities
{
    /// <summary>The position in metres of a stored transform.</summary>
    /// <param name="transform">The quantized transform.</param>
    /// <param name="chunkSizeMeters">The Chunk size.</param>
    /// <returns>The position.</returns>
    public static Vector3d PositionOf(TransformState transform, int chunkSizeMeters)
    {
        var (x, y, z) = Quantization.DequantizePosition(transform.ToNet(), chunkSizeMeters);
        return new Vector3d(x, y, z);
    }

    /// <inheritdoc/>
    public bool TryGet(uint netId, out RoomEntityInfo entity)
    {
        room.SyncContext.CheckOnRoomThread();
        if (room.Entities.TryGetValue(netId, out var stored))
        {
            entity = Info(stored);
            return true;
        }

        entity = default;
        return false;
    }

    /// <inheritdoc/>
    public bool TryGetByStableId(string stableId, out RoomEntityInfo entity)
    {
        room.SyncContext.CheckOnRoomThread();
        ArgumentNullException.ThrowIfNull(stableId);
        if (room.EntityByStableId(stableId) is { } stored)
        {
            entity = Info(stored);
            return true;
        }

        entity = default;
        return false;
    }

    /// <inheritdoc/>
    public IReadOnlyList<RoomEntityInfo> Near(Vector3d position, double radiusMeters)
    {
        room.SyncContext.CheckOnRoomThread();
        var near = new List<(double Distance, RoomEntityInfo Entity)>();
        foreach (var stored in room.Entities.Values)
        {
            if (stored.Transform is null)
            {
                continue;
            }

            var info = Info(stored);
            var distance = info.Position.DistanceTo(position);
            if (distance <= radiusMeters)
            {
                near.Add((distance, info));
            }
        }

        return [.. near.OrderBy(entry => entry.Distance).ThenBy(entry => entry.Entity.NetId).Select(entry => entry.Entity)];
    }

    /// <inheritdoc/>
    public bool TryReadComponent<T>(uint netId, ServerComponentDescriptor<T> component, [MaybeNullWhen(false)] out T value)
    {
        room.SyncContext.CheckOnRoomThread();
        ArgumentNullException.ThrowIfNull(component);
        if (room.Entities.TryGetValue(netId, out var stored)
            && room.ComponentNames.IdOf(component.Name) is { } componentId
            && stored.Components.TryGetValue(componentId, out var blob))
        {
            try
            {
                value = component.Decode(blob.Data);
                return true;
            }
            catch (ProtocolMessageException)
            {
                // The blob does not fit the declared fields: treated as missing.
            }
        }

        value = default;
        return false;
    }

    /// <inheritdoc/>
    public void SetOwner(uint netId, int ownerPlayerId)
    {
        room.SyncContext.CheckOnRoomThread();
        ArgumentOutOfRangeException.ThrowIfNegative(ownerPlayerId);
        room.SetOwnerByRule(netId, ownerPlayerId);
    }

    /// <inheritdoc/>
    public uint Spawn(string prefab, Vector3d position, QuaternionD? rotation = null, SpawnOptions? options = null)
    {
        room.SyncContext.CheckOnRoomThread();
        return room.SpawnTransient(prefab, position, rotation, options);
    }

    /// <inheritdoc/>
    public bool Despawn(uint netId)
    {
        room.SyncContext.CheckOnRoomThread();
        return room.DespawnEntity(netId);
    }

    private RoomEntityInfo Info(ServerEntity stored)
    {
        var chunkSize = room.GameplaySettings.ChunkSizeMeters;
        var position = stored.Transform is { } transform ? PositionOf(transform, chunkSize) : default;
        var rotation = QuaternionD.Identity;
        if (stored.Transform is { } placed)
        {
            var (x, y, z, w) = Quantization.DequantizeRotation(placed.Rotation);
            rotation = new QuaternionD(x, y, z, w);
        }

        return new RoomEntityInfo(stored.NetId, stored.StableId, stored.Prefab, stored.OwnerPlayerId, stored.Transform is not null, position, rotation);
    }
}
