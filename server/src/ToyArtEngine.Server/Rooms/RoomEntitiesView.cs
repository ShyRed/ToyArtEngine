using System.Diagnostics.CodeAnalysis;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// A Room's Entity store as Rule Handlers see it (M10 contract §8.2 <see cref="IRoomEntities"/>):
/// read-only views of the stored Entities, server-visible Component reads and
/// <see cref="SetOwner"/>. Room thread only.
/// </summary>
/// <param name="room">The Room.</param>
internal sealed class RoomEntitiesView(Room room) : IRoomEntities
{
    /// <inheritdoc/>
    public bool TryGet(uint netId, out RoomEntityInfo entity)
    {
        if (room.Entities.TryGetValue(netId, out var stored))
        {
            entity = room.InfoOf(stored);
            return true;
        }

        entity = default;
        return false;
    }

    /// <inheritdoc/>
    public bool TryGetByStableId(string stableId, out RoomEntityInfo entity)
    {
        if (room.EntityByStableId(stableId) is { } stored)
        {
            entity = room.InfoOf(stored);
            return true;
        }

        entity = default;
        return false;
    }

    /// <inheritdoc/>
    public IReadOnlyList<RoomEntityInfo> Near(Vector3d position, double radiusMeters)
    {
        var near = new List<(double Distance, RoomEntityInfo Info)>();
        foreach (var stored in room.Entities.Values)
        {
            if (stored.Transform is null)
            {
                continue;
            }

            var info = room.InfoOf(stored);
            var distance = info.Position.DistanceTo(position);
            if (distance <= radiusMeters)
            {
                near.Add((distance, info));
            }
        }

        return [.. near.OrderBy(entry => entry.Distance).ThenBy(entry => entry.Info.NetId).Select(entry => entry.Info)];
    }

    /// <inheritdoc/>
    public bool TryReadComponent<T>(uint netId, ServerComponentDescriptor<T> component, [MaybeNullWhen(false)] out T value)
    {
        ArgumentNullException.ThrowIfNull(component);
        value = default;
        if (!room.Entities.TryGetValue(netId, out var stored) || room.ComponentNames.IdOf(component.Name) is not { } componentId
            || !stored.Components.TryGetValue(componentId, out var blob))
        {
            return false;
        }

        try
        {
            value = component.Decode(blob.Data);
            return true;
        }
        catch (ProtocolMessageException)
        {
            return false;
        }
    }

    /// <inheritdoc/>
    public void SetOwner(uint netId, int ownerPlayerId) => room.SetOwnerByRule(netId, ownerPlayerId, room.CurrentTimeMs);
}
