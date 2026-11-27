using System.Globalization;

namespace ToyArtEngine.Server.Generation;

/// <summary>An integer (safe-integer range) or a well-formed string part of a derived Seed.</summary>
/// <remarks>
/// Parts are validated when a Seed is derived, not when they are created: an integer outside
/// ±(2^53 − 1) throws <c>TAE1301</c> and a string with a lone surrogate throws <c>TAE1302</c>
/// (<see cref="SeedDerivation.DeriveSeed"/>). The default value is the integer 0.
/// </remarks>
public readonly record struct SeedPart
{
    private SeedPart(long integer, string? text, bool isText)
    {
        Integer = integer;
        Text = text;
        IsText = isText;
    }

    /// <summary>The integer value; 0 for a string part.</summary>
    internal long Integer { get; }

    /// <summary>The string value; <see langword="null"/> for an integer part.</summary>
    internal string? Text { get; }

    /// <summary>Whether this part is a string (otherwise it is an integer).</summary>
    internal bool IsText { get; }

    /// <summary>An integer part.</summary>
    /// <param name="value">The integer.</param>
    public static implicit operator SeedPart(int value) => FromInt64(value);

    /// <summary>An integer part.</summary>
    /// <param name="value">The integer.</param>
    public static implicit operator SeedPart(uint value) => FromInt64(value);

    /// <summary>An integer part; |value| &gt; 2^53 − 1 throws <c>TAE1301</c> at derive time.</summary>
    /// <param name="value">The integer.</param>
    public static implicit operator SeedPart(long value) => FromInt64(value);

    /// <summary>A string part; a lone surrogate throws <c>TAE1302</c> at derive time.</summary>
    /// <param name="value">The string.</param>
    public static implicit operator SeedPart(string value) => FromString(value);

    private static SeedPart FromInt64(long value) => new(value, null, isText: false);

    private static SeedPart FromString(string value) => new(0, value, isText: true);

    /// <summary>The integer in invariant culture, or the string in double quotes.</summary>
    /// <returns>A readable form of the part.</returns>
    public override string ToString() =>
        IsText ? $"\"{Text}\"" : Integer.ToString(CultureInfo.InvariantCulture);
}
