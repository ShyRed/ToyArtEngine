namespace ToyArtEngine.Server.Rooms;

/// <summary>The per-member state of server authority (M10 §6, §7, §11.1).</summary>
internal sealed partial class RoomMember
{
    /// <summary>True from a Level change (or a join during one) until this member's <c>LevelStart</c>.</summary>
    public bool AwaitingLevelStart { get; set; }

    /// <summary>True once the member answered the running Level change with <c>LevelReady</c>.</summary>
    public bool LevelReady { get; set; }

    /// <summary>True once the member's Player save of the current Game World is known (loaded, none, or failed).</summary>
    public bool SaveLoaded { get; set; } = true;

    /// <summary>The Owner each baselined Entity was last sent with, so an owner change becomes <c>EntityUpdate.owner</c>.</summary>
    public Dictionary<uint, int> SentOwners { get; } = [];

    /// <summary>The server Tick <see cref="EntityMessagesInTick"/> counts for.</summary>
    public uint EntityMessagesTick { get; set; }

    /// <summary>Entity messages this member sent in <see cref="EntityMessagesTick"/> (the per-Tick budget, §6.5).</summary>
    public int EntityMessagesInTick { get; set; }

    /// <summary>This member's interest in the current Tick.</summary>
    public InterestScope Interest { get; } = new();
}
