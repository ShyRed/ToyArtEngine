namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// Integer helpers of the built-in Critical Generators (M12 contract §4.4) that
/// <see cref="IntNoise"/> and <see cref="IntGeometry"/> do not cover: floor and ceiling division.
/// </summary>
internal static class BuiltInMath
{
    /// <summary>Floor division (rounds towards negative infinity), <paramref name="divisor"/> &gt; 0.</summary>
    /// <param name="value">The dividend.</param>
    /// <param name="divisor">A positive divisor.</param>
    /// <returns><c>floor(value / divisor)</c>.</returns>
    public static long FloorDiv(long value, long divisor)
    {
        var quotient = value / divisor;
        return (value % divisor != 0 && value < 0) ? quotient - 1 : quotient;
    }

    /// <summary>Ceiling division of non-negative values.</summary>
    /// <param name="value">A non-negative dividend.</param>
    /// <param name="divisor">A positive divisor.</param>
    /// <returns><c>ceil(value / divisor)</c>.</returns>
    public static long CeilDiv(long value, long divisor) => (value + divisor - 1) / divisor;
}
