using System.Globalization;
using ToyArtEngine.Server.Generation;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>One Spawner wave: how many and the delay before it starts.</summary>
/// <param name="Count">Spawns of the wave (≥ 1).</param>
/// <param name="DelayS">Seconds before the wave starts.</param>
internal readonly record struct SpawnWave(int Count, double DelayS);

/// <summary>The <c>spawner</c> fields the schedule reads (M16 contract §11).</summary>
/// <param name="Points">Offsets from the Spawner (≤ 16); empty → area.</param>
/// <param name="Area">Half extents of the spawn box when <paramref name="Points"/> is empty.</param>
/// <param name="MaxAlive">Spawned Entities alive at once.</param>
/// <param name="Total">Spawns in all (0 = unlimited).</param>
/// <param name="RespawnS">Seconds after a spawned Entity is gone before the next spawn (no waves).</param>
/// <param name="StartDelayS">Seconds before the first spawn.</param>
/// <param name="Waves">The waves (≤ 16); empty → continuous.</param>
/// <param name="Seed">Area positions come from <c>"&lt;seed&gt;/&lt;spawnIndex&gt;"</c>.</param>
internal sealed record SpawnScheduleConfig(
    IReadOnlyList<Vector3d> Points, Vector3d Area, int MaxAlive, int Total, double RespawnS, double StartDelayS, IReadOnlyList<SpawnWave> Waves, uint Seed);

/// <summary>A Spawner's schedule state, kept by the caller between Ticks.</summary>
internal sealed class SpawnScheduleState
{
    /// <summary>Spawns so far (the next spawn index).</summary>
    public int Spawned { get; set; }

    /// <summary>The current wave index (0 without waves).</summary>
    public int Wave { get; set; }

    /// <summary>Spawns of the current wave.</summary>
    public int WaveSpawned { get; set; }

    /// <summary>The first Tick the next spawn may happen.</summary>
    public long ReadyAtTick { get; set; }

    /// <summary><c>alive</c> as of the last call plus that call's spawn.</summary>
    public int LastAlive { get; set; }

    /// <summary>True once the Spawner never spawns again.</summary>
    public bool Done { get; set; }
}

/// <summary>One Tick's decision.</summary>
/// <param name="Spawn">True when a spawn happens this Tick.</param>
/// <param name="SpawnIndex">The spawn index, or −1.</param>
/// <param name="PointIndex">The point used, or −1 (area or no spawn).</param>
/// <param name="Offset">Offset from the Spawner in metres.</param>
/// <param name="Wave">The current wave index.</param>
/// <param name="WaveStarted">True on the first spawn of a wave.</param>
/// <param name="Done">True once the Spawner is done.</param>
internal readonly record struct SpawnDecision(bool Spawn, int SpawnIndex, int PointIndex, Vector3d Offset, int Wave, bool WaveStarted, bool Done);

/// <summary>
/// The Spawner schedule (M16 contract §11, GPK-13): an exact port of
/// <c>packages/engine/src/kit/spawners/spawn_schedule.ts</c> (its module doc is the algorithm), so the
/// server's Spawners spawn on the same Ticks at the same offsets as the kit offline. Both suites
/// replay <c>schemas/fixtures/spawn-schedule.json</c>.
/// </summary>
internal static class SpawnSchedule
{
    /// <summary><c>floor(seconds × tickRateHz + 0.5)</c> in float64, like the TS code.</summary>
    /// <param name="seconds">The seconds.</param>
    /// <param name="tickRateHz">The tick rate.</param>
    /// <returns>Whole Ticks.</returns>
    public static long SecondsToTicks(double seconds, double tickRateHz) => (long)Math.Floor((seconds * tickRateHz) + 0.5);

    /// <summary>The state before the first call.</summary>
    /// <param name="config">The Spawner.</param>
    /// <param name="tickRateHz">The tick rate.</param>
    /// <returns>The state.</returns>
    public static SpawnScheduleState CreateState(SpawnScheduleConfig config, double tickRateHz)
    {
        ArgumentNullException.ThrowIfNull(config);
        var firstWaveDelay = config.Waves.Count > 0 ? SecondsToTicks(config.Waves[0].DelayS, tickRateHz) : 0;
        return new SpawnScheduleState { ReadyAtTick = SecondsToTicks(config.StartDelayS, tickRateHz) + firstWaveDelay };
    }

    /// <summary>Decides this Tick's spawn and updates <paramref name="state"/>.</summary>
    /// <param name="config">The Spawner.</param>
    /// <param name="state">Its state.</param>
    /// <param name="tick">Ticks since the Spawner started (0 on the first call).</param>
    /// <param name="alive">Spawned Entities of the Spawner that still exist, before this Tick's spawn.</param>
    /// <param name="active">The Spawner is enabled (and its Signal on).</param>
    /// <param name="tickRateHz">The tick rate.</param>
    /// <returns>The decision.</returns>
    public static SpawnDecision Next(SpawnScheduleConfig config, SpawnScheduleState state, long tick, int alive, bool active, double tickRateHz)
    {
        ArgumentNullException.ThrowIfNull(config);
        ArgumentNullException.ThrowIfNull(state);
        var waves = config.Waves;
        if (waves.Count == 0 && alive < state.LastAlive)
        {
            state.ReadyAtTick = Math.Max(state.ReadyAtTick, tick + SecondsToTicks(config.RespawnS, tickRateHz));
        }

        state.LastAlive = alive;
        if (!state.Done && config.Total > 0 && state.Spawned >= config.Total)
        {
            state.Done = true;
        }

        var none = new SpawnDecision(false, -1, -1, default, state.Wave, false, false);
        if (state.Done || !AdvanceWave(config, state, tick, alive, tickRateHz))
        {
            return none with { Done = state.Done };
        }

        if (!active || alive >= config.MaxAlive || tick < state.ReadyAtTick)
        {
            return none with { Wave = state.Wave, Done = state.Done };
        }

        var index = state.Spawned;
        var pointIndex = -1;
        Vector3d offset;
        if (config.Points.Count > 0)
        {
            pointIndex = index % config.Points.Count;
            offset = config.Points[pointIndex];
        }
        else
        {
            offset = AreaOffset(config.Area, config.Seed, index);
        }

        var waveStarted = waves.Count > 0 && state.WaveSpawned == 0;
        state.Spawned += 1;
        if (waves.Count > 0)
        {
            state.WaveSpawned += 1;
        }

        state.LastAlive = alive + 1;
        if (config.Total > 0 && state.Spawned >= config.Total)
        {
            state.Done = true;
        }

        return new SpawnDecision(true, index, pointIndex, offset, state.Wave, waveStarted, state.Done);
    }

    /// <summary>
    /// The area offset of spawn <paramref name="spawnIndex"/>: three draws (x, y, z) of
    /// <c>SeededRandom(DeriveSeed(0, "&lt;seed&gt;/&lt;spawnIndex&gt;")).Range(−extent, extent)</c>.
    /// </summary>
    /// <param name="area">The half extents.</param>
    /// <param name="seed">The Spawner seed.</param>
    /// <param name="spawnIndex">The spawn index.</param>
    /// <returns>The offset.</returns>
    public static Vector3d AreaOffset(Vector3d area, uint seed, int spawnIndex)
    {
        var random = new SeededRandom(SeedDerivation.DeriveSeed(0, string.Create(CultureInfo.InvariantCulture, $"{seed}/{spawnIndex}")));
        var x = random.Range(-area.X, area.X);
        var y = random.Range(-area.Y, area.Y);
        var z = random.Range(-area.Z, area.Z);
        return new Vector3d(x, y, z);
    }

    /// <summary>Step 5: the next wave once the current one is spawned and cleared; false when this Tick must not spawn.</summary>
    private static bool AdvanceWave(SpawnScheduleConfig config, SpawnScheduleState state, long tick, int alive, double tickRateHz)
    {
        var waves = config.Waves;
        if (waves.Count == 0 || state.WaveSpawned < waves[state.Wave].Count)
        {
            return true;
        }

        if (alive > 0)
        {
            return false;
        }

        state.Wave += 1;
        state.WaveSpawned = 0;
        if (state.Wave >= waves.Count)
        {
            state.Done = true;
            return false;
        }

        state.ReadyAtTick = Math.Max(state.ReadyAtTick, tick + SecondsToTicks(waves[state.Wave].DelayS, tickRateHz));
        return true;
    }
}
