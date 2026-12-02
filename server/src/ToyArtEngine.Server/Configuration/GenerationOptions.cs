namespace ToyArtEngine.Server;

/// <summary><c>ToyArt:Generation</c>: hosting of Critical Generators (M12 contract §7.2, SRV-16).</summary>
public sealed class GenerationOptions
{
    /// <summary>Background generation tasks (1..16). Default <c>clamp(ProcessorCount / 2, 1, 4)</c>.</summary>
    public int Workers { get; set; } = DefaultWorkers;

    /// <summary>Read and write the <c>critical_data</c> cache. Default true.</summary>
    public bool Cache { get; set; } = true;

    /// <summary>Quiet time before a live preview regenerates (0..5000 ms). TUNED 300 ms.</summary>
    public TimeSpan LiveDebounce { get; set; } = TimeSpan.FromMilliseconds(300);

    /// <summary>Longest one critical step may run before TAE8947 (1..120 s). Default 10 s.</summary>
    public TimeSpan StepTimeout { get; set; } = TimeSpan.FromSeconds(10);

    /// <summary>Larger payloads fail with TAE8945 (1..65536, the <c>CriticalOutput.payload</c> limit). Default 65536.</summary>
    public int MaxPayloadBytes { get; set; } = MaxPayloadLimit;

    /// <summary>
    /// The Player Character's capsule height in metres (0.2..10, its <c>characterController.height</c>)
    /// for spawns at Critical Data <c>spawnPoint</c> objects: the server stores the capsule centre,
    /// so it places it half this height above the object's feet position. Default 1.0, the
    /// Component's default.
    /// </summary>
    public double SpawnCharacterHeight { get; set; } = DefaultSpawnCharacterHeight;

    /// <summary>The default <see cref="SpawnCharacterHeight"/> (the <c>characterController.height</c> default).</summary>
    public const double DefaultSpawnCharacterHeight = 1.0;

    /// <summary>The <c>CriticalOutput.payload</c> limit of the protocol.</summary>
    public const int MaxPayloadLimit = 65536;

    /// <summary>The default <see cref="Workers"/>: half the processors, at least 1, at most 4.</summary>
    public static int DefaultWorkers => Math.Clamp(Environment.ProcessorCount / 2, 1, 4);
}
