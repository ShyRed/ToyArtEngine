using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using ToyGame.Server.Generated;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyArtEngine.Server.Tests.Template;

/// <summary>
/// M10 exit criterion 1 (contract §14.1, §16.1): the template's schema defines Game Actions, codegen
/// emits the C# the template compiles, and its Rule Handlers refuse invalid requests with stable
/// codes and accept valid ones. The handlers run in a real Game server over the template's own
/// playroom Level (marble-1 lies at x 3, z 0; the spawn point at x 0, z 2.5).
/// </summary>
public sealed class TemplateRuleHandlerTests
{
    private static readonly CollectMarbleRequest MarbleOne = new() { StableId = "marble-1" };

    [Fact]
    public async Task CollectingAMarbleOutOfReachFailsWithTOY1001()
    {
        await using var app = await TemplateGame.StartAsync();
        var (client, _, joined) = await TemplateGame.JoinAsync(app);
        await using var _ = client;
        Assert.NotNull(joined.Spawn); // placed at the spawn point, 3.9 m from marble-1

        var result = await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, MarbleOne, 1);

        Assert.False(result.Ok);
        Assert.Equal("TOY1001", result.Error!.Code);
        Assert.Equal("game.errors.notInReach", result.Error.Key);
        Assert.Contains(result.Error.Params, param => param.Name == "reach" && param.Value == "1.5");
        Assert.Equal(0, await TemplateGame.MarblesAsync(client));
    }

    [Fact]
    public async Task CollectingAMarbleInReachAddsItToTheInventoryAndRemovesIt()
    {
        await using var app = await TemplateGame.StartAsync();
        var (client, welcome, joined) = await TemplateGame.JoinAsync(app);
        await using var _ = client;
        await TemplateGame.MoveAsync(app, client, welcome, joined, 1, 2.5, 0.5);

        var result = await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, MarbleOne, 1);

        Assert.True(result.Ok, result.Error?.Code);
        var collected = GameProtocol.CollectMarble.Result.Decode(result.Payload);
        Assert.Equal((Marbles.Item, 1), (collected.ItemId, collected.Count));
        var removed = await TemplateGame.ReceivedAsync<EditOps>(client, ops => !ops.Full && ops.Ops.Any(op => op.Kind == EditOpKind.Remove));
        Assert.Equal("marble-1", Assert.Single(removed.Ops).StableId);
        var collectedEvent = await TemplateGame.ReceivedAsync<GameEvent>(client, message => message.EventTag == GameProtocol.MarbleCollected.Tag);
        Assert.Equal(1, GameProtocol.MarbleCollected.Payload.Decode(collectedEvent.Payload).Total);
        await TemplateGame.ReceivedAsync<GameEvent>(client, message => message.EventTag == ToyArtEngine.Server.Gameplay.EngineActions.InventoryChanged.Tag
            && ToyArtEngine.Server.Gameplay.EngineActions.InventoryChanged.Payload.Decode(message.Payload).Slots.Any(slot => slot.ItemId == Marbles.Item && slot.Count == 1));

        var again = await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, MarbleOne, 2);
        Assert.Equal("TOY1002", again.Error!.Code);
        Assert.Equal("game.errors.alreadyCollected", again.Error.Key);
    }

    [Fact]
    public async Task DroppingAMarblePlacesANewOneThatCanBeCollectedAgain()
    {
        await using var app = await TemplateGame.StartAsync();
        var (client, welcome, joined) = await TemplateGame.JoinAsync(app);
        await using var _ = client;

        var empty = await TemplateGame.CallAsync(client, GameProtocol.DropMarble, new DropMarbleRequest(), 1);
        Assert.Equal("TOY1003", empty.Error!.Code);
        Assert.Equal("game.errors.noMarbles", empty.Error.Key);

        await TemplateGame.MoveAsync(app, client, welcome, joined, 1, 2.5, 0.5);
        Assert.True((await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, MarbleOne, 2)).Ok);
        var dropped = await TemplateGame.CallAsync(client, GameProtocol.DropMarble, new DropMarbleRequest(), 3);

        Assert.True(dropped.Ok, dropped.Error?.Code);
        var stableId = GameProtocol.DropMarble.Result.Decode(dropped.Payload).StableId;
        var placed = await TemplateGame.ReceivedAsync<EditOps>(client, ops => ops.Ops.Any(op => op.Kind == EditOpKind.Place && op.StableId == stableId));
        Assert.Equal("prefab.marble", placed.Ops.Single(op => op.StableId == stableId).Prefab);
        var collectedAgain = await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = stableId }, 4);
        Assert.True(collectedAgain.Ok, collectedAgain.Error?.Code);
    }

    [Fact]
    public async Task ARemoveTheEditLayerRefusesHandsOutNoMarbleAndKeepsTheMarble()
    {
        // Two ops fill the Chunk of marble-1 and the spawn point: collecting marble-1, dropping it again.
        var limit = new Dictionary<string, string?> { ["ToyArt:Persistence:MaxEditOpsPerChunk"] = "2" };
        await using var app = await TemplateGame.StartAsync(extraSettings: limit);
        var (client, welcome, joined) = await TemplateGame.JoinAsync(app);
        await using var _ = client;
        await TemplateGame.MoveAsync(app, client, welcome, joined, 1, 2.5, 0.5);
        Assert.True((await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, MarbleOne, 1)).Ok);
        var dropped = await TemplateGame.CallAsync(client, GameProtocol.DropMarble, new DropMarbleRequest(), 2);
        Assert.True(dropped.Ok, dropped.Error?.Code);
        var stableId = GameProtocol.DropMarble.Result.Decode(dropped.Payload).StableId;

        var refused = await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = stableId }, 3);

        Assert.Equal("TOY1002", refused.Error!.Code);
        var room = Assert.Single(app.Service<RoomManager>().Rooms);
        Assert.Contains(room.Entities.Values, entity => entity.StableId == stableId);
        // The inventory is still empty: dropping answers "no marbles" (TOY1003), not an Edit Layer refusal.
        var empty = await TemplateGame.CallAsync(client, GameProtocol.DropMarble, new DropMarbleRequest(), 4);
        Assert.Equal("TOY1003", empty.Error!.Code);
    }

    [Fact]
    public async Task OnlyMarblesCanBeCollected()
    {
        await using var app = await TemplateGame.StartAsync();
        var (client, _, _) = await TemplateGame.JoinAsync(app);
        await using var _ = client;

        var box = await TemplateGame.CallAsync(client, GameProtocol.CollectMarble, new CollectMarbleRequest { StableId = "toy-box-2" }, 1);

        Assert.Equal("TOY1002", box.Error!.Code);
    }

    [Theory]
    [InlineData(3, 4, true)]
    [InlineData(0, -5, true)]
    [InlineData(4, 4, false)]
    [InlineData(float.NaN, 0, false)]
    public void ABumpIsDeliveredUpTo5MetresPerSecond(float x, float z, bool delivered) =>
        Assert.Equal(delivered, BumpHandler.IsPlausible(new BumpMessage { X = x, Z = z }));
}
