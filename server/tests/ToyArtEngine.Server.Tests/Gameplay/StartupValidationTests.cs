using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M10 contract §8.2 (TAE8925): startup validation refuses two handlers for one tag, a handler for a
/// tag no registered protocol defines, a Game protocol tag below 10000, two protocols sharing a tag,
/// and a data table the content does not have or that does not parse.
/// </summary>
public sealed class StartupValidationTests
{
    internal const string ItemsJson = """
        { "formatVersion": 1, "id": "table.items", "rows": [
          { "color": "red", "id": "marble", "maxStack": 99, "nameKey": "items.marble" },
          { "color": "blue", "icon": "key", "id": "key", "maxStack": 1, "nameKey": "items.key" }
        ], "table": "items", "type": "table" }
        """;

    [Fact]
    public void AValidSetupPassesAndLoadsItsTables()
    {
        var registry = Registry();
        Handle(registry, GameProtocol.CollectMarble);
        registry.EntityMessages.Add(new EntityMessageRegistration<BumpMessage, BumpHandler>(GameProtocol.Bump));
        registry.Tables.Add(new DataTableRegistration<ItemDef>(GameProtocol.ItemsTable));
        var tables = new GameTables();

        GameplayStartup.Validate(registry, new Content(("table.items", ItemsJson)), tables);

        Assert.True(tables.Loaded);
        Assert.Equal(["key", "marble"], tables.Get(GameProtocol.ItemsTable).Keys.Order());
    }

    [Fact]
    public void TwoHandlersForOneTagAreRefused()
    {
        var registry = Registry();
        Handle(registry, GameProtocol.CollectMarble);
        Handle(registry, GameProtocol.CollectMarble);

        Assert.Contains("a second handler for tag 10001", Problems(registry));
    }

    [Fact]
    public void AHandlerForATagNoProtocolDefinesIsRefused()
    {
        var registry = new GameplayRegistry();
        Handle(registry, GameProtocol.CollectMarble);

        Assert.Contains("no registered Game protocol defines a gameAction with tag 10001", Problems(registry));

        var engineTag = Registry();
        Handle(engineTag, EngineActions.SaveNow);
        Assert.Contains("with tag 101", Problems(engineTag));
    }

    [Fact]
    public void AGameProtocolTagBelow10000IsRefused()
    {
        var registry = new GameplayRegistry();
        registry.Protocols.Add(new FakeProtocol(new GameTagInfo(9999, "gameAction", "TooLow")));

        Assert.Contains("TooLow has tag 9999, below 10000", Problems(registry));
    }

    [Fact]
    public void TwoProtocolsSharingATagAreRefused()
    {
        var registry = Registry();
        registry.Protocols.Add(new FakeProtocol(new GameTagInfo(10001, "gameEvent", "Other")));

        Assert.Contains("tag 10001 is defined twice (CollectMarble and Other)", Problems(registry));
    }

    [Fact]
    public void AMissingTableIsRefused()
    {
        var registry = Registry();
        registry.Tables.Add(new DataTableRegistration<ItemDef>(GameProtocol.ItemsTable));

        Assert.Contains("data table items: the content has no document table.items", Problems(registry));
    }

    [Fact]
    public void ATableRowThatFailsItsReaderIsRefusedNamingTheRowAndField()
    {
        var registry = Registry();
        registry.Tables.Add(new DataTableRegistration<ItemDef>(GameProtocol.ItemsTable));
        var broken = ItemsJson.Replace("\"maxStack\": 1,", "\"maxStack\": 0,", StringComparison.Ordinal);

        var problems = Problems(registry, new Content(("table.items", broken)));

        Assert.Contains("data table items (table.items)", problems);
        Assert.Contains("rows[1].maxStack", problems);
    }

    [Fact]
    public async Task MapToyArtEngineRefusesToStartABrokenGameSetup()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() => EngineApp.StartAsync(configureBuilder: engine => engine
            .AddGameProtocol(GameProtocol.Instance)
            .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, NoMarbles>(GameProtocol.CollectMarble)
            .AddDataTable(GameProtocol.ItemsTable)));

        Assert.Equal(ToyArtErrorCodes.GameSetupInvalid, error.Code);
        Assert.Contains("table.items", error.What, StringComparison.Ordinal); // The Content Folder has no items table.
    }

    private static GameplayRegistry Registry()
    {
        var registry = new GameplayRegistry();
        registry.Protocols.Add(GameProtocol.Instance);
        return registry;
    }

    private static void Handle<TRequest, TResult>(GameplayRegistry registry, GameActionDescriptor<TRequest, TResult> action) =>
        registry.Actions.Add(new GameActionRegistration<TRequest, TResult, DelegateHandler<TRequest, TResult>>(action, new GameActionOptions()));

    private static string Problems(GameplayRegistry registry, Content? content = null)
    {
        var error = Assert.Throws<ToyArtException>(() => GameplayStartup.Validate(registry, content ?? new Content(), new GameTables()));
        Assert.Equal(ToyArtErrorCodes.GameSetupInvalid, error.Code);
        return error.What;
    }

    /// <summary>Content documents from memory.</summary>
    internal sealed class Content(params (string AssetId, string Json)[] documents) : IContentDocuments
    {
        public bool TryRead(string assetId, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out string? json)
        {
            json = documents.FirstOrDefault(document => document.AssetId == assetId).Json;
            return json is not null;
        }
    }

    private sealed class FakeProtocol(params GameTagInfo[] tags) : IGameProtocol
    {
        public int ProtocolVersion => 1;

        public string SchemaHash => "fake";

        public IReadOnlyList<GameTagInfo> Tags { get; } = tags;
    }

    private sealed class NoMarbles : IGameActionHandler<CollectMarbleRequest, CollectMarbleResult>
    {
        public ValueTask<GameActionOutcome<CollectMarbleResult>> HandleAsync(GameActionContext context, CollectMarbleRequest request) =>
            ValueTask.FromResult(GameActionOutcome<CollectMarbleResult>.Failure(new GameError("TOY1001", "game.errors.notInReach")));
    }

    private sealed class BumpHandler : IEntityMessageHandler<BumpMessage>
    {
        public EntityMessageVerdict Handle(EntityMessageContext context, BumpMessage message) => EntityMessageVerdict.Deliver;
    }
}
