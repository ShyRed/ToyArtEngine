namespace ToyArtEngine.Protocol;

/// <summary>
/// Quantization of replicated transforms (M09 contract section 6, NET-10, ADR 0071), bit-identical
/// to <c>packages/net/src/replication/quantize.ts</c> (shared vectors:
/// <c>schemas/fixtures/net-quantization.json</c>). The server validates owned updates in metres and
/// builds Corrections with it.
/// </summary>
public static class Quantization
{
    /// <summary>One position unit on the wire: a millimetre.</summary>
    public const double PositionUnitMeters = 0.001;

    /// <summary>Bits per quantized rotation component.</summary>
    public const int RotationBits = 10;

    private const double UnitsPerMetre = 1000;
    private const int RotationMax = (1 << RotationBits) - 1;

    /// <summary>The square root of 2, spelled out so TS and C# use the same double.</summary>
    private const double Sqrt2 = 1.4142135623730951;

    /// <summary>World Position (m) to the position fields of a new <see cref="NetTransform"/> (rotation 0).</summary>
    public static NetTransform QuantizePosition(double x, double y, double z, double chunkSizeMeters)
    {
        double chunkX = Math.Floor(x / chunkSizeMeters);
        double chunkZ = Math.Floor(z / chunkSizeMeters);
        return new NetTransform
        {
            ChunkX = ClampInt32(chunkX),
            ChunkZ = ClampInt32(chunkZ),
            X = ClampInt32(Round((x - (chunkX * chunkSizeMeters)) * UnitsPerMetre)),
            Y = ClampInt32(Round(y * UnitsPerMetre)),
            Z = ClampInt32(Round((z - (chunkZ * chunkSizeMeters)) * UnitsPerMetre)),
        };
    }

    /// <summary>The position fields of <paramref name="transform"/> to a World Position (m).</summary>
    public static (double X, double Y, double Z) DequantizePosition(NetTransform transform, double chunkSizeMeters)
    {
        ArgumentNullException.ThrowIfNull(transform);
        return (
            (transform.ChunkX * chunkSizeMeters) + (transform.X / UnitsPerMetre),
            transform.Y / UnitsPerMetre,
            (transform.ChunkZ * chunkSizeMeters) + (transform.Z / UnitsPerMetre));
    }

    /// <summary>A quaternion to its smallest-three form; a zero quaternion counts as identity.</summary>
    public static uint QuantizeRotation(double x, double y, double z, double w)
    {
        double length = Math.Sqrt((x * x) + (y * y) + (z * z) + (w * w));
        if (length == 0 || !double.IsFinite(length))
        {
            (x, y, z, w) = (0, 0, 0, 1);
        }
        else
        {
            x /= length;
            y /= length;
            z /= length;
            w /= length;
        }

        // Largest |component|; ties keep the lowest index of x, y, z, w.
        int index = 0;
        double largest = Math.Abs(x);
        if (Math.Abs(y) > largest)
        {
            index = 1;
            largest = Math.Abs(y);
        }

        if (Math.Abs(z) > largest)
        {
            index = 2;
            largest = Math.Abs(z);
        }

        if (Math.Abs(w) > largest)
        {
            index = 3;
        }

        double dropped = index switch { 0 => x, 1 => y, 2 => z, _ => w };
        double sign = dropped < 0 ? -1 : 1;
        double a = index == 0 ? y : x;
        double b = index <= 1 ? z : y;
        double c = index <= 2 ? w : z;
        return ((uint)index << 30) | (Pack(a * sign) << 20) | (Pack(b * sign) << 10) | Pack(c * sign);
    }

    /// <summary>A smallest-three rotation back to a unit quaternion (the largest component is non-negative).</summary>
    public static (double X, double Y, double Z, double W) DequantizeRotation(uint packed)
    {
        int index = (int)(packed >> 30);
        double a = Unpack((packed >> 20) & RotationMax);
        double b = Unpack((packed >> 10) & RotationMax);
        double c = Unpack(packed & RotationMax);
        double largest = Math.Sqrt(Math.Max(0, 1 - (a * a) - (b * b) - (c * c)));
        return index switch
        {
            0 => (largest, a, b, c),
            1 => (a, largest, b, c),
            2 => (a, b, largest, c),
            _ => (a, b, c, largest),
        };
    }

    /// <summary>A velocity (m/s) to mm/s per axis, clamped to int32.</summary>
    public static NetVector QuantizeVelocity(double x, double y, double z) => new()
    {
        X = ClampInt32(Round(x * UnitsPerMetre)),
        Y = ClampInt32(Round(y * UnitsPerMetre)),
        Z = ClampInt32(Round(z * UnitsPerMetre)),
    };

    /// <summary>mm/s back to a velocity (m/s).</summary>
    public static (double X, double Y, double Z) DequantizeVelocity(NetVector velocity)
    {
        ArgumentNullException.ThrowIfNull(velocity);
        return (velocity.X / UnitsPerMetre, velocity.Y / UnitsPerMetre, velocity.Z / UnitsPerMetre);
    }

    private static double Round(double value) => Math.Round(value, MidpointRounding.AwayFromZero);

    private static int ClampInt32(double value) =>
        value <= int.MinValue ? int.MinValue : value >= int.MaxValue ? int.MaxValue : (int)value;

    private static uint Pack(double value)
    {
        double scaled = Round((value * Sqrt2 + 1) / 2 * RotationMax);
        return scaled <= 0 ? 0u : scaled >= RotationMax ? RotationMax : (uint)scaled;
    }

    private static double Unpack(uint bits) => ((bits / (double)RotationMax * 2) - 1) / Sqrt2;
}
