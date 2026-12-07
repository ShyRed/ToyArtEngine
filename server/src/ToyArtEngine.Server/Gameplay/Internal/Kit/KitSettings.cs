namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>The Gameplay Kit's server checks of one Room (<c>ToyArt:Gameplay</c>, M16 contract §18.3), in metres.</summary>
/// <param name="PickupToleranceM">Added to a collectible's <c>collectRadiusM</c> for <c>PickUp</c>.</param>
/// <param name="DialogueRangeM">The most distance to a dialogue speaker for <c>ChooseDialogue</c>.</param>
/// <param name="BuildRangeM">The most distance of a Player build from its Player Character (0 = no check).</param>
internal sealed record KitSettings(double PickupToleranceM, double DialogueRangeM, double BuildRangeM)
{
    /// <summary>The TUNED defaults (1.5 m, 4 m, 8 m).</summary>
    public static KitSettings Default { get; } = new(
        GameplayKitOptions.DefaultPickupTolerance, GameplayKitOptions.DefaultDialogueRange, GameplayKitOptions.DefaultBuildRange);

    /// <summary>The settings of <paramref name="options"/> (validated at startup).</summary>
    /// <param name="options">The bound options.</param>
    /// <returns>The settings.</returns>
    public static KitSettings From(GameplayKitOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        return new(options.PickupTolerance, options.DialogueRange, options.BuildRange);
    }
}
