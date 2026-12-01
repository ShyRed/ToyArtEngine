using ToyArtEngine.Server.Gameplay;
using ToyGame.Server.Generated;

namespace ToyGame.Server.Rules;

/// <summary>
/// The Game's item catalog: the rows of the <c>items</c> data table
/// (<c>client/content/tables/items.table.json</c>). An item exists when the table has its id, and it
/// stacks up to the row's <c>maxStack</c>. The engine checks every inventory change against it, so a
/// Rule Handler cannot hand out items the table does not know.
/// </summary>
/// <remarks>
/// The engine loads registered data tables at startup and gives them to Rooms
/// (<see cref="IGameRoom.Tables"/>); <see cref="ItemTableLoader"/> fills this catalog from the first
/// Room a Player joins, before any Game Action of that Player runs.
/// </remarks>
public sealed class ItemCatalog : IItemCatalog
{
    private IReadOnlyDictionary<string, ItemDef> _items = new Dictionary<string, ItemDef>(StringComparer.Ordinal);

    /// <summary>True once the table was loaded.</summary>
    public bool Loaded => Volatile.Read(ref _items).Count > 0;

    /// <inheritdoc/>
    public bool Exists(string itemId) => itemId is not null && Volatile.Read(ref _items).ContainsKey(itemId);

    /// <inheritdoc/>
    public int MaxStack(string itemId) =>
        itemId is not null && Volatile.Read(ref _items).TryGetValue(itemId, out var item) ? item.MaxStack : 1;

    /// <summary>Takes the rows of the <c>items</c> table (once; later calls change nothing).</summary>
    /// <param name="tables">The data tables a Room sees.</param>
    public void Load(IGameTables tables)
    {
        ArgumentNullException.ThrowIfNull(tables);
        if (!Loaded)
        {
            Volatile.Write(ref _items, tables.Get(GameProtocol.ItemsTable));
        }
    }
}

/// <summary>Room hooks that load the <see cref="ItemCatalog"/> when a Player joins a Room.</summary>
/// <param name="catalog">The registered item catalog.</param>
public sealed class ItemTableLoader(IItemCatalog catalog) : IRoomHooks
{
    /// <inheritdoc/>
    public ValueTask OnPlayerJoinedAsync(IGameRoom room, IRoomPlayer player)
    {
        ArgumentNullException.ThrowIfNull(room);
        if (catalog is ItemCatalog items)
        {
            items.Load(room.Tables);
        }

        return ValueTask.CompletedTask;
    }
}
