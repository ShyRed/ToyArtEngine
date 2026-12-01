using System.Diagnostics;
using System.Net.WebSockets;
using Microsoft.Data.Sqlite;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 exit criterion 6 at the engine level (contract §10.5, §10.7, §16.1): a Game server stopped
/// gracefully (within 10 s) and started again on the same database places a rejoining Player at its
/// saved position with its inventory, and the Game World's Edit Layers still hold what a Rule
/// Handler placed. The template-level twin is <c>RestartTests.cs</c> (stream D2).
/// </summary>
public sealed class PersistenceRestartCoreTests : IDisposable
{
    private const string Level = "level.test";
    private static readonly TimeSpan StopBudget = TimeSpan.FromSeconds(10);
    private readonly string _folder = Path.Combine(Path.GetTempPath(), "toyart-tests", "restart-" + Guid.NewGuid().ToString("N"));

    [Fact]
    public async Task AGracefulStopSavesThePlayerAndClosesEveryConnectionWith1001()
    {
        string accountId;
        await using (var first = await StartAsync())
        {
            var (client, welcome) = await RealtimeTestClient.ConnectGuestAsync(first);
            await using var _ = client;
            accountId = welcome.AccountId;
            var joined = await client.QuickJoinAsync(Level);
            await PlaceAsync(first, client, welcome, joined, 5, 7);

            var (elapsed, disconnect, close) = await StopAsync(first, client);

            Assert.True(elapsed < StopBudget, $"The graceful stop took {elapsed}.");
            Assert.Equal(DisconnectReason.ServerShutdown, disconnect.Reason);
            Assert.Equal(WebSocketCloseStatus.EndpointUnavailable, close);
        }

        await using var second = await StartAsync();
        var save = await second.Service<IPlayerSaveStore>().LoadAsync(accountId, Level, TestContext.Current.CancellationToken);
        Assert.NotNull(save);
        Assert.Equal(Level, save.Level);
        Assert.Equal((5.0, 7.0), (Math.Round(save.Position.X, 3), Math.Round(save.Position.Z, 3)));
    }

    [Fact]
    public async Task ARestartKeepsTheSpawnTheInventoryAndThePlacedEntity()
    {
        string token;
        await using (var first = await StartAsync())
        {
            token = await RealtimeTestClient.GuestTokenAsync(first);
            await using var client = await RealtimeTestClient.ConnectAsync(first.Server);
            var welcome = await client.HelloAsync(token);
            var joined = await client.QuickJoinAsync(Level);
            await PlaceAsync(first, client, welcome, joined, 5, 7);

            await client.SendAsync(new GameAction
            {
                RequestId = 2,
                ActionTag = GameProtocol.CollectMarble.Tag,
                Payload = GameProtocol.CollectMarble.Request.Encode(new CollectMarbleRequest { StableId = "marble-1" }),
            });
            var result = await client.ExpectAsync<GameActionResult>(timeout: TimeSpan.FromSeconds(5));
            Assert.True(result.Ok, result.Error?.Code);
            var (elapsed, _, _) = await StopAsync(first, client);
            Assert.True(elapsed < StopBudget, $"The graceful stop took {elapsed}.");
        }

        await using var second = await StartAsync();
        await using var again = await RealtimeTestClient.ConnectAsync(second.Server);
        await again.HelloAsync(token);
        var rejoined = await again.QuickJoinAsync(Level);

        Assert.NotNull(rejoined.Spawn);
        var (x, _, z) = Quantization.DequantizePosition(rejoined.Spawn, 64);
        Assert.Equal((5.0, 7.0), (Math.Round(x, 2), Math.Round(z, 2)));
        var editOps = await again.ExpectAsync<EditOps>(message => message.Full);
        Assert.Contains(editOps.Ops, op => op.Kind == EditOpKind.Place && op.StableId == PlaceAndCollectHandler.PlacedStableId);
        static bool IsInventory(GameEvent message) => message.EventTag == EngineActions.InventoryChanged.Tag;
        var inventory = again.Received.OfType<GameEvent>().LastOrDefault(IsInventory) ?? await again.ExpectAsync<GameEvent>(IsInventory);
        var slots = EngineActions.InventoryChanged.Payload.Decode(inventory.Payload).Slots;
        Assert.Contains(slots, slot => slot.ItemId == PlaceAndCollectHandler.Item && slot.Count == 3);
    }

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try
        {
            Directory.Delete(_folder, recursive: true);
        }
        catch (IOException)
        {
            // Left for the OS temp cleanup.
        }
    }

    private Task<EngineApp> StartAsync() => EngineApp.StartAsync(
        settings: new Dictionary<string, string?>
        {
            ["ToyArt:Storage:DatabasePath"] = Path.Combine(_folder, "toyart.db"),
            ["ToyArt:Storage:DataRoot"] = Path.Combine(_folder, "data"),
        },
        configureBuilder: engine => engine
            .AddGameProtocol(GameProtocol.Instance)
            .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, PlaceAndCollectHandler>(GameProtocol.CollectMarble),
        prepare: WriteLevel);

    /// <summary>The Level as a document in the Content Folder: only Levels the server reads have a Game World (M10 invariant 8).</summary>
    private static void WriteLevel(string tempRoot)
    {
        var levels = Path.Combine(tempRoot, "content", "levels");
        Directory.CreateDirectory(levels);
        File.WriteAllText(Path.Combine(levels, "test.level.json"), """
            {"type":"level","formatVersion":3,"id":"level.test","componentVersions":{"transform":1},"entities":[]}
            """);
    }

    /// <summary>Sends the Player Character's first owned state and waits until the Room accepted it.</summary>
    private static async Task PlaceAsync(EngineApp app, RealtimeTestClient client, Welcome welcome, RoomJoined joined, double x, double z)
    {
        var transform = Quantization.QuantizePosition(x, 0, z, 64);
        transform.Rotation = Quantization.QuantizeRotation(0, 0, 0, 1);
        await client.SendAsync(new OwnedUpdate
        {
            ClientSeq = 1,
            PlayerId = welcome.PlayerId,
            Entities = [new OwnedEntityState { NetId = joined.PlayerNetId, Transform = transform, Velocity = new NetVector(), Level = Level }],
        });

        var room = Assert.Single(app.Service<RoomManager>().Rooms);
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (!(room.Entities.TryGetValue(joined.PlayerNetId, out var character) && character.Transform is not null))
        {
            Assert.True(DateTime.UtcNow < deadline, "The Room did not accept the Player Character's state.");
            await Task.Delay(20, TestContext.Current.CancellationToken);
        }
    }

    /// <summary>Stops the app while reading the client: the time the stop took, the Disconnect and the close status.</summary>
    private static async Task<(TimeSpan Elapsed, Disconnect Disconnect, WebSocketCloseStatus? Close)> StopAsync(EngineApp app, RealtimeTestClient client)
    {
        var started = Stopwatch.GetTimestamp();
        var stopping = app.App.StopAsync(TestContext.Current.CancellationToken);
        var disconnect = await client.ExpectAsync<Disconnect>();
        var close = await client.WaitForCloseAsync();
        await stopping;
        return (Stopwatch.GetElapsedTime(started), disconnect, close);
    }

    /// <summary>The test Rule Handler: adds three marbles to the inventory and places a crate on the Edit Layer.</summary>
    private sealed class PlaceAndCollectHandler : IGameActionHandler<CollectMarbleRequest, CollectMarbleResult>
    {
        public const string Item = "marble";
        public const string PlacedStableId = "crate-placed";

        public ValueTask<GameActionOutcome<CollectMarbleResult>> HandleAsync(GameActionContext context, CollectMarbleRequest request)
        {
            context.Player.Inventory.Add(Item, 3);
            context.Room.Edits.Place("prefab.crate", new Vector3d(2, 0, 2), stableId: PlacedStableId);
            return ValueTask.FromResult<GameActionOutcome<CollectMarbleResult>>(new CollectMarbleResult { ItemId = Item, Count = 3, Total = 3 });
        }
    }
}
