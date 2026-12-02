using System.Diagnostics.CodeAnalysis;
using System.Text.Json;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>
/// Resolved, validated params of one step (defaults filled, ranges sampled; M12 contract §4.2,
/// §5.3). The engine's param resolver builds it; Generators only read it.
/// </summary>
public sealed class CriticalParams
{
    private readonly IReadOnlyDictionary<string, JsonElement> _values;

    /// <summary>Creates the params (the resolver does this).</summary>
    /// <param name="values">Every param's resolved value by name.</param>
    /// <param name="canonical">Canonical JSON of every value, sorted by name.</param>
    internal CriticalParams(IReadOnlyDictionary<string, JsonElement> values, string canonical)
    {
        _values = values;
        Canonical = canonical;
    }

    /// <summary>Canonical JSON of every value, sorted by name (part of the input hash).</summary>
    public string Canonical { get; }

    /// <summary>An Integer param.</summary>
    /// <param name="name">The param name.</param>
    /// <returns>The value.</returns>
    [SuppressMessage("Naming", "CA1720:Identifier contains type name", Justification = "The M12 contract names the param kinds and their readers.")]
    public int Integer(string name) => Get(name, JsonValueKind.Number).GetInt32();

    /// <summary>
    /// A Number param converted to an integer: <c>Math.Round(value · scale, MidpointRounding.ToEven)</c>.
    /// Use scale 1000 for metres → millimetres, 1000 for permille.
    /// </summary>
    /// <param name="name">The param name.</param>
    /// <param name="scale">The factor applied before rounding.</param>
    /// <returns>The scaled, rounded value.</returns>
    public long Scaled(string name, int scale) =>
        (long)Math.Round(Get(name, JsonValueKind.Number).GetDouble() * scale, MidpointRounding.ToEven);

    /// <summary>A Boolean param.</summary>
    /// <param name="name">The param name.</param>
    /// <returns>The value.</returns>
    public bool Boolean(string name) => Get(name, JsonValueKind.True).GetBoolean();

    /// <summary>A String or Enum param.</summary>
    /// <param name="name">The param name.</param>
    /// <returns>The value.</returns>
    [SuppressMessage("Naming", "CA1720:Identifier contains type name", Justification = "The M12 contract names the param kinds and their readers.")]
    public string String(string name) => Get(name, JsonValueKind.String).GetString() ?? "";

    /// <summary>A Json param: a parsed, read-only element.</summary>
    /// <param name="name">The param name.</param>
    /// <returns>The element.</returns>
    public JsonElement Json(string name) => Get(name, JsonValueKind.Undefined);

    private JsonElement Get(string name, JsonValueKind kind)
    {
        if (!_values.TryGetValue(name, out var value))
        {
            throw new KeyNotFoundException($"The Critical Generator reads the param \"{name}\", which its Params do not declare.");
        }

        var matches = kind switch
        {
            JsonValueKind.Undefined => true,
            JsonValueKind.True => value.ValueKind is JsonValueKind.True or JsonValueKind.False,
            _ => value.ValueKind == kind,
        };
        if (!matches)
        {
            throw new InvalidOperationException($"The param \"{name}\" is {value.ValueKind}, not {kind}.");
        }

        return value;
    }
}
