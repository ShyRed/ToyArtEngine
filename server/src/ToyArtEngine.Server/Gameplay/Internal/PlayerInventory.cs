namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// A Player's inventory (M10 contract §9, GPK-08): a fixed number of slots holding stacks of one item
/// each. Every change bumps <see cref="Revision"/>; the Room sends <c>InventoryChanged</c> at the end
/// of the Tick. Room thread only (<paramref name="checkThread"/> enforces it in Development).
/// </summary>
/// <param name="slotCount">The slot count (<c>Inventory:Slots</c>).</param>
/// <param name="catalog">Which items exist and how many stack.</param>
/// <param name="checkThread">Throws off the Room thread (TAE8923, Development).</param>
internal sealed class PlayerInventory(int slotCount, IItemCatalog catalog, Action checkThread) : IInventory
{
    private readonly InventorySlotState[] _slots = Enumerable.Repeat(InventorySlotState.Empty, slotCount).ToArray();

    /// <inheritdoc/>
    public int SlotCount => _slots.Length;

    /// <inheritdoc/>
    public IReadOnlyList<InventorySlotState> Slots
    {
        get
        {
            checkThread();
            return CopySlots();
        }
    }

    /// <inheritdoc/>
    public uint Revision { get; private set; }

    /// <summary>A copy of the slots without the thread check (the Room's own events and the Player save).</summary>
    /// <returns>The slots in order.</returns>
    public InventorySlotState[] CopySlots() => [.. _slots];

    /// <summary>Fills the slots from a Player save (no revision bump: the join sends the whole inventory anyway).</summary>
    /// <param name="slots">The saved slots; extra slots are dropped, missing ones stay empty.</param>
    public void Restore(IReadOnlyList<InventorySlotState> slots)
    {
        for (var index = 0; index < _slots.Length; index++)
        {
            var slot = index < slots.Count ? slots[index] : InventorySlotState.Empty;
            _slots[index] = slot.IsEmpty ? InventorySlotState.Empty : slot;
        }
    }

    /// <inheritdoc/>
    public int Count(string itemId)
    {
        checkThread();
        var total = 0;
        foreach (var slot in _slots)
        {
            if (!slot.IsEmpty && slot.ItemId == itemId)
            {
                total += slot.Count;
            }
        }

        return total;
    }

    /// <inheritdoc/>
    public InventoryChange Add(string itemId, int count)
    {
        checkThread();
        ArgumentNullException.ThrowIfNull(itemId);
        if (count <= 0)
        {
            return new InventoryChange(0, 0, 0);
        }

        if (!catalog.Exists(itemId))
        {
            return new InventoryChange(0, 0, count);
        }

        var maxStack = Math.Max(catalog.MaxStack(itemId), 1);
        var left = count;
        for (var index = 0; index < _slots.Length && left > 0; index++)
        {
            var slot = _slots[index];
            if (!slot.IsEmpty && slot.ItemId == itemId && slot.Count < maxStack)
            {
                var moved = Math.Min(left, maxStack - slot.Count);
                _slots[index] = slot with { Count = slot.Count + moved };
                left -= moved;
            }
        }

        for (var index = 0; index < _slots.Length && left > 0; index++)
        {
            if (_slots[index].IsEmpty)
            {
                var moved = Math.Min(left, maxStack);
                _slots[index] = new InventorySlotState(itemId, moved);
                left -= moved;
            }
        }

        var added = count - left;
        if (added > 0)
        {
            Revision++;
        }

        return new InventoryChange(added, 0, left);
    }

    /// <inheritdoc/>
    public bool CanAdd(string itemId, int count)
    {
        checkThread();
        ArgumentNullException.ThrowIfNull(itemId);
        if (count <= 0)
        {
            return true;
        }

        if (!catalog.Exists(itemId))
        {
            return false;
        }

        var maxStack = Math.Max(catalog.MaxStack(itemId), 1);
        long room = 0;
        foreach (var slot in _slots)
        {
            if (slot.IsEmpty)
            {
                room += maxStack;
            }
            else if (slot.ItemId == itemId && slot.Count < maxStack)
            {
                room += maxStack - slot.Count;
            }

            if (room >= count)
            {
                return true;
            }
        }

        return false;
    }

    /// <inheritdoc/>
    public InventoryChange Remove(string itemId, int count)
    {
        checkThread();
        ArgumentNullException.ThrowIfNull(itemId);
        if (count <= 0 || Count(itemId) < count)
        {
            return new InventoryChange(0, 0, 0);
        }

        // From the last stack back, so the first stacks stay full.
        var left = count;
        for (var index = _slots.Length - 1; index >= 0 && left > 0; index--)
        {
            var slot = _slots[index];
            if (!slot.IsEmpty && slot.ItemId == itemId)
            {
                var taken = Math.Min(left, slot.Count);
                _slots[index] = Shrink(slot, taken);
                left -= taken;
            }
        }

        Revision++;
        return new InventoryChange(0, count, 0);
    }

    /// <inheritdoc/>
    public GameError? RemoveAt(int slot, int count)
    {
        checkThread();
        if (!IsSlot(slot))
        {
            return EngineGameErrors.InvalidSlot.With("slot", slot);
        }

        var state = _slots[slot];
        if (count <= 0 || state.IsEmpty || state.Count < count)
        {
            return EngineGameErrors.NotEnough.With("slot", slot).With("count", count);
        }

        _slots[slot] = Shrink(state, count);
        Revision++;
        return null;
    }

    /// <inheritdoc/>
    public GameError? Move(int fromSlot, int toSlot, int count)
    {
        checkThread();
        if (!IsSlot(fromSlot) || !IsSlot(toSlot) || fromSlot == toSlot)
        {
            return EngineGameErrors.InvalidSlot.With("slot", IsSlot(fromSlot) ? toSlot : fromSlot);
        }

        var from = _slots[fromSlot];
        if (count <= 0 || from.IsEmpty || from.Count < count)
        {
            return EngineGameErrors.NotEnough.With("slot", fromSlot).With("count", count);
        }

        var to = _slots[toSlot];
        if (to.IsEmpty)
        {
            // Move (the whole stack) or split (part of it) into an empty slot.
            _slots[toSlot] = new InventorySlotState(from.ItemId, count);
            _slots[fromSlot] = Shrink(from, count);
        }
        else if (to.ItemId == from.ItemId)
        {
            // Stack onto the same item, up to its max stack.
            var room = Math.Max(catalog.MaxStack(to.ItemId), 1) - to.Count;
            if (room <= 0)
            {
                return EngineGameErrors.InventoryFull.With("slot", toSlot);
            }

            var moved = Math.Min(room, count);
            _slots[toSlot] = to with { Count = to.Count + moved };
            _slots[fromSlot] = Shrink(from, moved);
        }
        else if (count == from.Count)
        {
            // Swap two different items (whole stacks only).
            _slots[toSlot] = from;
            _slots[fromSlot] = to;
        }
        else
        {
            // A split onto a different item has nowhere to go.
            return EngineGameErrors.InventoryFull.With("slot", toSlot);
        }

        Revision++;
        return null;
    }

    private bool IsSlot(int slot) => slot >= 0 && slot < _slots.Length;

    private static InventorySlotState Shrink(InventorySlotState slot, int count) =>
        slot.Count == count ? InventorySlotState.Empty : slot with { Count = slot.Count - count };
}
