using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M16 contract §18.3: the built-in <c>PickUp</c>, <c>Defeat</c> and <c>ChooseDialogue</c> run their
/// checks in order with the §22 errors, read collectibles and dialogues from content only and send
/// <c>ItemPickedUp</c> and <c>Defeated</c> to every member in the Tick they happen.
/// </summary>
public sealed class KitActionTests
{
    private const string Dialogue = """
        {
          "type": "dialogue",
          "start": "start",
          "nodes": [
            { "id": "start", "choices": [
              { "id": "help", "next": "thanks", "effects": [{ "flag": "quest.helped", "op": "set", "value": 1 }, { "flag": "talks", "scope": "player", "op": "add", "value": 1 }] },
              { "id": "secret", "next": "thanks", "conditions": [{ "flag": "quest.helped", "op": "eq", "value": 1 }] },
              { "id": "bye" }
            ] },
            { "id": "thanks", "next": "end", "conditions": [{ "flag": "quest.skipThanks", "op": "ne", "value": 1 }] },
            { "id": "end" }
          ]
        }
        """;

    private const string Shop = """
        {
          "type": "dialogue",
          "start": "start",
          "nodes": [
            { "id": "start", "choices": [
              { "id": "ask", "next": "reward", "conditions": [{ "flag": "quest.done", "op": "eq", "value": 1 }], "effects": [{ "flag": "quest.done", "op": "set", "value": 2 }] },
              { "id": "chat", "next": "gossip" },
              { "id": "bye" }
            ] },
            { "id": "gossip", "next": "tip" },
            { "id": "tip", "choices": [{ "id": "thanks", "effects": [{ "flag": "tips", "op": "add", "value": 1 }] }] },
            { "id": "reward", "choices": [{ "id": "take", "effects": [{ "flag": "gold", "op": "add", "value": 100 }] }] },
            { "id": "locked", "conditions": [{ "flag": "quest.done", "op": "eq", "value": 9 }], "choices": [{ "id": "open", "effects": [{ "flag": "gold", "op": "add", "value": 5 }] }] }
          ]
        }
        """;

    private static readonly CollectibleInfo Marble = new("marble", 2, 0.6, 0);

    [Fact]
    public async Task APickUpInReachAddsTheItemRemovesItThroughTheEditLayerAndTellsEveryone()
    {
        await using var kit = new KitTestKit();
        kit.Level([KitTestKit.Entity("m-1", 1, 0)], new() { ["m-1"] = Marble });
        var (player, client, room) = await kit.JoinAsync();
        var (_, otherClient, _) = await kit.JoinAsync(x: 20);
        var netId = KitTestKit.NetIdOf(room, "m-1");

        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = netId }, 1);

        var result = KitTestKit.Result(client, EngineActions.PickUp, 1);
        Assert.Equal(("marble", 2), (result.ItemId, result.Count));
        Assert.Equal(2, GameplayTestKit.LastInventory(client).Slots.Sum(slot => slot.ItemId == "marble" ? slot.Count : 0));
        Assert.DoesNotContain(room.Entities.Values, entity => entity.StableId == "m-1");
        var picked = Assert.Single(KitTestKit.Events(otherClient, EngineActions.ItemPickedUp));
        Assert.Equal((netId, player.PlayerId, "marble", 2), (picked.NetId, picked.PlayerId, picked.ItemId, picked.Count));
        using (room.EnterRoomThread())
        {
            var removal = Assert.Single(room.EditLayers.All);
            Assert.Equal((EditOpKind.Remove, "m-1"), (removal.Kind, removal.StableId));
        }
    }

    [Fact]
    public async Task ARespawningCollectibleComesBackAfterRespawnS()
    {
        await using var kit = new KitTestKit();
        kit.Level([KitTestKit.Entity("m-1", 1, 0)], new() { ["m-1"] = Marble with { RespawnS = 1 } });
        var (player, client, room) = await kit.JoinAsync();

        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = KitTestKit.NetIdOf(room, "m-1") }, 1);
        Assert.DoesNotContain(room.Entities.Values, entity => entity.StableId == "m-1");
        using (room.EnterRoomThread())
        {
            Assert.Empty(room.EditLayers.All); // A respawning collectible is a transient despawn.
        }

        kit.Tick(room, 20);
        Assert.Contains(room.Entities.Values, entity => entity.StableId == "m-1");
    }

    [Fact]
    public async Task ThePrefabRootsCollectibleCountsWhenTheEntryHasNone()
    {
        await using var kit = new KitTestKit();
        kit.Levels.PrefabCollectibles["prefab.coin"] = new CollectibleInfo("coin", 1, 0.6, 0);
        kit.Level([KitTestKit.Entity("c-1", 0, 1, prefab: "prefab.coin")]);
        var (player, client, room) = await kit.JoinAsync();

        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = KitTestKit.NetIdOf(room, "c-1") }, 1);

        Assert.Equal("coin", KitTestKit.Result(client, EngineActions.PickUp, 1).ItemId);
    }

    [Fact]
    public async Task PickUpChecksRunInTheContractsOrder()
    {
        await using var kit = new KitTestKit();
        kit.Level(
            [KitTestKit.Entity("m-1", 1, 0), KitTestKit.Entity("far", 10, 0), KitTestKit.Entity("crate", 1, 1), KitTestKit.Entity("heap", 0, 1)],
            new() { ["m-1"] = Marble, ["far"] = Marble, ["heap"] = new CollectibleInfo("marble", 1_000_000, 0.6, 0) });
        var (player, client, room) = await kit.JoinAsync();
        var marble = KitTestKit.NetIdOf(room, "m-1");

        GameplayTestKit.Call(player, client, EngineActions.PickUp, new PickUpRequest { NetId = marble }, 1);
        GameplayTestKit.Call(player, client, EngineActions.PickUp, new PickUpRequest { NetId = marble }, 2); // The same Tick.
        kit.Tick(room);
        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = 9999 }, 3);
        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = KitTestKit.NetIdOf(room, "crate") }, 4);
        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = KitTestKit.NetIdOf(room, "far") }, 5);
        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = KitTestKit.NetIdOf(room, "heap") }, 6);

        Assert.Null(GameplayTestKit.ResultOf(client, 1)!.Error);
        Assert.Equal(ToyArtErrorCodes.PickupGone, KitTestKit.ErrorCode(client, 2));
        Assert.Equal(ToyArtErrorCodes.PickupGone, KitTestKit.ErrorCode(client, 3));
        Assert.Equal(ToyArtErrorCodes.NotCollectible, KitTestKit.ErrorCode(client, 4));
        Assert.Equal(ToyArtErrorCodes.TooFar, KitTestKit.ErrorCode(client, 5));
        Assert.Equal(ToyArtErrorCodes.InventoryFull, KitTestKit.ErrorCode(client, 6));
    }

    [Fact]
    public async Task AnUnplacedCharacterIsTooFarAndThePickupToleranceIsAnOption()
    {
        await using var kit = new KitTestKit(configure: options => options.Gameplay.PickupTolerance = 0);
        kit.Level([KitTestKit.Entity("m-1", 1, 0)], new() { ["m-1"] = Marble });
        var (player, client, room) = await kit.JoinAsync(placed: false);
        var netId = KitTestKit.NetIdOf(room, "m-1");

        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = netId }, 1);
        kit.Move(room, player, client, player.NetId, 0, 0);
        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = netId }, 2); // 1 m > 0.6 m + 0.
        kit.Move(room, player, client, player.NetId, 0.5, 0);
        kit.Call(room, player, client, EngineActions.PickUp, new PickUpRequest { NetId = netId }, 3);

        Assert.Equal(ToyArtErrorCodes.TooFar, KitTestKit.ErrorCode(client, 1));
        Assert.Equal(ToyArtErrorCodes.TooFar, KitTestKit.ErrorCode(client, 2));
        Assert.Null(GameplayTestKit.ResultOf(client, 3)!.Error);
    }

    [Fact]
    public async Task TheOwnerDefeatsAnEntityAndEveryoneHearsIt()
    {
        await using var kit = new KitTestKit();
        var (player, client, room) = await kit.JoinAsync();
        var (other, otherClient, _) = await kit.JoinAsync(x: 3);
        uint netId;
        using (room.EnterRoomThread())
        {
            netId = room.GameRoom.Entities.Spawn("prefab.slime", new Vector3d(1, 0, 1), options: new SpawnOptions(Delegated: false, Transferable: true));
        }

        kit.Tick(room);
        room.Entities[netId].OwnerPlayerId = player.PlayerId;

        kit.Call(room, other, otherClient, EngineActions.Defeat, new DefeatRequest { NetId = netId }, 1);
        kit.Call(room, player, client, EngineActions.Defeat, new DefeatRequest { NetId = netId }, 2);
        kit.Call(room, player, client, EngineActions.Defeat, new DefeatRequest { NetId = netId }, 3);

        Assert.Equal(ToyArtErrorCodes.DefeatNotOwner, KitTestKit.ErrorCode(otherClient, 1));
        Assert.Null(GameplayTestKit.ResultOf(client, 2)!.Error);
        Assert.Equal(ToyArtErrorCodes.PickupGone, KitTestKit.ErrorCode(client, 3));
        Assert.False(room.Entities.ContainsKey(netId));
        var defeated = Assert.Single(KitTestKit.Events(otherClient, EngineActions.Defeated));
        Assert.Equal((netId, player.PlayerId), (defeated.NetId, defeated.ByPlayerId));
    }

    [Fact]
    public async Task AChoiceAppliesItsEffectsAndAnswersTheNextNodeWhoseConditionsHold()
    {
        await using var kit = new KitTestKit();
        kit.Content.Documents["dialogue.miller"] = Dialogue;
        var (player, client, room) = await kit.JoinAsync();
        var request = new ChooseDialogueRequest { Dialogue = "dialogue.miller", Node = "start", Choice = "secret" };

        GameplayTestKit.Call(player, client, EngineActions.ChooseDialogue, request, 1);
        Assert.Equal(ToyArtErrorCodes.DialogueConditionsFailed, (await kit.AnswerAsync(room, client, 1)).Error?.Code);

        kit.Call(room, player, client, EngineActions.ChooseDialogue, request with { Choice = "help" }, 2); // Cached: answered in the Tick.
        Assert.Equal("thanks", KitTestKit.Result(client, EngineActions.ChooseDialogue, 2).Next);
        using (room.EnterRoomThread())
        {
            Assert.Equal(1, room.GameRoom.Flags.Get("quest.helped"));
            Assert.Equal(1, room.GameRoom.Players.Single().Flags.Get("talks"));
            room.GameRoom.Flags.Set("quest.skipThanks", 1);
        }

        kit.Call(room, player, client, EngineActions.ChooseDialogue, request, 3);
        kit.Call(room, player, client, EngineActions.ChooseDialogue, request with { Choice = "bye" }, 4);
        Assert.Equal("end", KitTestKit.Result(client, EngineActions.ChooseDialogue, 3).Next);
        Assert.Equal("", KitTestKit.Result(client, EngineActions.ChooseDialogue, 4).Next);
        Assert.Equal(1, kit.Content.Reads);
    }

    [Fact]
    public async Task ChooseDialogueChecksRunInTheContractsOrder()
    {
        await using var kit = new KitTestKit();
        kit.Content.Documents["dialogue.miller"] = Dialogue;
        kit.Content.Documents["dialogue.broken"] = """{ "type": "dialogue", "start": "start", "nodes": [] }""";
        kit.Level([KitTestKit.Entity("miller", 2, 0), KitTestKit.Entity("far", 10, 0)]);
        var (player, client, room) = await kit.JoinAsync();
        var ok = new ChooseDialogueRequest { Dialogue = "dialogue.miller", Node = "start", Choice = "bye" };
        ChooseDialogueRequest[] requests =
        [
            ok with { Dialogue = "dialogue.missing" },
            ok with { Dialogue = "dialogue.broken" },
            ok with { Node = "nowhere" },
            ok with { Choice = "dance" },
            ok with { SpeakerNetId = 9999 },
            ok with { SpeakerNetId = KitTestKit.NetIdOf(room, "far") },
            ok with { SpeakerNetId = KitTestKit.NetIdOf(room, "miller") },
        ];

        for (var index = 0; index < requests.Length; index++)
        {
            GameplayTestKit.Call(player, client, EngineActions.ChooseDialogue, requests[index], (uint)index + 1);
            await kit.AnswerAsync(room, client, (uint)index + 1);
        }

        Assert.Equal(ToyArtErrorCodes.UnknownDialogue, KitTestKit.ErrorCode(client, 1));
        Assert.Equal(ToyArtErrorCodes.UnknownDialogue, KitTestKit.ErrorCode(client, 2));
        Assert.Equal(ToyArtErrorCodes.UnknownDialogueChoice, KitTestKit.ErrorCode(client, 3));
        Assert.Equal(ToyArtErrorCodes.UnknownDialogueChoice, KitTestKit.ErrorCode(client, 4));
        Assert.Equal(ToyArtErrorCodes.TooFar, KitTestKit.ErrorCode(client, 5));
        Assert.Equal(ToyArtErrorCodes.TooFar, KitTestKit.ErrorCode(client, 6));
        Assert.Equal("", KitTestKit.Result(client, EngineActions.ChooseDialogue, 7).Next);
    }

    [Fact]
    public async Task OnlyChoicesOfANodeThePlayerCanBeAtRun()
    {
        await using var kit = new KitTestKit();
        kit.Content.Documents["dialogue.shop"] = Shop;
        var (player, client, room) = await kit.JoinAsync();
        var take = new ChooseDialogueRequest { Dialogue = "dialogue.shop", Node = "reward", Choice = "take" };

        kit.Call(room, player, client, EngineActions.ChooseDialogue, take, 1); // Loads the document.
        await kit.AnswerAsync(room, client, 1);
        kit.Call(room, player, client, EngineActions.ChooseDialogue, take with { Node = "locked", Choice = "open" }, 2);
        kit.Call(room, player, client, EngineActions.ChooseDialogue, take with { Node = "tip", Choice = "thanks" }, 3);

        Assert.Equal(ToyArtErrorCodes.DialogueConditionsFailed, KitTestKit.ErrorCode(client, 1)); // reward is only behind "ask".
        Assert.Equal(ToyArtErrorCodes.DialogueConditionsFailed, KitTestKit.ErrorCode(client, 2)); // locked's conditions fail.
        Assert.Equal("", KitTestKit.Result(client, EngineActions.ChooseDialogue, 3).Next); // chat → gossip → tip, all on the client.
        using (room.EnterRoomThread())
        {
            Assert.Equal((0, 1), (room.GameRoom.Flags.Get("gold"), room.GameRoom.Flags.Get("tips")));
            room.GameRoom.Flags.Set("quest.done", 1);
        }

        kit.Call(room, player, client, EngineActions.ChooseDialogue, take with { Node = "start", Choice = "ask" }, 4);
        kit.Call(room, player, client, EngineActions.ChooseDialogue, take, 5); // ask closed itself (quest.done is 2), but the server answered reward.
        kit.Call(room, player, client, EngineActions.ChooseDialogue, take, 6); // That conversation ended.

        Assert.Equal("reward", KitTestKit.Result(client, EngineActions.ChooseDialogue, 4).Next);
        Assert.Equal("", KitTestKit.Result(client, EngineActions.ChooseDialogue, 5).Next);
        Assert.Equal(ToyArtErrorCodes.DialogueConditionsFailed, KitTestKit.ErrorCode(client, 6));
        using (room.EnterRoomThread())
        {
            Assert.Equal((100, 2), (room.GameRoom.Flags.Get("gold"), room.GameRoom.Flags.Get("quest.done")));
        }
    }

    [Fact]
    public async Task DialogueIdsTheContentLacksAreNeitherCachedNorWarnedAbout()
    {
        await using var kit = new KitTestKit();
        kit.Content.Documents["dialogue.broken"] = """{ "type": "dialogue", "start": "start", "nodes": [] }""";
        var (player, client, room) = await kit.JoinAsync();
        var request = new ChooseDialogueRequest { Node = "start", Choice = "bye" };

        for (uint index = 1; index <= 5; index++)
        {
            GameplayTestKit.Call(player, client, EngineActions.ChooseDialogue, request with { Dialogue = $"dialogue.x{index}" }, index);
            await kit.AnswerAsync(room, client, index);
        }

        GameplayTestKit.Call(player, client, EngineActions.ChooseDialogue, request with { Dialogue = "dialogue.broken" }, 6);
        await kit.AnswerAsync(room, client, 6);
        kit.Call(room, player, client, EngineActions.ChooseDialogue, request with { Dialogue = "dialogue.broken" }, 7);

        Assert.All(Enumerable.Range(1, 7), index => Assert.Equal(ToyArtErrorCodes.UnknownDialogue, KitTestKit.ErrorCode(client, (uint)index)));
        Assert.All(Enumerable.Range(1, 5), index => Assert.False(room.KitContent.TryGetCachedDialogue($"dialogue.x{index}", out _)));
        Assert.Equal(6, kit.Content.Reads); // Each unknown id once, the broken one once (then cached).
        var warnings = kit.Rooms.Logs.Lines.Where(line => line.Level >= Microsoft.Extensions.Logging.LogLevel.Warning && line.Message.Contains(ToyArtErrorCodes.UnknownDialogue, StringComparison.Ordinal)).ToList();
        Assert.Contains("dialogue.broken", Assert.Single(warnings).Message, StringComparison.Ordinal);
    }
}
