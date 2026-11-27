using System.Globalization;
using System.Text.Json;
using ToyArtEngine.Server.Generation;

namespace ToyArtEngine.Server.Tests.Generation;

/// <summary>
/// Reads <c>packages/core/src/random/random_vectors.v1.json</c>, the single vector file that
/// <c>deno test</c> also asserts. The test project links it to <c>TestData/</c> in the output folder.
/// <see cref="JsonDocument"/> needs no reflection, so this stays Native AOT friendly.
/// </summary>
internal static class RandomVectors
{
    private static readonly Lazy<JsonDocument> Document = new(() =>
        JsonDocument.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "TestData", "random_vectors.v1.json"))));

    /// <summary>The root object of the vector file.</summary>
    public static JsonElement Root => Document.Value.RootElement;

    /// <summary>A uint32 written as a number or as a <c>"0x..."</c> hex string.</summary>
    public static uint ReadUInt32(JsonElement element) =>
        element.ValueKind == JsonValueKind.String
            ? uint.Parse(element.GetString()!.AsSpan(2), NumberStyles.HexNumber, CultureInfo.InvariantCulture)
            : element.GetUInt32();

    /// <summary>Every element of an array, converted.</summary>
    public static T[] ReadArray<T>(JsonElement array, Func<JsonElement, T> read) =>
        [.. array.EnumerateArray().Select(read)];

    /// <summary>
    /// Seed parts: JSON numbers become integer parts, strings string parts, and
    /// <c>{ "utf16": [...] }</c> a string built from UTF-16 code units (used for lone surrogates).
    /// </summary>
    public static SeedPart[] ReadParts(JsonElement array) => ReadArray(array, ReadPart);

    private static SeedPart ReadPart(JsonElement element) => element.ValueKind switch
    {
        JsonValueKind.Number => element.GetInt64(),
        JsonValueKind.String => element.GetString()!,
        JsonValueKind.Object => new string([.. element.GetProperty("utf16").EnumerateArray().Select(u => (char)u.GetUInt16())]),
        _ => throw new InvalidDataException($"Unexpected seed part {element}."),
    };
}
