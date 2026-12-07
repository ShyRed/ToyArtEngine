using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.Tests.Gameplay;
using ToyArtEngine.Server.Tests.Generation.Critical;
using ToyArtEngine.Server.Tests.TestServer;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.RoomKit;

/// <summary>
/// M16 contract §11, §18.4: the server's Spawner schedule is an exact port of
/// <c>spawn_schedule.ts</c> (every vector of <c>schemas/fixtures/spawn-schedule.json</c>), the Level
/// reader collects <c>spawner</c> entries (TAE8977 for unreadable ones) and the Room spawns transient
/// delegated Entities on schedule, counting a defeated spawn as gone.
/// </summary>
public sealed class ServerSpawnerTests
{
    [Fact]
    public void EveryFixtureVectorSpawnsOnTheSameTicksAtTheSameOffsets()
    {
        using var fixture = JsonDocument.Parse(File.ReadAllBytes(RepoPaths.Combine("schemas/fixtures/spawn-schedule.json")));
        var vectors = fixture.RootElement.GetProperty("vectors").EnumerateArray().ToList();
        Assert.NotEmpty(vectors);
        foreach (var vector in vectors)
        {
            var name = vector.GetProperty("name").GetString();
            var expected = vector.GetProperty("expect").EnumerateArray().Select(Expected).ToList();
            var (spawns, doneAt) = Replay(vector);
            Assert.True(expected.SequenceEqual(spawns), $"vector \"{name}\": expected {string.Join("; ", expected)} but got {string.Join("; ", spawns)}");
            long? expectedDone = vector.GetProperty("doneAtTick").ValueKind == JsonValueKind.Null ? null : vector.GetProperty("doneAtTick").GetInt64();
            Assert.True(expectedDone == doneAt, $"vector \"{name}\": done at {doneAt}, expected {expectedDone}");
        }
    }

    [Fact]
    public async Task ARoomSpawnsUpToMaxAliveAndADefeatFreesASlot()
    {
        await using var kit = new KitTestKit();
        var schedule = new SpawnScheduleConfig([new Vector3d(1, 0, 0), new Vector3d(-1, 0, 0)], new Vector3d(2, 0, 2), 2, 0, 0.5, 0, [], 0);
        kit.Level([], spawners: [new SpawnerInfo("pond", "prefab.frog", new Vector3d(10, 0, 0), QuaternionD.Identity, schedule, true, "")]);
        var (player, client, room) = await kit.JoinAsync(x: 10);
        kit.Tick(room, 3);

        var frogs = room.Entities.Values.Where(entity => entity.SpawnedBy == "pond").OrderBy(entity => entity.StableId, StringComparer.Ordinal).ToList();
        Assert.Equal(["pond-1", "pond-2"], frogs.Select(frog => frog.StableId));
        Assert.All(frogs, frog => Assert.True(frog.Transient && frog.Delegated && !frog.Persist));
        Assert.Equal("prefab.frog", frogs[0].Prefab);
        Assert.Equal(11, room.PositionOf(frogs[0])!.Value.X, 3);
        Assert.Equal(9, room.PositionOf(frogs[1])!.Value.X, 3);

        var defeated = frogs[0];
        defeated.OwnerPlayerId = player.PlayerId;
        kit.Call(room, player, client, EngineActions.Defeat, new DefeatRequest { NetId = defeated.NetId }, 1);
        Assert.Single(room.Entities.Values, entity => entity.SpawnedBy == "pond");
        kit.Tick(room, 12); // respawnS 0.5 = 10 Ticks.
        Assert.Equal(2, room.Entities.Values.Count(entity => entity.SpawnedBy == "pond"));
        Assert.Contains(room.Entities.Values, entity => entity.StableId == "pond-3");
    }

    [Fact]
    public async Task ALongSpawnerIdKeepsSpawningOnceTheRoomsCounterPassesSixDigits()
    {
        await using var kit = new KitTestKit();
        var schedule = new SpawnScheduleConfig([], new Vector3d(2, 0, 2), 1, 0, 0, 1, [], 7); // The first spawn after 1 s.
        var longId = new string('s', 33); // "<id>-999999" fits in 40 characters; "<id>-1000000" does not.
        var shortId = new string('p', 29); // Fits with any uint.
        kit.Level([], spawners:
        [
            new SpawnerInfo(longId, "prefab.frog", default, QuaternionD.Identity, schedule, true, ""),
            new SpawnerInfo(shortId, "prefab.frog", default, QuaternionD.Identity, schedule, true, ""),
        ]);
        var (_, _, room) = await kit.JoinAsync();
        room.NextTransientId = 1_000_000;
        kit.Tick(room, 30);

        var spawned = room.Entities.Values.Where(entity => entity.SpawnedBy is not null).ToDictionary(entity => entity.SpawnedBy!, entity => entity.StableId);
        Assert.Equal("t-1000000", spawned[longId]);
        Assert.Equal(shortId + "-1000001", spawned[shortId]);
    }

    [Fact]
    public async Task ADisabledSpawnerSpawnsNothing()
    {
        await using var kit = new KitTestKit();
        var schedule = new SpawnScheduleConfig([], new Vector3d(2, 0, 2), 2, 0, 0, 0, [], 7);
        kit.Level([], spawners: [new SpawnerInfo("pond", "prefab.frog", default, QuaternionD.Identity, schedule, false, "")]);
        var (_, _, room) = await kit.JoinAsync();
        kit.Tick(room, 5);

        Assert.DoesNotContain(room.Entities.Values, entity => entity.SpawnedBy is not null);
    }

    [Fact]
    public void TheLevelReaderCollectsSpawnersAndReportsUnreadableOnesAsTae8977()
    {
        var content = new MemoryContent();
        content.Set("level.yard", """
            {"type":"level","formatVersion":3,"id":"level.yard","componentVersions":{},"entities":[
              {"id":"pond","spawner":{"prefab":"prefab.frog","points":[{"x":1,"y":0,"z":0}],"maxAlive":4,"total":9,"respawnS":2,"startDelayS":1,"waves":[{"count":2,"delayS":0.5}],"seed":42,"enabled":false,"signal":"pond.wake"},"transform":{"position":{"x":5,"y":0,"z":6}}},
              {"id":"hive","spawner":{"prefab":"prefab.bee"}},
              {"id":"nothing","spawner":{"points":[]}},
              {"id":"flat","spawner":{"prefab":"prefab.frog","area":{"x":0,"y":0,"z":0}}},
              {"id":"coin","collectible":{"item":"coin","count":3,"respawnS":4}}
            ]}
            """);
        var info = new LevelCatalog(content, NullLogger.Instance).Get("level.yard");

        Assert.Equal(["pond", "hive"], info.Spawners.Select(spawner => spawner.StableId));
        var pond = info.Spawners[0];
        Assert.Equal(("prefab.frog", new Vector3d(5, 0, 6), false, "pond.wake"), (pond.Prefab, pond.Position, pond.Enabled, pond.Signal));
        Assert.Equal((4, 9, 2.0, 1.0, 42u), (pond.Schedule.MaxAlive, pond.Schedule.Total, pond.Schedule.RespawnS, pond.Schedule.StartDelayS, pond.Schedule.Seed));
        Assert.Equal([new SpawnWave(2, 0.5)], pond.Schedule.Waves);
        var hive = info.Spawners[1];
        Assert.Equal((3, 0, 5.0, new Vector3d(2, 0, 2)), (hive.Schedule.MaxAlive, hive.Schedule.Total, hive.Schedule.RespawnS, hive.Schedule.Area)); // §11 defaults.
        Assert.Equal(2, info.SpawnerProblems.Count);
        Assert.All(info.SpawnerProblems, problem => Assert.Contains("level.yard", problem, StringComparison.Ordinal));
        Assert.Contains(info.SpawnerProblems, problem => problem.Contains("nothing", StringComparison.Ordinal) && problem.Contains("prefab is missing", StringComparison.Ordinal));
        Assert.Contains(info.SpawnerProblems, problem => problem.Contains("flat", StringComparison.Ordinal) && problem.Contains("zero area", StringComparison.Ordinal));
        Assert.Equal(new CollectibleInfo("coin", 3, 0.6, 4), info.Collectibles["coin"]);
    }

    private static (List<string> Spawns, long? DoneAt) Replay(JsonElement vector)
    {
        var tickRate = vector.GetProperty("tickRateHz").GetDouble();
        var ticks = vector.GetProperty("ticks").GetInt64();
        var config = Config(vector.GetProperty("config"));
        var despawns = vector.GetProperty("despawns").EnumerateArray().Select(pair => (Tick: pair[0].GetInt64(), Count: pair[1].GetInt32())).ToList();
        var inactive = vector.GetProperty("inactive").EnumerateArray().Select(range => (From: range[0].GetInt64(), To: range[1].GetInt64())).ToList();
        var state = SpawnSchedule.CreateState(config, tickRate);
        var alive = 0;
        long? doneAt = null;
        var spawns = new List<string>();
        for (long tick = 0; tick < ticks; tick++)
        {
            alive = Math.Max(0, alive - despawns.Where(despawn => despawn.Tick == tick).Sum(despawn => despawn.Count));
            var active = !inactive.Any(range => tick >= range.From && tick < range.To);
            var decision = SpawnSchedule.Next(config, state, tick, alive, active, tickRate);
            if (decision.Spawn)
            {
                alive++;
                spawns.Add(Describe(tick, decision.SpawnIndex, decision.PointIndex, decision.Wave, decision.WaveStarted, Mm(decision.Offset.X), Mm(decision.Offset.Y), Mm(decision.Offset.Z)));
            }

            if (decision.Done && doneAt is null)
            {
                doneAt = tick;
            }
        }

        return (spawns, doneAt);
    }

    private static SpawnScheduleConfig Config(JsonElement config) => new(
        [.. config.GetProperty("points").EnumerateArray().Select(Vector)],
        Vector(config.GetProperty("area")),
        config.GetProperty("maxAlive").GetInt32(),
        config.GetProperty("total").GetInt32(),
        config.GetProperty("respawnS").GetDouble(),
        config.GetProperty("startDelayS").GetDouble(),
        [.. config.GetProperty("waves").EnumerateArray().Select(wave => new SpawnWave(wave.GetProperty("count").GetInt32(), wave.GetProperty("delayS").GetDouble()))],
        config.GetProperty("seed").GetUInt32());

    private static Vector3d Vector(JsonElement value) => new(value.GetProperty("x").GetDouble(), value.GetProperty("y").GetDouble(), value.GetProperty("z").GetDouble());

    private static string Expected(JsonElement spawn)
    {
        var offset = spawn.GetProperty("offsetMm");
        return Describe(
            spawn.GetProperty("tick").GetInt64(), spawn.GetProperty("spawnIndex").GetInt32(), spawn.GetProperty("pointIndex").GetInt32(), spawn.GetProperty("wave").GetInt32(),
            spawn.GetProperty("waveStarted").GetBoolean(), offset[0].GetInt64(), offset[1].GetInt64(), offset[2].GetInt64());
    }

    private static long Mm(double metres) => (long)Math.Floor((metres * 1000) + 0.5);

    private static string Describe(long tick, int spawnIndex, int pointIndex, int wave, bool waveStarted, long x, long y, long z) =>
        FormattableString.Invariant($"t{tick} #{spawnIndex} p{pointIndex} w{wave}{(waveStarted ? "!" : "")} ({x},{y},{z})");
}
