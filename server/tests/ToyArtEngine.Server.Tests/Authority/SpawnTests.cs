using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §5.3, §5.4 (NET-27): the Room creates the Level's networked Entities with the Game
/// World applied, and places each Player Character from its save, else at the spawn points in turn,
/// else leaves it unplaced; a code Level keeps M09's behaviour.
/// </summary>
public sealed class SpawnTests
{
    private static (double X, double Y, double Z) Position(NetTransform transform) => Quantization.DequantizePosition(transform, 64);

    [Fact]
    public async Task APlayerSaveOfThisLevelPlacesThePlayerCharacter()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(spawnPoints: [AuthorityKit.SpawnPoint(1, 1)]));
        kit.Saves.Saves["acct-1|level.yard"] = new PlayerSave("acct-1", "level.yard", "level.yard", new Vector3d(5, 1, 6), QuaternionD.Identity, [], new Dictionary<string, byte[]>());
        var (_, _, room, joined) = kit.Join(accountId: "acct-1");

        Assert.Equal((5.0, 1.0, 6.0), Position(joined.Spawn!));
        Assert.Equal("level.yard", joined.WorldId);
        Assert.Equal(AuthorityKit.Yard, room.Entities[joined.PlayerNetId].Level);

        var (_, other, _, _) = kit.Join();
        Assert.Contains(other.Snapshots.SelectMany(snapshot => snapshot.Spawns), spawn => spawn.NetId == joined.PlayerNetId);
    }

    [Fact]
    public async Task WithoutASaveThePlayersTakeTheSpawnPointsOfTheLevelsNameInTurn()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(
            spawnPoints: [AuthorityKit.SpawnPoint(1, 1, "arena"), AuthorityKit.SpawnPoint(50, 50), AuthorityKit.SpawnPoint(2, 2, "arena")],
            spawnPointName: "arena"));
        kit.Saves.Saves["acct-old|level.yard"] = new PlayerSave("acct-old", "level.yard", "level.other", new Vector3d(9, 9, 9), QuaternionD.Identity, [], new Dictionary<string, byte[]>());

        var spawns = new List<(double, double, double)>();
        foreach (var account in new[] { "acct-old", "acct-b", "acct-c" })
        {
            spawns.Add(Position(kit.Join(accountId: account).Joined.Spawn!));
        }

        Assert.Equal([(1.0, 0.0, 1.0), (2.0, 0.0, 2.0), (1.0, 0.0, 1.0)], spawns); // The save of another Level is not used.
    }

    [Fact]
    public async Task ACodeLevelKeepsM09Behaviour()
    {
        await using var kit = new AuthorityKit();
        kit.Saves.Saves["acct-1|level.test"] = new PlayerSave("acct-1", "level.test", "level.test", new Vector3d(5, 1, 6), QuaternionD.Identity, [], new Dictionary<string, byte[]>());
        var (_, _, room, joined) = kit.Join("level.test", "acct-1");

        Assert.Null(joined.Spawn);
        Assert.Equal("", joined.WorldId);
        Assert.False(room.LevelInfo.FromDocument);
        Assert.DoesNotContain(room.Entities.Values, entity => entity.IsLevelBound);
    }

    [Fact]
    public async Task NetworkedEntitiesComeFromTheLevelWithTheGameWorldApplied()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities:
        [
            AuthorityKit.Entity("kept", 1, 1),
            AuthorityKit.Entity("removed", 2, 2),
            AuthorityKit.Entity("saved", 3, 3, persist: true),
            AuthorityKit.Entity("painted", 4, 4),
        ]));
        kit.Levels.Prefabs["prefab.net-crate"] = new NetworkedSettings(true, true, true);
        var none = new Dictionary<string, byte[]>();
        kit.Worlds.Worlds["level.yard"] = new GameWorldData("level.yard",
        [
            new EditOperation(default, 1, EditOpKind.Remove, "removed", "", null, null, none),
            new EditOperation(default, 2, EditOpKind.Place, "e-placed", "prefab.net-crate", new Vector3d(6, 0, 6), null, none),
            new EditOperation(default, 3, EditOpKind.Place, "e-decor", "prefab.rug", new Vector3d(7, 0, 7), null, none),
            new EditOperation(default, 4, EditOpKind.Modify, "painted", "", null, null, new Dictionary<string, byte[]> { ["paint"] = [1, 2] }),
        ],
        [
            new PersistedEntity("saved", "prefab.crate", default, new Vector3d(9, 0, 9), QuaternionD.Identity, new Dictionary<string, byte[]> { ["health"] = [7] }),
        ]);
        var (_, client, room, _) = kit.Join();

        var byId = room.Entities.Values.Where(entity => entity.IsLevelBound).ToDictionary(entity => entity.StableId);
        Assert.Equal(["e-placed", "kept", "painted", "saved"], byId.Keys.Order());
        Assert.Equal(9000, byId["saved"].Transform!.Value.X);
        Assert.Equal([7], byId["saved"].Components[room.ComponentNames.IdOf("health")!.Value].Data);
        Assert.Equal([1, 2], byId["painted"].Components[room.ComponentNames.IdOf("paint")!.Value].Data);
        Assert.True(byId["e-placed"].Transferable && byId["e-placed"].Persist);
        Assert.All(byId.Values, entity => Assert.Equal(0, entity.OwnerPlayerId));
        Assert.Same(byId["kept"], room.EntityByStableId("kept"));
        Assert.Null(room.EntityByStableId("removed"));

        Assert.True(room.DespawnNetworked("kept"));
        Assert.False(room.DespawnNetworked("kept"));
        Assert.NotNull(room.SpawnNetworked("e-new", "prefab.net-crate", new Vector3d(1, 0, 1), QuaternionD.Identity, new NetworkedSettings(true, false, false), null, kit.NowMs));
        Assert.Null(room.SpawnNetworked("e-new", "prefab.net-crate", default, QuaternionD.Identity, new NetworkedSettings(true, false, false), null, kit.NowMs));
        Assert.NotEmpty(client.Messages);
    }

    [Fact]
    public async Task AGameWorldThatFailsToLoadOpensTheRoomWithoutIt()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("kept", 1, 1)]));
        kit.Worlds.Fail = true;
        var (_, _, room, _) = kit.Join();

        Assert.True(room.WorldLoadFailed);
        Assert.Null(room.LoadedWorld);
        Assert.NotNull(room.EntityByStableId("kept"));
        Assert.Contains(kit.Kit.Logs.Lines, line => line.Message.StartsWith("TAE8938", StringComparison.Ordinal));
    }

    [Fact]
    public async Task CommandsWaitWhileTheFirstGameWorldLoads()
    {
        await using var kit = new AuthorityKit(AuthorityKit.Level(entities: [AuthorityKit.Entity("kept", 1, 1)]));
        kit.Worlds.Gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var (player, client) = kit.Kit.Connect();
        Assert.Null(kit.Kit.Manager.QuickJoin(player, client, new QuickJoin { RequestId = 1, Level = AuthorityKit.Yard }));
        var room = player.Room!;
        kit.Tick(room);
        Assert.Empty(client.Messages);

        kit.Worlds.Gate.SetResult();
        await kit.TickUntilAsync(room, () => client.Messages.OfType<RoomJoined>().Any());
        Assert.NotNull(room.EntityByStableId("kept"));
        Assert.Equal(player.PlayerId, client.Messages.OfType<RoomJoined>().Single().HostPlayerId);
    }
}
