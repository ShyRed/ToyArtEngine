using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;

namespace ToyArtEngine.Server.Rooms;

/// <summary>What a member's Player save was built from: compared at each flush to find dirty saves (M10 §10.5).</summary>
/// <param name="TransformTick">The Player Character's <c>TransformChangedTick</c>.</param>
/// <param name="InventoryRevision">The inventory's revision.</param>
/// <param name="DataVersion">The <see cref="PlayerDataStore.Version"/>.</param>
internal readonly record struct SaveFingerprint(uint TransformTick, uint InventoryRevision, int DataVersion);

/// <summary>The persistence state of a member (M10 contract §10.4, §10.5), kept by <c>Room.Persistence.cs</c>.</summary>
internal sealed partial class RoomMember
{
    /// <summary>The Game data saved with the Player save (<c>IRoomPlayer.Data</c>).</summary>
    public PlayerDataStore PlayerData { get; } = new();

    /// <summary>The inventory of the loaded Player save; saved unchanged when gameplay holds no inventory for the member.</summary>
    public IReadOnlyList<InventorySlotState> SavedInventory { get; set; } = [];

    /// <summary>The state of the last Player save handed to the writer; null when none was (the save is dirty once placed).</summary>
    public SaveFingerprint? QueuedSave { get; set; }

    /// <summary>
    /// True when the member's Player save of the current Game World failed to load (TAE8938): it plays
    /// on without it, and its save is never written in that World, so the stored one survives.
    /// </summary>
    public bool SaveLoadFailed { get; set; }

    /// <summary>True once the member got the Game World's <c>EditOps{full}</c>; live ops go only to synced members.</summary>
    public bool EditOpsSynced { get; set; }
}
