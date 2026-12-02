using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.World;
using Xunit;
using static ToyArtEngine.Server.Tests.RoomCritical.CriticalRoomKit;

namespace ToyArtEngine.Server.Tests.RoomCritical;

/// <summary>
/// M12 contract §10.1–§10.3: a Room generates its Level Recipe's Critical Data before the Level's
/// first Tick, sends <c>CriticalData</c> (or <c>CriticalUnavailable</c>) right after
/// <c>RoomJoined</c>, places Player Characters at <c>spawnPoint</c> objects when the Level has no
/// spawn point, and a Level without a Level Recipe behaves as in M11.
/// </summary>
public sealed class RoomCriticalDeliveryTests
{
    private static (double X, double Y, double Z) Position(NetTransform transform) => Quantization.DequantizePosition(transform, 64);

    [Fact]
    public async Task AJoiningPlayerGetsCriticalDataRightAfterRoomJoined()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Outputs = [Placements(Object(0, "tree", 1000, 0, 1000))];
        var (_, client, room, _) = kit.Authority.Join();

        var messages = client.Messages.ToList();
        var joined = messages.FindIndex(message => message is RoomJoined);
        var data = messages.FindIndex(message => message is CriticalData);
        var snapshot = messages.FindIndex(message => message is Snapshot);
        Assert.True(joined >= 0 && data > joined && snapshot > data, "CriticalData follows RoomJoined in the same Tick, before its Snapshot.");

        var critical = (CriticalData)messages[data];
        Assert.Equal((AuthorityKit.Yard, 1u, "yard.sample"), (critical.Level, critical.Revision, critical.Recipe));
        Assert.Equal(room.WorldId, critical.WorldId);
        var output = Assert.Single(critical.Outputs);
        Assert.Equal(("placements", 202), (output.StepId, output.DataTag));
        Assert.Equal(CriticalPayload.Decode(202, output.Payload).Hash, kit.Provider.Outputs[0].Payload.Hash);

        var request = Assert.Single(kit.Provider.Requests); // Generated once, before the first Tick.
        Assert.Equal(("yard.sample", 42u, CriticalPriority.Now), (request.Recipe, request.WorldSeed, request.Priority));
        Assert.Equal("2", request.Overrides["terrain.amplitude"]);
        Assert.Equal(1u, room.CriticalWorld.Revision);
    }

    [Fact]
    public async Task AFailedGenerationGivesCriticalUnavailableWithItsCode()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Fail = new CriticalGenerationException("TAE8944", "the Recipe \"yard.sample\" was not found");
        var (_, client, room, _) = kit.Authority.Join();

        var unavailable = client.Single<CriticalUnavailable>();
        Assert.Equal(("TAE8944", 0u, AuthorityKit.Yard), (unavailable.Code, unavailable.Revision, unavailable.Level));
        Assert.Contains("was not found", unavailable.Message, StringComparison.Ordinal);
        Assert.Empty(client.Messages.OfType<CriticalData>());
        Assert.Equal(0u, room.CriticalWorld.Revision);
        Assert.Contains(kit.Authority.Kit.Logs.Lines, line => line.Message.Contains("TAE8944", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ALevelWithoutALevelRecipeSendsNothingAndAsksForNothing()
    {
        await using var kit = new CriticalRoomKit(AuthorityKit.Level());
        var (_, client, room, _) = kit.Authority.Join();
        kit.Authority.Tick(room, 3);

        Assert.Empty(kit.Provider.Requests);
        Assert.DoesNotContain(client.Messages, message => message is CriticalData or CriticalUnavailable);
        Assert.Same(EmptyCriticalWorld.Instance, room.CriticalWorld);
    }

    [Fact]
    public async Task ARecipeWithoutCriticalStepsSendsNothing()
    {
        await using var kit = new CriticalRoomKit();
        var (_, client, _, _) = kit.Authority.Join();

        Assert.Single(kit.Provider.Requests);
        Assert.DoesNotContain(client.Messages, message => message is CriticalData or CriticalUnavailable);
    }

    [Fact]
    public async Task WithoutASpawnPointPlayersSpawnAtSpawnPointObjectsInTurn()
    {
        await using var kit = new CriticalRoomKit(Level(spawnPoints: [AuthorityKit.SpawnPoint(9, 9, "elsewhere")]));
        kit.Provider.Outputs =
        [
            Placements(Object(3, "spawnPoint", 4000, 2000, 6000), Object(1, "tree", 0, 0, 0), Object(0, "spawnPoint", 1500, 1000, 2500, yawMdeg: 90_000)),
        ];

        var spawns = new List<NetTransform>();
        foreach (var account in new[] { "acct-a", "acct-b", "acct-c" })
        {
            spawns.Add(kit.Authority.Join(accountId: account).Joined.Spawn!);
        }

        Assert.Equal((1.5, 1.55, 2.5), Rounded(Position(spawns[0]))); // Id order: object 0 first; feet 5 cm up, centre half the 1 m capsule above.
        Assert.Equal((4.0, 2.55, 6.0), Rounded(Position(spawns[1])));
        Assert.Equal((1.5, 1.55, 2.5), Rounded(Position(spawns[2])));
        var (_, y, _, w) = Quantization.DequantizeRotation(spawns[0].Rotation);
        Assert.Equal(Math.Sqrt(0.5), y, 3); // 90° about +Y.
        Assert.Equal(Math.Sqrt(0.5), w, 3);
    }

    [Fact]
    public async Task ALevelSpawnPointStillWinsOverSpawnPointObjects()
    {
        await using var kit = new CriticalRoomKit(Level(spawnPoints: [AuthorityKit.SpawnPoint(9, 9)]));
        kit.Provider.Outputs = [Placements(Object(0, "spawnPoint", 1500, 1000, 2500))];

        Assert.Equal((9.0, 0.0, 9.0), Rounded(Position(kit.Authority.Join().Joined.Spawn!)));
    }

    [Fact]
    public async Task RuleHandlersQueryTheRoomsCriticalData()
    {
        await using var kit = new CriticalRoomKit();
        kit.Provider.Outputs = [Placements(Object(2, "chest", 1000, 0, 1000), Object(1, "tree", 2000, 0, 2000))];
        var (_, _, room, _) = kit.Authority.Join();

        Assert.Equal([1u, 2u], room.CriticalWorld.Objects.Select(entry => entry.Id));
        Assert.False(room.CriticalWorld.TryGetHeight(1, 1, out _)); // No terrain step.
    }

    private static (double, double, double) Rounded((double X, double Y, double Z) position) =>
        (Math.Round(position.X, 3), Math.Round(position.Y, 3), Math.Round(position.Z, 3));
}
