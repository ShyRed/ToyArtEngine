namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>Q16.16 fixed point: raw int, 1.0 = 65536 (M12 contract §4.5, ADR 0082).</summary>
/// <remarks>
/// Every operation is integer arithmetic, so results are bit-identical on every platform. Products
/// and quotients truncate toward negative infinity (arithmetic shift) or toward zero (division), as
/// the contract's formulas say; results outside the int range throw <see cref="OverflowException"/>
/// where noted.
/// </remarks>
/// <param name="Raw">The raw Q16.16 value.</param>
public readonly record struct Fixed16(int Raw)
{
    /// <summary>1.0 in raw units.</summary>
    public const int OneRaw = 65536;

    /// <summary>0.</summary>
    public static Fixed16 Zero => new(0);

    /// <summary>1.0.</summary>
    public static Fixed16 One => new(OneRaw);

    /// <summary>An integer as fixed point.</summary>
    /// <param name="value">The integer.</param>
    /// <returns><c>value · 65536</c>.</returns>
    public static Fixed16 FromInt(int value) => new(value << 16);

    /// <summary>Thousandths as fixed point (1000 milli = 1.0), rounded half away from zero.</summary>
    /// <param name="milli">The value in thousandths (|value| &lt; 32768000).</param>
    /// <returns>The fixed-point value.</returns>
    /// <exception cref="OverflowException">The value does not fit Q16.16.</exception>
    public static Fixed16 FromMilli(long milli)
    {
        // |milli| < 2^63 / 65536 is enough for the product; checked keeps the cast honest.
        var scaled = checked(milli * OneRaw);
        return new Fixed16(checked((int)RoundDiv(scaled, 1000)));
    }

    /// <summary>Sum.</summary>
    /// <param name="a">Left.</param>
    /// <param name="b">Right.</param>
    /// <returns><c>a + b</c>.</returns>
    public static Fixed16 operator +(Fixed16 a, Fixed16 b) => new(a.Raw + b.Raw);

    /// <summary>Difference.</summary>
    /// <param name="a">Left.</param>
    /// <param name="b">Right.</param>
    /// <returns><c>a − b</c>.</returns>
    public static Fixed16 operator -(Fixed16 a, Fixed16 b) => new(a.Raw - b.Raw);

    /// <summary>Product: <c>(long)a.Raw * b.Raw &gt;&gt; 16</c>.</summary>
    /// <param name="a">Left.</param>
    /// <param name="b">Right.</param>
    /// <returns><c>a · b</c>.</returns>
    public static Fixed16 operator *(Fixed16 a, Fixed16 b) => new((int)(((long)a.Raw * b.Raw) >> 16));

    /// <summary>Quotient: <c>((long)a.Raw &lt;&lt; 16) / b.Raw</c>, b ≠ 0.</summary>
    /// <param name="a">Left.</param>
    /// <param name="b">Right (not zero).</param>
    /// <returns><c>a / b</c>.</returns>
    public static Fixed16 operator /(Fixed16 a, Fixed16 b) => new((int)(((long)a.Raw << 16) / b.Raw));

    /// <summary>Linear interpolation <c>a + (b − a) · t</c>.</summary>
    /// <param name="a">At t = 0.</param>
    /// <param name="b">At t = 1.</param>
    /// <param name="t">The parameter.</param>
    /// <returns>The interpolated value; exactly <paramref name="a"/> at t = 0 and <paramref name="b"/> at t = 1.</returns>
    public static Fixed16 Lerp(Fixed16 a, Fixed16 b, Fixed16 t) =>
        new((int)(a.Raw + ((((long)b.Raw - a.Raw) * t.Raw) >> 16)));

    /// <summary><c>t·t·(3 − 2t)</c>, t clamped to [0, 1].</summary>
    /// <param name="t">The parameter.</param>
    /// <returns>The smoothed value in [0, 1]; 0 at t = 0, 0.5 at t = 0.5, 1 at t = 1.</returns>
    public static Fixed16 SmoothStep(Fixed16 t)
    {
        long raw = Math.Clamp(t.Raw, 0, OneRaw);
        var squared = (raw * raw) >> 16;
        var factor = (3L * OneRaw) - (2 * raw);
        return new Fixed16((int)((squared * factor) >> 16));
    }

    /// <summary>The value in thousandths, rounded half away from zero.</summary>
    /// <returns>The value · 1000.</returns>
    public int ToMilli() => (int)RoundDiv((long)Raw * 1000, OneRaw);

    /// <summary><c>numerator / denominator</c> rounded half away from zero (denominator &gt; 0).</summary>
    private static long RoundDiv(long numerator, long denominator)
    {
        var half = denominator / 2;
        return numerator >= 0 ? (numerator + half) / denominator : -((-numerator + half) / denominator);
    }
}
