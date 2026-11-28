using System.Globalization;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.World;

/// <summary>
/// The integer grid coordinate of a 64 m Chunk (WLD-08, M04 contract section 8, ADR 0048): the C#
/// twin of <c>chunkKeyOf</c>, <c>chunkKeyId</c> and <c>parseChunkKey</c> in <c>@toyart/world</c>.
/// Both sides pass the shared vectors in <c>schemas/fixtures/chunk-keys.json</c>.
/// </summary>
/// <param name="X">Chunk column: <c>floor(x / 64)</c> of a World Position.</param>
/// <param name="Z">Chunk row: <c>floor(z / 64)</c> of a World Position.</param>
public readonly partial record struct ChunkKey(int X, int Z)
{
    /// <summary>Chunk edge length in meters (ADR 0016).</summary>
    public const int ChunkSizeM = 64;

    /// <summary><c>|X|</c> and <c>|Z|</c> of every valid Chunk Key are below this (2^25; about ±2.1e9 m).</summary>
    public const int Limit = 33_554_432;

    /// <summary>TAE7501: a position, key, id or text outside the Chunk Key range, or not finite.</summary>
    public const string OutOfRangeCode = "TAE7501";

    /// <summary>TAE7502: text that is not <c>"x,z"</c> with two integers.</summary>
    public const string InvalidTextCode = "TAE7502";

    private const long Pack = 67_108_864; // 2^26

    /// <summary>
    /// One safe integer per Chunk Key, the same value as TS <c>chunkKeyId</c>:
    /// <c>(X + 2^25) * 2^26 + (Z + 2^25)</c>. Throws TAE7501 for a key outside the range.
    /// </summary>
    public long Id
    {
        get
        {
            if (!InRange(X) || !InRange(Z))
            {
                throw OutOfRange(string.Create(CultureInfo.InvariantCulture, $"Chunk Key ({X}, {Z})"));
            }

            return ((X + (long)Limit) * Pack) + (Z + (long)Limit);
        }
    }

    /// <summary>
    /// The Chunk containing a World Position: <c>(floor(x / 64), floor(z / 64))</c>, exact for every
    /// finite double because division by 64 is exact; <c>-0</c> becomes <c>0</c>. Throws TAE7501
    /// for non-finite or out-of-range positions.
    /// </summary>
    public static ChunkKey FromPosition(double x, double z) => new(Coordinate(x), Coordinate(z));

    /// <summary>The Chunk Key of a packed <see cref="Id"/>; throws TAE7501 when it is not a valid id.</summary>
    public static ChunkKey FromId(long id)
    {
        if (id < 0)
        {
            throw OutOfRange(string.Create(CultureInfo.InvariantCulture, $"Chunk Key id {id}"));
        }

        var x = (id / Pack) - Limit;
        var z = (id % Pack) - Limit;
        if (!InRange(x) || !InRange(z))
        {
            throw OutOfRange(string.Create(CultureInfo.InvariantCulture, $"Chunk Key id {id}"));
        }

        return new ChunkKey((int)x, (int)z);
    }

    /// <summary>
    /// Parses the text form <c>"x,z"</c> (<c>"-3,12"</c>): two integers without signs other than
    /// <c>-</c>, leading zeros or spaces. Throws TAE7502 for other text and TAE7501 out of range.
    /// </summary>
    public static ChunkKey Parse(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        var match = TextPattern().Match(text);
        if (!match.Success)
        {
            throw new ToyArtException(
                InvalidTextCode,
                "Invalid Chunk Key text",
                $"\"{text}\" is not a Chunk Key.",
                "Chunk Keys are written \"x,z\" with two integers (\"-3,12\").",
                "Write \"x,z\" with integers.");
        }

        if (!long.TryParse(match.Groups[1].ValueSpan, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var x)
            || !long.TryParse(match.Groups[2].ValueSpan, NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var z)
            || !InRange(x)
            || !InRange(z))
        {
            throw OutOfRange($"Chunk Key \"{text}\"");
        }

        return new ChunkKey((int)x, (int)z);
    }

    /// <summary>The text form <c>"x,z"</c>, the inverse of <see cref="Parse"/>.</summary>
    public override string ToString() => string.Create(CultureInfo.InvariantCulture, $"{X},{Z}");

    private static bool InRange(long value) => value > -Limit && value < Limit;

    private static int Coordinate(double value)
    {
        if (!double.IsFinite(value))
        {
            throw OutOfRange(value.ToString(CultureInfo.InvariantCulture));
        }

        var coordinate = Math.Floor(value / ChunkSizeM);
        if (coordinate <= -Limit || coordinate >= Limit)
        {
            throw OutOfRange(string.Create(CultureInfo.InvariantCulture, $"{value} m"));
        }

        return (int)coordinate; // (int)-0.0 is 0
    }

    private static ToyArtException OutOfRange(string value) => new(
        OutOfRangeCode,
        "Chunk Key out of range",
        $"{value} is outside the Chunk Key range (±2^25 Chunks, ±2.1e9 m) or not finite.",
        "Chunk Keys pack into one safe integer, which bounds the playable range.",
        "Keep positions within ±2.1e9 m and finite.");

    [GeneratedRegex("^(-?(?:0|[1-9][0-9]*)),(-?(?:0|[1-9][0-9]*))$", RegexOptions.CultureInvariant)]
    private static partial Regex TextPattern();
}
