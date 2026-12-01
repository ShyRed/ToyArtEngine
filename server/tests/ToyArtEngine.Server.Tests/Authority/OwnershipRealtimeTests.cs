using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §5, §6.2 over the real server (exit criterion 3): the Room reads the Level document
/// from the Content Folder, spawns both Players at its spawn points, binds the networked box by
/// Stable ID, and of two clients asking for the box exactly one gets it while the other is denied
/// (held) and sees the new Owner in a Snapshot shortly after.
/// </summary>
public sealed class OwnershipRealtimeTests
{
    private const string Level = """
        {"type":"level","formatVersion":3,"id":"level.box-yard","componentVersions":{"networked":1,"spawnPoint":1,"transform":1},
         "entities":[
          {"id":"spawn-a","spawnPoint":{"name":"default"},"transform":{"position":{"x":0,"y":0,"z":0}}},
          {"id":"spawn-b","spawnPoint":{"name":"default"},"transform":{"position":{"x":1,"y":0,"z":0}}},
          {"id":"box","$prefab":"prefab.net-box","transform":{"position":{"x":0.5,"y":0.3,"z":0.5}}}
         ]}
        """;

    private const string Box = """
        {"type":"prefab","formatVersion":1,"id":"prefab.net-box","componentVersions":{"networked":1},
         "entities":[{"id":"root","networked":{"simulation":"server","transferable":true}}]}
        """;

    private static void WriteContent(string tempRoot)
    {
        var content = Path.Combine(tempRoot, "content");
        Directory.CreateDirectory(Path.Combine(content, "levels"));
        Directory.CreateDirectory(Path.Combine(content, "prefabs"));
        File.WriteAllText(Path.Combine(content, "levels", "box-yard.level.json"), Level);
        File.WriteAllText(Path.Combine(content, "prefabs", "net-box.prefab.json"), Box);
    }

    [Fact]
    public async Task TwoClientsAskForTheSameBoxAndExactlyOneGetsIt()
    {
        await using var app = await EngineApp.StartAsync(configureBuilder: engine => WorldServices.Add(engine.Services), prepare: WriteContent);
        var (clientA, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var socketA = clientA;
        var (clientB, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var socketB = clientB;

        var joinedA = await clientA.QuickJoinAsync("level.box-yard");
        var joinedB = await clientB.QuickJoinAsync("level.box-yard");
        Assert.Equal(joinedA.Room.RoomId, joinedB.Room.RoomId);
        Assert.Equal("level.box-yard", joinedA.WorldId);
        Assert.Equal(joinedA.PlayerId, joinedB.HostPlayerId);
        var spawns = new[] { joinedA.Spawn!, joinedB.Spawn! }.Select(spawn => Quantization.DequantizePosition(spawn, 64).X).Order();
        Assert.Equal([0.0, 1.0], spawns);

        var boxSpawn = await clientB.ExpectAsync<Snapshot>(snapshot => snapshot.Spawns.Any(spawn => spawn.StableId == "box"));
        var box = boxSpawn.Spawns.Single(spawn => spawn.StableId == "box").NetId;
        Assert.Equal(0, boxSpawn.Spawns.Single(spawn => spawn.NetId == box).OwnerPlayerId);

        await clientA.SendAsync(new RequestOwnership { RequestId = 11, NetId = box });
        await clientB.SendAsync(new RequestOwnership { RequestId = 12, NetId = box });
        var answerA = await clientA.ExpectAsync<OwnershipChanged>(message => message.RequestId == 11);
        var answerB = await clientB.ExpectAsync<OwnershipChanged>(message => message.RequestId == 12);

        Assert.Single(new[] { answerA, answerB }, answer => answer.Granted);
        var (winner, loser, loserClient) = answerA.Granted ? (joinedA, answerB, clientB) : (joinedB, answerA, clientA);
        Assert.Equal((OwnershipReason.Denied, "TAE8927", winner.PlayerId), (loser.Reason, loser.Code, loser.OwnerPlayerId));

        var seen = await loserClient.ExpectAsync<Snapshot>(
            snapshot => snapshot.Updates.Any(update => update.NetId == box && update.Owner == winner.PlayerId)
                || snapshot.Spawns.Any(spawn => spawn.NetId == box && spawn.OwnerPlayerId == winner.PlayerId),
            TimeSpan.FromSeconds(2));
        Assert.NotNull(seen);

        var room = Assert.Single(app.Service<RoomManager>().Rooms);
        Assert.True(room.LevelInfo.FromDocument);
    }
}
