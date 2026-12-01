using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// M10 contract §2, §5.5, §10.7: the connection dispatches every new message to the Player's Room
/// (or answers at once outside one), a Ping's RTT reaches the member, Hellos are refused while the
/// server shuts down, and Rooms see the services their manager was built with.
/// </summary>
public sealed class GameplayDispatchTests
{
    [Fact]
    public async Task AGameActionOutsideARoomFailsAtOnceWithTae8919()
    {
        await using var app = await EngineApp.StartAsync();
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _1 = client;

        await client.SendAsync(new GameAction { RequestId = 7, ActionTag = 10001, Payload = [0x90] });
        var result = await client.ExpectAsync<GameActionResult>();

        Assert.Equal(7u, result.RequestId);
        Assert.Equal(10001, result.ActionTag);
        Assert.False(result.Ok);
        Assert.Equal("TAE8919", result.Error!.Code);
        Assert.Equal("engine.errors.notInRoom", result.Error.Key);
    }

    [Fact]
    public async Task AnOwnershipRequestOutsideARoomIsDeniedWithTae8926()
    {
        await using var app = await EngineApp.StartAsync();
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _1 = client;

        await client.SendAsync(new RequestOwnership { RequestId = 3, NetId = 9 });
        var answer = await client.ExpectAsync<OwnershipChanged>();

        Assert.Equal(3u, answer.RequestId);
        Assert.False(answer.Granted);
        Assert.Equal(OwnershipReason.Denied, answer.Reason);
        Assert.Equal("TAE8926", answer.Code);

        await client.SendAsync(new ReleaseOwnership { RequestId = 4, NetId = 9 });
        Assert.Equal("TAE8930", (await client.ExpectAsync<OwnershipChanged>(message => message.RequestId == 4)).Code);
    }

    [Fact]
    public async Task APingInARoomSetsTheMembersRtt()
    {
        await using var app = await EngineApp.StartAsync();
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _1 = client;
        await client.QuickJoinAsync();

        await client.SendAsync(new Ping { ClientTimeMs = 1, RttMs = 42 });
        await client.ExpectAsync<Pong>();

        var room = Assert.Single(app.Service<RoomManager>().Rooms);
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (room.Members.Values.Single().RttMs != 42 && DateTime.UtcNow < deadline)
        {
            await Task.Delay(20, TestContext.Current.CancellationToken);
        }

        Assert.Equal(42, room.Members.Values.Single().RttMs);
    }

    [Fact]
    public async Task HellosAreRefusedWithTae8917WhileTheServerShutsDown()
    {
        await using var app = await EngineApp.StartAsync();
        app.Service<RealtimeHub>().BeginShutdown();

        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);
        var refused = await client.ExpectAsync<Refused>();

        Assert.Equal(RefusalReason.ShuttingDown, refused.Reason);
        Assert.Equal("TAE8917", refused.Code);
        Assert.NotNull(await client.WaitForCloseAsync());
    }

    [Fact]
    public async Task TheRoomAppliesPingCommandsAndKeepsItsServices()
    {
        var levels = new FixedLevels();
        var services = RoomServices.Empty with { Levels = levels };
        await using var kit = new RoomTestKit(services: services);
        var (player, client) = kit.Connect();
        var (room, joined) = kit.QuickJoin(player, client);

        Assert.True(RoomManager.PostToRoom(player, new PingCommand(player, 75)));
        room.Tick(1050);

        Assert.Equal(75, room.Members[player.PlayerId].RttMs);
        Assert.Same(levels, room.Services.Levels);
        Assert.True(room.Entities[joined.PlayerNetId].IsPlayerCharacter);
        Assert.Equal("", joined.WorldId);
        Assert.Null(joined.Spawn);
        Assert.False(RoomManager.PostToRoom(kit.NewPlayer(), new PingCommand(kit.NewPlayer(), 1)));
    }

    [Fact]
    public async Task TheNoOpStoresHaveNothingSaved()
    {
        Assert.Empty((await new EmptyWorldStore().LoadAsync("level.test", TestContext.Current.CancellationToken)).EditOps);
        Assert.Null(await new EmptyPlayerSaveStore().LoadAsync("a", "level.test", TestContext.Current.CancellationToken));
        Assert.False(new CodeLevelCatalog().Get("level.test").FromDocument);
        Assert.Equal("default", LevelInfo.Code("x").SpawnPointName);
        await new NoRoomShutdown().ShutdownAsync(TimeSpan.FromSeconds(1), TestContext.Current.CancellationToken);
    }

    private sealed class FixedLevels : ILevelCatalog
    {
        public LevelInfo Get(string levelKey) => LevelInfo.Code(levelKey);
    }
}
