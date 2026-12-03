namespace ToyArtEngine.Server;

/// <summary>
/// <c>ToyArt:Realtime</c>: the realtime endpoint <c>/ws</c>, Rooms and the sanity checks of owned
/// updates (M09 contract §9.4). Every number and span must be positive; the validator reports every
/// problem in one TAE8503.
/// </summary>
public sealed class RealtimeOptions
{
    /// <summary>The <see cref="Mode"/> value that hosts shared Rooms.</summary>
    public const string RoomsMode = "Rooms";

    /// <summary>The <see cref="Mode"/> value that gives every Player a private one-Player Room (SRV-29).</summary>
    public const string SinglePlayerMode = "SinglePlayer";

    /// <summary>The largest opaque Component blob the protocol allows (the schema's hard limit).</summary>
    public const int ComponentBytesLimit = 4096;

    /// <summary><c>Rooms</c> (default) or <c>SinglePlayer</c>, case-insensitive. A string so an unknown value is a TAE8503 problem, not a binder exception.</summary>
    public string Mode { get; set; } = RoomsMode;

    /// <summary>Open Rooms per process. Default 100.</summary>
    public int MaxRooms { get; set; } = 100;

    /// <summary>Open realtime connections per process. Default 1000.</summary>
    public int MaxConnections { get; set; } = 1000;

    /// <summary>A Room with no Players (connected or in the grace window) closes after this. Default 1 minute.</summary>
    public TimeSpan EmptyRoomTimeout { get; set; } = TimeSpan.FromMinutes(1);

    /// <summary>How long a dropped Player keeps its Room seat and Entities for a resume. Default 1 minute.</summary>
    public TimeSpan ResumeGrace { get; set; } = TimeSpan.FromMinutes(1);

    /// <summary>A connection that sends no <c>Hello</c> within this is refused. Default 5 seconds.</summary>
    public TimeSpan HelloTimeout { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>The Ping interval sent to clients in <c>Welcome</c>. Default 5 seconds.</summary>
    public TimeSpan HeartbeatInterval { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>Silence before either side closes the connection. Default 15 seconds.</summary>
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(15);

    /// <summary>Largest client message in bytes (SEC-03); larger ones close the connection with 1009. Default 65 536.</summary>
    public int MaxMessageBytes { get; set; } = 65_536;

    /// <summary>Deepest nesting of a client message, the envelope included. Default 12.</summary>
    public int MaxMessageDepth { get; set; } = 12;

    /// <summary>Messages per second per connection (token bucket; the burst is twice this). Default 120.</summary>
    public int MaxMessagesPerSecond { get; set; } = 120;

    /// <summary>Largest opaque Component blob in bytes (SRV-34); at most <see cref="ComponentBytesLimit"/>. Default 4096.</summary>
    public int MaxComponentBytes { get; set; } = ComponentBytesLimit;

    /// <summary>Extra browser origins allowed to open <c>/ws</c> (exact <c>http(s)://host[:port]</c>, case-insensitive). Default empty.</summary>
    public List<string> AllowedOrigins { get; set; } = [];

    /// <summary>Allow the <c>toyart-json</c> debug subprotocol; null (default) = in Development only.</summary>
    public bool? AllowJsonDebug { get; set; }

    /// <summary>A connection whose Snapshots are skipped for this long is disconnected. Default 5 seconds.</summary>
    public TimeSpan SlowConsumerTimeout { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>The sanity checks of owned updates (SRV-17).</summary>
    public RealtimeValidationOptions Validation { get; set; } = new();

    /// <summary>The <see cref="LevelChange"/> value that lets the Room's host change Level.</summary>
    public const string HostLevelChange = "Host";

    /// <summary>The <see cref="LevelChange"/> value that lets every Player change Level.</summary>
    public const string AnyPlayerLevelChange = "AnyPlayer";

    /// <summary>The <see cref="LevelChange"/> value that lets only Rule Handlers change Level.</summary>
    public const string ServerOnlyLevelChange = "ServerOnly";

    /// <summary>Chebyshev Chunk radius of Interest Management (ADR 0076). TUNED 2.</summary>
    public int InterestRadius { get; set; } = 2;

    /// <summary>Entities at Chunk distance 2 or more are sent every this many Ticks. TUNED 2.</summary>
    public int FarUpdateInterval { get; set; } = 2;

    /// <summary>Entities at Chunk distance 3 or more are sent every this many Ticks (M13 §15, ADR 0091; at least <see cref="FarUpdateInterval"/>). TUNED 4.</summary>
    public int DistantUpdateInterval { get; set; } = 4;

    /// <summary>The per-member Snapshot send budget (NET-19, ADR 0091).</summary>
    public RealtimeBandwidthOptions Bandwidth { get; set; } = new();

    /// <summary>Interest Management (<c>Enabled = false</c> sends everything to everyone, as in M09).</summary>
    public RealtimeInterestOptions Interest { get; set; } = new();

    /// <summary>Farthest a requester's Player Character may be from an Entity it asks to own (m). TUNED 4.</summary>
    public double MaxOwnershipDistance { get; set; } = 4;

    /// <summary>Minimum time between two owner changes of one Entity. TUNED 250 ms.</summary>
    public TimeSpan OwnershipCooldown { get; set; } = TimeSpan.FromMilliseconds(250);

    /// <summary>A held Entity without owned state for this long is released (<c>idle</c>). TUNED 30 s.</summary>
    public TimeSpan HeldIdleTimeout { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>How long a Level change waits for every member to load. TUNED 30 s.</summary>
    public TimeSpan LevelReadyTimeout { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>Who may call <c>ChangeLevel</c>: <c>Host</c> (default), <c>AnyPlayer</c> or <c>ServerOnly</c>, case-insensitive.</summary>
    public string LevelChange { get; set; } = HostLevelChange;

    /// <summary>A Rule Handler not done after this answers TAE8922. Default 10 s.</summary>
    public TimeSpan GameActionTimeout { get; set; } = TimeSpan.FromSeconds(10);

    /// <summary>Game Actions one Player may have running; more answer TAE8924. Default 8.</summary>
    public int MaxPendingActionsPerPlayer { get; set; } = 8;
}

/// <summary><c>ToyArt:Realtime:Bandwidth</c>: the per-member token bucket of Snapshots and Chunk replies (M13 §15, ADR 0091).</summary>
public sealed class RealtimeBandwidthOptions
{
    /// <summary>False sends every update every Tick it is due (M12 behaviour). Default true.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>Bytes per second per member, burst one second (at least 1024). TUNED 16384.</summary>
    public int BytesPerSecond { get; set; } = 16384;
}

/// <summary><c>ToyArt:Realtime:Interest</c>: Interest Management (NET-11, ADR 0076).</summary>
public sealed class RealtimeInterestOptions
{
    /// <summary>False sends every Entity to every member (M09). Default true.</summary>
    public bool Enabled { get; set; } = true;
}

/// <summary><c>ToyArt:Realtime:Validation</c>: speed, teleport and altitude checks of owned updates (§9.8).</summary>
public sealed class RealtimeValidationOptions
{
    /// <summary>The <see cref="ClientTeleports"/> value that accepts teleport-flagged updates (rate-limited).</summary>
    public const string AllowTeleports = "Allow";

    /// <summary>The <see cref="ClientTeleports"/> value that checks teleport-flagged updates like any other.</summary>
    public const string DenyTeleports = "Deny";

    /// <summary>Highest plausible speed in m/s before the tolerance. TUNED 50.</summary>
    public double MaxSpeed { get; set; } = 50;

    /// <summary>Factor applied to <see cref="MaxSpeed"/>. TUNED 1.25.</summary>
    public double SpeedTolerance { get; set; } = 1.25;

    /// <summary>Metres added to the allowed distance of every update. TUNED 0.5.</summary>
    public double SpeedSlack { get; set; } = 0.5;

    /// <summary>A jump longer than this (m) in one update counts as a teleport. TUNED 10.</summary>
    public double TeleportDistance { get; set; } = 10;

    /// <summary><c>Allow</c> (default) or <c>Deny</c>, case-insensitive.</summary>
    public string ClientTeleports { get; set; } = AllowTeleports;

    /// <summary>Minimum time between accepted teleport-flagged updates of one Entity. Default 1 second.</summary>
    public TimeSpan TeleportCooldown { get; set; } = TimeSpan.FromSeconds(1);

    /// <summary>Largest <c>|y|</c> in metres; beyond it an update is corrected as <c>outOfBounds</c>. Default 2 000 000.</summary>
    public double MaxAltitude { get; set; } = 2_000_000;
}
