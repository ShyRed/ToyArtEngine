namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>Q16.16 fixed point: raw int, 1.0 = 65536 (M12 contract §4.5, ADR 0082).</summary>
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

    /// <summary>Thousandths as fixed point (1000 milli = 1.0).</summary>
    /// <param name="milli">The value in thousandths.</param>
    /// <returns>The fixed-point value.</returns>
    public static Fixed16 FromMilli(long milli) => throw new NotImplementedException("Stream A implements Fixed16.FromMilli (M12 §4.5).");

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
    /// <returns>The interpolated value.</returns>
    public static Fixed16 Lerp(Fixed16 a, Fixed16 b, Fixed16 t) => throw new NotImplementedException("Stream A implements Fixed16.Lerp (M12 §4.5).");

    /// <summary><c>t·t·(3 − 2t)</c>, t in [0, 1].</summary>
    /// <param name="t">The parameter.</param>
    /// <returns>The smoothed value.</returns>
    public static Fixed16 SmoothStep(Fixed16 t) => throw new NotImplementedException("Stream A implements Fixed16.SmoothStep (M12 §4.5).");

    /// <summary>The value in thousandths, rounded half away from zero.</summary>
    /// <returns>The value · 1000.</returns>
    public int ToMilli() => throw new NotImplementedException("Stream A implements Fixed16.ToMilli (M12 §4.5).");
}
