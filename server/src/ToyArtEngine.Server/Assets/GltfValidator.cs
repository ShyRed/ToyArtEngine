using System.Buffers.Binary;
using System.Globalization;
using System.Text.Json;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Assets;

/// <summary>
/// Step 4 of upload validation (§11.2): the structure of a GLB or glTF JSON mesh. GLB: the header
/// length equals the body length, the first chunk is JSON and parses, an optional second chunk is BIN
/// and nothing follows. Both: <c>asset.version</c> 2.x; every <c>buffer.uri</c> and <c>image.uri</c> is
/// absent (the GLB's BIN chunk, or an image in a bufferView) or a <c>data:</c> URI; every bufferView
/// lies inside its buffer and every accessor inside its bufferView; at most
/// <see cref="MaxArrayEntries"/> entries per top-level array. Every violation is one problem (TAE8804).
/// </summary>
internal static class GltfValidator
{
    /// <summary>Most entries one top-level glTF array may have.</summary>
    public const int MaxArrayEntries = 65_536;

    private const uint GlbMagic = 0x46546C67; // "glTF"
    private const uint JsonChunk = 0x4E4F534A; // "JSON"
    private const uint BinChunk = 0x004E4942; // "BIN\0"

    /// <summary>Validates a GLB upload.</summary>
    /// <param name="content">The seekable upload; it is rewound.</param>
    /// <returns>Every problem; empty when the structure is valid.</returns>
    public static IReadOnlyList<ToyArtProblemItem> ValidateGlb(Stream content)
    {
        ArgumentNullException.ThrowIfNull(content);
        var problems = new List<ToyArtProblemItem>();
        content.Position = 0;
        var header = new byte[20];
        if (content.ReadAtLeast(header, 20, throwOnEndOfStream: false) < 20 || BinaryPrimitives.ReadUInt32LittleEndian(header) != GlbMagic)
        {
            return [new ToyArtProblemItem("header", "the GLB header is shorter than 20 bytes or lacks the glTF magic")];
        }

        var declared = BinaryPrimitives.ReadUInt32LittleEndian(header.AsSpan(8, 4));
        if (declared != content.Length)
        {
            return [new ToyArtProblemItem("header.length", Invariant($"declares {declared} bytes, the body has {content.Length}"))];
        }

        var jsonLength = BinaryPrimitives.ReadUInt32LittleEndian(header.AsSpan(12, 4));
        if (BinaryPrimitives.ReadUInt32LittleEndian(header.AsSpan(16, 4)) != JsonChunk || 20L + jsonLength > content.Length)
        {
            return [new ToyArtProblemItem("chunks[0]", "the first chunk must be a JSON chunk inside the file")];
        }

        var json = new byte[jsonLength];
        content.ReadExactly(json);
        long? binLength = null;
        var offset = 20L + jsonLength;
        if (offset < content.Length)
        {
            var chunk = new byte[8];
            if (content.ReadAtLeast(chunk, 8, throwOnEndOfStream: false) < 8
                || BinaryPrimitives.ReadUInt32LittleEndian(chunk.AsSpan(4, 4)) != BinChunk)
            {
                return [new ToyArtProblemItem("chunks[1]", "the second chunk must be a BIN chunk")];
            }

            binLength = BinaryPrimitives.ReadUInt32LittleEndian(chunk);
            if (offset + 8 + binLength != content.Length)
            {
                return [new ToyArtProblemItem("chunks[1]", "the BIN chunk must end exactly at the end of the file")];
            }
        }

        try
        {
            using var document = JsonDocument.Parse(json);
            CheckJson(document.RootElement, binLength, problems);
        }
        catch (JsonException exception)
        {
            problems.Add(new ToyArtProblemItem("chunks[0]", "the JSON chunk does not parse: " + exception.Message));
        }

        return problems;
    }

    /// <summary>Validates a glTF JSON upload (every buffer must be a data: URI).</summary>
    /// <param name="content">The seekable upload; it is rewound.</param>
    /// <returns>Every problem; empty when the structure is valid.</returns>
    public static IReadOnlyList<ToyArtProblemItem> ValidateGltfJson(Stream content)
    {
        ArgumentNullException.ThrowIfNull(content);
        content.Position = 0;
        var problems = new List<ToyArtProblemItem>();
        try
        {
            using var document = JsonDocument.Parse(content);
            CheckJson(document.RootElement, binLength: null, problems);
        }
        catch (JsonException exception)
        {
            problems.Add(new ToyArtProblemItem("", "the glTF JSON does not parse: " + exception.Message));
        }

        return problems;
    }

    /// <summary>The JSON checks shared by GLB and glTF; <paramref name="binLength"/> is the GLB BIN chunk length, if any.</summary>
    private static void CheckJson(JsonElement root, long? binLength, List<ToyArtProblemItem> problems)
    {
        if (root.ValueKind != JsonValueKind.Object)
        {
            problems.Add(new ToyArtProblemItem("", "the glTF JSON is not an object"));
            return;
        }

        if (!root.TryGetProperty("asset", out var asset) || asset.ValueKind != JsonValueKind.Object
            || !asset.TryGetProperty("version", out var version) || version.ValueKind != JsonValueKind.String
            || !version.GetString()!.StartsWith("2.", StringComparison.Ordinal))
        {
            problems.Add(new ToyArtProblemItem("asset.version", "must be a glTF 2.x version string"));
        }

        foreach (var property in root.EnumerateObject())
        {
            if (property.Value.ValueKind == JsonValueKind.Array && property.Value.GetArrayLength() > MaxArrayEntries)
            {
                problems.Add(new ToyArtProblemItem(property.Name, Invariant($"has {property.Value.GetArrayLength()} entries; at most {MaxArrayEntries} are allowed")));
            }
        }

        var bufferLengths = CheckBuffers(root, binLength, problems);
        CheckImages(root, problems);
        var viewLengths = CheckBufferViews(root, bufferLengths, problems);
        CheckAccessors(root, viewLengths, problems);
    }

    /// <summary>Each buffer's byteLength (null when invalid), after checking its uri.</summary>
    private static List<long?> CheckBuffers(JsonElement root, long? binLength, List<ToyArtProblemItem> problems)
    {
        var lengths = new List<long?>();
        var index = 0;
        foreach (var buffer in Items(root, "buffers"))
        {
            var path = Invariant($"buffers[{index}]");
            var byteLength = Integer(buffer, "byteLength");
            if (byteLength is not (>= 1))
            {
                problems.Add(new ToyArtProblemItem(path + ".byteLength", "must be an integer of at least 1"));
                byteLength = null;
            }

            if (Has(buffer, "uri", out var uri))
            {
                var available = DataUriLength(uri);
                if (available is null)
                {
                    problems.Add(new ToyArtProblemItem(path + ".uri", "must be a data: URI (no external, relative or absolute references)"));
                }
                else if (byteLength is not null && available < byteLength)
                {
                    problems.Add(new ToyArtProblemItem(path + ".uri", Invariant($"holds {available} bytes, fewer than byteLength {byteLength}")));
                }
            }
            else if (index != 0 || binLength is null)
            {
                problems.Add(new ToyArtProblemItem(path + ".uri", "is missing; only the first buffer of a GLB may use the BIN chunk"));
            }
            else if (byteLength is not null && byteLength > binLength)
            {
                problems.Add(new ToyArtProblemItem(path + ".byteLength", Invariant($"{byteLength} exceeds the BIN chunk ({binLength} bytes)")));
            }

            lengths.Add(byteLength);
            index++;
        }

        return lengths;
    }

    private static void CheckImages(JsonElement root, List<ToyArtProblemItem> problems)
    {
        var index = 0;
        foreach (var image in Items(root, "images"))
        {
            if (Has(image, "uri", out var uri) && DataUriLength(uri) is null)
            {
                problems.Add(new ToyArtProblemItem(Invariant($"images[{index}].uri"), "must be a data: URI or absent (an image in a bufferView)"));
            }

            index++;
        }
    }

    /// <summary>Each bufferView's byteLength (null when invalid), after checking it lies inside its buffer.</summary>
    private static List<long?> CheckBufferViews(JsonElement root, List<long?> bufferLengths, List<ToyArtProblemItem> problems)
    {
        var lengths = new List<long?>();
        var index = 0;
        foreach (var view in Items(root, "bufferViews"))
        {
            var path = Invariant($"bufferViews[{index}]");
            var buffer = Integer(view, "buffer");
            var offset = Has(view, "byteOffset", out _) ? Integer(view, "byteOffset") : 0;
            var length = Integer(view, "byteLength");
            long? valid = null;
            if (buffer is null || buffer < 0 || buffer >= bufferLengths.Count)
            {
                problems.Add(new ToyArtProblemItem(path + ".buffer", "must name an existing buffer"));
            }
            else if (offset is not (>= 0) || length is not (>= 1))
            {
                problems.Add(new ToyArtProblemItem(path, "byteOffset must be at least 0 and byteLength at least 1"));
            }
            else if (bufferLengths[(int)buffer] is { } bufferLength && offset + length > bufferLength)
            {
                problems.Add(new ToyArtProblemItem(path, Invariant($"bytes {offset}..{offset + length} lie outside buffer {buffer} ({bufferLength} bytes)")));
            }
            else
            {
                valid = length;
            }

            lengths.Add(valid);
            index++;
        }

        return lengths;
    }

    private static void CheckAccessors(JsonElement root, List<long?> viewLengths, List<ToyArtProblemItem> problems)
    {
        var index = 0;
        foreach (var accessor in Items(root, "accessors"))
        {
            var path = Invariant($"accessors[{index++}]");
            if (!Has(accessor, "bufferView", out _))
            {
                continue; // Zero-filled (or sparse-only) accessor: no bytes to check.
            }

            var view = Integer(accessor, "bufferView");
            var count = Integer(accessor, "count");
            var offset = Has(accessor, "byteOffset", out _) ? Integer(accessor, "byteOffset") : 0;
            var elementSize = ElementSize(accessor);
            if (view is null || view < 0 || view >= viewLengths.Count)
            {
                problems.Add(new ToyArtProblemItem(path + ".bufferView", "must name an existing bufferView"));
                continue;
            }

            if (count is not (>= 1) || offset is not (>= 0) || elementSize is null)
            {
                problems.Add(new ToyArtProblemItem(path, "needs count ≥ 1, byteOffset ≥ 0, a known componentType and type"));
                continue;
            }

            if (viewLengths[(int)view] is not { } viewLength)
            {
                continue; // The bufferView itself was reported.
            }

            var stride = root.GetProperty("bufferViews")[(int)view] is var bufferView && Integer(bufferView, "byteStride") is { } byteStride
                ? byteStride
                : elementSize.Value;
            var end = offset + (stride * (count - 1)) + elementSize;
            if (end > viewLength)
            {
                problems.Add(new ToyArtProblemItem(path, Invariant($"needs {end} bytes of bufferView {view}, which has {viewLength}")));
            }
        }
    }

    /// <summary>Bytes of one element: component size times component count; null for unknown values.</summary>
    private static long? ElementSize(JsonElement accessor)
    {
        long? componentSize = Integer(accessor, "componentType") switch
        {
            5120 or 5121 => 1,
            5122 or 5123 => 2,
            5125 or 5126 => 4,
            _ => null,
        };
        long? components = (Has(accessor, "type", out var type) && type.ValueKind == JsonValueKind.String ? type.GetString() : null) switch
        {
            "SCALAR" => 1,
            "VEC2" => 2,
            "VEC3" => 3,
            "VEC4" or "MAT2" => 4,
            "MAT3" => 9,
            "MAT4" => 16,
            _ => null,
        };
        return componentSize * components;
    }

    /// <summary>The decoded byte count of a <c>data:</c> URI string, or null when it is not one.</summary>
    private static long? DataUriLength(JsonElement uri)
    {
        if (uri.ValueKind != JsonValueKind.String)
        {
            return null;
        }

        var text = uri.GetString()!;
        var comma = text.IndexOf(',', StringComparison.Ordinal);
        if (!text.StartsWith("data:", StringComparison.OrdinalIgnoreCase) || comma < 0)
        {
            return null;
        }

        var payload = text[(comma + 1)..];
        if (!text[..comma].EndsWith(";base64", StringComparison.OrdinalIgnoreCase))
        {
            return Uri.UnescapeDataString(payload).Length;
        }

        var padding = payload.EndsWith("==", StringComparison.Ordinal) ? 2 : payload.EndsWith('=') ? 1 : 0;
        return (payload.Length * 3L / 4) - padding;
    }

    private static JsonElement[] Items(JsonElement root, string name) =>
        root.TryGetProperty(name, out var array) && array.ValueKind == JsonValueKind.Array
            ? [.. array.EnumerateArray()]
            : [];

    private static long? Integer(JsonElement element, string name) =>
        Has(element, name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out var integer) ? integer : null;

    /// <summary>TryGetProperty that is false (not a throw) for entries that are not objects.</summary>
    private static bool Has(JsonElement element, string name, out JsonElement value)
    {
        value = default;
        return element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out value);
    }

    private static string Invariant(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}
