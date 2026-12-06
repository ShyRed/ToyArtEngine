using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Loading a Level and its Game World (M10 contract §5.3, §10.3): the first Level before the first
/// Tick that needs it (commands wait while it loads asynchronously), the Game World and Player saves
/// off the Room thread (invariant 5), and the switch to a loaded Level.
/// </summary>
internal sealed partial class Room
{
    /// <summary>The Game World loaded for the current Level (null when persistence is off or the load failed).</summary>
    internal GameWorldData? LoadedWorld { get; private set; }

    /// <summary>True when the current Game World failed to load (TAE8938): nothing may be written for it.</summary>
    internal bool WorldLoadFailed { get; private set; }

    /// <summary>Makes every command wait for the first Level and Game World (the Room manager, when it opens the Room).</summary>
    internal void MarkStarting() => _startPending = true;

    /// <summary>
    /// Loads the first Level and Game World (the Room manager calls this after it opened the Room and
    /// released its lock, on the creating connection's task). The result always reaches the Room as a
    /// <see cref="LevelLoadedCommand"/>, so only the tick thread changes Room state; every command
    /// waits until it is applied.
    /// </summary>
    internal void Start()
    {
        var level = Level;
        LevelInfo info;
        try
        {
            info = Services.Levels.Get(level);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            AuthorityLog.LevelUnreadable(_logger, ToyArtErrorCodes.LevelUnreadable, ServerErrors.LevelUnreadable(level, exception.Message).What);
            info = LevelInfo.Code(level);
        }

        var worldId = WorldIdOf(info);
        Pin = CapturePin(info); // M13 §11.6: before anything generates; read here, off the Room thread.
        var world = HostsOpenWorld ? LoadOpenWorldStartAsync(worldId) : LoadWorldAsync(worldId); // Open Worlds load per Chunk (§11.2).
        var critical = LoadCriticalAsync(info, worldId); // M12 §10.1: before the first Tick of the Level.
        _ = Task.WhenAll(world, critical).ContinueWith(
            _ => Post(new LevelLoadedCommand(level, LevelChangeReason.Change, WithEditPrefabs(info, world.Result.World), worldId, world.Result.World, world.Result.Failed, null, Critical: critical.Result)),
            CancellationToken.None,
            TaskContinuationOptions.ExecuteSynchronously,
            TaskScheduler.Default);
    }

    /// <summary>Starts loading the member's Player save of the current Game World off the Room thread when persistence is on.</summary>
    private void LoadSaveIfNeeded(RoomMember member)
    {
        if (member.IsGuestSeat || !_settings.PersistenceEnabled || WorldId.Length == 0 || WorldLoadFailed || member.JoinedSave?.WorldId == WorldId)
        {
            member.SaveLoaded = true;
            return;
        }

        member.SaveLoaded = false;
        var player = member.Player;
        var worldId = WorldId;
        _ = Task.Run(async () =>
        {
            PlayerSave? save = null;
            var failed = false;
            try
            {
                save = await Services.Saves.LoadAsync(player.AccountId, worldId, CancellationToken.None).ConfigureAwait(false);
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                failed = true;
                AuthorityLog.LoadFailed(_logger, exception, ToyArtErrorCodes.PersistenceLoadFailed, Id, ServerErrors.PersistenceLoadFailed("The Player save of " + player.AccountId, exception.Message).What);
            }

            Post(new PlayerSaveLoadedCommand(player, worldId, save, failed));
        });
    }

    /// <summary>
    /// <paramref name="info"/> plus the <c>networked</c> settings of every Prefab the Game World's
    /// <c>place</c> ops name, read here (off the Room thread) so applying the ops reads no document.
    /// </summary>
    private LevelInfo WithEditPrefabs(LevelInfo info, GameWorldData? world)
    {
        Dictionary<string, NetworkedSettings?>? prefabs = null;
        foreach (var op in world?.EditOps ?? [])
        {
            if (op.Kind == EditOpKind.Place && op.Prefab.Length > 0 && !info.Prefabs.ContainsKey(op.Prefab) && prefabs?.ContainsKey(op.Prefab) != true)
            {
                (prefabs ??= new Dictionary<string, NetworkedSettings?>(info.Prefabs, StringComparer.Ordinal))[op.Prefab] = Services.Levels.PrefabNetworking(op.Prefab);
            }
        }

        return prefabs is null ? info : info with { Prefabs = prefabs };
    }

    /// <summary>Counts the Levels the Room ran (its first one, then each switch); 0 before the first is loaded.</summary>
    internal uint LevelActivation { get; private set; }

    private void SwitchWorld(LevelInfo info, string worldId, GameWorldData? world, bool failed, long nowMs)
    {
        LevelActivation++;
        LevelInfo = info;
        WorldId = worldId;
        WorldLoadFailed = failed;
        LoadedWorld = failed ? null : world;
        _prefabNetworking.Clear();
        SpawnLevelEntities(info, nowMs);
        AttachGameWorld(worldId, LoadedWorld, failed); // Edit ops, then persisted states (§10.3, §10.4).
    }

    /// <summary>
    /// The Game World id of a Level (§10.1): its key when <c>Persistence:Scope</c> is <c>Level</c> and
    /// the server reads it from a document; "" for a code Level, which keeps M09's behaviour (invariant 8).
    /// </summary>
    private string WorldIdOf(LevelInfo info) => _settings.PersistenceEnabled && info.FromDocument ? info.Key : "";

    private async Task<(GameWorldData? World, bool Failed)> LoadWorldAsync(string worldId)
    {
        if (worldId.Length == 0)
        {
            return (null, false);
        }

        try
        {
            return (await Services.Worlds.LoadAsync(worldId, CancellationToken.None).ConfigureAwait(false), false);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            AuthorityLog.LoadFailed(_logger, exception, ToyArtErrorCodes.PersistenceLoadFailed, Id, ServerErrors.PersistenceLoadFailed("The Game World " + worldId, exception.Message).What);
            return (null, true);
        }
    }

    /// <summary>
    /// The Game World an Open World Room starts with: no Chunks yet (they load one by one, M13 §11.2),
    /// but its world-scope Flags (M16 §18.4). A failed Flag load runs the World without writes.
    /// </summary>
    private async Task<(GameWorldData? World, bool Failed)> LoadOpenWorldStartAsync(string worldId)
    {
        var (world, failed) = OpenWorldStartWorld(worldId);
        if (world is null)
        {
            return (world, failed);
        }

        try
        {
            return (world with { Flags = await Services.Worlds.LoadFlagsAsync(worldId, CancellationToken.None).ConfigureAwait(false) }, false);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            AuthorityLog.LoadFailed(_logger, exception, ToyArtErrorCodes.PersistenceLoadFailed, Id, ServerErrors.PersistenceLoadFailed("The Flags of Game World " + worldId, exception.Message).What);
            return (null, true);
        }
    }

    private bool DeferWhileStarting(RoomCommand command)
    {
        if (!_startPending || command is LevelLoadedCommand)
        {
            return false;
        }

        _deferred.Enqueue(command);
        return true;
    }

}
