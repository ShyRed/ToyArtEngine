using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M10 contract §9 (GPK-08, exit criterion 2): inventories add, remove, move, stack, split and swap
/// through <see cref="IInventory"/> and the built-in actions in a Room, with <c>InventoryChanged</c>
/// on join and at most once per Tick.
/// </summary>
public sealed class InventoryTests
{
    private static PlayerInventory NewInventory(int slots = 4, int maxStack = 10) =>
        new(slots, new DefaultItemCatalog(Options.Create(new ToyArtOptions { Inventory = { DefaultMaxStack = maxStack } })), () => { });

    private static (string, int)[] Slots(PlayerInventory inventory) => [.. inventory.Slots.Select(slot => (slot.ItemId, slot.Count))];

    [Fact]
    public void AddFillsExistingStacksThenEmptySlotsAndReportsTheOverflow()
    {
        var inventory = NewInventory();

        Assert.Equal(new InventoryChange(7, 0, 0), inventory.Add("marble", 7));
        Assert.Equal(new InventoryChange(1, 0, 0), inventory.Add("key", 1));
        Assert.Equal(new InventoryChange(8, 0, 0), inventory.Add("marble", 8));
        Assert.Equal([("marble", 10), ("key", 1), ("marble", 5), ("", 0)], Slots(inventory));
        Assert.Equal(15, inventory.Count("marble"));

        Assert.Equal(new InventoryChange(15, 0, 5), inventory.Add("marble", 20));
        Assert.Equal(30, inventory.Count("marble"));
        Assert.Equal(4u, inventory.Revision);
    }

    [Fact]
    public void AddOfAnUnknownItemChangesNothing()
    {
        var inventory = NewInventory();

        Assert.Equal(new InventoryChange(0, 0, 2), inventory.Add("", 2));
        Assert.Equal(new InventoryChange(0, 0, 1), inventory.Add(new string('x', 65), 1));
        Assert.Equal(0u, inventory.Revision);
    }

    [Fact]
    public void RemoveIsAllOrNothingAndTakesFromTheLastStack()
    {
        var inventory = NewInventory();
        inventory.Add("marble", 15);

        Assert.Equal(new InventoryChange(0, 0, 0), inventory.Remove("marble", 16));
        Assert.Equal(15, inventory.Count("marble"));
        Assert.Equal(new InventoryChange(0, 7, 0), inventory.Remove("marble", 7));
        Assert.Equal([("marble", 8), ("", 0), ("", 0), ("", 0)], Slots(inventory));
    }

    [Fact]
    public void MoveMovesStacksSplitsAndSwaps()
    {
        var inventory = NewInventory();
        inventory.Add("marble", 6);
        inventory.Add("key", 1);

        Assert.Null(inventory.Move(0, 2, 6)); // Move the whole stack.
        Assert.Equal([("", 0), ("key", 1), ("marble", 6), ("", 0)], Slots(inventory));

        Assert.Null(inventory.Move(2, 3, 2)); // Split.
        Assert.Equal([("", 0), ("key", 1), ("marble", 4), ("marble", 2)], Slots(inventory));

        Assert.Null(inventory.Move(3, 2, 2)); // Stack back.
        Assert.Equal([("", 0), ("key", 1), ("marble", 6), ("", 0)], Slots(inventory));

        Assert.Null(inventory.Move(1, 2, 1)); // Swap different items (whole stack).
        Assert.Equal([("", 0), ("marble", 6), ("key", 1), ("", 0)], Slots(inventory));
    }

    [Fact]
    public void StackingStopsAtTheMaxStack()
    {
        var inventory = NewInventory();
        inventory.Add("marble", 10);
        inventory.Add("marble", 8);

        Assert.Equal(ToyArtErrorCodes.InventoryFull, inventory.Move(1, 0, 8)!.Code); // The full slot takes nothing.
        Assert.Null(inventory.Move(0, 1, 5)); // Only 2 fit.
        Assert.Equal([("marble", 8), ("marble", 10), ("", 0), ("", 0)], Slots(inventory));
    }

    [Fact]
    public void InvalidMovesAnswerTheirInventoryErrors()
    {
        var inventory = NewInventory();
        inventory.Add("marble", 3);
        inventory.Add("key", 1);
        var revision = inventory.Revision;

        Assert.Equal("engine.inventory.invalidSlot", inventory.Move(0, 4, 1)!.Key);
        Assert.Equal(ToyArtErrorCodes.InventoryInvalidSlot, inventory.Move(-1, 0, 1)!.Code);
        Assert.Equal(ToyArtErrorCodes.InventoryInvalidSlot, inventory.Move(0, 0, 1)!.Code);
        Assert.Equal(ToyArtErrorCodes.InventoryNotEnough, inventory.Move(0, 2, 4)!.Code);
        Assert.Equal(ToyArtErrorCodes.InventoryNotEnough, inventory.Move(3, 2, 1)!.Code);
        Assert.Equal(ToyArtErrorCodes.InventoryFull, inventory.Move(0, 1, 2)!.Code); // A split onto another item.
        Assert.Equal(ToyArtErrorCodes.InventoryInvalidSlot, inventory.RemoveAt(9, 1)!.Code);
        Assert.Equal("engine.inventory.notEnough", inventory.RemoveAt(0, 4)!.Key);
        Assert.Equal(revision, inventory.Revision);

        Assert.Null(inventory.RemoveAt(0, 3));
        Assert.Equal(0, inventory.Count("marble"));
    }

    [Fact]
    public void RestoreFillsTheSlotsFromASave()
    {
        var inventory = NewInventory(slots: 2);

        inventory.Restore([new InventorySlotState("marble", 4), new InventorySlotState("", 3), new InventorySlotState("key", 1)]);

        Assert.Equal([("marble", 4), ("", 0)], Slots(inventory));
    }

    [Fact]
    public async Task TheWholeInventoryIsSentOnJoin()
    {
        await using var kit = new GameplayTestKit(configure: options => options.Inventory.Slots = 3);
        var (_, client, _) = kit.Join();

        var inventory = LastInventory(client);
        Assert.Equal(0u, inventory.Revision);
        Assert.Equal(3, inventory.Slots.Length);
        Assert.All(inventory.Slots, slot => Assert.Equal(("", 0), (slot.ItemId, slot.Count)));
        Assert.Single(Events(client, EngineActions.InventoryChanged.Tag));
    }

    [Fact]
    public async Task ChangesInOneTickSendOneInventoryChanged()
    {
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (context, request) =>
        {
            var change = context.Player.Inventory.Add("marble", 1);
            return Outcomes.Ok(new CollectMarbleResult { ItemId = "marble", Count = change.Added, Total = context.Player.Inventory.Count("marble") });
        }));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect("m-1"), 1);
        Call(player, client, GameProtocol.CollectMarble, Collect("m-2"), 2);
        room.Tick(1100);
        room.Tick(1150);

        var events = Events(client, EngineActions.InventoryChanged.Tag);
        Assert.Equal(2, events.Count); // Join, then one for both changes.
        var inventory = LastInventory(client);
        Assert.Equal(2u, inventory.Revision);
        Assert.Equal(("marble", 2), (inventory.Slots[0].ItemId, inventory.Slots[0].Count));
        Assert.Equal(2, GameProtocol.CollectMarble.Result.Decode(ResultOf(client, 2)!.Payload).Total);
    }

    [Fact]
    public async Task TheBuiltInActionsMoveStackSplitSwapAndDiscard()
    {
        await using var kit = new GameplayTestKit(configure: options =>
        {
            options.Inventory.Slots = 4;
            options.Inventory.DefaultMaxStack = 10;
        });
        var (player, client, room) = kit.Join();
        var inventory = room.GameplayOf(player.PlayerId)!.Inventory;
        inventory.Add("marble", 6);
        inventory.Add("key", 1);

        Call(player, client, EngineActions.InventoryMove, new InventoryMoveRequest { FromSlot = 0, ToSlot = 2, Count = 4 }, 1); // Split.
        Call(player, client, EngineActions.InventoryMove, new InventoryMoveRequest { FromSlot = 2, ToSlot = 0, Count = 1 }, 2); // Stack.
        Call(player, client, EngineActions.InventoryMove, new InventoryMoveRequest { FromSlot = 1, ToSlot = 2, Count = 1 }, 3); // Swap.
        Call(player, client, EngineActions.InventoryDiscard, new InventoryDiscardRequest { Slot = 0, Count = 2 }, 4);
        Call(player, client, EngineActions.InventoryMove, new InventoryMoveRequest { FromSlot = 3, ToSlot = 0, Count = 1 }, 5);
        Call(player, client, EngineActions.InventoryDiscard, new InventoryDiscardRequest { Slot = 7, Count = 1 }, 6);
        room.Tick(1100);

        Assert.All(new uint[] { 1, 2, 3, 4 }, requestId => Assert.True(ResultOf(client, requestId)!.Ok));
        Assert.Equal(ToyArtErrorCodes.InventoryNotEnough, ErrorOf(client, 5).Code);
        Assert.Equal(ToyArtErrorCodes.InventoryInvalidSlot, ErrorOf(client, 6).Code);
        Assert.Equal([("marble", 1), ("marble", 3), ("key", 1), ("", 0)], Slots(inventory));
        var sent = LastInventory(client);
        Assert.Equal(inventory.Revision, sent.Revision);
        Assert.Equal(["marble", "marble", "key", ""], sent.Slots.Select(slot => slot.ItemId));
    }

    [Fact]
    public async Task AGameItemCatalogDecidesWhatExistsAndStacks()
    {
        await using var kit = new GameplayTestKit((_, services) => services.AddSingleton<IItemCatalog>(new MarblesOnly()));
        var (player, _, room) = kit.Join();
        var inventory = room.GameplayOf(player.PlayerId)!.Inventory;

        Assert.Equal(new InventoryChange(0, 0, 1), inventory.Add("key", 1));
        Assert.Equal(new InventoryChange(5, 0, 0), inventory.Add("marble", 5));
        Assert.Equal([("marble", 3), ("marble", 2)], Slots(inventory).Where(slot => slot.Item2 > 0));
    }

    private sealed class MarblesOnly : IItemCatalog
    {
        public bool Exists(string itemId) => itemId == "marble";

        public int MaxStack(string itemId) => 3;
    }
}
