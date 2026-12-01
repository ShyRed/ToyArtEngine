namespace ToyArtEngine.Server;

/// <summary><c>ToyArt:Persistence</c>: Game World persistence, Player saves and graceful shutdown (M10 contract §10.1).</summary>
public sealed class PersistenceOptions
{
    /// <summary>The <see cref="Scope"/> value whose Game World id is the Room's Level key.</summary>
    public const string LevelScope = "Level";

    /// <summary>The <see cref="Scope"/> value that persists nothing.</summary>
    public const string NoScope = "None";

    /// <summary><c>Level</c> (default) or <c>None</c>, case-insensitive.</summary>
    public string Scope { get; set; } = LevelScope;

    /// <summary>Room dirty-state flush period; at least 1 s. TUNED 10 s.</summary>
    public TimeSpan FlushInterval { get; set; } = TimeSpan.FromSeconds(10);

    /// <summary>Budget of the graceful shutdown (the host's own shutdown timeout is raised to this + 5 s). Default 10 s.</summary>
    public TimeSpan ShutdownTimeout { get; set; } = TimeSpan.FromSeconds(10);

    /// <summary>Most Edit ops in one Chunk; more fail with TAE8940. Default 4096.</summary>
    public int MaxEditOpsPerChunk { get; set; } = 4096;
}

/// <summary><c>ToyArt:Inventory</c>: Player inventories (M10 contract §9).</summary>
public sealed class InventoryOptions
{
    /// <summary>Slots per inventory (1..1024). Default 24.</summary>
    public int Slots { get; set; } = 24;

    /// <summary>The default item catalog's max stack. Default 99.</summary>
    public int DefaultMaxStack { get; set; } = 99;
}
