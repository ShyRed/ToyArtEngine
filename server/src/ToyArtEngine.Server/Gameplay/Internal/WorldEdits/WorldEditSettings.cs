using ToyArtEngine.Server.Configuration;

namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>Who may send <c>EditKitPiece</c> and <c>EditTerrain</c> (<c>OpenWorld:EditPermission</c>, SEC-18).</summary>
internal enum EditPermission
{
    /// <summary>Every member.</summary>
    Players,

    /// <summary>Project editors (the Critical Live Preview check).</summary>
    Editors,

    /// <summary>Nobody (Rule Handlers still may).</summary>
    None,
}

/// <summary>The <c>ToyArt:OpenWorld</c> options the Room's edits use (M13 §11.3, §13), in Room units.</summary>
internal sealed record WorldEditSettings
{
    /// <summary>The defaults of <see cref="OpenWorldOptions"/>.</summary>
    public static WorldEditSettings Default { get; } = From(new OpenWorldOptions());

    /// <summary>Who may edit.</summary>
    public EditPermission Permission { get; init; } = EditPermission.Players;

    /// <summary>Edits per second per Account (0 = unlimited).</summary>
    public int EditsPerSecond { get; init; } = 10;

    /// <summary>The largest brush radius in mm.</summary>
    public int MaxBrushRadiusMm { get; init; } = 32_000;

    /// <summary>New ops per Chunk between compactions.</summary>
    public int CompactEvery { get; init; } = 256;

    /// <summary>The settings of validated options.</summary>
    /// <param name="options">The <c>OpenWorld</c> section (null: defaults).</param>
    /// <returns>The settings.</returns>
    public static WorldEditSettings From(OpenWorldOptions? options)
    {
        options ??= new OpenWorldOptions();
        return new WorldEditSettings
        {
            Permission = OpenWorldOptionsValidation.ParseEditPermission(options.EditPermission) switch
            {
                OpenWorldOptions.EditorsEditPermission => EditPermission.Editors,
                OpenWorldOptions.NoneEditPermission => EditPermission.None,
                _ => EditPermission.Players,
            },
            EditsPerSecond = options.EditsPerSecond,
            MaxBrushRadiusMm = (int)Math.Round(options.MaxBrushRadius * 1000),
            CompactEvery = options.CompactEvery,
        };
    }
}
