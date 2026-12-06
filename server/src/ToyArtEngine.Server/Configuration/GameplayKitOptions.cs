namespace ToyArtEngine.Server;

/// <summary>
/// <c>ToyArt:Gameplay</c>: the server checks of the Gameplay Kit's built-in actions (M16 contract
/// §18.3). Distances are in metres; each default is TUNED.
/// </summary>
public sealed class GameplayKitOptions
{
    /// <summary>The default <see cref="PickupTolerance"/> (TUNED).</summary>
    public const double DefaultPickupTolerance = 1.5;

    /// <summary>The default <see cref="DialogueRange"/> (TUNED).</summary>
    public const double DefaultDialogueRange = 4;

    /// <summary>The default <see cref="BuildRange"/> (TUNED).</summary>
    public const double DefaultBuildRange = 8;

    /// <summary>
    /// Added to a collectible's <c>collectRadiusM</c> for <c>PickUp</c> (latency and interpolation
    /// slack). Default 1.5 m.
    /// </summary>
    public double PickupTolerance { get; set; } = DefaultPickupTolerance;

    /// <summary>How far the Player Character may be from a dialogue speaker for <c>ChooseDialogue</c>. Default 4 m.</summary>
    public double DialogueRange { get; set; } = DefaultDialogueRange;

    /// <summary>
    /// How far a Player may build from its Player Character (<c>BuildPlace</c>, <c>BuildRemove</c>,
    /// <c>EditKitPiece</c>, <c>EditTerrain</c>); 0 turns the check off. Default 8 m.
    /// </summary>
    public double BuildRange { get; set; } = DefaultBuildRange;
}
