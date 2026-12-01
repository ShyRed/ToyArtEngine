namespace ToyArtEngine.Server.Rooms;

/// <summary>The relevant Entities of one member in one Tick (Interest Management, M10 §7.1); reused every Tick.</summary>
internal sealed class InterestScope
{
    /// <summary>Net Ids within the interest radius of the member's Player Character.</summary>
    public HashSet<uint> Relevant { get; } = [];

    /// <summary>The relevant Net Ids at Chunk distance ≥ 2 (the far tier).</summary>
    public HashSet<uint> Far { get; } = [];

    /// <summary>True in the Ticks the far tier is sent (<c>ServerTick % FarUpdateInterval == 0</c>).</summary>
    public bool SendFar { get; set; }
}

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
