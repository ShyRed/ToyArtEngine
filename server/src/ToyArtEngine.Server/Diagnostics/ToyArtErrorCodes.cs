namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// The <c>TAEnnnn</c> codes the C# server raises. The code space is shared with TS (docs/errors.md):
/// the first digit is the owning package, and codes are never reused or renumbered.
/// </summary>
public static class ToyArtErrorCodes
{
    /// <summary>A <c>DeriveSeed</c> integer part outside the safe-integer range ±(2^53 − 1).</summary>
    public const string InvalidSeedPart = "TAE1301";

    /// <summary>A <c>DeriveSeed</c> string part with a lone UTF-16 surrogate (no UTF-8 encoding).</summary>
    public const string InvalidSeedString = "TAE1302";

    /// <summary>
    /// Invalid <see cref="Generation.SeededRandom"/> arguments: <c>Int</c> with min &gt; max, <c>Pick</c>
    /// on an empty list, bad <c>WeightedIndex</c> weights or an all-zero state.
    /// </summary>
    public const string InvalidRandomArguments = "TAE1303";
}
