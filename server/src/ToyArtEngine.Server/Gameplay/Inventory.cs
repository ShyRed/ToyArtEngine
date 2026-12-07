namespace ToyArtEngine.Server.Gameplay;

/// <summary>One inventory slot (M10 contract §9); empty: <c>("", 0)</c>.</summary>
/// <param name="ItemId">The item id ("" when empty).</param>
/// <param name="Count">How many.</param>
public readonly record struct InventorySlotState(string ItemId, int Count)
{
    /// <summary>The empty slot.</summary>
    public static InventorySlotState Empty { get; } = new("", 0);

    /// <summary>True when the slot holds nothing.</summary>
    public bool IsEmpty => Count == 0 || ItemId.Length == 0;
}

/// <summary>What an <see cref="IInventory.Add"/> or <see cref="IInventory.Remove"/> did.</summary>
/// <param name="Added">Items added.</param>
/// <param name="Removed">Items removed.</param>
/// <param name="Overflow">Items that did not fit (not added).</param>
public sealed record InventoryChange(int Added, int Removed, int Overflow);

/// <summary>
/// A Player's inventory (GPK-08): <c>Inventory:Slots</c> slots of stacks. Every change bumps
/// <see cref="Revision"/> and sends <c>InventoryChanged</c> to the Player at the end of the Tick.
/// Part of the Player save. Room thread only.
/// </summary>
public interface IInventory
{
    /// <summary>The slot count (<c>Inventory:Slots</c>, 24 by default).</summary>
    int SlotCount { get; }

    /// <summary>The slots in order.</summary>
    IReadOnlyList<InventorySlotState> Slots { get; }

    /// <summary>Bumped by every change.</summary>
    uint Revision { get; }

    /// <summary>How many of <paramref name="itemId"/> the inventory holds.</summary>
    /// <param name="itemId">The item id.</param>
    /// <returns>The count.</returns>
    int Count(string itemId);

    /// <summary>Fills existing stacks, then empty slots; <see cref="InventoryChange.Overflow"/> is what did not fit.</summary>
    /// <param name="itemId">The item id.</param>
    /// <param name="count">How many.</param>
    /// <returns>What changed.</returns>
    InventoryChange Add(string itemId, int count);

    /// <summary>True when <see cref="Add"/> would take all <paramref name="count"/> items (a known item, room in stacks or empty slots). Changes nothing.</summary>
    /// <param name="itemId">The item id.</param>
    /// <param name="count">How many (≤ 0 always fits).</param>
    /// <returns>Whether everything fits.</returns>
    bool CanAdd(string itemId, int count) => throw new NotSupportedException("This IInventory cannot answer CanAdd.");

    /// <summary>All or nothing: <see cref="InventoryChange.Removed"/> is 0 when fewer are held.</summary>
    /// <param name="itemId">The item id.</param>
    /// <param name="count">How many.</param>
    /// <returns>What changed.</returns>
    InventoryChange Remove(string itemId, int count);

    /// <summary>Removes <paramref name="count"/> items from one slot.</summary>
    /// <param name="slot">The slot index.</param>
    /// <param name="count">How many.</param>
    /// <returns>Null on success, else TAE8933 or TAE8934.</returns>
    GameError? RemoveAt(int slot, int count);

    /// <summary>Move, stack (same item, up to the max stack), split (count below the stack) or swap (different items, whole stacks).</summary>
    /// <param name="fromSlot">The source slot.</param>
    /// <param name="toSlot">The target slot.</param>
    /// <param name="count">How many.</param>
    /// <returns>Null on success, else TAE8933, TAE8934 or TAE8935.</returns>
    GameError? Move(int fromSlot, int toSlot, int count);
}

/// <summary>Which items exist and how many stack (default: every id ≤ 64 characters, <c>Inventory:DefaultMaxStack</c>).</summary>
public interface IItemCatalog
{
    /// <summary>True when <paramref name="itemId"/> is a known item.</summary>
    /// <param name="itemId">The item id.</param>
    /// <returns>Whether it exists.</returns>
    bool Exists(string itemId);

    /// <summary>The largest stack of <paramref name="itemId"/>.</summary>
    /// <param name="itemId">The item id.</param>
    /// <returns>The max stack (≥ 1).</returns>
    int MaxStack(string itemId);
}
