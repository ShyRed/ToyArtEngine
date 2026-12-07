using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Server Spawners (M16 contract §11, §18.4): every Level entry with a readable <c>spawner</c>
/// (<see cref="LevelInfo.Spawners"/>) runs the schedule of <c>spawn_schedule.ts</c> once per Tick
/// from the Tick the Level's Game World is attached, and spawns transient networked Entities with
/// delegated simulation at the Spawner's position plus the schedule's offset (rotated by nothing,
/// like the kit offline). A spawned Entity counts as alive until it is despawned (<c>Defeat</c>,
/// <c>Despawn</c>, a pickup or the Level change). Room thread only.
/// </summary>
internal sealed partial class Room
{
    private readonly List<RunningSpawner> _spawners = [];
    private uint _spawnersActivation;
    private long _spawnerTick;

    /// <summary>The Level's Spawners and their schedule state (tests).</summary>
    internal IReadOnlyList<RunningSpawner> RunningSpawners => _spawners;

    /// <summary>Runs every Spawner for this Tick (the Gameplay Kit Tick, after the Game Actions).</summary>
    private void TickSpawners()
    {
        if (WorldLoading || !LevelInfo.FromDocument || LevelActivation == 0)
        {
            return;
        }

        if (_spawnersActivation != LevelActivation)
        {
            StartSpawners();
        }

        if (_spawners.Count == 0)
        {
            return;
        }

        var alive = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var entity in _entities.Values)
        {
            if (entity.SpawnedBy is { } spawner)
            {
                alive[spawner] = alive.GetValueOrDefault(spawner) + 1;
            }
        }

        foreach (var running in _spawners)
        {
            if (running.Stopped)
            {
                continue;
            }

            var info = running.Info;
            var decision = SpawnSchedule.Next(info.Schedule, running.State, _spawnerTick, alive.GetValueOrDefault(info.StableId), active: info.Enabled, _settings.TickRateHz);
            if (decision.Spawn)
            {
                Spawn(running, decision.Offset);
            }
        }

        _spawnerTick++;
    }

    /// <summary>A new Level activation: fresh schedules for its Spawners and one TAE8977 warning per unreadable one.</summary>
    private void StartSpawners()
    {
        _spawnersActivation = LevelActivation;
        _spawnerTick = 0;
        _spawners.Clear();
        foreach (var problem in LevelInfo.SpawnerProblems)
        {
            KitLog.SpawnerSkipped(_logger, ToyArtErrorCodes.InvalidSpawner, Id, problem);
        }

        foreach (var info in LevelInfo.Spawners)
        {
            var prefix = EditLayerState.IsValidStableId(info.StableId + LongestTransientSuffix) ? info.StableId : DefaultTransientPrefix;
            _spawners.Add(new RunningSpawner(info, SpawnSchedule.CreateState(info.Schedule, _settings.TickRateHz), prefix));
        }
    }

    private void Spawn(RunningSpawner running, Vector3d offset)
    {
        var info = running.Info;
        var position = new Vector3d(info.Position.X + offset.X, info.Position.Y + offset.Y, info.Position.Z + offset.Z);
        try
        {
            SpawnTransient(info.Prefab, position, info.Rotation, new SpawnOptions(Delegated: true, Transferable: false, StableIdPrefix: running.StableIdPrefix), info.StableId);
        }
        catch (ArgumentException exception)
        {
            running.Stopped = true;
            KitLog.SpawnerFailed(_logger, ToyArtErrorCodes.InvalidSpawner, Id, info.StableId, exception.Message);
        }
    }

    /// <summary>One Level Spawner while its Level runs.</summary>
    /// <param name="Info">The Spawner's content.</param>
    /// <param name="State">Its schedule state.</param>
    /// <param name="StableIdPrefix">The Stable ID prefix of its spawns.</param>
    internal sealed record RunningSpawner(SpawnerInfo Info, SpawnScheduleState State, string StableIdPrefix)
    {
        /// <summary>True once a spawn failed: it does not spawn again on this Level.</summary>
        public bool Stopped { get; set; }
    }
}
