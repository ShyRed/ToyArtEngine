using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Content;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.GameplayApi;

/// <summary>
/// M10 contract §8.2, §9: the public Gameplay value types, the registration extensions (stored in the
/// gameplay registry), the default item catalog, the engine Game errors, the services AddToyArtEngine
/// registers and the M10 metrics.
/// </summary>
public sealed class GameplayApiTests
{
    [Fact]
    public void GameErrorsCarryCodeKeyAndParameters()
    {
        var error = GameError.From(GameProtocol.CollectMarbleErrors.NotInReach, ("distance", "3.5"));
        Assert.Equal("TOY1001", error.Code);
        Assert.Equal("game.errors.notInReach", error.Key);
        Assert.Equal("3.5", error.Params!["distance"]);
        Assert.Null(GameError.From(GameProtocol.CollectMarbleErrors.Gone).Params);
        Assert.Equal("2", error.With("count", 2).Params!["count"]);

        var wire = EngineGameErrors.ToWire(error.With("a", "1"));
        Assert.Equal(["a", "distance"], wire.Params.Select(param => param.Name));
        Assert.Equal("engine.errors.notInRoom", EngineGameErrors.NotInRoom.Key);
        Assert.Equal(ToyArtErrorCodes.InventoryFull, EngineGameErrors.InventoryFull.Code);
    }

    [Fact]
    public void OutcomesAreResultsOrErrors()
    {
        GameActionOutcome<int> ok = 5;
        GameActionOutcome<int> failed = new GameError("X", "k");

        Assert.True(ok.Ok);
        Assert.Equal(5, ok.Result);
        Assert.False(failed.Ok);
        Assert.Equal("X", failed.Error!.Code);
        Assert.Equal(GameActionOutcome<int>.Success(5), ok);
        Assert.NotEqual(ok, failed);
    }

    [Fact]
    public void VectorsMeasureDistanceAndQuaternionsHaveAnIdentity()
    {
        Assert.Equal(5, new Vector3d(0, 0, 0).DistanceTo(new Vector3d(3, 0, 4)));
        Assert.Equal(new QuaternionD(0, 0, 0, 1), QuaternionD.Identity);
        Assert.True(InventorySlotState.Empty.IsEmpty);
        Assert.False(new InventorySlotState("marble", 2).IsEmpty);
    }

    [Fact]
    public async Task RegistrationsAreStoredAndHandlersResolveFromDi()
    {
        await using var app = await EngineApp.StartAsync(configureBuilder: engine => engine
            .AddGameProtocol(GameProtocol.Instance)
            .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, CollectHandler>(GameProtocol.CollectMarble, options => options.Cooldown = TimeSpan.FromSeconds(1))
            .AddEntityMessageHandler<BumpMessage, BumpHandler>(GameProtocol.Bump)
            .AddDataTable(GameProtocol.ItemsTable)
            .AddItemCatalog<SmallCatalog>()
            .AddRoomHooks<NoHooks>(), prepare: WriteItemsTable);

        var registry = app.Service<GameplayRegistry>();
        Assert.Same(GameProtocol.Instance, Assert.Single(registry.Protocols));
        var action = Assert.Single(registry.Actions);
        Assert.Equal(10001, action.Tag);
        Assert.Equal(TimeSpan.FromSeconds(1), action.Options.Cooldown);
        Assert.Equal(typeof(CollectHandler), action.HandlerType);
        Assert.Equal("Bump", Assert.Single(registry.EntityMessages).Name);
        Assert.Equal("table.items", Assert.Single(registry.Tables).AssetId);
        Assert.IsType<SmallCatalog>(app.Service<IItemCatalog>());
        Assert.Single(app.App.Services.GetServices<IRoomHooks>());

        var request = GameProtocol.CollectMarble.Request.Encode(new CollectMarbleRequest { StableId = "m1" });
        var context = new GameActionContext(new NoRoom(), new NoPlayer(), 1, 2, CancellationToken.None);
        var outcome = await action.RunAsync(app.App.Services, context, request, 12);
        Assert.True(outcome.Ok);
        Assert.Equal("m1", GameProtocol.CollectMarble.Result.Decode(outcome.Payload).ItemId);
    }

    /// <summary>
    /// The items table in the Content Folder with its Asset Manifest entry (tables are found through the
    /// manifest, §5.2): MapToyArtEngine loads every registered table (TAE8925 when missing).
    /// </summary>
    private static void WriteItemsTable(string tempRoot)
    {
        var content = Path.Combine(tempRoot, "content");
        Directory.CreateDirectory(Path.Combine(content, "tables"));
        File.WriteAllText(Path.Combine(content, "tables", "items.table.json"), Gameplay.StartupValidationTests.ItemsJson);
        File.WriteAllText(Path.Combine(content, "assets.manifest.json"), """{"assets":{"table.items":{"file":"tables/items.table.json"}}}""");
    }

    [Fact]
    public async Task AddToyArtEngineRegistersTheDefaultsOfEveryM10Seam()
    {
        await using var app = await EngineApp.StartAsync();

        Assert.IsType<DefaultItemCatalog>(app.Service<IItemCatalog>());
        Assert.IsType<LevelCatalog>(app.Service<ILevelCatalog>());
        Assert.IsType<ProjectContentReader>(app.Service<IContentDocuments>());
        Assert.True(app.Service<GameTables>().Loaded);
        Assert.IsType<DatabaseWorldStore>(app.Service<IWorldStore>());
        Assert.IsType<DatabasePlayerSaveStore>(app.Service<IPlayerSaveStore>());
        Assert.IsType<RoomShutdown>(app.Service<IRoomShutdown>());
        Assert.Empty(app.Service<GameplayRegistry>().Protocols);
    }

    [Fact]
    public void TheDefaultItemCatalogKnowsEveryShortId()
    {
        var catalog = new DefaultItemCatalog(Options.Create(new ToyArtOptions { Inventory = { DefaultMaxStack = 7 } }));
        Assert.True(catalog.Exists("marble"));
        Assert.False(catalog.Exists(""));
        Assert.False(catalog.Exists(new string('x', 65)));
        Assert.Equal(7, catalog.MaxStack("marble"));
    }

    [Fact]
    public void TheM10InstrumentsRecord()
    {
        using var services = new ServiceCollection().AddMetrics().BuildServiceProvider();
        var factory = services.GetRequiredService<IMeterFactory>();
        using var recorder = new MetricRecorder(factory);
        var metrics = new ToyArtMetrics(factory);

        metrics.RecordGameAction("CollectMarble", "ok", 3);
        metrics.RecordOwnership("granted");
        metrics.RecordDelegation();
        metrics.RecordEntityMessage("delivered");
        metrics.RecordInterestRelevant(4);
        metrics.RecordPersistenceBatch(2);
        metrics.RecordPersistenceFailure();

        Assert.Equal(1, recorder.Sum("toyart.gameplay.actions", "outcome=ok"));
        Assert.Equal(1, recorder.Count("toyart.gameplay.action.duration"));
        Assert.Equal(1, recorder.Sum("toyart.realtime.ownership", "outcome=granted"));
        Assert.Equal(1, recorder.Sum("toyart.realtime.delegations"));
        Assert.Equal(1, recorder.Sum("toyart.realtime.entity_messages", "outcome=delivered"));
        Assert.Equal(4, recorder.Sum("toyart.realtime.interest.relevant"));
        Assert.Equal(1, recorder.Sum("toyart.persistence.batches"));
        Assert.Equal(1, recorder.Count("toyart.persistence.flush.duration"));
        Assert.Equal(1, recorder.Sum("toyart.persistence.failures"));
    }

    private sealed class CollectHandler : IGameActionHandler<CollectMarbleRequest, CollectMarbleResult>
    {
        public ValueTask<GameActionOutcome<CollectMarbleResult>> HandleAsync(GameActionContext context, CollectMarbleRequest request) =>
            ValueTask.FromResult<GameActionOutcome<CollectMarbleResult>>(new CollectMarbleResult { ItemId = request.StableId, Count = 1 });
    }

    private sealed class BumpHandler : IEntityMessageHandler<BumpMessage>
    {
        public EntityMessageVerdict Handle(EntityMessageContext context, BumpMessage message) => EntityMessageVerdict.Deliver;
    }

    private sealed class SmallCatalog : IItemCatalog
    {
        public bool Exists(string itemId) => itemId == "marble";

        public int MaxStack(string itemId) => 3;
    }

    private sealed class NoHooks : IRoomHooks;

    private sealed class NoRoom : IGameRoom
    {
        public string Id => "r";

        public string Level => "level.test";

        public string WorldId => "";

        public uint ServerTick => 0;

        public long ServerTimeMs => 0;

        public IReadOnlyList<IRoomPlayer> Players => [];

        public IRoomEntities Entities => throw new NotSupportedException();

        public IEditLayers Edits => throw new NotSupportedException();

        public IGameTables Tables => throw new NotSupportedException();

        public Task ChangeLevelAsync(string level, ToyArtEngine.Protocol.LevelChangeReason reason = ToyArtEngine.Protocol.LevelChangeReason.Change) => Task.CompletedTask;

        public void SendEvent<T>(GameEventDescriptor<T> gameEvent, T payload, IRoomPlayer? to = null)
        {
        }
    }

    private sealed class NoPlayer : IRoomPlayer
    {
        public int PlayerId => 1;

        public string AccountId => "a";

        public string DisplayName => "Tester";

        public bool Connected => true;

        public int RttMs => 0;

        public uint CharacterNetId => 1;

        public Vector3d? CharacterPosition => null;

        public IInventory Inventory => throw new NotSupportedException();

        public IPlayerData Data => throw new NotSupportedException();

        public bool IsGuestSeat => false;

        public IRoomPlayer? Primary => null;
    }
}
