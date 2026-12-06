using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// The Gameplay Kit's server side in a Room (M16 contract §18): the kit Tick (Spawners, collectible
/// respawns, World Transformations that ended, then <c>FlagsChanged</c>), the kit state a member gets
/// on join, resume and Level start, the content documents the built-in actions read, and the
/// collectible data of an Entity. Room thread only.
/// </summary>
internal sealed partial class Room
{
    private readonly List<PendingRespawn> _respawns = [];
    private readonly Dictionary<string, CollectibleInfo?> _prefabCollectibles = new(StringComparer.Ordinal);
    private KitContent? _kitContent;
    private IBuildRules? _buildRules;

    /// <summary>The kit documents read from the Project content (dialogues, World Transformations), cached for the Room's life.</summary>
    internal KitContent KitContent => _kitContent ??= new KitContent(Services.Provider.GetService<IContentDocuments>())
    {
        Problem = (assetId, problem) => KitLog.ContentUnusable(
            _logger, assetId.StartsWith("dialogue.", StringComparison.Ordinal) ? ToyArtErrorCodes.UnknownDialogue : ToyArtErrorCodes.UnknownWorldTransformation, Id, assetId, problem),
    };

    /// <summary>The Game's build rules (<c>AddBuildRules</c>), else the default cost rules of <c>AddBuildable</c> (M16 §18.4).</summary>
    internal IBuildRules BuildRules => _buildRules ??= Services.Provider.GetService<IBuildRules>() ?? new CostBuildRules(Services.Gameplay);

    /// <summary>Where a networked Entity is now in metres; null while it is unplaced.</summary>
    /// <param name="entity">The Entity.</param>
    /// <returns>The position.</returns>
    internal Vector3d? PositionOf(ServerEntity entity) => entity.Transform is { } transform ? ToWorld(transform).Position : null;

    /// <summary>The kit Tick, after the Game Actions and before persistence: Spawners, respawns, transformations, then Flags.</summary>
    private void TickKit(long nowMs)
    {
        GameplayTimeMs = nowMs;
        TickSpawners();
        TickRespawns();
        ExpireTransformations(nowMs);
        SyncFlags();
    }

    /// <summary>The kit state of a member that joined, resumed or started on a Level: Flags in full and the running transformations.</summary>
    /// <param name="member">The member.</param>
    private void SendKitState(RoomMember member)
    {
        SendFullFlags(member);
        SendRunningTransformations(member);
    }

    /// <summary>The Game World changed (Level start or change): collectible respawns and running transformations of the old one end.</summary>
    private void ResetKitForWorld()
    {
        _respawns.Clear();
        _prefabCollectibles.Clear();
        ClearTransformations();
    }

    /// <summary>
    /// The collectible of a networked Entity, read from content only (invariant 5): its Level entry
    /// (merged over its Prefab root), else its Prefab's root (read with the Level, else through the
    /// Level catalog once per Prefab and Room). Null when it is not a collectible.
    /// </summary>
    /// <param name="entity">The Entity.</param>
    /// <returns>The collectible.</returns>
    internal CollectibleInfo? CollectibleOf(ServerEntity entity)
    {
        if (!entity.Transient && entity.StableId.Length > 0 && LevelInfo.Collectibles.TryGetValue(entity.StableId, out var entry))
        {
            return entry;
        }

        if (entity.Prefab.Length == 0)
        {
            return null;
        }

        if (LevelInfo.PrefabCollectibles.TryGetValue(entity.Prefab, out var known))
        {
            return known;
        }

        if (!_prefabCollectibles.TryGetValue(entity.Prefab, out var read))
        {
            read = Services.Levels.PrefabCollectible(entity.Prefab);
            _prefabCollectibles[entity.Prefab] = read;
        }

        return read;
    }

    /// <summary>
    /// Removes a picked-up collectible (§18.3): through the Edit Layer when the Game World persists, it
    /// never respawns and it is a Level or Edit Layer Entity; else a transient despawn, and a respawn
    /// after <see cref="CollectibleInfo.RespawnS"/> when it has a Stable ID that is not transient.
    /// </summary>
    /// <param name="entity">The Entity.</param>
    /// <param name="collectible">Its collectible.</param>
    internal void RemoveCollectible(ServerEntity entity, CollectibleInfo collectible)
    {
        if (PersistenceWritable && collectible.RespawnS <= 0 && !entity.Transient && entity.StableId.Length > 0)
        {
            try
            {
                if (RemoveEdit(entity.StableId))
                {
                    return;
                }
            }
            catch (ToyArtException exception) when (exception.Code is ToyArtErrorCodes.EditLayerLimit or ToyArtErrorCodes.ChunkNotLoaded)
            {
                // The Edit Layer cannot take the removal: a transient despawn instead (it returns on the next Room start).
            }
        }

        var (position, rotation) = entity.Transform is { } transform ? ToWorld(transform) : (default, QuaternionD.Identity);
        DespawnEntity(entity.NetId);
        if (collectible.RespawnS > 0 && !entity.Transient && entity.StableId.Length > 0)
        {
            var due = ServerTick + (uint)Math.Max(1, SpawnSchedule.SecondsToTicks(collectible.RespawnS, _settings.TickRateHz));
            _respawns.Add(new PendingRespawn(
                entity.StableId, entity.Prefab, position, rotation, new NetworkedSettings(entity.Delegated, entity.Transferable, entity.Persist), due));
        }
    }

    private void TickRespawns()
    {
        for (var index = _respawns.Count - 1; index >= 0; index--)
        {
            var respawn = _respawns[index];
            if (ServerTick < respawn.DueTick)
            {
                continue;
            }

            _respawns.RemoveAt(index);
            SpawnNetworked(respawn.StableId, respawn.Prefab, respawn.Position, respawn.Rotation, respawn.Settings, null, CurrentTimeMs);
        }
    }

    /// <summary>A picked-up collectible that comes back.</summary>
    /// <param name="StableId">Its Stable ID.</param>
    /// <param name="Prefab">Its Prefab.</param>
    /// <param name="Position">Where it was.</param>
    /// <param name="Rotation">Its rotation.</param>
    /// <param name="Settings">Its <c>networked</c> settings.</param>
    /// <param name="DueTick">The server Tick it returns in.</param>
    private sealed record PendingRespawn(string StableId, string Prefab, Vector3d Position, QuaternionD Rotation, NetworkedSettings Settings, uint DueTick);
}
