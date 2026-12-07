namespace ToyArtEngine.Server;

/// <summary>
/// Root of the <c>"ToyArt"</c> configuration section (M06 contract §3). Bound by
/// <c>AddToyArtEngine</c> with the configuration binder source generator, then adjusted by its
/// <c>configure</c> callback, then validated once at startup. Environment variables use the
/// double-underscore form, e.g. <c>TOYART__AUTH__SIGNINGKEY</c>.
/// </summary>
public sealed class ToyArtOptions
{
    /// <summary>The configuration section name ("ToyArt").</summary>
    public const string SectionName = "ToyArt";

    /// <summary>
    /// Maximum concurrent players in one room-based level instance. Default 8.
    /// Developer-configurable; there is no hard cap.
    /// </summary>
    public int MaxPlayersPerRoom { get; set; } = 8;

    /// <summary>
    /// Maximum concurrent players in one shared open-world process. Default 64.
    /// Developer-configurable; there is no hard cap.
    /// </summary>
    public int MaxPlayersPerWorld { get; set; } = 64;

    /// <summary>Server simulation tick rate in ticks per second. Default 20.</summary>
    public int TickRateHz { get; set; } = 20;

    /// <summary>
    /// Edge length of one open-world chunk in meters (chunks are square in XZ, unbounded in Y). Default 64.
    /// </summary>
    public double ChunkSizeMeters { get; set; } = 64;

    /// <summary>The SQLite file and the blob folder.</summary>
    public StorageOptions Storage { get; set; } = new();

    /// <summary>Token signing, password hashing, lockout and admin bootstrap.</summary>
    public AuthOptions Auth { get; set; } = new();

    /// <summary>The one Project this server hosts.</summary>
    public ProjectOptions Project { get; set; } = new();

    /// <summary>Upload size and image limits.</summary>
    public UploadOptions Uploads { get; set; } = new();

    /// <summary>Per-IP and per-Account request limits.</summary>
    public RateLimitOptions RateLimits { get; set; } = new();

    /// <summary>Security headers.</summary>
    public SecurityOptions Security { get; set; } = new();

    /// <summary>Where the built client comes from.</summary>
    public ClientOptions Client { get; set; } = new();

    /// <summary>Development-only settings: the Vite dev server and its child process.</summary>
    public DevOptions Dev { get; set; } = new();

    /// <summary>Console log format.</summary>
    public LoggingOptions Logging { get; set; } = new();

    /// <summary>The realtime endpoint, Rooms and the sanity checks of owned updates (M09).</summary>
    public RealtimeOptions Realtime { get; set; } = new();

    /// <summary>Game World persistence, Player saves and graceful shutdown (M10).</summary>
    public PersistenceOptions Persistence { get; set; } = new();

    /// <summary>Player inventories (M10).</summary>
    public InventoryOptions Inventory { get; set; } = new();

    /// <summary>Critical Generator hosting: workers, cache, live preview debounce, limits (M12).</summary>
    public GenerationOptions Generation { get; set; } = new();

    /// <summary>Open World Rooms: Chunk slots, request limits, edit permission and quota (M13).</summary>
    public OpenWorldOptions OpenWorld { get; set; } = new();

    /// <summary>The Gameplay Kit's server checks: pickup tolerance, dialogue and build range (M16).</summary>
    public GameplayKitOptions Gameplay { get; set; } = new();

    /// <summary>The network edge: forwarded headers, the HTTPS redirect, the LAN URL log (M17).</summary>
    public HostingOptions Hosting { get; set; } = new();

    /// <summary>The admin API: on/off, its port, Admin API Keys, the import size limit (M17).</summary>
    public AdminOptions Admin { get; set; } = new();

    /// <summary>Scheduled backups, their folder and retention, and restore at startup (M17).</summary>
    public BackupOptions Backups { get; set; } = new();

    /// <summary>The audit log retention (M17).</summary>
    public AuditOptions Audit { get; set; } = new();
}
