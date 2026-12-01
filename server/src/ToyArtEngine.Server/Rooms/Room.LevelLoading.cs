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

    /// <summary>
    /// Loads the first Level and Game World (the Room manager calls this when it opens the Room, on the
    /// creating connection's task). A load that completes synchronously applies at once; otherwise
    /// every command waits until the <see cref="LevelLoadedCommand"/> arrives.
    /// </summary>
    /// <param name="nowMs">The server time.</param>
    internal void Start(long nowMs)
    {
        var info = Services.Levels.Get(Level);
        var worldId = WorldIdOf(info);
        var load = LoadWorldAsync(worldId);
        if (load.IsCompleted)
        {
            var (world, failed) = load.Result;
            SwitchWorld(WithEditPrefabs(info, world), worldId, world, failed, nowMs);
            return;
        }

        _startPending = true;
        var level = Level;
        _ = load.ContinueWith(
            done => Post(new LevelLoadedCommand(level, LevelChangeReason.Change, WithEditPrefabs(info, done.Result.World), worldId, done.Result.World, done.Result.Failed, null)),
            CancellationToken.None,
            TaskContinuationOptions.ExecuteSynchronously,
            TaskScheduler.Default);
    }

    /// <summary>Starts loading the member's Player save of the current Game World off the Room thread when persistence is on.</summary>
    private void LoadSaveIfNeeded(RoomMember member)
    {
        if (!_settings.PersistenceEnabled || WorldId.Length == 0 || WorldLoadFailed || member.JoinedSave?.WorldId == WorldId)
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

    private void SwitchWorld(LevelInfo info, string worldId, GameWorldData? world, bool failed, long nowMs)
    {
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
