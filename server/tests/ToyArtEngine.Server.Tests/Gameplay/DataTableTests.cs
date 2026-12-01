using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M10 contract §8.5 (AST-17): data tables load once at startup through the content documents and
/// Rule Handlers read the typed rows by key through <c>context.Room.Tables</c>.
/// </summary>
public sealed class DataTableTests
{
    [Fact]
    public void LoadedRowsAreTypedAndKeyed()
    {
        var tables = Load();

        var items = tables.Get(GameProtocol.ItemsTable);

        Assert.Equal(2, items.Count);
        Assert.Equal(new ItemDef { Id = "marble", NameKey = "items.marble", MaxStack = 99, Color = ToyColor.Red }, items["marble"]);
        Assert.Equal("key", items["key"].Icon);
        Assert.Equal(ToyColor.Blue, items["key"].Color);
    }

    [Fact]
    public void AnUnregisteredTableFailsWithTae8925()
    {
        var tables = new GameTables();
        tables.Load(new GameplayRegistry(), null, []);

        var error = Assert.Throws<ToyArtException>(() => tables.Get(GameProtocol.ItemsTable));

        Assert.Equal(ToyArtErrorCodes.GameSetupInvalid, error.Code);
        Assert.Contains("table.items", error.What, StringComparison.Ordinal);
    }

    [Fact]
    public void ADuplicateKeyIsAProblem()
    {
        var registry = new GameplayRegistry();
        registry.Tables.Add(new DataTableRegistration<ItemDef>(GameProtocol.ItemsTable));
        var duplicate = StartupValidationTests.ItemsJson.Replace("\"id\": \"key\"", "\"id\": \"marble\"", StringComparison.Ordinal);
        var problems = new List<string>();

        new GameTables().Load(registry, new StartupValidationTests.Content(("table.items", duplicate)), problems);

        Assert.Contains("duplicate key", Assert.Single(problems), StringComparison.Ordinal);
    }

    [Fact]
    public async Task RuleHandlersReadTablesThroughTheRoom()
    {
        await using var kit = new GameplayTestKit((kit, services) =>
        {
            services.AddSingleton(Load());
            kit.Handle(services, GameProtocol.CollectMarble, (context, request) =>
            {
                var item = context.Room.Tables.Get(GameProtocol.ItemsTable)[request.StableId];
                return Outcomes.Ok(new CollectMarbleResult { ItemId = item.Id, Count = item.MaxStack });
            });
        });
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect("key"), 1);
        room.Tick(1100);

        Assert.Equal(new CollectMarbleResult { ItemId = "key", Count = 1 }, GameProtocol.CollectMarble.Result.Decode(ResultOf(client, 1)!.Payload));
    }

    private static GameTables Load()
    {
        var registry = new GameplayRegistry();
        registry.Tables.Add(new DataTableRegistration<ItemDef>(GameProtocol.ItemsTable));
        var tables = new GameTables();
        var problems = new List<string>();
        tables.Load(registry, new StartupValidationTests.Content(("table.items", StartupValidationTests.ItemsJson)), problems);
        Assert.Empty(problems);
        return tables;
    }
}
