namespace ToyArtEngine.Server.Rooms;

/// <summary>What one connection was last sent of one Entity (the delta baseline, §9.7).</summary>
internal sealed class EntityBaseline
{
    /// <summary>The transform sent.</summary>
    public TransformState Transform { get; set; }

    /// <summary>The velocity sent.</summary>
    public VelocityState Velocity { get; set; }

    /// <summary>The Level sent.</summary>
    public string Level { get; set; } = "";

    /// <summary>The change Tick of every blob sent, by Component id.</summary>
    public Dictionary<int, uint> ComponentTicks { get; } = [];
}

/// <summary>
/// A Player in a Room, owned by the Room's tick loop: its connection (null in the grace window), its
/// Player Character record and the per-connection Snapshot baseline (§9.7). Partial (M10): the
/// authority, gameplay and persistence streams add their per-member state in their own files.
/// </summary>
internal sealed partial class RoomMember
{
    /// <summary>Creates a member that needs a full Snapshot.</summary>
    /// <param name="player">The Player.</param>
    /// <param name="client">Its connection.</param>
    /// <param name="netId">The Net Id of its Player Character record.</param>
    /// <param name="synced">False when owned updates meant for the Player's previous Room may still arrive.</param>
    public RoomMember(Player player, IRoomClient client, uint netId, bool synced)
    {
        Player = player;
        Client = client;
        NetId = netId;
        Synced = synced;
    }

    /// <summary>The Player.</summary>
    public Player Player { get; }

    /// <summary>The connection Snapshots go to; null while disconnected (grace window).</summary>
    public IRoomClient? Client { get; set; }

    /// <summary>The Net Id of the Player Character record.</summary>
    public uint NetId { get; }

    /// <summary>
    /// False after a Room switch until an owned update names <see cref="NetId"/> in this Room's
    /// Level: earlier updates were sent for the previous Room and are dropped without a log line.
    /// </summary>
    public bool Synced { get; set; }

    /// <summary>Server Unix ms when the connection dropped; null while connected.</summary>
    public long? DisconnectedAtMs { get; set; }

    /// <summary>True when the next Snapshot must be full (after join and resume).</summary>
    public bool NeedsFull { get; set; } = true;

    /// <summary>What this connection was last sent, by Net Id.</summary>
    public Dictionary<uint, EntityBaseline> Baseline { get; } = [];

    /// <summary>How many Component name table entries this connection has.</summary>
    public int SentComponentNames { get; set; }

    /// <summary>Server Unix ms of the first skipped Snapshot of the current run of skips; null when the last one was enqueued.</summary>
    public long? SkippingSinceMs { get; set; }

    /// <summary>The client's reported RTT in ms (<c>Ping.rttMs</c>; 0 = unknown, ranked after every known value, M10 §6.3).</summary>
    public int RttMs { get; set; }

    /// <summary>Server Unix ms of the join (the host fallback: the member who joined earliest, §11.1).</summary>
    public long JoinedAtMs { get; set; }

    /// <summary>The Player save loaded for the join (§10.3), or null; the streams read it in their join hooks.</summary>
    public Persistence.PlayerSave? JoinedSave { get; set; }

    /// <summary>When TAE8906, TAE8907 and TAE8912 were last logged per (code, Net Id), for the 10 s log limit.</summary>
    public Dictionary<(string Code, uint NetId), long> LastLogMs { get; } = [];

    /// <summary>Forgets the baseline so the next Snapshot is full.</summary>
    public void ResetBaseline()
    {
        Baseline.Clear();
        SentComponentNames = 0;
        SkippingSinceMs = null;
        NeedsFull = true;
    }
}
